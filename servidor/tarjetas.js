// Tarjetas: listar, ver y cambiar. Las reglas (quién tilda qué, qué falta para Hecho…) son las de la interfaz.
import { docs, ErrorApi, leer } from './supabase.js';
import { buscar } from './contexto.js';
import { cargarTarjetas, exigir, numeroDe, tarjeta } from './escritura.js';
import { exigirFecha, soloCampos } from './horas.js';

/* ===== Datos ===== */
// De todas las tarjetas se trae solo esto; completas, solo las que hacen falta
const LIVIANOS = ['numero', 'titulo', 'columna', 'orden', 'archivada', 'asignados', 'vence', 'etiquetas', 'dependeDe', 'estimacion', 'tipo', 'prioridad', 'moscow', 'rf'];
export async function cargarIndice(c) {
  const filas = await docs('tareas', '', 'id,' + LIVIANOS.map(k => `${k}:data->${k}`).join(','));
  for (const { id, ...t } of filas) c.r.estado.tareas.set(id, t);
}
// «Seguimiento» de la DoD se cumple si la tarjeta tiene horas
export async function cargarHorasDe(c, ids) {
  if (!ids.length) return;
  const filas = await docs('horas', ids.length > 50 ? '&data->>tarea=not.is.null' : `&data->>tarea=in.(${ids.map(encodeURIComponent).join(',')})`, 'id,tarea:data->tarea,miembro:data->miembro,minutos:data->minutos');
  for (const { id, ...h } of filas) c.r.estado.horas.set(id, h);
}

// «FIN-3», «3..9», «FIN-3..FIN-9», «1,4,7..9» → lista de [desde, hasta]
export function tramos(c, texto) {
  const l = (Array.isArray(texto) ? texto : String(texto ?? '').split(',')).map(x => {
    const [a, b] = String(x).split('..');
    const desde = numeroDe(c, a), hasta = b === undefined ? desde : numeroDe(c, b);
    if (hasta < desde) throw new ErrorApi(422, 'rango_invalido', `«${x}» está al revés.`);
    return [desde, hasta];
  });
  if (!l.length) throw new ErrorApi(422, 'tarjeta_invalida', 'Falta la tarjeta.');
  return l;
}
const limpiar = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false && !(Array.isArray(v) && !v.length)
  && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)));

/* ===== Consultas ===== */
const POR_DEFECTO = ['titulo', 'estado', 'responsables', 'vence'];
const DE_LISTA = [...POR_DEFECTO, 'prioridad', 'tipo', 'puntos', 'etiquetas', 'sprint', 'moscow', 'rf', 'archivada'];
const DE_DETALLE = [...DE_LISTA, 'desc', 'demo', 'spike', 'bug', 'depende', 'dor', 'dod', 'criterios', 'subtareas', 'faltaOk', 'prs', 'horas'];
function campos(q, validos, defecto) {
  const l = (q.get('fields') || '').split(',').map(x => x.trim()).filter(x => x && x !== 'tarjeta');
  const malo = l.find(x => !validos.includes(x));
  if (malo) throw new ErrorApi(422, 'campo_desconocido', `${malo}. Valen: ${validos.join(', ')}`);
  return l.length ? l : defecto;
}
function resumen(c, t, ctx) {
  const sp = c.r.sprintDe(t, ctx);
  return {
    titulo: t.titulo, estado: ctx.colPorId.get(t.columna)?.nombre, responsables: (t.asignados || []).map(id => ctx.integrantes.get(id)?.nombre).filter(Boolean), vence: t.vence,
    prioridad: t.prioridad, tipo: t.tipo, puntos: t.estimacion, sprint: sp && sp.corto, moscow: t.moscow, rf: t.rf, archivada: !!t.archivada,
    etiquetas: (t.etiquetas || []).filter(x => !c.r.ES_ID_SPRINT.test(x)).map(id => ctx.etiquetasPorId.get(id)?.nombre).filter(Boolean),
  };
}
const elegir = (o, l) => limpiar(Object.fromEntries(l.map(k => [k, o[k]])));

export async function verTarjetas(c, { q }) {
  await cargarIndice(c);
  const ctx = c.ctx(), quiero = campos(q, DE_LISTA, POR_DEFECTO), varios = (k, f) => (q.get(k) ? new Set(q.get(k).split(',').map(f)) : null);
  const resp = varios('responsable', x => (x === 'sin' ? null : x === 'yo' ? c.yo : buscar(c, ctx.miembros, x, 'responsable').id));
  const est = varios('estado', x => buscar(c, ctx.columnas, x, 'estado').id);
  const spr = varios('sprint', x => buscar(c, ctx.sprints, x, 'sprint').id), etq = varios('etiqueta', x => buscar(c, ctx.etiquetas, x, 'etiqueta').id);
  const num = q.get('num') && tramos(c, q.get('num'));
  const limite = Number(q.get('limit') || 30), desde = Number(q.get('cursor') || 0);
  if (!Number.isInteger(limite) || limite < 1 || limite > 100 || !Number.isInteger(desde)) throw new ErrorApi(422, 'pagina_invalida', 'limit va de 1 a 100 y cursor es el que devolvió la página anterior.');
  const archivadas = q.get('archivadas') === '1';
  const l = ctx.tareas.filter(t => !!t.archivada === archivadas && t.numero > desde
    && (!resp || (resp.has(null) && !(t.asignados || []).length) || (t.asignados || []).some(x => resp.has(x)))
    && (!est || est.has(t.columna)) && (!spr || (t.etiquetas || []).some(x => spr.has(x))) && (!etq || (t.etiquetas || []).some(x => etq.has(x)))
    && (!num || num.some(([a, b]) => t.numero >= a && t.numero <= b))).sort((a, b) => a.numero - b.numero);
  const pagina = l.slice(0, limite);
  return { items: pagina.map(t => ({ tarjeta: `${ctx.prefijo}-${t.numero}`, ...elegir(resumen(c, t, ctx), quiero) })), ...(l.length > limite ? { cursor: pagina[limite - 1].numero } : {}) };
}

export async function verTarjeta(c, { q, partes }) {
  const n = numeroDe(c, partes[0]), quiero = campos(q, DE_DETALLE, DE_DETALLE);
  await cargarIndice(c);
  await cargarTarjetas(c, [n]);
  const t = tarjeta(c, n), { r } = c;
  const [, prs] = await Promise.all([cargarHorasDe(c, [t.id]), quiero.includes('prs') ? leer('github_prs', `tareas=cs.{${n}}&select=numero,titulo,estado,revision`, 'numero') : []]);
  const ctx = c.ctx(), nombre = id => ctx.integrantes.get(id)?.nombre, dor = r.evaluarDoR(t), dod = r.evaluarDoD(t);
  const horas = {};
  for (const h of r.estado.horas.values()) if (h.tarea === t.id) { const k = nombre(h.miembro) || 'Ex integrante'; horas[k] = Math.round(((horas[k] || 0) + h.minutos / 60) * 100) / 100; }
  const asig = (t.asignados || []).filter(nombre);
  return elegir({
    ...resumen(c, t, ctx), desc: t.descripcion, demo: t.demo, spike: t.spike && limpiar(t.spike), bug: t.bug && limpiar(t.bug),
    depende: (t.dependeDe || []).map(id => ctx.porId.get(id)).filter(Boolean).map(d => `${ctx.prefijo}-${d.numero}`),
    dor: limpiar({ ok: dor.items.filter(x => x.ok).map(x => x.c.id), falta: dor.faltan.map(x => x.c.id), lista: !!t.dorOk }),
    dod: limpiar({ ok: dod.items.filter(x => x.ok && !x.na).map(x => x.c.id), na: Object.fromEntries(dod.items.filter(x => x.na).map(x => [x.c.id, x.check.na])), falta: dod.faltan.map(x => x.c.id) }),
    // El número para PATCH …/criterios/{n} es la posición, desde 1
    criterios: (t.criterios || []).map(x => ({ texto: x.texto, ok: !!x.hecho })), subtareas: (t.subtareas || []).map(x => limpiar({ texto: x.texto, ok: !!x.hecho, puntos: x.pts })),
    faltaOk: asig.length > 1 ? asig.filter(id => !(t.aprobaciones || []).includes(id)).map(nombre) : [],
    prs: prs.map(p => limpiar(p)), horas,
  }, quiero);
}

/* ===== Cambios ===== */
const exigirOk = x => { if (typeof x.ok !== 'boolean') throw new ErrorApi(422, 'falta_ok', 'Mandá {"ok":true} o {"ok":false}'); return x.ok; };
// «valor», «valor,demo» o «todos» → criterios de la lista
function items(c, lista, texto, todos) {
  if (texto === 'todos' && todos) return todos;
  return String(texto ?? '').split(',').map(x => buscar(c, lista, x, 'item'));
}
const una = x => [x.tarjeta];
const conFalta = l => (l.length ? { falta: l.join('; ') } : {});

export const OPS_TARJETAS = {
  dor: {
    alcance: 'tarjetas', tarjetas: una, indice: true,
    async correr(c, x) {
      soloCampos(x, ['tarjeta', 'item', 'ok']);
      const ok = exigirOk(x), t = tarjeta(c, x.tarjeta), todos = c.r.criteriosDoR(t), elegidos = items(c, todos, x.item, todos.filter(k => k.manual));
      if (!elegidos.length) throw new ErrorApi(422, 'item_automatico', 'En esta tarjeta la DoR se cumple sola al cargar sus datos.');
      for (const k of elegidos) {
        if (!k.manual) throw new ErrorApi(422, 'item_automatico', `«${k.id}» no se tilda: ${k.falta}.`);
        // Ya estaba así: no se cambia quién lo tildó
        if (!!t.dor?.checks?.[k.id] !== ok) await exigir(c, () => c.r.accionesScrum.tildar(t.id, k.id, ok));
      }
      return conFalta(ok ? elegidos.filter(k => k.auto && !k.auto(t)).map(k => k.falta) : []);
    },
  },
  dod: {
    alcance: 'tarjetas', tarjetas: una, indice: true, horasDe: true,
    async correr(c, x) {
      soloCampos(x, ['tarjeta', 'item', 'ok', 'na']);
      const t = tarjeta(c, x.tarjeta);
      if (x.na !== undefined && (typeof x.na !== 'string' || !x.na.trim() || x.na.length > 140)) throw new ErrorApi(422, 'falta_motivo', 'na lleva el motivo, de hasta 140 caracteres.');
      const marca = x.na !== undefined ? x.na.trim() : exigirOk(x), estado = c.r.evaluarDoD(t), elegidos = items(c, c.r.DOD_ITEM, x.item);
      for (const k of elegidos) {
        if (!c.r.puedeTildarDoD(t, k, c.yo)) throw new ErrorApi(403, k.ajeno ? 'revision_ajena' : 'no_responsable', `«${k.id}»: ${k.ajeno ? 'la marca alguien que no sea responsable.' : 'la marcan los responsables.'}`);
        const { check } = estado.items.find(y => y.c.id === k.id);
        const igual = typeof marca === 'string' ? check?.na === marca : marca ? check && !check.na : !check;
        if (!igual) await exigir(c, () => c.r.accionesDoD.tildar(t.id, k.id, marca));
      }
      return conFalta(marca === true ? elegidos.filter(k => k.auto && !k.auto(t)).map(k => k.falta) : []);
    },
  },
  criterio: {
    alcance: 'tarjetas', tarjetas: una, indice: true,
    async correr(c, x) {
      if (x.na !== undefined) throw new ErrorApi(422, 'no_disponible', '«No aplica» todavía no existe para los criterios de aceptación.');
      soloCampos(x, ['tarjeta', 'item', 'ok']);
      const ok = exigirOk(x), t = tarjeta(c, x.tarjeta), l = t.criterios || [];
      const cuales = x.item === 'todos' ? l : String(x.item ?? '').split(',').map(i => {
        const k = l.find(y => y.id === i.trim()) || l[Number(i) - 1];
        if (!k) throw new ErrorApi(404, 'criterio_inexistente', `No existe el criterio ${i}: la tarjeta tiene ${l.length}.`);
        return k;
      });
      const cambian = cuales.filter(k => !!k.hecho !== ok);
      if (cambian.length) await exigir(c, () => c.r.acciones.actualizarTarea(t.id, { criterios: l.map(k => (cambian.includes(k) ? { ...k, hecho: ok } : k)) }, ok ? `completó ${cambian.map(k => `«${k.texto}»`).join(', ')}` : null));
    },
  },
  estado: {
    alcance: 'tarjetas', tarjetas: una, indice: true, horasDe: true,
    async correr(c, x) {
      soloCampos(x, ['tarjeta', 'estado']);
      const t = tarjeta(c, x.tarjeta), col = buscar(c, c.ctx().columnas, x.estado, 'estado');
      if (col.id !== t.columna) await exigir(c, () => c.r.acciones.moverAlFinal(t.id, col.id));
    },
  },
  tarjeta: { alcance: 'tarjetas', tarjetas: una, indice: true, correr: cambiarCampos },
};

const EDITABLES = ['titulo', 'desc', 'responsables', 'vence', 'etiquetas', 'sprint', 'rf', 'moscow', 'depende', 'demo', 'spike', 'bug', 'ok'];
const TIPO_DE = { spike: 'inv', bug: 'bug' };
async function cambiarCampos(c, { tarjeta: codigo, ...x }) {
  soloCampos(x, EDITABLES);
  if (!Object.keys(x).length) throw new ErrorApi(422, 'sin_cambios', `Mandá al menos un campo: ${EDITABLES.join(', ')}`);
  const { r } = c, ctx = c.ctx(), t = tarjeta(c, codigo), cambios = {}, que = [];
  const texto = (k, max) => { if (typeof x[k] !== 'string' || x[k].length > max) throw new ErrorApi(422, 'texto_invalido', `${k} va como texto de hasta ${max} caracteres.`); return x[k].trim(); };
  const lista = k => { if (!Array.isArray(x[k])) throw new ErrorApi(422, 'lista_invalida', `${k} va como lista.`); return x[k]; };
  if ('titulo' in x) { cambios.titulo = texto('titulo', 300); if (!cambios.titulo) throw new ErrorApi(422, 'texto_invalido', 'El título no puede quedar vacío.'); }
  if ('desc' in x) cambios.descripcion = texto('desc', 20000);
  if ('demo' in x) { cambios.demo = texto('demo', 2000); que.push('definió cómo se muestra en la revisión'); }
  if ('rf' in x) { cambios.rf = texto('rf', 20); que.push(cambios.rf ? `la vinculó al requerimiento ${cambios.rf}` : 'sacó el requerimiento vinculado'); }
  if ('vence' in x) { cambios.vence = x.vence ? exigirFecha(x.vence, 'vence') : null; que.push(x.vence ? `puso el vencimiento el ${r.fechaLarga(x.vence)}` : 'sacó el vencimiento'); }
  if ('moscow' in x) { const m = x.moscow ? buscar(c, r.MOSCOW, x.moscow, 'moscow') : null; cambios.moscow = m && m.id; que.push(m ? `cambió el MoSCoW a ${m.nombre}` : 'sacó el MoSCoW'); }
  if ('responsables' in x) {
    const antes = t.asignados || [], despues = [...new Set(lista('responsables').map(n => (n === 'yo' ? c.yo : buscar(c, ctx.miembros, n, 'responsable').id)))];
    cambios.asignados = despues;
    for (const id of despues.filter(i => !antes.includes(i))) que.push(id === c.yo ? 'la tomó' : `se la asignó a ${ctx.integrantes.get(id).nombre}`);
    for (const id of antes.filter(i => !despues.includes(i))) que.push(id === c.yo ? 'la soltó' : `sacó a ${ctx.integrantes.get(id)?.nombre || 'un ex integrante'}`);
  }
  // La etiqueta del sprint no se toca acá: va en `sprint`, que tiene sus propias reglas
  if ('etiquetas' in x) cambios.etiquetas = [...new Set(lista('etiquetas').map(n => buscar(c, ctx.etiquetas.filter(e => !e.sprint), n, 'etiqueta').id)), ...(t.etiquetas || []).filter(e => r.ES_ID_SPRINT.test(e))];
  if ('depende' in x) {
    cambios.dependeDe = [...new Set(lista('depende').map(k => {
      const n = numeroDe(c, k), d = ctx.tareas.find(y => y.numero === n);
      if (!d) throw new ErrorApi(404, 'tarjeta_inexistente', `No existe la tarjeta ${n}.`);
      if (d.id === t.id || (d.dependeDe || []).includes(t.id)) throw new ErrorApi(422, 'dependencia_circular', `${k} no puede ser: es la misma tarjeta o ya depende de esta.`);
      if (d.archivada && !(t.dependeDe || []).includes(d.id)) throw new ErrorApi(422, 'tarjeta_archivada', `${k} está archivada.`);
      if (!(t.dependeDe || []).includes(d.id)) que.push(`marcó que depende de ${ctx.prefijo}-${n}`);
      return d.id;
    }))];
  }
  for (const [k, tipo] of Object.entries(TIPO_DE)) if (k in x) {
    if (t.tipo !== tipo) throw new ErrorApi(422, 'tipo_invalido', `${k} es solo para tarjetas de tipo ${tipo}.`);
    const v = x[k] && typeof x[k] === 'object' ? { ...x[k] } : {};
    soloCampos(v, k === 'spike' ? ['pregunta', 'tiempo', 'salida'] : ['pasos', 'severidad', 'esperado']);
    if (v.salida) v.salida = buscar(c, r.SALIDAS_SPIKE, v.salida, 'salida').id;
    if (v.severidad) v.severidad = buscar(c, r.SEVERIDADES, v.severidad, 'severidad').id;
    if (Object.values(v).some(y => y !== null && typeof y !== 'string')) throw new ErrorApi(422, 'texto_invalido', `Los campos de ${k} van como texto.`);
    cambios[k] = { ...(t[k] || {}), ...v };
  }
  if (Object.keys(cambios).length) await exigir(c, () => r.acciones.actualizarTarea(t.id, cambios, que.join('; ') || null));
  if ('sprint' in x) await exigir(c, () => r.accionesScrum.asignar(t.id, x.sprint ? buscar(c, ctx.sprints, x.sprint, 'sprint').id : null));
  if ('ok' in x) {
    const asig = (cambios.asignados || t.asignados || []).filter(id => ctx.integrantes.has(id));
    exigirOk(x);
    if (!asig.includes(c.yo)) throw new ErrorApi(403, 'no_responsable', 'El OK lo da cada responsable.');
    if (!r.esRevision(t.columna) || asig.length < 2) throw new ErrorApi(422, 'ok_no_corresponde', 'El OK se da en revisión y solo si hay 2 o más responsables.');
    if ((t.aprobaciones || []).includes(c.yo) !== x.ok) await exigir(c, () => r.acciones.darOk(t.id, x.ok));
  }
}
