// Horas: consultar, cargar y corregir. Siempre las propias.
import { docs, ErrorApi } from './supabase.js';
import { buscar } from './contexto.js';
import { exigir, porTandas, tarjeta } from './escritura.js';

const esFecha = f => /^\d{4}-\d{2}-\d{2}$/.test(f) && !isNaN(Date.parse(f)) && new Date(f).toISOString().slice(0, 10) === f;
export function exigirFecha(f, campo = 'fecha') {
  if (!esFecha(String(f ?? ''))) throw new ErrorApi(422, 'fecha_invalida', `${campo} va como AAAA-MM-DD`);
  return f;
}
const exigirHora = (h, campo) => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(h ?? ''))) throw new ErrorApi(422, 'hora_invalida', `${campo} va como HH:MM`); return h; };
export function soloCampos(x, permitidos) {
  const otros = Object.keys(x).filter(k => !permitidos.includes(k));
  if (otros.length) throw new ErrorApi(422, 'campo_desconocido', `${otros.join(', ')}. Valen: ${permitidos.join(', ')}`);
}

const CAMPOS = ['fecha', 'desde', 'hasta', 'desc', 'etapa', 'trabajo', 'tarea'];
// Mismo camino que el formulario de la interfaz: tiempos, etapa según la tarjeta y etapa Reunión para las reuniones
function armar(c, x, previo) {
  soloCampos(x, CAMPOS);
  const { r } = c, ctx = c.ctx();
  const fecha = exigirFecha(x.fecha ?? previo?.fecha), desde = exigirHora(x.desde ?? (previo && r.horaDe(previo.inicio)), 'desde'), hasta = exigirHora(x.hasta ?? (previo && r.horaDe(previo.fin)), 'hasta');
  if (fecha > r.hoyISO()) throw new ErrorApi(422, 'fecha_futura', 'No se cargan horas de días que todavía no llegaron.');
  if (x.desc !== undefined && typeof x.desc !== 'string') throw new ErrorApi(422, 'desc_invalida', 'desc va como texto');
  const cambiaFranja = !previo || x.fecha !== undefined || x.desde !== undefined || x.hasta !== undefined;
  const t = cambiaFranja ? r.armarInicioFin(fecha, desde, hasta) : previo;
  if (!t) throw new ErrorApi(422, 'franja_invalida', 'hasta va después de desde (si cruza la medianoche, hasta 12 h).');
  let v = previo ? { etapa: previo.etapa, trabajo: previo.trabajo, tarea: previo.tarea } : { etapa: null, trabajo: null, tarea: null };
  if (x.trabajo !== undefined) {
    const tr = x.trabajo && buscar(c, ctx.trabajos.filter(y => !y.legado), x.trabajo, 'trabajo');
    if (tr && tr.id === 'ceremonia') throw new ErrorApi(422, 'ceremonia', 'Elegí qué ceremonia fue. Ver trabajos en GET /opciones');
    v.trabajo = tr ? tr.id : null;
    if (tr && tr.grupo === 'Reuniones' && !v.etapa) v.etapa = 'reunion';
  }
  if (x.tarea !== undefined) {
    const ta = x.tarea ? tarjeta(c, x.tarea) : null;
    if (ta && ta.archivada) throw new ErrorApi(422, 'tarjeta_archivada', 'La tarjeta está archivada.');
    v = { ...v, ...r.elegirTarea(ta ? ta.id : null, v) };
  }
  if (x.etapa !== undefined) v.etapa = x.etapa ? buscar(c, ctx.etapas, x.etapa, 'etapa').id : null;
  return { ...v, inicio: t.inicio, fin: t.fin, descripcion: x.desc ?? previo?.descripcion ?? '' };
}

export const OPS_HORAS = {
  horas: {
    alcance: 'horas', tarjetas: x => (x.tarea ? [x.tarea] : []),
    async correr(c, x) {
      const datos = armar(c, x, null);
      await exigir(c, () => c.r.accionesHoras.crear({ ...datos, miembro: c.yo }, { silencioso: true }));
      return { id: c.escrituras[0].id };
    },
  },
  horas_editar: {
    alcance: 'horas', tarjetas: x => (x.tarea ? [x.tarea] : []), horas: x => [String(x.id)],
    async correr(c, { id, ...x }) {
      const previo = c.r.estado.horas.get(String(id));
      if (!previo) throw new ErrorApi(404, 'entrada_inexistente', `No existe la entrada ${id}`);
      // Igual que en la interfaz: las propias, o las que uno le cargó a otro en una reunión
      if (previo.miembro !== c.yo && previo.creadoPor !== c.yo) throw new ErrorApi(403, 'ajena', 'La entrada es de otro integrante.');
      if (!Object.keys(x).length) throw new ErrorApi(422, 'sin_cambios', `Mandá al menos un campo: ${CAMPOS.join(', ')}`);
      const datos = armar(c, x, previo);
      await exigir(c, () => c.r.accionesHoras.editar(String(id), { ...datos, miembro: previo.miembro }));
    },
  },
};

export async function verHoras(c, { q }) {
  const { r } = c, ctx = c.ctx();
  const desde = exigirFecha(q.get('fecha') || r.hoyISO()), hasta = exigirFecha(q.get('hasta') || desde, 'hasta');
  if (hasta < desde || Date.parse(hasta) - Date.parse(desde) > 62 * 864e5) throw new ErrorApi(422, 'rango_invalido', 'hasta va después de fecha, con 62 días como máximo.');
  const u = q.get('usuario'), todos = u === 'todos';
  const quien = todos ? null : !u || u === 'yo' ? c.yo : buscar(c, ctx.miembros, u, 'usuario').id;
  const ini = new Date(`${desde}T00:00`), fin = new Date(`${hasta}T24:00`);
  // Desde el día anterior: una sesión que cruzó la medianoche también ocupa este día
  const vispera = r.isoDe(new Date(ini.getTime() - 432e5));
  const filas = (await docs('horas', `&data->>fecha=gte.${vispera}&data->>fecha=lte.${hasta}${quien ? `&data->>miembro=eq.${encodeURIComponent(quien)}` : ''}`))
    .filter(f => new Date(f.data.inicio) < fin && new Date(f.data.fin) > ini).sort((a, b) => (a.data.inicio < b.data.inicio ? -1 : 1));
  const ids = [...new Set(filas.map(f => f.data.tarea).filter(Boolean))];
  const nums = new Map((await porTandas(ids, l => docs('tareas', `&id=in.(${l.map(encodeURIComponent).join(',')})`, 'id,numero:data->numero'))).map(t => [t.id, t.numero]));
  return {
    items: filas.map(({ id, data: h }) => ({
      id, ...(todos ? { usuario: r.estado.integrantes.get(h.miembro)?.nombre } : {}), ...(desde !== hasta || h.fecha !== desde ? { fecha: h.fecha } : {}),
      desde: r.horaDe(h.inicio), hasta: r.horaDe(h.fin), ...(nums.has(h.tarea) ? { tarea: `${ctx.prefijo}-${nums.get(h.tarea)}` } : {}), ...(h.descripcion ? { desc: h.descripcion } : {}),
    })),
  };
}
