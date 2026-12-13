'use strict';
const { h, render, Fragment } = preact;
const { useState, useEffect, useRef, useCallback, useLayoutEffect, useErrorBoundary } = preactHooks;
const html = htm.bind(h);

/* ===== Utilidades ===== */
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const pad = n => String(n).padStart(2, '0');
const isoDe = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hoyISO = () => isoDe(new Date());
const aFecha = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const diasEntre = (a, b) => Math.round((aFecha(b) - aFecha(a)) / 864e5);
const fechaLarga = iso => { const d = aFecha(iso); return `${d.getDate()} de ${MESES[d.getMonth()]}`; };
const fechaCorta = iso => { const d = aFecha(iso); return `${d.getDate()} ${MESES_CORTOS[d.getMonth()]}`; };
const fechaNum = iso => { const d = aFecha(iso); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
const mayus = s => s.charAt(0).toUpperCase() + s.slice(1);
const ahoraISO = () => new Date().toISOString();
const dormir = ms => new Promise(r => setTimeout(r, ms));
const numUY = n => Number(n).toLocaleString('es-UY');

function cuandoVence(iso, hoy = hoyISO()) {
  const n = diasEntre(hoy, iso);
  if (n === 0) return 'vence hoy';
  if (n === 1) return 'vence mañana';
  if (n > 1) return `faltan ${n} días`;
  if (n === -1) return 'venció ayer';
  return `venció hace ${-n} días`;
}
function momento(iso) {
  if (!iso) return '';
  const d = new Date(iso), ahora = new Date(), seg = (ahora - d) / 1000;
  if (seg < 60) return 'recién';
  if (seg < 3600) return `hace ${Math.floor(seg / 60)} min`;
  const hora = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const dif = diasEntre(isoDe(d), isoDe(ahora));
  if (dif === 0) return `hoy ${hora}`;
  if (dif === 1) return `ayer ${hora}`;
  return `${d.getDate()} ${MESES_CORTOS[d.getMonth()]} ${hora}`;
}
function tituloDia(iso) {
  const n = diasEntre(iso, hoyISO());
  if (n === 0) return 'Hoy';
  if (n === 1) return 'Ayer';
  const d = aFecha(iso);
  return mayus(`${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`);
}
function uid() {
  try { if (crypto.randomUUID) return crypto.randomUUID().replace(/-/g, '').slice(0, 20); } catch (_) {}
  return (Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 20);
}
const iniciales = nombre => ((nombre || '').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('') || '?').toUpperCase();
const normalizar = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function leer(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
function guardar(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }
function leerSesion(k) { try { return sessionStorage.getItem(k); } catch (_) { return null; } }
function guardarSesion(k, v) { try { sessionStorage.setItem(k, v); } catch (_) {} }
const copiaProfunda = o => JSON.parse(JSON.stringify(o));
const urlSegura = u => { const x = (u || '').trim(); if (!x) return ''; const c = /^https?:\/\//i.test(x) ? x : 'https://' + x; try { const p = new URL(c); return /^https?:$/.test(p.protocol) ? p.href : ''; } catch (_) { return ''; } };

/* ===== Constantes del tablero ===== */
const TIPOS = [
  { id: 'rf', nombre: 'Requerimiento funcional', corto: 'RF' },
  { id: 'rnf', nombre: 'Requerimiento no funcional', corto: 'RNF' },
  { id: 'tarea', nombre: 'Tarea', corto: 'Tarea' },
  { id: 'bug', nombre: 'Bug', corto: 'Bug' },
  { id: 'inv', nombre: 'Investigación', corto: 'Invest.' },
  { id: 'doc', nombre: 'Documentación', corto: 'Doc' },
];
const TIPO = Object.fromEntries(TIPOS.map(t => [t.id, t]));
const PRIORIDADES = [
  { id: 'urgente', nombre: 'Urgente', peso: 4 },
  { id: 'alta', nombre: 'Alta', peso: 3 },
  { id: 'media', nombre: 'Media', peso: 2 },
  { id: 'baja', nombre: 'Baja', peso: 1 },
];
const PRIORIDAD = Object.fromEntries(PRIORIDADES.map(p => [p.id, p]));
const COLORES = [
  { id: 'azul', nombre: 'Azul' }, { id: 'verde', nombre: 'Verde' }, { id: 'violeta', nombre: 'Violeta' },
  { id: 'magenta', nombre: 'Magenta' }, { id: 'mostaza', nombre: 'Mostaza' }, { id: 'petroleo', nombre: 'Petróleo' },
  { id: 'naranja', nombre: 'Naranja' }, { id: 'pizarra', nombre: 'Pizarra' },
];
const TIPOS_HITO = [
  { id: 'entrega', nombre: 'Entrega ORT' }, { id: 'sprint', nombre: 'Sprint' },
  { id: 'reunion', nombre: 'Reunión' }, { id: 'otro', nombre: 'Otro' },
];
// Roles del proyecto, definidos por el equipo. `clave` sirve para reconocerlos aunque se escriban distinto.
const ROLES_PROYECTO = [
  { nombre: 'Gerente de proyecto', clave: 'gerente' },
  { nombre: 'Arquitecto', clave: 'arquitect' },
  { nombre: 'Ingeniería de requerimientos', clave: 'requerimientos' },
  { nombre: 'SQA', clave: 'sqa' },
  { nombre: 'SCM', clave: 'scm' },
];
const ROLES = ROLES_PROYECTO.map(r => r.nombre);
const ESTIMACIONES = [1, 2, 3, 5, 8, 13];
const VISTAS = [
  { id: 'tablero', nombre: 'Tablero' }, { id: 'lista', nombre: 'Lista' }, { id: 'calendario', nombre: 'Calendario' },
  { id: 'hitos', nombre: 'Hitos' }, { id: 'roadmap', nombre: 'Roadmap' }, { id: 'resumen', nombre: 'Resumen' }, { id: 'equipo', nombre: 'Equipo' },
  { id: 'horas', nombre: 'Horas' }, { id: 'disponibilidad', nombre: 'Disponibilidad' }, { id: 'lider', nombre: 'Panel de Líder' }, { id: 'scrum', nombre: 'Scrum' }, { id: 'analisis', nombre: 'Análisis Scrum' }, { id: 'poker', nombre: 'Planning poker', web: 'VistaPoker' }, { id: 'actividad', nombre: 'Actividad' },
];
// Las vistas con `web` existen solo si esa versión las trae (por ejemplo, el planning poker necesita la base de datos)
const vistasActivas = () => VISTAS.filter(v => !v.web || extensiones[v.web]);
// Prioridad de las cards en Scrum (MoSCoW)
const MOSCOW = [
  { id: 'must', nombre: 'Must', desc: 'Imprescindible' }, { id: 'should', nombre: 'Should', desc: 'Importante' },
  { id: 'could', nombre: 'Could', desc: 'Deseable' }, { id: 'wont', nombre: "Won't", desc: 'Fuera de este alcance' },
];
const MOSCOW_POR_ID = Object.fromEntries(MOSCOW.map((m, i) => [m.id, { ...m, orden: i }]));
// Calendario Scrum: del 13/12 al 14/02. Los sprints arrancan el lunes 14/12 y van uno a continuación del otro.
const SCRUM = { desde: '2026-12-13', hasta: '2027-02-14', inicio: '2026-12-14' };
const SPRINT_COLORES = ['azul', 'verde', 'violeta', 'mostaza', 'petroleo', 'magenta', 'naranja', 'pizarra'];
const ES_ID_SPRINT = /^sprint-\d+$/;
const sumarDias = (iso, n) => { const d = aFecha(iso); d.setDate(d.getDate() + n); return isoDe(d); };
function armarSprints(mapa) {
  const lista = [...mapa].map(([id, s]) => ({ ...s, id })).filter(s => s.numero > 0).sort((a, b) => a.numero - b.numero);
  let cursor = SCRUM.inicio;
  return lista.map(s => {
    const semanas = Math.min(4, Math.max(1, Number(s.semanas) || 2));
    const inicio = cursor, fin = sumarDias(inicio, semanas * 7 - 1);
    cursor = sumarDias(fin, 1);
    // `corto` es «Sprint N»; `nombre` le suma el título, si tiene
    const corto = `Sprint ${s.numero}`, titulo = (s.titulo || '').trim();
    return { ...s, semanas, inicio, fin, titulo, corto, nombre: titulo ? `${corto}: ${titulo}` : corto, color: SPRINT_COLORES[(s.numero - 1) % SPRINT_COLORES.length], fuera: fin > SCRUM.hasta };
  });
}
const CARRILES = [
  { id: 'ninguno', nombre: 'Sin carriles' }, { id: 'integrante', nombre: 'Por integrante' }, { id: 'prioridad', nombre: 'Por prioridad' },
];
// Valores por defecto: se muestran si tablero/config todavía no existe, pero no se escriben solos.
const CONFIG_BASE = {
  prefijo: 'FIN',
  columnas: [
    { id: 'ideas', nombre: 'Ideas', limiteWip: 0 },
    { id: 'por-hacer', nombre: 'Por hacer', limiteWip: 0 },
    { id: 'listo', nombre: 'Listo', limiteWip: 0, fijo: true },
    { id: 'en-curso', nombre: 'En curso', limiteWip: 4 },
    { id: 'revision', nombre: 'En revisión', limiteWip: 3 },
    { id: 'hecho', nombre: 'Hecho', limiteWip: 0, final: true },
  ],
  etiquetas: [
    { id: 'producto', nombre: 'Producto', color: 'azul' },
    { id: 'datos', nombre: 'Datos y Odoo', color: 'petroleo' },
    { id: 'ia', nombre: 'IA y proyección', color: 'violeta' },
    { id: 'diseno', nombre: 'Diseño y marca', color: 'magenta' },
    { id: 'investigacion', nombre: 'Investigación', color: 'verde' },
    { id: 'seguridad', nombre: 'Seguridad', color: 'naranja' },
    { id: 'ort', nombre: 'Académico ORT', color: 'mostaza' },
    { id: 'scrum', nombre: 'Scrum', color: 'pizarra', fijo: true },
  ],
  // Para la sección Horas: en qué etapa del proyecto y qué tipo de trabajo
  etapas: [
    { id: 'investigacion', nombre: 'Investigación', color: 'azul' },
    { id: 'requerimientos', nombre: 'Requerimientos', color: 'verde' },
    { id: 'diseno', nombre: 'Diseño', color: 'violeta' },
    { id: 'desarrollo', nombre: 'Desarrollo', color: 'magenta' },
    { id: 'pruebas', nombre: 'Pruebas', color: 'mostaza' },
    { id: 'documentacion', nombre: 'Documentación', color: 'petroleo' },
    { id: 'presentacion', nombre: 'Presentación', color: 'naranja' },
    { id: 'reunion', nombre: 'Reunión', color: 'pizarra', fijo: true },
  ],
  trabajos: [
    { id: 'programacion', nombre: 'Programación', color: 'verde' },
    { id: 'diseno-ui', nombre: 'Diseño de interfaz', color: 'violeta' },
    { id: 'investigacion', nombre: 'Investigación', color: 'pizarra' },
    { id: 'redaccion', nombre: 'Redacción', color: 'mostaza' },
    { id: 'testing', nombre: 'Testing', color: 'petroleo' },
    { id: 'gestion', nombre: 'Gestión', color: 'azul' },
    ...[
      { id: 'reunion-interna', nombre: 'Reunión interna', color: 'azul' },
      { id: 'reunion-cliente', nombre: 'Reunión con cliente', color: 'naranja' },
      { id: 'reunion-tutor', nombre: 'Reunión con tutor', color: 'magenta' },
      { id: 'reunion-experto', nombre: 'Reunión con experto del dominio', color: 'violeta' },
      // «ceremonia» es la que queda sin especificar; las demás son los eventos del Marco Scrum de Finora
      { id: 'ceremonia', nombre: 'Ceremonia Scrum', color: 'petroleo' },
      { id: 'ceremonia-planning', nombre: 'Planning (planificación)', color: 'petroleo' },
      { id: 'ceremonia-refinamiento', nombre: 'Refinamiento', color: 'petroleo' },
      { id: 'ceremonia-daily', nombre: 'Daily (seguimiento)', color: 'petroleo' },
      { id: 'ceremonia-review', nombre: 'Review (revisión)', color: 'petroleo' },
      { id: 'ceremonia-retro', nombre: 'Retrospectiva', color: 'petroleo' },
      { id: 'ceremonia-retro-final', nombre: 'Retrospectiva final del MVP', color: 'petroleo' },
    ].map(x => ({ ...x, grupo: 'Reuniones', fijo: true })),
  ],
};
const esCeremonia = id => id === 'ceremonia' || String(id || '').startsWith('ceremonia-');
// Los trabajos de reuniones y ceremonias están siempre, aunque la config guardada sea anterior.
// "Reunión" a secas (la versión vieja) queda solo para los registros que ya la usan.
const GRUPO_REUNIONES = CONFIG_BASE.trabajos.filter(x => x.grupo === 'Reuniones');
function armarTrabajos(guardados, horasMap) {
  const base = (guardados || CONFIG_BASE.trabajos).filter(x => x.id !== 'reunion' && !GRUPO_REUNIONES.some(g => g.id === x.id));
  const reuniones = GRUPO_REUNIONES.map(g => ({ ...g, ...((guardados || []).find(x => x.id === g.id) || {}), grupo: g.grupo, fijo: true }));
  const lista = [...base, ...reuniones];
  for (const r of horasMap.values()) {
    if (r.trabajo === 'reunion') { lista.push({ id: 'reunion', nombre: 'Reunión (sin especificar)', color: 'pizarra', grupo: 'Reuniones', legado: true }); break; }
  }
  return lista;
}
// La etapa "Reunión" está siempre (se puede renombrar, no borrar), aunque la config guardada sea anterior
const ETAPAS_FIJAS = CONFIG_BASE.etapas.filter(x => x.fijo);
function armarEtapas(guardados) {
  if (!guardados) return CONFIG_BASE.etapas;
  const base = guardados.filter(x => !ETAPAS_FIJAS.some(f => f.id === x.id));
  return [...base, ...ETAPAS_FIJAS.map(f => ({ ...f, ...(guardados.find(x => x.id === f.id) || {}), fijo: true }))];
}
// En Horas la etapa sale de las etiquetas de la tarea. Si la etiqueta se llama igual que una etapa (o es un sprint)
// se usa esa etapa; si no, la etiqueta cuenta como etapa propia. «Scrum» solo marca la tarea, no es una etapa.
const nombreIgual = (a, b) => (a || '').trim().toLocaleLowerCase('es') === (b || '').trim().toLocaleLowerCase('es');
function etapaDeEtiqueta(etiqueta, etapas) {
  const igual = etapas.find(x => (etiqueta.sprint ? x.id === etiqueta.id : nombreIgual(x.nombre, etiqueta.nombre)));
  return igual ? igual.id : 'etq:' + etiqueta.id;
}
// Las etapas posibles de una tarea, en orden de preferencia: primero sus etiquetas, al final el sprint.
// Cada registro de horas lleva una sola, así una hora trabajada se cuenta una sola vez.
function etapasDeTarea(t, etiquetas, etapas) {
  const propias = ((t && t.etiquetas) || []).map(id => etiquetas.find(x => x.id === id)).filter(x => x && x.id !== 'scrum');
  return [...new Set([...propias.filter(x => !x.sprint), ...propias.filter(x => x.sprint)].map(x => etapaDeEtiqueta(x, etapas)))];
}
// La columna «Listo» (la tarea cumple la DoR) está siempre, aunque la config guardada sea anterior: va antes de «En curso»
// La etiqueta «Scrum» también está siempre: solo las tareas que la llevan (o están en un sprint) tienen que cumplir la DoR
function asegurarScrum(cfg) {
  if (!cfg || !Array.isArray(cfg.etiquetas)) return cfg;
  const fija = CONFIG_BASE.etiquetas.find(x => x.id === 'scrum');
  const guardada = cfg.etiquetas.find(x => x.id === 'scrum');
  const resto = cfg.etiquetas.filter(x => x.id !== 'scrum');
  return { ...cfg, etiquetas: [...resto, { ...fija, ...(guardada || {}), fijo: true }] };
}
function asegurarListo(cfg) {
  cfg = asegurarScrum(cfg);
  if (!cfg || !Array.isArray(cfg.columnas) || cfg.columnas.some(c => c.id === 'listo')) return cfg;
  const cols = [...cfg.columnas];
  const fin = cols.findIndex(c => c.final), f = fin >= 0 ? fin : cols.length - 1;
  const en = cols.findIndex(c => c.id === 'en-curso');
  cols.splice(en >= 0 ? en : Math.max(1, f - 2), 0, { id: 'listo', nombre: 'Listo', limiteWip: 0, fijo: true });
  return { ...cfg, columnas: cols };
}
const SESION = uid();
const ID_VALIDO = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;

/* ===== Estado global ===== */
const estado = {
  modo: 'cargando',                 // 'nube' | 'local'
  config: null,
  integrantes: new Map(), tareas: new Map(), comentarios: new Map(), hitos: new Map(),
  horas: new Map(), cronometros: new Map(), disponibilidad: new Map(), ausencias: new Map(), fechas: new Map(),
  roadmap: new Map(), roadmapFases: new Map(), roadmapItems: new Map(), roadmapPeriodos: new Map(), notas: new Map(), sprints: new Map(), scrum: new Map(),
  cargado: { scrum: false, sprints: false, notas: false, config: false, integrantes: false, tareas: false, comentarios: false, hitos: false, horas: false, cronometros: false, disponibilidad: false, ausencias: false, fechas: false, roadmap: false, roadmapFases: false, roadmapItems: false, roadmapPeriodos: false },
  puedeEscribir: null, userId: null, yoId: leer('finora-yo'),
  pares: [], room: null, descargas: null,
  errorConexion: false, avisos: [],
};
let backend = null;
// Lo que cambia según dónde corre el tablero (Artifact de Claude o web en Vercel)
const extensiones = { plataforma: 'claude', equipo: null, cuenta: null };
let publicador = null, ultimaPresencia = null;
function publicarPresencia(p) { ultimaPresencia = p; if (publicador) publicador(p); }
function fijarPublicador(f) { publicador = f; if (ultimaPresencia) f(ultimaPresencia); }
const oyentes = new Set();
let programado = false;
let version = 0;
function notificar() {
  version++;
  if (programado) return;
  programado = true;
  queueMicrotask(() => { programado = false; oyentes.forEach(f => f()); });
}
function useEstado() {
  const [, forzar] = useState(0);
  const vista = useRef(version);
  vista.current = version;
  useLayoutEffect(() => {
    const f = () => forzar(n => n + 1);
    oyentes.add(f);
    // Si hubo cambios entre el primer render y la suscripción, se vuelve a dibujar.
    if (vista.current !== version) f();
    return () => oyentes.delete(f);
  }, []);
  return estado;
}
function avisar(texto, tipo = 'info') {
  const id = uid();
  estado.avisos = [...estado.avisos, { id, texto, tipo }].slice(-3);
  notificar();
  setTimeout(() => { estado.avisos = estado.avisos.filter(a => a.id !== id); notificar(); }, tipo === 'error' ? 6500 : 3200);
}

/* ===== Backends: nube (db compartida) y local (este navegador) ===== */
function conReintento(fn) {
  return async () => {
    try { return await fn(); }
    catch (e) {
      if (e && (e.code === 'unavailable' || e.code === 'resource_exhausted')) { await dormir(400 + Math.random() * 800); return fn(); }
      throw e;
    }
  };
}
function crearCola() {
  const cadenas = new Map();
  return (path, fn) => {
    const previa = cadenas.get(path) || Promise.resolve();
    const p = previa.catch(() => {}).then(conReintento(fn));
    cadenas.set(path, p);
    p.finally(() => { if (cadenas.get(path) === p) cadenas.delete(path); }).catch(() => {});
    return p;
  };
}
function crearBackendNube(db) {
  const encolar = crearCola();
  return {
    tipo: 'nube',
    observarColeccion(nombre, cb, alError) {
      return db.collection(nombre).onSnapshot(s => {
        const m = new Map();
        s.docs.forEach(d => m.set(d.id, d.data()));
        cb(m);
      }, alError);
    },
    observarDoc(path, cb, alError) { return db.doc(path).onSnapshot(s => cb(s.exists ? s.data() : null), alError); },
    nuevoId(col) { return db.collection(col).doc().id; },
    crear(path, data) { return encolar(path, () => db.doc(path).set(data)); },
    actualizar(path, data) { return encolar(path, () => db.doc(path).update(data)); },
    borrar(path) { return encolar(path, () => db.doc(path).delete()); },
    async siguienteNumero(maxActual) {
      const ref = db.doc('tablero/contador');
      for (let i = 0; i < 5; i++) {
        let r;
        try { r = await ref.acquire({ holder: SESION, ttlMs: 4000 }); } catch (_) { break; }
        if (r && r.acquired) {
          const s = await ref.get();
          const n = Math.max((s.exists && s.data().n) || 0, maxActual) + 1;
          await ref.set({ n });
          return n;
        }
        await dormir(250 + Math.random() * 500);
      }
      return maxActual + 1;
    },
  };
}
function crearBackendLocal() {
  const CLAVE = 'finora-tablero-local-v1';
  let datos = {};
  try { datos = JSON.parse(leer(CLAVE) || '{}') || {}; } catch (_) { datos = {}; }
  const subs = new Set();
  const partes = path => { const i = path.lastIndexOf('/'); return [path.slice(0, i), path.slice(i + 1)]; };
  const persistir = () => guardar(CLAVE, JSON.stringify(datos));
  const emitir = col => {
    for (const s of subs) {
      if (s.col && s.nombre === col) s.cb(new Map(Object.entries(datos[col] || {})));
      if (!s.col && partes(s.nombre)[0] === col) { const [c, id] = partes(s.nombre); s.cb((datos[c] || {})[id] || null); }
    }
  };
  const fusionar = (a, b) => {
    const r = { ...a };
    for (const [k, v] of Object.entries(b)) r[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? fusionar(a[k], v) : v;
    return r;
  };
  return {
    tipo: 'local',
    observarColeccion(nombre, cb) {
      const s = { col: true, nombre, cb }; subs.add(s);
      queueMicrotask(() => cb(new Map(Object.entries(datos[nombre] || {}))));
      return () => subs.delete(s);
    },
    observarDoc(path, cb) {
      const s = { col: false, nombre: path, cb }; subs.add(s);
      const [c, id] = partes(path);
      queueMicrotask(() => cb((datos[c] || {})[id] || null));
      return () => subs.delete(s);
    },
    nuevoId() { return uid(); },
    async crear(path, data) { const [c, id] = partes(path); datos[c] = { ...(datos[c] || {}), [id]: copiaProfunda(data) }; persistir(); emitir(c); },
    async actualizar(path, data) {
      const [c, id] = partes(path);
      const prev = (datos[c] || {})[id];
      if (!prev) throw { code: 'invalid_argument', message: 'El documento no existe' };
      datos[c] = { ...datos[c], [id]: fusionar(prev, copiaProfunda(data)) }; persistir(); emitir(c);
    },
    async borrar(path) { const [c, id] = partes(path); if (datos[c]) { const x = { ...datos[c] }; delete x[id]; datos[c] = x; persistir(); emitir(c); } },
    async siguienteNumero(maxActual) { return maxActual + 1; },
  };
}

/* ===== Identidad ===== */
function resolverYo(e) {
  if (e.userId) for (const [id, m] of e.integrantes) if (m.userId === e.userId) return id;
  if (e.yoId && e.integrantes.has(e.yoId)) return e.yoId;
  return null;
}
function miembroDePar(p, e) {
  if (p.by) for (const [id, m] of e.integrantes) if (m.userId === p.by) return id;
  const m = p.presence && typeof p.presence.m === 'string' ? p.presence.m : null;
  return m && e.integrantes.has(m) ? m : null;
}

/* ===== Contexto derivado para renderizar ===== */
function armarContexto(e) {
  const config = e.config || CONFIG_BASE;
  const tareas = [];
  for (const [id, t] of e.tareas) tareas.push({ ...t, id });
  // La columna "Ideas" se reemplazó por el panel de Notas: se oculta salvo que todavía tenga tareas
  const columnas = config.columnas.filter(c => c.id !== 'ideas' || tareas.some(t => t.columna === 'ideas'));
  const finalCol = columnas.find(c => c.final) || columnas[columnas.length - 1];
  const porId = new Map(tareas.map(t => [t.id, t]));
  const miembros = [...e.integrantes].map(([id, m]) => ({ ...m, id })).sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es'));
  const integrantes = new Map(miembros.map(m => [m.id, m]));
  const hitos = [...e.hitos].map(([id, x]) => ({ ...x, id })).sort((a, b) => (a.fin || '9').localeCompare(b.fin || '9'));
  const comentarios = [...e.comentarios].map(([id, c]) => ({ ...c, id }));
  const comentariosPorTarea = new Map();
  for (const c of comentarios) comentariosPorTarea.set(c.tareaId, (comentariosPorTarea.get(c.tareaId) || 0) + 1);
  const yo = resolverYo(e);
  const miradas = new Map(), enLinea = [];
  const vistos = new Set();
  for (const p of e.pares) {
    if (p.kind !== 'viewer') continue;
    const m = miembroDePar(p, e);
    if (!m) continue;
    if (!vistos.has(m)) { vistos.add(m); enLinea.push({ id: m, esYo: !!p.isMe }); }
    const t = p.presence && typeof p.presence.t === 'string' ? p.presence.t : null;
    if (t && !p.isMe) { const l = miradas.get(t) || []; if (!l.includes(m)) l.push(m); miradas.set(t, l); }
  }
  enLinea.sort((a, b) => (b.esYo ? 1 : 0) - (a.esYo ? 1 : 0));
  // Horas: si la config guardada es anterior a esta sección, se usan las listas por defecto
  // Sprints: cada uno trae su etiqueta y su etapa (mismo id), sin guardarlas en la config
  const sprints = armarSprints(e.sprints);
  const etapasBase = armarEtapas(config.etapas);
  const etapasPropias = [...etapasBase.filter(x => !x.fijo), ...sprints.map(s => ({ id: s.id, nombre: s.nombre, color: s.color, sprint: true })), ...etapasBase.filter(x => x.fijo)];
  const etiquetasTodas = [...(config.etiquetas || []), ...sprints.map(s => ({ id: s.id, nombre: s.nombre, color: s.color, sprint: true }))];
  const etapasEtiqueta = (config.etiquetas || []).filter(x => x.id !== 'scrum' && etapaDeEtiqueta(x, etapasPropias).startsWith('etq:'))
    .map(x => ({ id: 'etq:' + x.id, nombre: x.nombre, color: x.color, deEtiqueta: true }));
  const etapas = [...etapasPropias.filter(x => !x.fijo), ...etapasEtiqueta, ...etapasPropias.filter(x => x.fijo)];
  const trabajos = armarTrabajos(config.trabajos, e.horas);
  // Un registro sin etapa toma la de su tarea (también los cargados antes)
  const horas = [...e.horas].map(([id, r]) => ({ ...r, id, etapa: r.etapa || (r.tarea && etapasDeTarea(porId.get(r.tarea), etiquetasTodas, etapas)[0]) || null })).filter(r => r.inicio && r.fin && r.miembro);
  const horasPorTarea = new Map();
  for (const r of horas) if (r.tarea) horasPorTarea.set(r.tarea, (horasPorTarea.get(r.tarea) || 0) + (r.minutos || 0));
  // Fases del Roadmap, para elegir a cuál pertenece cada tarea
  const fasesRoadmap = [...e.roadmapFases].map(([id, x]) => ({ ...x, id })).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))
    .map((f, i) => ({ id: f.id, corto: etiquetaFase(f, i), nombre: `${etiquetaFase(f, i)}: ${f.nombre}`, color: f.color }));
  return {
    fasesRoadmap, fasesRoadmapPorId: new Map(fasesRoadmap.map(f => [f.id, f])),
    etapas, etapasPorId: new Map(etapas.map(x => [x.id, x])), trabajos, trabajosPorId: new Map(trabajos.map(x => [x.id, x])),
    notas: [...e.notas].map(([id, n]) => ({ ...n, id })).sort((a, b) => (b.creadaEn || '').localeCompare(a.creadaEn || '')),
    horas, horasPorTarea, cronometros: e.cronometros, disponibilidad: e.disponibilidad, ausencias: e.ausencias,
    roadmap: {
      meta: e.roadmap.get('meta') || null,
      fases: [...e.roadmapFases].map(([id, x]) => ({ ...x, id })).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)),
      items: [...e.roadmapItems].map(([id, x]) => ({ ...x, id })).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)),
      periodos: [...e.roadmapPeriodos].map(([id, x]) => ({ ...x, id })).sort((a, b) => (a.desde || '').localeCompare(b.desde || '')),
    },
    fechas: [...e.fechas].map(([id, x]) => ({ ...x, id })).filter(x => x.fecha).sort((a, b) => (a.fecha + (a.hora || '')).localeCompare(b.fecha + (b.hora || ''))),
    config, columnas, finalId: finalCol && finalCol.id, colPorId: new Map(columnas.map(c => [c.id, c])),
    sprints, sprintsPorId: new Map(sprints.map(s => [s.id, s])),
    etiquetas: etiquetasTodas, etiquetasPorId: new Map(etiquetasTodas.map(x => [x.id, x])),
    prefijo: config.prefijo || 'FIN', tareas, porId, miembros, integrantes, hitos, hitosPorId: new Map(hitos.map(x => [x.id, x])),
    comentarios, comentariosPorTarea, yo, hoy: hoyISO(), miradas, enLinea,
  };
}
const sprintDe = (t, ctx) => ctx.sprints.find(s => (t.etiquetas || []).includes(s.id)) || null;
const codigo = (t, ctx) => `${ctx.prefijo}-${t.numero != null ? t.numero : '?'}`;
const estadoVence = (vence, hoy) => { const n = diasEntre(hoy, vence); return n < 0 ? 'vencida' : n <= 2 ? 'pronto' : 'normal'; };
const esHecha = (t, ctx) => t.columna === ctx.finalId;
// En el tablero, la columna final solo muestra lo terminado en los últimos 5 días; el resto está en la Lista
const HECHAS_DIAS_VISIBLES = 5;
const hechaVieja = (t, ctx, ahora = Date.now(), dias = HECHAS_DIAS_VISIBLES) => {
  if (!esHecha(t, ctx)) return false;
  const cuando = Date.parse(t.terminadaEn || t.entroEnColumna || t.actualizadaEn || '');
  return !(cuando > ahora - dias * 864e5);
};
const dependenciasPendientes = (t, ctx) => (t.dependeDe || []).map(id => ctx.porId.get(id)).filter(d => d && !d.archivada && !esHecha(d, ctx));
const estaBloqueada = (t, ctx) => !!t.bloqueada || dependenciasPendientes(t, ctx).length > 0;
// Filtros rápidos del tablero: recién creadas (últimos 3 días), por vencer (hoy o en los próximos 7 días) y urgentes (prioridad urgente o alta)
const DIAS_NUEVA = 3, DIAS_POR_VENCER = 7;
const esNueva = t => !!t.creadaEn && Date.now() - new Date(t.creadaEn).getTime() < DIAS_NUEVA * 864e5;
const estaPorVencer = (t, ctx) => { if (!t.vence || t.archivada || esHecha(t, ctx)) return false; const d = diasEntre(ctx.hoy, t.vence); return d >= 0 && d <= DIAS_POR_VENCER; };
const esUrgente = (t, ctx) => !t.archivada && !esHecha(t, ctx) && (t.prioridad === 'urgente' || t.prioridad === 'alta');
const estaVencida = (t, ctx) => !!t.vence && !esHecha(t, ctx) && !t.archivada && diasEntre(ctx.hoy, t.vence) < 0;
const nombreDe = (id, ctx) => { const m = ctx.integrantes.get(id); return m ? m.nombre : 'Ex integrante'; };
const ordenar = lista => lista.sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || (a.numero ?? 0) - (b.numero ?? 0));

function filtrar(tareas, f, ctx) {
  const q = normalizar(f.q);
  return tareas.filter(t => {
    if (!!t.archivada !== !!f.archivadas) return false;
    if (q && !normalizar(`${codigo(t, ctx)} ${t.titulo} ${t.descripcion || ''}`).includes(q)) return false;
    if (f.integrantes.length && !f.integrantes.some(i => i === 'sin' ? !(t.asignados || []).length : (t.asignados || []).includes(i))) return false;
    if (f.etiquetas.length && !f.etiquetas.some(x => (t.etiquetas || []).includes(x))) return false;
    if (f.estados.length && !f.estados.includes(t.columna)) return false;
    if (f.prioridades.length && !f.prioridades.includes(t.prioridad || 'media')) return false;
    if (f.tipos.length && !f.tipos.includes(t.tipo || 'tarea')) return false;
    if (f.hito && (f.hito === 'sin' ? !!t.hito : t.hito !== f.hito)) return false;
    if (f.mias && !(ctx.yo && (t.asignados || []).includes(ctx.yo))) return false;
    if (f.vencidas && !estaVencida(t, ctx)) return false;
    if (f.bloqueadas && !estaBloqueada(t, ctx)) return false;
    if (f.nuevas && !esNueva(t)) return false;
    if (f.porVencer && !estaPorVencer(t, ctx)) return false;
    if (f.urgentes && !esUrgente(t, ctx)) return false;
    return true;
  });
}
const FILTROS_VACIOS = { q: '', integrantes: [], estados: [], etiquetas: [], prioridades: [], tipos: [], hito: '', mias: false, vencidas: false, bloqueadas: false, nuevas: false, porVencer: false, urgentes: false, archivadas: false };
function cargarFiltros() {
  try { return { ...FILTROS_VACIOS, ...JSON.parse(leer('finora-filtros') || '{}'), q: '' }; } catch (_) { return { ...FILTROS_VACIOS }; }
}
const cuantosFiltros = f => f.integrantes.length + f.estados.length + f.etiquetas.length + f.prioridades.length + f.tipos.length + (f.hito ? 1 : 0) + (f.mias ? 1 : 0) + (f.vencidas ? 1 : 0) + (f.bloqueadas ? 1 : 0) + (f.nuevas ? 1 : 0) + (f.porVencer ? 1 : 0) + (f.urgentes ? 1 : 0) + (f.archivadas ? 1 : 0);
