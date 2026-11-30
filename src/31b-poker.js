/* ===== Planning poker (versión web): la sesión vive en Supabase y todos la ven en tiempo real ===== */
// El servidor (supabase/poker.sql) fija el reloj, oculta los votos hasta el revelado y guarda la estimación
// en la tarea en la misma transacción que el resultado. Acá se muestra la sesión y se empuja cada paso:
// cualquier pestaña abierta en el poker avanza la sesión cuando vence un plazo (vale la primera que llega).
const POKER_TABLAS = { sesiones: 'poker_sesiones', tareas: 'poker_tareas', rondas: 'poker_rondas' };
const POKER_FASES = {
  preparacion: 'Preparación', sala: 'Sala previa', lectura: 'Lectura', votando: 'Votación', revelado: 'Revelado',
  discusion: 'Debate', avance: 'Guardado', pausa: 'Pausa', resumen: 'Resumen', cerrada: 'Cerrada',
};
let pokerCanal = null, pokerPedido = 0;
const pokerAplicado = {};
// Postgres manda microsegundos: se recortan a milisegundos antes de leer la fecha
const msPoker = iso => iso ? marca(String(iso).replace(/(\.\d{3})\d+/, '$1')) : 0;
const ahoraServidor = () => Date.now() + ((estado.poker && estado.poker.desfase) || 0);
const segundosHasta = iso => iso ? Math.max(0, Math.ceil((msPoker(iso) - ahoraServidor()) / 1000)) : null;
const relojTxt = n => n == null ? '' : n >= 60 ? `${Math.floor(n / 60)}:${pad(n % 60)}` : `${n} s`;

async function leerTablaPoker(clave) {
  const filas = [];
  for (let desde = 0; ; desde += 1000) {
    const lote = await sb(web.cliente.from(POKER_TABLAS[clave]).select('*').range(desde, desde + 999));
    filas.push(...lote);
    if (lote.length < 1000) break;
  }
  return filas;
}
async function cargarPoker(claves = Object.keys(POKER_TABLAS)) {
  const n = ++pokerPedido;
  try {
    const listas = await Promise.all(claves.map(leerTablaPoker));
    const p = { ...estado.poker, cargado: true, error: null };
    // Si llegó antes una lectura más nueva de esa tabla, esta se descarta
    claves.forEach((k, i) => { if ((pokerAplicado[k] || 0) < n) { p[k] = listas[i]; pokerAplicado[k] = n; } });
    // Mi voto en las rondas abiertas: la base solo me deja ver el mío (para recuperarlo si recargo)
    const abiertas = p.rondas.filter(r => r.estado === 'abierta').map(r => r.id);
    if (abiertas.length) {
      const mios = await sb(web.cliente.from('poker_votos').select('ronda,carta').in('ronda', abiertas));
      p.misVotos = { ...estado.poker.misVotos, ...Object.fromEntries(mios.map(v => [v.ronda, v.carta])) };
    }
    estado.poker = { ...p, misVotos: p.misVotos || estado.poker.misVotos };
  } catch (err) {
    console.warn('Planning poker: no se pudieron leer los datos', err);
    if (!estado.poker.cargado || !estado.poker.sesiones.length) estado.poker = { ...estado.poker, cargado: true, error: (err && err.message) || 'sin datos' };
  }
  notificar();
}
async function sincronizarRelojPoker() {
  const t0 = Date.now();
  const { data, error } = await web.cliente.rpc('poker_ahora');
  const t1 = Date.now();
  if (!error && data) { estado.poker = { ...estado.poker, desfase: msPoker(data) - (t0 + t1) / 2 }; notificar(); }
}
function conectarPoker() {
  if (pokerCanal || !web.cliente) return;
  estado.poker = { sesiones: [], tareas: [], rondas: [], misVotos: {}, cargado: false, error: null, desfase: 0, errorGuardado: null };
  const pendientes = new Set();
  let espera = null;
  pokerCanal = web.cliente.channel('poker-tablero');
  for (const [clave, tabla] of Object.entries(POKER_TABLAS)) {
    pokerCanal.on('postgres_changes', { event: '*', schema: 'public', table: tabla }, () => {
      pendientes.add(clave);
      clearTimeout(espera);
      espera = setTimeout(() => { const l = [...pendientes]; pendientes.clear(); cargarPoker(l); }, 120);
    });
  }
  // Al conectar (y al reconectar) se relee todo: quien vuelve recupera el estado de la sesión
  pokerCanal.subscribe(s => { if (s === 'SUBSCRIBED') { cargarPoker(); sincronizarRelojPoker(); } });
  cargarPoker();
  sincronizarRelojPoker();
}

/* ----- Acciones ----- */
const mensajePoker = err => (err && /^(P0001|P0002|42501|22023)$/.test(err.code || '') && err.message) || 'No se pudo completar. Revisá tu conexión y probá de nuevo.';
async function rpcPoker(nombre, args, silencioso) {
  const { data, error } = await web.cliente.rpc(nombre, args);
  cargarPoker(['sesiones', 'rondas', 'tareas']);
  if (error) { if (!silencioso) avisar(mensajePoker(error), 'error'); throw error; }
  return data;
}
async function tablaPoker(consulta) {
  const { error } = await consulta;
  cargarPoker(['tareas']);
  if (error) { avisar(mensajePoker(error), 'error'); return false; }
  return true;
}
// La próxima tarea pendiente después de la actual (si no hay, vuelve a mirar desde el principio)
function siguientePendiente(d, desdeId) {
  const l = d.tareas.filter(x => x.t);
  const i = l.findIndex(x => x.id === desdeId);
  const orden = i < 0 ? l : [...l.slice(i + 1), ...l.slice(0, i)];
  return orden.find(x => x.estado === 'pendiente') || null;
}
const accionesPoker = {
  async crear(sprint, participantes) {
    try { await rpcPoker('poker_crear', { p_sprint: sprint, p_participantes: participantes, p_duracion: 15 }); return true; } catch (_) { return false; }
  },
  mover(s, cambios, tarea, silencioso, sinVersion) {
    return rpcPoker('poker_mover', { p_sesion: s.id, p_version: sinVersion ? null : s.version, p_cambios: cambios, p_tarea: tarea || null }, silencioso).catch(() => false);
  },
  // Preparación: sprint, participantes y tareas (sin control de versión: son ajustes previos)
  ajustar(s, cambios) { return this.mover(s, cambios, null, false, true); },
  agregar(s, d, t) {
    const orden = d.tareas.reduce((m, x) => Math.max(m, x.orden), 0) + 10;
    return tablaPoker(web.cliente.from('poker_tareas').insert({ sesion: s.id, tarea: t.id, orden, anterior: tieneEstimacion(t) ? Number(t.estimacion) : null, tipo: t.tipo || 'tarea', excepcion: dorParaPoker(t).exc }));
  },
  quitar(id) { return tablaPoker(web.cliente.from('poker_tareas').delete().eq('id', id)); },
  async ordenar(d, id, paso) {
    const l = [...d.tareas];
    const i = l.findIndex(x => x.id === id), j = i + paso;
    if (i < 0 || j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    const cambios = l.map((x, k) => ({ id: x.id, orden: (k + 1) * 10 })).filter((x, k) => x.orden !== l[k].orden);
    for (const c of cambios) if (!(await tablaPoker(web.cliente.from('poker_tareas').update({ orden: c.orden }).eq('id', c.id)))) return;
  },
  abrirRonda(s, esperar, silencioso) {
    return rpcPoker('poker_abrir_ronda', { p_sesion: s.id, p_version: s.version, p_esperar: !!esperar }, silencioso).catch(() => null);
  },
  async votar(r, carta) {
    const previo = estado.poker.misVotos[r.id];
    estado.poker = { ...estado.poker, misVotos: { ...estado.poker.misVotos, [r.id]: carta } };
    notificar();
    try { await rpcPoker('poker_votar', { p_ronda: r.id, p_carta: carta }); return true; }
    catch (_) {
      const mv = { ...estado.poker.misVotos };
      if (previo) mv[r.id] = previo; else delete mv[r.id];
      estado.poker = { ...estado.poker, misVotos: mv };
      notificar();
      return false;
    }
  },
  revelar(r) { return rpcPoker('poker_revelar', { p_ronda: r.id }, true).catch(() => false); },
  // Calcula el resultado con las reglas del equipo y lo manda a guardar (si otro llegó antes, no cambia nada)
  async resolver(s, d, r) {
    const res = resultadoRonda(r.votos, r.regla);
    const t = d.actual && d.actual.t;
    // Si con la estimación cumple la DoR, queda Lista: el Product Owner la eligió para la sesión
    if (res.tipo === 'guardar' && t && !t.dorOk && evaluarDoR({ ...t, estimacion: res.valor }).completa) res.listo_por = titularesDe('po')[0] || s.creada_por || null;
    try {
      await rpcPoker('poker_resolver', { p_ronda: r.id, p_resultado: res }, true);
      if (estado.poker.errorGuardado) { estado.poker = { ...estado.poker, errorGuardado: null }; notificar(); }
      return true;
    } catch (err) {
      estado.poker = { ...estado.poker, errorGuardado: { ronda: r.id, texto: mensajePoker(err) } };
      notificar();
      return false;
    }
  },
  siguiente(s, d, esperar) {
    const sig = siguientePendiente(d, s.tarea_actual);
    return this.mover(s, sig ? { estado: 'lectura', tarea_actual: sig.id, ...(esperar ? { esperar: true } : {}) } : { estado: 'resumen', ...(esperar ? { esperar: true } : {}) }, null, esperar);
  },
  finPausa(s, esperar) {
    const debate = s.despues === 'discusion';
    return this.mover(s, { estado: debate ? 'discusion' : 'avance', segundos: debate ? POKER_SEGUNDOS.debate : POKER_SEGUNDOS.avance, ...(esperar ? { esperar: true } : {}) }, null, esperar);
  },
  ir(s, x) { return this.mover(s, { estado: 'lectura', tarea_actual: x.id }, { id: x.id, regla: 'primera', ...(x.estado === 'pospuesta' ? { estado: 'pendiente' } : {}) }); },
  posponer(s, d) {
    const sig = siguientePendiente({ tareas: d.tareas.filter(x => x.id !== s.tarea_actual) }, s.tarea_actual);
    return this.mover(s, sig ? { estado: 'lectura', tarea_actual: sig.id } : { estado: 'resumen' }, { id: s.tarea_actual, estado: 'pospuesta' });
  },
  async retomar(s, d) {
    const pospuestas = d.tareas.filter(x => x.estado === 'pospuesta' && x.t);
    for (const x of pospuestas) if (!(await tablaPoker(web.cliente.from('poker_tareas').update({ estado: 'pendiente' }).eq('id', x.id)))) return false;
    const primera = d.tareas.find(x => x.t && (x.estado === 'pendiente' || x.estado === 'pospuesta'));
    return primera ? this.mover(s, { estado: 'lectura', tarea_actual: primera.id }) : false;
  },
};

// Pasos automáticos: los da cualquier pestaña abierta cuando vence un plazo; el servidor acepta solo el primero
function motorPoker(s, d, hechos) {
  const r = d.ronda;
  const vencio = iso => !!iso && ahoraServidor() >= msPoker(iso) + 300;
  const una = (clave, fn) => {
    const prev = hechos.get(clave);
    if (prev && Date.now() - prev < 2500) return;
    hechos.set(clave, Date.now());
    fn();
  };
  if (s.estado === 'votando' && r && r.estado === 'abierta' && vencio(r.vence)) una('revelar:' + r.id, () => accionesPoker.revelar(r));
  else if (s.estado === 'revelado' && r && r.estado === 'revelada' && !r.resultado) una('resolver:' + r.id, () => accionesPoker.resolver(s, d, r));
  else if (s.estado === 'discusion' && vencio(s.hasta)) una('debate:' + s.version, () => accionesPoker.abrirRonda(s, true, true));
  else if (s.estado === 'avance' && vencio(s.hasta)) una('avance:' + s.version, () => accionesPoker.siguiente(s, d, true));
  else if (s.estado === 'pausa' && vencio(s.hasta)) una('pausa:' + s.version, () => accionesPoker.finPausa(s, true));
}

/* ----- Datos derivados de una sesión ----- */
function datosSesion(s, ctx) {
  const p = estado.poker;
  const tareas = p.tareas.filter(x => x.sesion === s.id).sort((a, b) => a.orden - b.orden).map(x => ({ ...x, t: ctx.porId.get(x.tarea) || null }));
  const rondas = p.rondas.filter(r => r.sesion === s.id).sort((a, b) => a.numero - b.numero);
  const actual = tareas.find(x => x.id === s.tarea_actual) || null;
  const rondasActual = actual ? rondas.filter(r => r.tarea === actual.id) : [];
  return { tareas, rondas, actual, rondasActual, ronda: rondasActual[rondasActual.length - 1] || null };
}
// DoR para entrar a la sesión: todo menos la estimación, que sale del poker (o excepción aprobada)
function dorParaPoker(t) {
  const ev = evaluarDoR(t);
  const faltan = ev.faltan.filter(x => x.c.id !== 'estimacion');
  const exc = excepcionAprobada(t);
  return { ok: !faltan.length || exc, exc: exc && faltan.length > 0, faltan, texto: faltan.map(x => x.c.nombre).join(', ') };
}
const nombrePoker = (id, ctx) => { const m = ctx.integrantes.get(id); return m ? nombreCorto(m, ctx.miembros) : 'Ex integrante'; };

/* ----- Vista ----- */
function VistaPoker({ ctx, e, editable, alAbrir }) {
  useEffect(() => { conectarPoker(); }, []);
  const [, setTick] = useState(0);
  useEffect(() => { const i = setInterval(() => setTick(x => x + 1), 250); return () => clearInterval(i); }, []);
  const hechos = useRef(new Map());
  const p = e.poker;
  const s = p && p.cargado ? p.sesiones.find(x => x.estado !== 'cerrada') || null : null;
  const d = s ? datosSesion(s, ctx) : null;
  useEffect(() => { if (s && d && editable && ctx.yo) motorPoker(s, d, hechos.current); });

  const cab = html`<div class="vista-cab"><div><h2>Planning poker</h2>
    <p>Estimación del sprint en vivo: cada uno vota desde su compu mientras hablan por videollamada. La estimación y la etiqueta del sprint quedan guardadas en la tarea.</p></div>
    ${s && html`<span class="pk-fase">${POKER_FASES[s.estado]}</span>`}</div>`;
  if (!web.cliente) return html`<div class="vista">${cab}<div class="banner alerta"><${Icono} n="candado" /><span>El planning poker necesita la base de datos compartida.</span></div></div>`;
  if (!p || !p.cargado) return html`<div class="cargando"><${Isotipo} t=${48} /><p>Cargando el planning poker…</p></div>`;
  if (p.error) return html`<div class="vista">${cab}<div class="banner error"><${Icono} n="candado" /><span><strong>Falta preparar la base de datos.</strong> Corré <code>supabase/poker.sql</code> en Supabase → SQL Editor y recargá la página.</span></div></div>`;

  let cuerpo;
  if (!s) cuerpo = html`<${SinSesionPoker} ctx=${ctx} editable=${editable} />`;
  else if (s.estado === 'preparacion') cuerpo = html`<${PreparacionPoker} s=${s} d=${d} ctx=${ctx} editable=${editable} alAbrir=${alAbrir} />`;
  else if (s.estado === 'sala') cuerpo = html`<${SalaPoker} s=${s} d=${d} ctx=${ctx} e=${e} editable=${editable} />`;
  else if (s.estado === 'resumen') cuerpo = html`<${ResumenPoker} s=${s} d=${d} ctx=${ctx} editable=${editable} alAbrir=${alAbrir} />`;
  else cuerpo = html`<${MesaPoker} s=${s} d=${d} ctx=${ctx} editable=${editable} alAbrir=${alAbrir} />`;
  const cerradas = p.sesiones.filter(x => x.estado === 'cerrada').sort((a, b) => (b.creada || '').localeCompare(a.creada || ''));
  return html`<div class="vista pk">
    ${cab}
    ${!ctx.yo && html`<div class="banner alerta"><${Icono} n="usuario" /><span><strong>Sumate al tablero con tu perfil</strong> (menú de arriba a la derecha) para votar.</span></div>`}
    ${cuerpo}
    ${(!s || s.estado === 'preparacion') && cerradas.length > 0 && html`<${HistorialPoker} sesiones=${cerradas} ctx=${ctx} alAbrir=${alAbrir} />`}
  </div>`;
}

/* ----- Capacidad del sprint: horas estimadas (1 punto = 1 hora) contra horas disponibles ----- */
function CapacidadPoker({ sprintId, ctx }) {
  const sp = ctx.sprintsPorId.get(sprintId);
  if (!sp) return html`<p class="tenue">Ese sprint ya no existe.</p>`;
  const cap = capacidadSprint(sp, ctx).horas, r = resumenSprint(sp, ctx);
  const pasa = r.puntos > cap;
  const pct = cap > 0 ? Math.min(100, (r.puntos / cap) * 100) : (r.puntos ? 100 : 0);
  return html`<div class=${'pk-cap' + (pasa ? ' pasa' : '')}>
    <div class="pk-cap-txt"><strong>Capacidad del ${sp.nombre}</strong>
      <span>${horasTxt(r.puntos)} estimadas de ${horasTxt(cap)} disponibles${r.sinEstimar ? ` · ${r.sinEstimar} sin estimar` : ''}</span></div>
    <div class="pk-cap-barra" role="meter" aria-label="Horas estimadas sobre las disponibles" aria-valuemin="0" aria-valuemax=${Math.round(cap)} aria-valuenow=${Math.round(r.puntos)}><i style=${`width:${pct}%`}></i></div>
    ${pasa && html`<p class="pk-cap-aviso"><${Icono} n="candado" t=${13} />Se pasan ${horasTxt(r.puntos - cap)} de la capacidad del sprint.</p>`}
    ${!cap && html`<p class="tenue">Nadie cargó su disponibilidad para esas fechas (sección Disponibilidad).</p>`}
  </div>`;
}

/* ----- Sin sesión abierta: se arma una nueva ----- */
function SinSesionPoker({ ctx, editable }) {
  const prox = ctx.sprints.find(x => x.fin >= ctx.hoy) || ctx.sprints[ctx.sprints.length - 1];
  const [sprint, setSprint] = useState(prox ? prox.id : '');
  const [creando, setCreando] = useState(false);
  if (!ctx.sprints.length) return html`<div class="vacio-vista"><${Icono} n="calendario" t=${28} /><p>Todavía no hay sprints. Se crean en la sección Scrum.</p></div>`;
  const crear = async () => { setCreando(true); await accionesPoker.crear(sprint, ctx.miembros.map(m => m.id)); setCreando(false); };
  return html`<section class="panel pk-nueva">
    <h3>Nueva sesión</h3>
    <ol class="pk-pasos">
      <li><strong>Preparación:</strong> el PO y el SM eligen las tareas que cumplen la DoR y el PO define el orden.</li>
      <li><strong>Sala previa:</strong> se ve quién está conectado. «Comenzar» abre la primera tarea.</li>
      <li><strong>Votación:</strong> tras la lectura se inicia el reloj (15 s). Solo se ve quién ya votó.</li>
      <li><strong>Revelado:</strong> con los 5 votos o al terminar el reloj. Se guarda la estimación o hay segunda ronda.</li>
      <li><strong>Avance:</strong> a los 5 segundos pasa a la tarea siguiente. Al final, el resumen.</li>
    </ol>
    ${editable && html`<div class="fila">
      <label class="oculto-visual" for="pk-sprint-nuevo">Sprint</label>
      <select class="entrada" id="pk-sprint-nuevo" style="width:auto" value=${sprint} onChange=${ev => setSprint(ev.target.value)}>
        ${ctx.sprints.map(x => html`<option value=${x.id}>${x.nombre} (${fechaCorta(x.inicio)} – ${fechaCorta(x.fin)})</option>`)}
      </select>
      <button class="btn btn-primario" disabled=${!sprint || creando || !ctx.yo} onClick=${crear}><${Icono} n="mas" />Preparar sesión</button>
    </div>`}
  </section>`;
}

/* ----- Preparación ----- */
function PreparacionPoker({ s, d, ctx, editable, alAbrir }) {
  const [cancelar, setCancelar] = useState(false);
  const enSesion = new Set(d.tareas.map(x => x.tarea));
  const candidatas = ctx.tareas.filter(t => {
    if (t.archivada || esHecha(t, ctx) || enSesion.has(t.id)) return false;
    const sp = sprintDe(t, ctx);
    return !sp || sp.id === s.sprint;
  }).sort(ordenBacklog);
  const listas = candidatas.filter(t => dorParaPoker(t).ok), faltan = candidatas.filter(t => !dorParaPoker(t).ok);
  const sprint = ctx.sprintsPorId.get(s.sprint);
  const pendientes = d.tareas.filter(x => x.t);
  const puedeAbrir = pendientes.length > 0 && s.participantes.length >= 3;
  const toggle = id => accionesPoker.ajustar(s, { participantes: s.participantes.includes(id) ? s.participantes.filter(x => x !== id) : [...s.participantes, id] });
  const fila = (t, boton) => {
    const dor = dorParaPoker(t);
    return html`<li key=${t.id} class="sc-fila">
      <button class="sc-fila-titulo" onClick=${() => alAbrir(t.id)} title=${t.titulo}><span class="mono">${codigo(t, ctx)}</span>${t.titulo}</button>
      <span class="sc-fila-meta">
        ${MOSCOW_POR_ID[t.moscow] && html`<span class="t-dato t-moscow">${MOSCOW_POR_ID[t.moscow].nombre}</span>`}
        ${tieneEstimacion(t) && html`<span class="t-dato" title="Estimación actual">${t.estimacion} pts</span>`}
        <span class=${'tag ' + (dor.exc ? 'media' : dor.ok ? 'hecho' : 'baja')} title=${dor.faltan.length ? 'Falta: ' + dor.texto : 'Cumple la DoR (la estimación sale del poker)'}>${dor.exc ? 'Excepción DoR' : dor.ok ? 'DoR ok' : `Falta: ${dor.faltan.length}`}</span>
        ${boton}
      </span>
    </li>`;
  };
  return html`<div class="pk-prep">
    <section class="panel">
      <h3>Sesión</h3>
      <div class="pk-ajustes">
        <label class="campo"><span>Sprint</span>
          <select class="entrada" id="pk-sprint" value=${s.sprint} disabled=${!editable} onChange=${ev => accionesPoker.ajustar(s, { sprint: ev.target.value })}>
            ${ctx.sprints.map(x => html`<option value=${x.id}>${x.nombre}</option>`)}
          </select></label>
        <label class="campo"><span>Reloj de votación</span>
          <select class="entrada" id="pk-duracion" value=${String(s.duracion)} disabled=${!editable} onChange=${ev => accionesPoker.ajustar(s, { duracion: Number(ev.target.value) })}>
            ${[10, 15, 20, 30, 45, 60].map(n => html`<option value=${String(n)}>${n} segundos</option>`)}
          </select></label>
      </div>
      ${sprint && html`<p class="sc-objetivo">${sprint.objetivo ? html`<strong>Objetivo:</strong> ${sprint.objetivo}` : html`<span class="tenue">El ${sprint.nombre} no tiene objetivo cargado (se escribe en Scrum).</span>`}</p>`}
      <div>
        <p class="pk-etq">Votan (${s.participantes.length})</p>
        <div class="pk-chips">${ctx.miembros.map(m => html`<button key=${m.id} class="btn-filtro" aria-pressed=${s.participantes.includes(m.id)} disabled=${!editable} onClick=${() => toggle(m.id)}><${Avatar} m=${m} t=${20} />${m.nombre}</button>`)}</div>
        ${s.participantes.length < 3 && html`<p class="pk-cap-aviso">Hacen falta al menos 3 participantes: con menos no se llega nunca a 3 estimaciones.</p>`}
      </div>
      <${CapacidadPoker} sprintId=${s.sprint} ctx=${ctx} />
      ${editable && html`<div class="fila">
        <button class="btn btn-primario" disabled=${!puedeAbrir} onClick=${() => accionesPoker.mover(s, { estado: 'sala', capacidad: sprint ? capacidadSprint(sprint, ctx).horas : null })}><${Icono} n="usuarios" />Abrir la sala</button>
        ${cancelar ? html`<span class="confirmar-linea"><span>¿Descartar la sesión?</span>
            <button class="btn btn-peligro btn-chico" onClick=${() => accionesPoker.mover(s, { estado: 'cerrada' })}>Descartar</button>
            <button class="btn btn-fantasma btn-chico" onClick=${() => setCancelar(false)}>No</button></span>`
          : html`<button class="btn btn-fantasma" onClick=${() => setCancelar(true)}>Descartar</button>`}
      </div>`}
    </section>
    <section class="panel">
      <h3>Orden de la sesión <span class="mono tenue">${d.tareas.length}</span></h3>
      <p class="sub">El Product Owner define el orden. Se estiman de arriba hacia abajo.</p>
      ${d.tareas.length ? html`<ol class="sc-lista pk-orden">${d.tareas.map((x, i) => x.t ? fila(x.t, editable && html`
          <button class="btn-icono chico" aria-label="Subir" title="Subir" disabled=${i === 0} onClick=${() => accionesPoker.ordenar(d, x.id, -1)}><${Icono} n="subir" t=${13} /></button>
          <button class="btn-icono chico" aria-label="Bajar" title="Bajar" disabled=${i === d.tareas.length - 1} onClick=${() => accionesPoker.ordenar(d, x.id, 1)}><${Icono} n="descargar" t=${13} /></button>
          <button class="btn-icono chico" aria-label=${'Quitar ' + codigo(x.t, ctx)} title="Quitar de la sesión" onClick=${() => accionesPoker.quitar(x.id)}><${Icono} n="cerrar" t=${13} /></button>`)
        : html`<li key=${x.id} class="sc-fila"><span class="tenue">Tarea borrada</span><button class="btn-icono chico" aria-label="Quitar" onClick=${() => accionesPoker.quitar(x.id)}><${Icono} n="cerrar" t=${13} /></button></li>`)}</ol>`
        : html`<p class="tenue">Sumá tareas de la lista de abajo.</p>`}
    </section>
    <section class="panel">
      <h3>Listas para estimar <span class="mono tenue">${listas.length}</span></h3>
      <p class="sub">Cumplen la Definition of Ready salvo la estimación, o tienen una excepción aprobada por el SM y el PO.</p>
      ${listas.length ? html`<ul class="sc-lista">${listas.map(t => fila(t, editable && html`<button class="btn btn-chico" onClick=${() => accionesPoker.agregar(s, d, t)}><${Icono} n="mas" t=${13} />Sumar</button>`))}</ul>`
        : html`<p class="tenue">No hay tareas listas. Se completan en el detalle de cada tarea (sección Definition of Ready).</p>`}
      ${faltan.length > 0 && html`<details><summary>Todavía no cumplen la DoR <span class="mono tenue">${faltan.length}</span></summary>
        <ul class="sc-lista">${faltan.map(t => fila(t, null))}</ul></details>`}
    </section>
  </div>`;
}

/* ----- Sala previa ----- */
function SalaPoker({ s, d, ctx, e, editable }) {
  const sprint = ctx.sprintsPorId.get(s.sprint);
  const enSala = new Set(), conectados = new Set();
  for (const par of e.pares) {
    const m = miembroDePar(par, e);
    if (!m) continue;
    conectados.add(m);
    if (par.presence && par.presence.v === 'poker') enSala.add(m);
  }
  const primera = d.tareas.find(x => x.t && x.estado === 'pendiente');
  return html`<div class="pk-sala">
    <section class="panel">
      <h3>${sprint ? sprint.nombre : 'Sprint'}</h3>
      <p class="sc-objetivo">${sprint && sprint.objetivo ? sprint.objetivo : html`<span class="tenue">Sin objetivo cargado.</span>`}</p>
      <dl class="sc-datos">
        <div><dt>Tareas a estimar</dt><dd>${d.tareas.filter(x => x.t).length}</dd></div>
        <div><dt>Reloj</dt><dd>${s.duracion} s</dd></div>
        <div><dt>En la sala</dt><dd>${s.participantes.filter(id => enSala.has(id)).length} de ${s.participantes.length}</dd></div>
      </dl>
      <ul class="pk-gente">${s.participantes.map(id => {
        const est = enSala.has(id) ? 'sala' : conectados.has(id) ? 'conectado' : 'fuera';
        return html`<li key=${id} class=${'pk-persona ' + est}><${Avatar} m=${ctx.integrantes.get(id)} t=${30} /><span>${nombrePoker(id, ctx)}</span>
          <span class="pk-estado">${est === 'sala' ? 'En la sala' : est === 'conectado' ? 'En otra sección' : 'Sin conectar'}</span></li>`;
      })}</ul>
      <${CapacidadPoker} sprintId=${s.sprint} ctx=${ctx} />
      ${editable && html`<div class="fila">
        <button class="btn btn-primario" disabled=${!primera} onClick=${() => accionesPoker.mover(s, { estado: 'lectura', tarea_actual: primera.id })}><${Icono} n="play" />Comenzar</button>
        <button class="btn btn-fantasma" onClick=${() => accionesPoker.mover(s, { estado: 'preparacion' })}>Volver a la preparación</button>
      </div>`}
    </section>
  </div>`;
}

/* ----- Mesa: tarea, cartas, reloj, quién votó y resultado ----- */
function MesaPoker({ s, d, ctx, editable, alAbrir }) {
  const a = d.actual, t = a && a.t, r = d.ronda;
  const p = estado.poker;
  const i = d.tareas.findIndex(x => x.id === s.tarea_actual);
  const resta = segundosHasta(s.hasta);
  const participo = !!ctx.yo && s.participantes.includes(ctx.yo);
  const abierta = s.estado === 'votando' && r && r.estado === 'abierta' && resta > 0;
  const miVoto = r ? p.misVotos[r.id] : null;
  const revelada = r && r.estado === 'revelada' && ['revelado', 'discusion', 'avance', 'pausa'].includes(s.estado) ? r : null;
  const estimadas = d.tareas.filter(x => x.estado === 'estimada').length;
  const errorGuardado = p.errorGuardado && r && p.errorGuardado.ronda === r.id && !r.resultado ? p.errorGuardado.texto : null;
  if (!a) return html`<section class="panel"><p class="tenue">No hay una tarea elegida.</p>${editable && html`<div class="fila"><button class="btn" onClick=${() => accionesPoker.siguiente(s, d)}>Ir a la próxima pendiente</button></div>`}</section>`;

  const fase = {
    lectura: html`<strong>Lectura.</strong> Lean la tarea${r ? ' (ya tuvo ' + d.rondasActual.length + ' ronda' + (d.rondasActual.length === 1 ? '' : 's') + ')' : ''}. Cuando estén listos, se inicia el reloj.`,
    votando: html`<strong>Votando.</strong> Elegí tu carta: hasta que se revele podés cambiarla.`,
    revelado: html`<strong>Revelado.</strong> ${errorGuardado ? 'No se pudo guardar.' : 'Guardando el resultado…'}`,
    discusion: html`<strong>Debate.</strong> Al terminar el minuto se vuelve a votar.`,
    avance: html`<strong>Guardado.</strong> ${s.hasta ? `Pasa a la siguiente tarea en ${relojTxt(resta)}.` : 'Avance en pausa.'}`,
    pausa: html`<strong>Pausa ☕</strong> Alguien pidió un café. ${s.despues === 'discusion' ? 'Al volver hay 1 minuto de debate y se vota de nuevo.' : 'Al volver se pasa a la tarea siguiente.'}`,
  }[s.estado];
  const reloj = ['votando', 'discusion', 'avance', 'pausa'].includes(s.estado) && s.hasta ? resta : null;

  return html`<div class="pk-mesa">
    <div class="pk-progreso">
      <span class="mono">Tarea ${i + 1} de ${d.tareas.length}</span>
      <div class="pk-prog-barra" aria-hidden="true"><i style=${`width:${d.tareas.length ? (estimadas / d.tareas.length) * 100 : 0}%`}></i></div>
      <span class="mono tenue">${estimadas} estimada${estimadas === 1 ? '' : 's'}</span>
    </div>
    <div class="pk-grilla">
      <div class="pk-centro">
        <div class=${'pk-fase-linea ' + s.estado}>
          <span>${fase}</span>
          ${reloj != null && html`<span class=${'pk-reloj' + (s.estado === 'votando' && reloj <= 5 ? ' poco' : '')} aria-live="polite">${relojTxt(reloj)}</span>`}
        </div>
        ${errorGuardado && html`<div class="banner error"><${Icono} n="candado" /><span><strong>No se guardó la estimación:</strong> ${errorGuardado} La sesión sigue en esta tarea y se reintenta sola.</span></div>`}
        <${TarjetaPoker} a=${a} t=${t} ctx=${ctx} alAbrir=${alAbrir} />
        ${s.estado === 'pausa'
          ? html`<div class="pk-pausa"><span class="pk-cafe" aria-hidden="true">☕</span><p>Vuelven en ${relojTxt(resta)}.</p>
              ${editable && html`<button class="btn btn-primario" onClick=${() => accionesPoker.finPausa(s, false)}>Volver a planificación</button>`}</div>`
          : html`<div class="pk-cartas" role="group" aria-label="Tu carta">
              ${POKER_CARTAS.map(c => html`<button key=${c} class=${'pk-carta' + (c === 'cafe' || c === '?' ? ' especial' : '')} aria-pressed=${miVoto === c}
                  disabled=${!abierta || !participo || !editable} title=${c === '?' ? 'Falta información' : c === 'cafe' ? 'Pausa: termina esta votación y paran 3 minutos' : c + (c === '1' ? ' hora' : ' horas')}
                  onClick=${() => accionesPoker.votar(r, c)}>${textoCarta(c)}</button>`)}
            </div>`}
        ${!participo && ctx.yo && s.estado === 'votando' && html`<p class="tenue">No votás en esta sesión: lo define la preparación.</p>`}
        <${VotosPoker} s=${s} r=${r} ronda=${revelada} ctx=${ctx} />
        ${revelada && html`<${ResultadoPoker} r=${revelada} t=${t} ctx=${ctx} />`}
        ${editable && html`<${ControlesPoker} s=${s} d=${d} />`}
      </div>
      <aside class="pk-lado">
        <${CapacidadPoker} sprintId=${s.sprint} ctx=${ctx} />
        <section class="pk-lista">
          <h4>Tareas de la sesión</h4>
          <ol>${d.tareas.map(x => html`<li key=${x.id} class=${'pk-item ' + x.estado + (x.id === s.tarea_actual ? ' actual' : '')}>
            <span class="mono">${x.t ? codigo(x.t, ctx) : '—'}</span>
            <span class="crece" title=${x.t ? x.t.titulo : 'Tarea borrada'}>${x.t ? x.t.titulo : 'Tarea borrada'}</span>
            <span class="pk-item-val">${x.estado === 'estimada' ? `${x.estimacion} pts` : x.estado === 'pospuesta' ? 'Pospuesta' : ''}</span>
            ${editable && x.t && x.id !== s.tarea_actual && !['votando', 'revelado'].includes(s.estado) && html`<button class="btn-link" onClick=${() => accionesPoker.ir(s, x)} title="Ir a esta tarea">${x.estado === 'estimada' ? 'Repetir' : 'Ir'}</button>`}
          </li>`)}</ol>
        </section>
      </aside>
    </div>
  </div>`;
}

function TarjetaPoker({ a, t, ctx, alAbrir }) {
  if (!t) return html`<article class="pk-tarjeta"><p class="tenue">Esta tarea se borró del tablero. Posponela para seguir.</p></article>`;
  const dor = dorParaPoker(t);
  return html`<article class="pk-tarjeta">
    <header>
      <span class="mono">${codigo(t, ctx)}</span><span class="t-tipo">${(TIPO[t.tipo] || TIPO.tarea).corto}</span>
      ${MOSCOW_POR_ID[t.moscow] && html`<span class="t-dato t-moscow">${MOSCOW_POR_ID[t.moscow].nombre}</span>`}
      ${(t.rf || '').trim() && html`<span class="t-dato">${t.rf}</span>`}
      ${(a.excepcion || dor.exc) && html`<span class="tag media">Excepción DoR</span>`}
      ${tieneEstimacion(t) && html`<span class="derecha tag baja" title="Estimación vigente: cambia solo si sale un nuevo resultado">Vigente: ${t.estimacion} pts</span>`}
    </header>
    <h3><button class="btn-link pk-titulo" onClick=${() => alAbrir(t.id)} title="Abrir el detalle">${t.titulo}</button></h3>
    ${(t.descripcion || '').trim() ? html`<p class="pk-desc">${t.descripcion}</p>` : html`<p class="tenue">Sin descripción.</p>`}
    ${(t.criterios || []).length > 0 && html`<div><p class="pk-etq">Criterios de aceptación</p><ul class="pk-criterios">${t.criterios.map((c, k) => html`<li key=${k}>${c.texto}</li>`)}</ul></div>`}
  </article>`;
}

// Quién ya votó (antes del revelado) y qué votó cada uno (después)
function VotosPoker({ s, r, ronda, ctx }) {
  if (!r || !['votando', 'revelado', 'discusion', 'avance', 'pausa'].includes(s.estado)) return null;
  const ext = ronda ? extremosPoker(ronda.votos) : null;
  return html`<ul class="pk-votos">${r.participantes.map(id => {
    const voto = ronda ? (ronda.votos || {})[id] : null;
    const voto2 = !ronda && r.votaron.includes(id);
    const marca = ext && voto && (ext.bajos.includes(id) ? 'bajo' : ext.altos.includes(id) ? 'alto' : '');
    return html`<li key=${id} class=${'pk-voto' + (ronda ? (voto ? ' revelado' : ' sin-voto') : voto2 ? ' listo' : '') + (marca ? ' ' + marca : '')}>
      <span class="pk-voto-carta" aria-hidden=${!ronda && !voto2}>${ronda ? (voto ? textoCarta(voto) : '—') : voto2 ? '✓' : ''}</span>
      <span class="pk-voto-nombre"><${Avatar} m=${ctx.integrantes.get(id)} t=${20} />${nombrePoker(id, ctx)}</span>
      <span class="oculto-visual">${ronda ? (voto ? 'votó ' + textoCarta(voto) : 'no votó') : voto2 ? 'ya votó' : 'todavía no votó'}</span>
    </li>`;
  })}</ul>`;
}

function ResultadoPoker({ r, t, ctx }) {
  const faltaron = r.participantes.filter(id => !(r.votos || {})[id]);
  const ext = extremosPoker(r.votos);
  const res = r.resultado;
  return html`<div class=${'pk-resultado' + (res ? ' ' + res.tipo : '')}>
    ${!res ? html`<p>Calculando el resultado…</p>`
      : res.tipo === 'guardar' ? html`<p><strong>Se guardó: ${res.valor} pts${t ? ' en ' + codigo(t, ctx) : ''}</strong>, con la etiqueta del sprint. ${res.motivo}${res.valor === 13 ? ' Queda marcada para revisar: hay que dividirla en subtareas.' : ''}</p>`
      : html`<p><strong>${r.regla === 'segunda' || res.regla === 'primera' ? 'Nueva votación.' : 'Segunda ronda.'}</strong> ${res.motivo}</p>
        ${ext && html`<p>Explican: ${ext.bajos.map(id => nombrePoker(id, ctx)).join(', ')} (${ext.min}) y ${ext.altos.map(id => nombrePoker(id, ctx)).join(', ')} (${ext.max}).</p>`}`}
    ${faltaron.length > 0 && html`<p class="tenue">No votaron: ${faltaron.map(id => nombrePoker(id, ctx)).join(', ')}.</p>`}
  </div>`;
}

// Controles de la sesión: a cargo del SM o su suplente (el sistema no los bloquea por rol)
function ControlesPoker({ s, d }) {
  const i = d.tareas.findIndex(x => x.id === s.tarea_actual);
  const previa = i > 0 ? d.tareas.slice(0, i).reverse().find(x => x.t) : null;
  const b = (texto, fn, clase = 'btn', icono) => html`<button class=${clase} onClick=${fn}>${icono && html`<${Icono} n=${icono} t=${15} />`}${texto}</button>`;
  const principal = {
    lectura: b(`Iniciar votación (${s.duracion} s)`, () => accionesPoker.abrirRonda(s), 'btn btn-primario', 'reloj'),
    discusion: b('Votar ya', () => accionesPoker.abrirRonda(s), 'btn btn-primario', 'play'),
    avance: b('Siguiente tarea', () => accionesPoker.siguiente(s, d), 'btn btn-primario', 'der'),
    revelado: d.ronda && estado.poker.errorGuardado ? b('Reintentar el guardado', () => accionesPoker.resolver(s, d, d.ronda), 'btn btn-primario') : null,
  }[s.estado];
  return html`<div class="pk-controles">
    ${principal}
    ${s.estado === 'avance' && s.hasta && b('Pausar el avance', () => accionesPoker.mover(s, { sin_hasta: true }), 'btn')}
    ${['avance', 'discusion', 'pausa'].includes(s.estado) && b('Repetir', () => accionesPoker.ir(s, d.actual), 'btn')}
    ${previa && !['votando', 'revelado'].includes(s.estado) && b('Anterior', () => accionesPoker.ir(s, previa), 'btn', 'izq')}
    ${s.estado !== 'avance' && b('Posponer', () => accionesPoker.posponer(s, d), 'btn')}
    <span class="crece"></span>
    ${b('Terminar y ver el resumen', () => accionesPoker.mover(s, { estado: 'resumen' }), 'btn btn-fantasma')}
  </div>`;
}

/* ----- Resumen: horas, pendientes, cards en 13, responsables y carga individual ----- */
function ResumenPoker({ s, d, ctx, editable, alAbrir }) {
  const [cerrar, setCerrar] = useState(false);
  const sp = ctx.sprintsPorId.get(s.sprint);
  const estimadas = d.tareas.filter(x => x.estado === 'estimada' && x.t);
  const pendientes = d.tareas.filter(x => x.estado !== 'estimada' && x.t);
  const trece = estimadas.filter(x => Number(x.t.estimacion) >= 13);
  const horasSesion = estimadas.reduce((acc, x) => acc + puntosTarea(x.t), 0);
  const cap = sp ? capacidadSprint(sp, ctx) : { personas: [], horas: 0 };
  // Carga individual: las horas de cada tarea del sprint se reparten entre sus responsables
  const carga = new Map();
  if (sp) for (const t of resumenSprint(sp, ctx).tareas) {
    const asig = (t.asignados || []).filter(id => ctx.integrantes.has(id));
    for (const id of asig) carga.set(id, (carga.get(id) || 0) + puntosTarea(t) / asig.length);
  }
  const fila = x => html`<li key=${x.id} class="sc-fila">
    <button class="sc-fila-titulo" onClick=${() => alAbrir(x.t.id)} title=${x.t.titulo}><span class="mono">${codigo(x.t, ctx)}</span>${x.t.titulo}</button>
    <span class="sc-fila-meta">
      ${x.estado === 'estimada' ? html`<span class="t-dato">${x.t.estimacion} pts</span>` : html`<span class="tag baja">${x.estado === 'pospuesta' ? 'Pospuesta' : 'Sin estimar'}</span>`}
      ${porDividir(x.t) && html`<span class="t-dato t-excepcion">Dividir</span>`}
    </span></li>`;
  return html`<div class="pk-resumen">
    <section class="panel">
      <h3>Resumen de la sesión</h3>
      <dl class="sc-datos">
        <div><dt>Estimadas</dt><dd>${estimadas.length} de ${d.tareas.length}</dd></div>
        <div><dt>Horas estimadas en la sesión</dt><dd>${horasTxt(horasSesion)}</dd></div>
        <div><dt>Rondas</dt><dd>${d.rondas.length}</dd></div>
        <div><dt>Para revisar (13)</dt><dd>${trece.length}</dd></div>
      </dl>
      <${CapacidadPoker} sprintId=${s.sprint} ctx=${ctx} />
      ${editable && html`<div class="fila">
        ${pendientes.length > 0 && html`<button class="btn" onClick=${() => accionesPoker.retomar(s, d)}>Retomar las ${pendientes.length} pendientes</button>`}
        ${d.actual && html`<button class="btn btn-fantasma" onClick=${() => accionesPoker.mover(s, { estado: 'lectura' })}>Volver a la mesa</button>`}
        <span class="crece"></span>
        ${cerrar ? html`<span class="confirmar-linea"><span>¿Dar por terminada la sesión?</span>
            <button class="btn btn-primario btn-chico" onClick=${() => accionesPoker.mover(s, { estado: 'cerrada' })}>Terminar</button>
            <button class="btn btn-fantasma btn-chico" onClick=${() => setCerrar(false)}>No</button></span>`
          : html`<button class="btn btn-primario" onClick=${() => setCerrar(true)}><${Icono} n="check" />Cerrar la sesión</button>`}
      </div>`}
    </section>
    ${trece.length > 0 && html`<section class="panel">
      <h3>Quedaron en 13: dividirlas <span class="mono tenue">${trece.length}</span></h3>
      <p class="sub">Tienen la estimación y la etiqueta del sprint, y quedan marcadas para revisar. Al dividirlas en subtareas con sus puntos, esos puntos reemplazan los 13 en la capacidad.</p>
      <ul class="sc-lista">${trece.map(fila)}</ul>
    </section>`}
    ${pendientes.length > 0 && html`<section class="panel">
      <h3>Pendientes <span class="mono tenue">${pendientes.length}</span></h3>
      <ul class="sc-lista">${pendientes.map(fila)}</ul>
    </section>`}
    <section class="panel">
      <h3>Responsables</h3>
      <p class="sub">Asigná quién se hace cargo de cada tarea estimada. Abajo, la carga de cada uno en el sprint contra su disponibilidad.</p>
      ${estimadas.length ? html`<ul class="pk-asignar">${estimadas.map(x => html`<li key=${x.id}>
          <button class="sc-fila-titulo" onClick=${() => alAbrir(x.t.id)} title=${x.t.titulo}><span class="mono">${codigo(x.t, ctx)}</span>${x.t.titulo}</button>
          <span class="t-dato">${x.t.estimacion} pts</span>
          <${ChipsIntegrantes} ctx=${ctx} valor=${x.t.asignados || []} editable=${editable} alCambiar=${v => acciones.actualizarTarea(x.t.id, { asignados: v }, 'cambió los responsables en el planning poker')} />
        </li>`)}</ul>` : html`<p class="tenue">Todavía no hay tareas estimadas en esta sesión.</p>`}
      <table class="pk-carga">
        <thead><tr><th>Integrante</th><th>Horas asignadas</th><th>Disponibles</th></tr></thead>
        <tbody>${ctx.miembros.map(m => {
          const h = carga.get(m.id) || 0, disp = (cap.personas.find(p => p.m.id === m.id) || { horas: 0 }).horas;
          return html`<tr key=${m.id} class=${h > disp ? 'pasa' : ''}><td><${Avatar} m=${m} t=${20} /> ${m.nombre}</td><td>${horasTxt(h)}</td><td>${horasTxt(disp)}${h > disp ? ' · se pasa' : ''}</td></tr>`;
        })}</tbody>
      </table>
    </section>
  </div>`;
}

/* ----- Historial: sesiones cerradas, con cada ronda y sus votos ----- */
function HistorialPoker({ sesiones, ctx, alAbrir }) {
  const p = estado.poker;
  return html`<section class="seccion">
    <div class="seccion-cab"><h3>Sesiones anteriores</h3><span class="mono tenue">${sesiones.length}</span></div>
    ${sesiones.map(s => {
      const tareas = p.tareas.filter(x => x.sesion === s.id).sort((a, b) => a.orden - b.orden);
      const rondas = p.rondas.filter(r => r.sesion === s.id);
      const sp = ctx.sprintsPorId.get(s.sprint);
      const n = tareas.filter(x => x.estado === 'estimada').length;
      return html`<details key=${s.id} class="pk-hist">
        <summary><strong>${sp ? sp.nombre : s.sprint}</strong> · ${momento(s.creada)} · ${n} de ${tareas.length} estimadas · ${rondas.length} ronda${rondas.length === 1 ? '' : 's'}</summary>
        ${!rondas.length ? html`<p class="tenue">Sin rondas: la sesión se descartó.</p>` : html`<ul class="pk-hist-lista">${tareas.map(x => {
          const t = ctx.porId.get(x.tarea);
          const rs = rondas.filter(r => r.tarea === x.id).sort((a, b) => a.numero - b.numero);
          return html`<li key=${x.id}>
            <div class="fila"><button class="btn-link" onClick=${() => t && alAbrir(t.id)}>${t ? codigo(t, ctx) + ' · ' + t.titulo : 'Tarea borrada'}</button>
              <span class="tenue">${x.estado === 'estimada' ? `${x.estimacion} pts${x.anterior ? ` (antes ${x.anterior})` : ''}` : x.estado === 'pospuesta' ? 'Pospuesta' : 'Sin estimar'}</span></div>
            ${rs.map(r => html`<p key=${r.id} class="pk-hist-ronda">Ronda ${r.numero}${r.regla === 'segunda' ? ' (regla de segunda ronda)' : ''}:
              ${r.participantes.map(id => `${nombrePoker(id, ctx)} ${r.votos && r.votos[id] ? textoCarta(r.votos[id]) : 'no votó'}`).join(' · ')}
              ${r.resultado ? ' → ' + (r.resultado.tipo === 'guardar' ? `${r.resultado.valor} pts` : 'se volvió a votar') : ' → sin resultado (se pasó a otra tarea)'}</p>`)}
          </li>`;
        })}</ul>`}
      </details>`;
    })}
  </section>`;
}

extensiones.VistaPoker = VistaPoker;
