// Rutas de la API. Cada una devuelve lo mínimo: sin nulls, sin campos vacíos y sin repetir el pedido.
import { createHash } from 'node:crypto';
import { configurado, ErrorApi, puedeEscribir, rpc } from './supabase.js';
import { crearContexto } from './contexto.js';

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

// [método, patrón, alcance que exige (null: solo leer), función]
export const RUTAS = [
  ['GET', /^opciones$/, null, opciones],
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
  const [[, , alcance, funcion], partes] = elegida;
  if (alcance && !quien.alcances.includes(alcance)) throw new ErrorApi(403, 'sin_alcance', `Tu token no tiene el alcance «${alcance}».`);
  const cuerpo = await leerCuerpo(request);
  const c = await crearContexto(quien);
  return funcion(c, { partes: partes.slice(1).map(decodeURIComponent), q: url.searchParams, cuerpo, request, quien });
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
