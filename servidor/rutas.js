// Rutas de la API. Cada una devuelve lo mínimo: sin nulls, sin campos vacíos y sin repetir el pedido.
import { createHash } from 'node:crypto';
import { configurado, ErrorApi, puedeEscribir, rpc } from './supabase.js';
import { crearContexto } from './contexto.js';
import { ejecutar } from './escritura.js';
import { verHoras } from './horas.js';
import { lote } from './lote.js';
import { TIPOS } from './operaciones.js';
import { verTarjeta, verTarjetas } from './tarjetas.js';

const MAX_CUERPO = 200_000;

function opciones(c) {
  const { r } = c, ctx = c.ctx(), nombres = l => l.map(x => x.nombre);
  return {
    yo: r.estado.integrantes.get(c.yo).nombre,
    integrantes: nombres(ctx.miembros), estados: nombres(ctx.columnas), sprints: ctx.sprints.map(s => s.corto),
    etapas: ctx.etapas.map(x => x.sprint ? x.nombre.split(':')[0] : x.nombre),
    trabajos: nombres(ctx.trabajos.filter(x => !x.legado && x.id !== 'ceremonia')),
    etiquetas: nombres(ctx.etiquetas.filter(x => !x.sprint)), moscow: r.MOSCOW.map(x => x.id),
    // Los de spike, bug y «estimacion» no se tildan: se cumplen solos al cargar el dato
    dor: { historia: r.DOR_HISTORIA.map(x => x.id), spike: r.DOR_SPIKE.map(x => x.id), bug: r.DOR_BUG.map(x => x.id) },
    dod: r.DOD_ITEM.map(x => x.id), dodNoResponsable: r.DOD_ITEM.filter(x => x.ajeno).map(x => x.id),
  };
}

async function una(quien, tipo, datos) {
  const [x] = await ejecutar(quien, TIPOS, [{ tipo, datos }]);
  if (x.error) throw x.error;
  return x;
}
// Con Idempotency-Key, un reintento devuelve la primera respuesta sin guardar de nuevo
async function conClave({ request, quien, cuerpo, ruta }, hacer) {
  const clave = (request.headers.get('idempotency-key') || '').trim();
  if (!clave) return hacer();
  if (clave.length > 200) throw new ErrorApi(422, 'clave_invalida', 'Idempotency-Key admite hasta 200 caracteres.');
  const huella = createHash('sha256').update(ruta + JSON.stringify(cuerpo)).digest('hex');
  const previa = await rpc('api_idem_tomar', { p_usuario: quien.usuario, p_clave: clave, p_huella: huella });
  if (previa && !previa.igual) throw new ErrorApi(422, 'clave_repetida', 'Esa Idempotency-Key ya se usó con otro pedido.');
  if (previa && previa.respuesta) return previa.respuesta;
  if (previa) throw new ErrorApi(409, 'en_proceso', 'El primer pedido no terminó: mirá si se guardó antes de usar otra clave.');
  const cerrar = respuesta => rpc('api_idem_cerrar', { p_usuario: quien.usuario, p_clave: clave, p_respuesta: respuesta });
  let r;
  // Un error de reglas no guardó nada: se libera la clave. Si se cortó la base no se sabe, y la clave queda tomada.
  try { r = await hacer(); } catch (e) { if (e instanceof ErrorApi && e.status < 500) await cerrar(null); throw e; }
  await cerrar(r.ok === 0 ? null : r); // un lote donde falló todo tampoco guardó nada
  return r;
}

// [método, patrón, alcance que exige (null: solo leer), función, true si solo lee (recibe el contexto cargado)]
export const RUTAS = [
  ['GET', /^opciones$/, null, opciones, true],
  ['GET', /^horas$/, null, verHoras, true],
  ['POST', /^horas$/, 'horas', p => conClave(p, async () => ({ id: (await una(p.quien, 'horas', p.cuerpo)).id }))],
  ['PATCH', /^horas\/([^/]+)$/, 'horas', p => una(p.quien, 'horas_editar', { ...p.cuerpo, id: p.partes[0] })],
  ['GET', /^tarjetas$/, null, verTarjetas, true],
  ['GET', /^tarjetas\/([^/]+)$/, null, verTarjeta, true],
  ['PATCH', /^tarjetas\/([^/]+)$/, 'tarjetas', p => una(p.quien, 'tarjeta', { ...p.cuerpo, tarjeta: p.partes[0] })],
  ['PATCH', /^tarjetas\/([^/]+)\/estado$/, 'tarjetas', p => una(p.quien, 'estado', { ...p.cuerpo, tarjeta: p.partes[0] })],
  ['PATCH', /^tarjetas\/([^/]+)\/dor\/([^/]+)$/, 'tarjetas', p => una(p.quien, 'dor', { ...p.cuerpo, tarjeta: p.partes[0], item: p.partes[1] })],
  ['PATCH', /^tarjetas\/([^/]+)\/dod\/([^/]+)$/, 'tarjetas', p => una(p.quien, 'dod', { ...p.cuerpo, tarjeta: p.partes[0], item: p.partes[1] })],
  ['PATCH', /^tarjetas\/([^/]+)\/criterios\/([^/]+)$/, 'tarjetas', p => una(p.quien, 'criterio', { ...p.cuerpo, tarjeta: p.partes[0], item: p.partes[1] })],
  // Cada operación del lote controla su propio alcance
  ['POST', /^lote$/, null, p => conClave(p, () => lote(p.quien, TIPOS, p.cuerpo))],
];

async function leerCuerpo(request) {
  if (request.method === 'GET') return {};
  const texto = await request.text();
  if (texto.length > MAX_CUERPO) throw new ErrorApi(413, 'muy_grande', 'El pedido supera 200 KB. Partilo.');
  let x;
  try { x = JSON.parse(texto || '{}'); } catch (_) { throw new ErrorApi(400, 'json_invalido', 'El cuerpo no es JSON.'); }
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new ErrorApi(400, 'json_invalido', 'El cuerpo tiene que ser un objeto.');
  return x;
}

async function resolver(request) {
  if (!configurado()) throw new ErrorApi(500, 'sin_configurar', 'Faltan variables de Supabase en el servidor.');
  const url = new URL(request.url);
  const ruta = (url.searchParams.get('ruta') ?? url.pathname.replace(/^\/api\/(v1|tablero)\/?/, '')).replace(/^\/|\/$/g, '');
  const escribe = request.method !== 'GET';
  // Antes que nada: fuera de producción no se escribe, ni siquiera el último uso del token
  if (escribe && !puedeEscribir()) throw new ErrorApi(403, 'solo_produccion', 'Este entorno es de solo lectura: la API escribe únicamente en producción.');
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const quien = /^fin_[0-9a-f]{64}$/.test(token)
    ? await rpc('api_entrar', { p_hash: createHash('sha256').update(token).digest('hex'), p_anotar: puedeEscribir() }) : null;
  if (!quien) throw new ErrorApi(401, 'token_invalido', 'Falta el token, no existe o fue revocado.');

  const deRuta = RUTAS.map(x => [x, ruta.match(x[1])]).filter(([, m]) => m);
  if (!deRuta.length) throw new ErrorApi(404, 'ruta_inexistente', `No existe /${ruta}`);
  const elegida = deRuta.find(([x]) => x[0] === request.method);
  if (!elegida) throw new ErrorApi(405, 'metodo_invalido', `Usá ${deRuta.map(([x]) => x[0]).join(' o ')}`);
  const [[, , alcance, funcion, lee], partes] = elegida;
  if (alcance && !quien.alcances.includes(alcance)) throw new ErrorApi(403, 'sin_alcance', `Tu token no tiene el alcance «${alcance}».`);
  const cuerpo = await leerCuerpo(request);
  const pedido = { partes: partes.slice(1).map(decodeURIComponent), q: url.searchParams, cuerpo, request, quien, ruta };
  return lee ? funcion(await crearContexto(quien), pedido) : funcion(pedido);
}

const json = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
export async function atender(request) {
  try { return json(200, await resolver(request)); }
  catch (e) {
    if (e instanceof ErrorApi) return json(e.status, { error: e.error, detalle: e.detalle, ...e.extra });
    if (e instanceof URIError) return json(400, { error: 'ruta_invalida', detalle: 'La ruta está mal codificada.' });
    console.error('api', e);
    return json(500, { error: 'interno', detalle: 'Algo falló en el servidor.' });
  }
}
