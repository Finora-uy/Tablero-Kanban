// Corre operaciones con las reglas de la interfaz, junta lo que escribirían y lo guarda de una sola vez.
import { docs, ErrorApi, rpc } from './supabase.js';
import { crearContexto } from './contexto.js';

const ORIGEN = 'api';
const INTENTOS = 4;

export function numeroDe(c, codigo) {
  const m = String(codigo ?? '').trim().match(/^(?:([a-z]+)-)?(\d{1,9})$/i), prefijo = (c.r.estado.config || c.r.CONFIG_BASE).prefijo || 'FIN';
  if (!m || (m[1] && m[1].toLowerCase() !== prefijo.toLowerCase())) throw new ErrorApi(422, 'tarjeta_invalida', `«${codigo}» no es una tarjeta (ej.: ${prefijo}-12)`);
  return Number(m[2]);
}
export const porTandas = async (lista, f, n = 100) => {
  const partes = [];
  for (let i = 0; i < lista.length; i += n) partes.push(f(lista.slice(i, i + n)));
  return (await Promise.all(partes)).flat();
};
function anotar(c, coleccion, filas) {
  c.vistos = c.vistos || new Map();
  for (const f of filas) { c.r.estado[coleccion].set(f.id, f.data); c.vistos.set(`${coleccion}/${f.id}`, f.actualizado); }
}
export async function cargarTarjetas(c, numeros) {
  const n = [...new Set(numeros)];
  if (n.length) anotar(c, 'tareas', await porTandas(n, l => docs('tareas', `&data->>numero=in.(${l.join(',')})`)));
}
export async function cargarHoras(c, ids) {
  if (ids.length) anotar(c, 'horas', await porTandas([...new Set(ids)], l => docs('horas', `&id=in.(${l.map(x => encodeURIComponent(JSON.stringify(x))).join(',')})`)));
}
export function tarjeta(c, codigo) {
  const n = numeroDe(c, codigo);
  for (const [id, t] of c.r.estado.tareas) if (t.numero === n && c.vistos.has('tareas/' + id)) return { ...t, id };
  throw new ErrorApi(404, 'tarjeta_inexistente', `No existe la tarjeta ${n}.`);
}

// En vez de guardar, anota. Marca el origen sin cambiar cómo lo muestra la interfaz (ignora ese campo).
function capturar(c) {
  const { r } = c;
  c.escrituras = [];
  const partes = path => { const i = path.indexOf('/'); return [path.slice(0, i), path.slice(i + 1)]; };
  const prohibido = () => { throw new Error('La API no borra ni crea tarjetas'); };
  r.usarBackend({
    tipo: 'nube', nuevoId: () => r.uid(), borrar: prohibido, siguienteNumero: prohibido,
    async crear(path, data) {
      const [col, id] = partes(path);
      const doc = { ...data, origen: ORIGEN };
      r.estado[col].set(id, doc);
      c.escrituras.push({ tipo: 'crear', col, id, data: doc });
    },
    async actualizar(path, cambios) {
      const [col, id] = partes(path), previo = r.estado[col].get(id);
      const data = { ...cambios, origen: ORIGEN };
      if (cambios.historial) data.historial = cambios.historial.map((h, i, l) => (i === l.length - 1 ? { ...h, origen: ORIGEN } : h));
      // Los tildes de DoR y DoD no dejan historial: el origen va en cada marca nueva
      for (const k of ['dor', 'dod']) if (cambios[k]?.checks) {
        const antes = previo[k]?.checks || {};
        data[k] = { ...cambios[k], checks: Object.fromEntries(Object.entries(cambios[k].checks).map(([i, m]) => [i, m && m !== antes[i] ? { ...m, origen: ORIGEN } : m])) };
      }
      r.estado[col].set(id, { ...previo, ...data });
      const ya = c.escrituras.find(e => e.col === col && e.id === id);
      if (ya) Object.assign(ya.data, data);
      else c.escrituras.push({ tipo: 'cambiar', col, id, data, visto: c.vistos.get(path) });
    },
  });
}
// Las acciones de la interfaz devuelven false y dejan el motivo en un aviso: acá pasa a ser un error corto
export async function exigir(c, accion) {
  c.r.estado.avisos = [];
  const ok = await accion();
  if (ok) return ok;
  const aviso = c.r.estado.avisos.filter(a => a.tipo === 'error').pop();
  const detalle = aviso ? aviso.texto : 'El tablero no permitió el cambio.';
  throw new ErrorApi(/^(Solo |Lo marca)/.test(detalle) ? 403 : 422, 'regla', detalle);
}

// ops: [{ tipo, datos }]. Devuelve, por cada una, { ok, ... } o { error: ErrorApi }.
export async function ejecutar(quien, TIPOS, ops) {
  const salida = Array(ops.length).fill(null);
  let pendientes = ops.map((_, i) => i);
  for (let intento = 1; pendientes.length && intento <= INTENTOS; intento++) {
    const c = await crearContexto(quien);
    c.vistos = new Map();
    await TIPOS.cargar(c, pendientes.map(i => ops[i]));
    const listas = [];
    for (const i of pendientes) {
      capturar(c);
      const previo = { tareas: new Map(c.r.estado.tareas), horas: new Map(c.r.estado.horas) };
      try {
        const extra = await TIPOS[ops[i].tipo].correr(c, ops[i].datos);
        salida[i] = { ok: true, ...extra };
        if (c.escrituras.length) listas.push({ i, escrituras: c.escrituras });
      } catch (e) {
        if (!(e instanceof ErrorApi)) throw e;
        Object.assign(c.r.estado, previo); // una operación a medias no deja rastro
        salida[i] = { error: e };
      }
    }
    pendientes = [];
    if (!listas.length) break;
    const res = await rpc('api_guardar', { p_usuario: quien.usuario, p_ops: listas.map(l => l.escrituras) });
    res.forEach((x, k) => {
      const { i } = listas[k];
      if (x.error === 'superpuesta') salida[i] = { error: new ErrorApi(409, 'superpuesta', `Se superpone con la entrada ${x.id}`, { id: x.id }) };
      else if (x.error) { pendientes.push(i); salida[i] = { error: new ErrorApi(409, 'conflicto', 'Alguien la está cambiando a la vez. Probá de nuevo.') }; }
    });
  }
  return salida;
}
