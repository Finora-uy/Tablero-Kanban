
/* ===== Scrum: Definition of Done (v1.2, FIN-66) ===== */

/* ----- Nivel A: por ítem. Se exige a las tareas de Scrum para pasar a la columna final ----- */
// ajeno: lo marca alguien que no sea responsable de la tarea · auto: además se comprueba con los datos de la tarea
const DOD_ITEM = [
  { id: 'codigo', nombre: 'Código', verifica: 'Autor', evidencia: 'Pull request fusionado',
    texto: 'Cada componente modificado (backend C#, frontend y ml) compila sin errores ni advertencias nuevas, los cinco controles del CI están en verde (backend, frontend, ml, auditoría y título del PR; DEC-10) y el código está integrado en develop mediante pull request (DEC-01).' },
  { id: 'revision', nombre: 'Revisión', verifica: 'Automático', evidencia: 'Aprobación en el PR', ajeno: true, solo: 'Se marca solo cuando alguien aprueba el PR de la tarea.',
    texto: 'El pull request fue revisado y aprobado por al menos un integrante distinto del autor. El código generado con asistencia de IA recibe revisión explícita y su uso se declara en el PR, indicando qué se generó y cómo se verificó (riesgo PY-12; DEC-27).' },
  { id: 'pruebas', nombre: 'Pruebas', verifica: 'Autor', evidencia: 'Resultado de la ejecución',
    texto: 'La lógica de negocio (cálculo de indicadores, homologación de cuentas, proyecciones) tiene pruebas unitarias aprobadas con una cobertura mínima del 70% (DEC-11), y no se rompen las pruebas existentes.' },
  { id: 'aceptacion', nombre: 'Criterios de aceptación', verifica: 'Automático', evidencia: 'PR mergeado a develop', ajeno: true, solo: 'Se marca solo cuando el PR se mergea a develop.',
    texto: 'Todos los criterios de aceptación de la historia se cumplen y fueron demostrados a otro integrante, que los verifica contra el texto de la historia; quedan marcados en la plantilla del pull request (DEC-07).' },
  { id: 'exactitud', nombre: 'Exactitud de cifras', verifica: 'Autor y SQA', evidencia: 'Caso de prueba',
    texto: 'Todo cálculo financiero se contrasta con un caso de prueba cuyos valores esperados fueron calculados de forma independiente al código (riesgo PD-07).' },
  { id: 'explicabilidad', nombre: 'Explicabilidad', verifica: 'Arquitecto', evidencia: 'Pantalla o salida verificable',
    texto: 'Toda cifra, alerta o recomendación visible para el usuario muestra el dato de origen, la fórmula y los supuestos utilizados (RF-64 a RF-66).' },
  { id: 'seguridad', nombre: 'Datos y seguridad', verifica: 'SCM', evidencia: 'Revisión del PR y escaneo con gitleaks (DEC-45)',
    texto: 'No hay datos reales de empresas ni credenciales en el repositorio. Los datos de empresas permanecen en la carpeta restringida (riesgos PD-06 y PY-04; Ley 18.331).' },
  { id: 'documentacion', nombre: 'Documentación', verifica: 'Autor', evidencia: 'Documento actualizado',
    texto: 'La decisión de diseño relevante tomada en el ítem quedó registrada (ADR en docs/adr/ según DEC-31, o nota técnica) y el README o la guía de uso reflejan el cambio.' },
  { id: 'defectos', nombre: 'Defectos', verifica: 'SQA', evidencia: 'Tablero',
    texto: 'No quedan defectos críticos o altos abiertos asociados al ítem. Los defectos menores se registran como tareas nuevas.' },
  { id: 'seguimiento', nombre: 'Seguimiento', verifica: 'Autor', evidencia: 'Tablero Finora',
    texto: 'La tarea queda en «Hecho», con horas registradas y puntos asignados. El PR la referencia con «Refs: FIN-n» y su título sigue Conventional Commits (DEC-03, DEC-13).',
    // Las investigaciones (spike) no se estiman en puntos
    auto: t => (t.tipo === 'inv' || tieneEstimacion(t)) && [...estado.horas.values()].some(r => r.tarea === t.id), falta: 'registrá las horas de la tarea y estimala en puntos' },
];

/* ----- Nivel B: por sprint (responde el SQA) · Nivel C: por hito (responde el gerente de proyecto) ----- */
const DOD_SPRINT = [
  { id: 'items', texto: 'Todos los ítems del incremento cumplen el Nivel A; los que no lo cumplen vuelven al backlog sin sumar puntos, sin prorrateo.' },
  { id: 'demo', texto: 'El incremento se integra, se ejecuta de punta a punta en el ambiente de prueba y se presenta en una demostración en vivo.' },
  { id: 'bloqueantes', texto: 'No hay defectos bloqueantes en el incremento entregado.' },
  { id: 'metricas', texto: 'Se registran las métricas del sprint: puntos comprometidos y completados, horas estimadas y reales, y defectos detectados.' },
  { id: 'retro', texto: 'Se hace la retrospectiva y su acta se publica dentro de las 48 horas.' },
  { id: 'version', texto: 'Se revisa la matriz de riesgos (los de nivel alto, en cada sprint) y se cierra la versión: develop se integra en main con dos aprobaciones (DEC-05), se etiqueta v0.N.0 con CHANGELOG y release (DEC-04), se despliega al ambiente de prueba (DEC-14) y los documentos de entrega se archivan en PDF (DEC-46).' },
];
const DOD_HITO = [
  { id: 'experto', texto: 'Los casos de prueba de los indicadores clave fueron revisados y aprobados por el experto financiero, con registro de su observación.' },
  { id: 'validado', texto: 'Todo informe generado que no esté aprobado por el contador se presenta con la marca visible «No validado» (RF-62).' },
  { id: 'e2e', texto: 'Prueba de punta a punta con datos de prueba o reales anonimizados, según lo acordado con cada empresa guía.' },
  { id: 'guia', texto: 'Guía de despliegue y de uso vigente, y evidencia archivada en el Drive. Si incluye despliegue a producción: aprobación del SCM y del líder (DEC-14), prueba de restauración documentada antes del primer despliegue (DEC-18) y, en la entrega final, versión v1.0.0 (DEC-04).' },
  { id: 'tutor', texto: 'Acta de la reunión con el tutor que incorpora sus recomendaciones sobre el avance presentado.' },
];
const NIVELES_DOD = {
  sprint: { criterios: DOD_SPRINT, coleccion: 'sprints', rol: 'sqa', responsable: 'SQA', titulo: 'Definition of Done del sprint (Nivel B)' },
  hito: { criterios: DOD_HITO, coleccion: 'hitos', rol: 'gerente', responsable: 'Gerente de proyecto', titulo: 'Definition of Done del hito (Nivel C)' },
};

/* ----- Quién puede marcar ----- */
// Revisión y Criterios de aceptación: alguien que no sea responsable (si todo el equipo lo es, cualquiera de ellos).
// El resto: los responsables (si la tarea no tiene, cualquiera).
function puedeTildarDoD(t, c, quien) {
  if (!quien || !estado.integrantes.has(quien)) return false;
  const asig = (t.asignados || []).filter(id => estado.integrantes.has(id));
  if (c.ajeno) return asig.length >= estado.integrantes.size || !asig.includes(quien);
  return !asig.length || asig.includes(quien);
}
const quienTildaDoD = c => c.ajeno ? 'Si la tarea no tiene PR, lo marca alguien que no sea responsable.' : 'Lo marcan los responsables de la tarea.';
// Nivel B y C: quien tenga el rol en su perfil; si nadie lo tiene, cualquiera del equipo
function puedeMarcarNivel(nivel) {
  const con = [...estado.integrantes].filter(([, m]) => normalizar(m.rol).includes(NIVELES_DOD[nivel].rol)).map(([id]) => id);
  return !!yo() && (!con.length || con.includes(yo()));
}

/* ----- Evaluación ----- */
function evaluarDoD(t) {
  const checks = (t.dod && t.dod.checks) || {};
  const items = DOD_ITEM.map(c => {
    let check = checks[c.id] || null;
    // Si quien marcó una revisión ahora figura como responsable, la marca deja de valer (las de GitHub valen siempre)
    if (check && check.via !== 'github' && c.ajeno && estado.integrantes.has(check.por) && !puedeTildarDoD(t, c, check.por)) check = null;
    const na = !!(check && check.na);
    const auto = c.auto ? !!c.auto(t) : true;
    return { c, check, na, auto, ok: na || (!!check && auto) };
  });
  const cumplidos = items.filter(x => x.ok).length;
  return { items, total: items.length, cumplidos, completa: cumplidos === items.length, faltan: items.filter(x => !x.ok) };
}
const excepcionDoDAprobada = t => !!(t.dodExcepcion && t.dodExcepcion.aprobaciones && t.dodExcepcion.aprobaciones.sm && t.dodExcepcion.aprobaciones.po);
// La excepción vale solo para los criterios que se acordaron
const excepcionDoDCubre = (t, ev) => excepcionDoDAprobada(t) && ev.faltan.every(x => (t.dodExcepcion.criterios || []).includes(x.c.id));
// ¿Puede esta tarea pasar a la columna final? Devuelve el motivo si no.
function motivoDoDBloqueado(t) {
  if (!esTareaScrum(t)) return null;
  const ev = evaluarDoD(t);
  if (ev.completa || excepcionDoDCubre(t, ev)) return null;
  return `Para pasar ${codigoDe(t)} a ${nombreColumnaFinal()} falta cumplir la Definition of Done: ${textoFaltan(ev)}. Se completa en el detalle de la tarea; ahí también se pide una excepción.`;
}
const nombreColumnaFinal = () => { const cfg = estado.config || CONFIG_BASE; return (cfg.columnas.find(c => c.final) || cfg.columnas[cfg.columnas.length - 1]).nombre; };

/* ----- Acciones ----- */
const accionesDoD = {
  // marca: true (cumplido), false (sin marcar) o el motivo de «No aplica»
  tildar(tareaId, critId, marca) {
    const t = tareaPorId(tareaId), c = DOD_ITEM.find(x => x.id === critId);
    if (!t || !c) return Promise.resolve(false);
    if (!yo()) { avisar('Sumate al tablero (menú de tu perfil) para marcar la DoD.', 'error'); return Promise.resolve(false); }
    if (!puedeTildarDoD(t, c, yo())) { avisar(quienTildaDoD(c), 'error'); notificar(); return Promise.resolve(false); }
    const checks = { ...((t.dod && t.dod.checks) || {}) };
    const na = typeof marca === 'string' ? marca.trim() : '';
    // null y no borrar la clave: el modo local fusiona los objetos anidados
    checks[critId] = marca ? { por: yo(), en: ahoraISO(), na: na || null } : null;
    return acciones.actualizarTarea(tareaId, { dod: { checks } }, na ? `marcó «${c.nombre}» de la DoD como no aplica: ${na}` : null);
  },
  pedirExcepcion(tareaId, datos) {
    const t = tareaPorId(tareaId);
    if (!t) return Promise.resolve(false);
    const faltan = evaluarDoD(t).faltan;
    const exc = { motivo: datos.motivo.trim(), tareaSaldo: datos.tareaSaldo, acta: datos.acta.trim(), criterios: faltan.map(x => x.c.id), pedidaPor: yo(), en: ahoraISO(), aprobaciones: { sm: null, po: null } };
    return acciones.actualizarTarea(tareaId, { dodExcepcion: exc }, 'pidió cerrar con excepción de DoD: ' + exc.motivo);
  },
  aprobarExcepcion(tareaId, rol) {
    const t = tareaPorId(tareaId);
    if (!t || !t.dodExcepcion) return Promise.resolve(false);
    if (!puedeAprobarExcepcion(rol)) { avisar(rol === 'sm' ? 'Solo el Scrum Master puede dar su acuerdo acá.' : 'Solo el Product Owner puede dar su acuerdo acá.', 'error'); return Promise.resolve(false); }
    const ap = { ...(t.dodExcepcion.aprobaciones || {}), [rol]: yo() };
    return acciones.actualizarTarea(tareaId, { dodExcepcion: { ...t.dodExcepcion, aprobaciones: ap } },
      `dio su acuerdo como ${rol === 'sm' ? 'Scrum Master' : 'Product Owner'} a la excepción de DoD${ap.sm && ap.po ? ': ya se puede cerrar' : ''}`);
  },
  retirarExcepcion(tareaId) { return acciones.actualizarTarea(tareaId, { dodExcepcion: null }, 'retiró la excepción de DoD'); },
  tildarNivel(nivel, id, critId, on) {
    const n = NIVELES_DOD[nivel], doc = estado[n.coleccion].get(id);
    if (!doc) return Promise.resolve(false);
    if (!puedeMarcarNivel(nivel)) { avisar(yo() ? `Esta lista la marca quien tiene el rol ${n.responsable}.` : 'Sumate al tablero (menú de tu perfil) para marcar la DoD.', 'error'); notificar(); return Promise.resolve(false); }
    const checks = { ...((doc.dod && doc.dod.checks) || {}) };
    checks[critId] = on ? { por: yo(), en: ahoraISO() } : null;
    return conManejo(backend.actualizar(n.coleccion + '/' + id, { dod: { checks } }));
  },
};

/* ----- En el detalle de la tarea ----- */
// Quién o qué dejó la marca. Las de GitHub las pone api/github-webhook.js al aprobar o mergear el PR.
function textoMarcaDoD(check, ctx) {
  if (check.na) return `No aplica: ${check.na} · ${nombreDe(check.por, ctx)}`;
  if (check.via !== 'github') return `Lo marcó ${nombreDe(check.por, ctx)}`;
  const quien = check.por && ctx.integrantes.has(check.por) ? nombreDe(check.por, ctx) : check.login ? '@' + check.login : 'alguien';
  return `Se marcó solo: ${quien} ${check.motivo === 'aprobacion' ? 'aprobó' : 'mergeó'} el PR #${check.pr}`;
}
function CriterioDoD({ x, t, ctx, editable }) {
  const [na, setNa] = useState(null);
  const { c, check, ok, auto } = x;
  const puede = editable && puedeTildarDoD(t, c, ctx.yo);
  const guardarNa = async () => { if (na.trim() && await accionesDoD.tildar(t.id, c.id, na)) setNa(null); };
  return html`<li class=${ok ? 'ok' : ''}>
    <input type="checkbox" id=${'dod-ck-' + c.id} checked=${!!check} disabled=${!puede} aria-label=${c.nombre} title=${puede ? '' : quienTildaDoD(c)} onChange=${e => accionesDoD.tildar(t.id, c.id, e.target.checked)} />
    <div class="sc-crit-cuerpo">
      <div class="sc-crit-cab"><strong>${c.nombre}</strong><span class="tag baja" title="Quién lo controla">${c.verifica}</span>${x.na && html`<span class="tag media">No aplica</span>`}</div>
      <p class="tenue">${c.texto}</p>
      <p class="sc-info">Evidencia: ${c.evidencia}.${c.solo ? ' ' + c.solo + ' ' + quienTildaDoD(c) : ''}</p>
      ${c.auto && !auto && !x.na && html`<p class="sc-falta">Falta: ${c.falta}.</p>`}
      ${check && html`<p class="sc-info">${textoMarcaDoD(check, ctx)} · ${momento(check.en)}</p>`}
      ${puede && !check && (na === null
        ? html`<div><button class="btn-link" onClick=${() => setNa('')}>No aplica</button></div>`
        : html`<div class="fila"><input class="entrada crece" id=${'dod-na-' + c.id} type="text" maxlength="140" aria-label=${'Por qué no aplica ' + c.nombre} placeholder="¿Por qué no aplica?" value=${na} onInput=${e => setNa(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') { e.preventDefault(); guardarNa(); } }} />
          <button class="btn btn-chico" disabled=${!na.trim()} onClick=${guardarNa}>Guardar</button><button class="btn btn-fantasma btn-chico" onClick=${() => setNa(null)}>Cancelar</button></div>`)}
    </div>
  </li>`;
}

function SeccionDoD({ t, ctx, editable }) {
  const vacio = { motivo: '', tareaSaldo: '', acta: '' };
  const [pidiendo, setPidiendo] = useState(false);
  const [form, setForm] = useState(vacio);
  const set = k => e => { const v = e.target.value; setForm(f => ({ ...f, [k]: v })); };
  const ev = evaluarDoD(t);
  const exc = t.dodExcepcion;
  const cubre = excepcionDoDCubre(t, ev);
  const completo = form.motivo.trim() && form.tareaSaldo && form.acta.trim();
  const pedir = async () => { if (completo && await accionesDoD.pedirExcepcion(t.id, form)) { setPidiendo(false); setForm(vacio); } };
  const saldo = exc && ctx.porId.get(exc.tareaSaldo);
  const aprobacion = (rol, nombreRol) => {
    const quien = exc.aprobaciones && exc.aprobaciones[rol];
    return html`<li><span class="crece">${nombreRol}</span>
      ${quien ? html`<span class="tag hecho"><${Icono} n="check" t=${11} />${nombreDe(quien, ctx)}</span>`
        : html`<span class="tag baja">Pendiente</span>
          ${editable && !!ctx.yo && html`<button class="btn btn-chico" disabled=${!puedeAprobarExcepcion(rol)} title=${puedeAprobarExcepcion(rol) ? '' : 'Solo ' + nombreRol} onClick=${() => accionesDoD.aprobarExcepcion(t.id, rol)}>Dar mi acuerdo</button>`}`}
    </li>`;
  };
  return html`<section class=${'seccion sc-dor' + (ev.completa ? ' lista' : '')}>
    <div class="seccion-cab"><h3>Definition of Done</h3><span class="mono tenue">${ev.cumplidos}/${ev.total}</span><span class="tag baja" title="Versión 1.2, FIN-66">v1.2</span>
      ${!ev.completa && cubre ? html`<span class="tag media">Con excepción</span>` : null}</div>
    <div class=${'progreso' + (ev.completa ? ' completo' : '')}><div style=${`width:${ev.cumplidos / ev.total * 100}%`}></div></div>
    <p class="tenue">Se exige para pasar a ${nombreColumnaFinal()}. Si la tarea tiene un PR, al mergearlo a develop se marca todo solo y la tarea pasa a ${nombreColumnaFinal()}. Si no, la marca el autor.</p>
    <ul class="sc-criterios">${ev.items.map(x => html`<${CriterioDoD} key=${t.id + x.c.id} x=${x} t=${t} ctx=${ctx} editable=${editable} />`)}</ul>
    ${!ctx.yo && editable && html`<p class="tenue">Sumate al tablero (menú de tu perfil) para marcar la DoD.</p>`}

    <div class="sc-dor-estado">
      <p>${ev.completa ? html`<strong>Cumple la DoD.</strong> Ya puede pasar a ${nombreColumnaFinal()}.`
        : cubre ? `Excepción aprobada: puede pasar a ${nombreColumnaFinal()} con lo que falta como deuda técnica.`
        : `Falta: ${textoFaltan(ev, 10)}.`}</p>
    </div>

    ${(!ev.completa || exc) && html`<div class="sc-excepcion">
      <h4>Cerrar con excepción</h4>
      ${!exc && !pidiendo && html`<p class="tenue">Solo con acuerdo del equipo registrado en acta, indicando el motivo y la tarea que lo salda. En el tablero la aprueban el Scrum Master y el Product Owner. Cuenta como deuda técnica y se revisa en la retrospectiva.</p>
        ${editable && html`<div><button class="btn btn-chico" onClick=${() => setPidiendo(true)}>Pedir una excepción</button></div>`}`}
      ${pidiendo && !exc && html`<div class="sc-exc-form">
        <div class="campo"><label for="dod-exc-motivo">Motivo</label><textarea class="entrada" id="dod-exc-motivo" rows="2" placeholder="Ej.: la cobertura quedó en 60% porque falta el caso del experto" value=${form.motivo} onInput=${set('motivo')}></textarea></div>
        <div class="campo"><label for="dod-exc-tarea">Tarea que lo salda</label><select class="entrada" id="dod-exc-tarea" value=${form.tareaSaldo} onChange=${set('tareaSaldo')}><option value="">Elegí una tarea</option>${ctx.tareas.filter(x => x.id !== t.id && !x.archivada && !esHecha(x, ctx)).map(x => html`<option value=${x.id}>${codigo(x, ctx)} ${x.titulo}</option>`)}</select></div>
        <div class="campo"><label for="dod-exc-acta">Acta del acuerdo</label><input class="entrada" id="dod-exc-acta" type="text" placeholder="Link al acta en el Drive, o su nombre y fecha" value=${form.acta} onInput=${set('acta')} /></div>
        <div class="fila"><button class="btn btn-primario btn-chico" disabled=${!completo} onClick=${pedir}>Pedir la excepción</button><button class="btn btn-fantasma btn-chico" onClick=${() => setPidiendo(false)}>Cancelar</button></div>
      </div>`}
      ${exc && html`<div class="sc-exc">
        <p><strong>Motivo:</strong> ${exc.motivo}</p>
        <p class="tenue">Sin cumplir: ${DOD_ITEM.filter(c => (exc.criterios || []).includes(c.id)).map(c => c.nombre).join(', ')}.</p>
        <p class="tenue">Lo salda ${saldo ? `${codigo(saldo, ctx)} ${saldo.titulo}` : 'una tarea que ya no existe'} · Acta: ${/^https?:\/\//.test(exc.acta) ? html`<a href=${exc.acta} target="_blank" rel="noopener noreferrer">abrir</a>` : exc.acta}</p>
        <p class="tenue">Pedida por ${exc.pedidaPor ? nombreDe(exc.pedidaPor, ctx) : 'alguien'} ${momento(exc.en)}</p>
        <ul class="lista-simple">${aprobacion('sm', 'Scrum Master')}${aprobacion('po', 'Product Owner')}</ul>
        ${excepcionDoDAprobada(t) && !cubre && !ev.completa && html`<p class="sc-falta">Ahora faltan criterios que no estaban en el acuerdo. Retirá la excepción y pedila de nuevo.</p>`}
        ${editable && html`<div><button class="btn btn-fantasma btn-chico" onClick=${() => accionesDoD.retirarExcepcion(t.id)}>Retirar la excepción</button></div>`}
      </div>`}
    </div>`}
  </section>`;
}

/* ----- Nivel B (en Scrum) y Nivel C (en Hitos) ----- */
function DoDNivel({ nivel, doc, ctx, editable, extra }) {
  const n = NIVELES_DOD[nivel];
  const checks = (doc.dod && doc.dod.checks) || {};
  const hechos = n.criterios.filter(c => checks[c.id]).length;
  const puede = editable && puedeMarcarNivel(nivel);
  return html`<details class="sc-dod-nivel">
    <summary>${n.titulo} <span class="mono tenue">${hechos}/${n.criterios.length}</span></summary>
    <p class="tenue">Responsable: ${n.responsable}.${nivel === 'hito' ? ' Se suma a los niveles A y B.' : ''}</p>
    <ul class="sc-criterios">${n.criterios.map(c => html`<li key=${c.id} class=${checks[c.id] ? 'ok' : ''}>
      <input type="checkbox" id=${`dod-${doc.id}-${c.id}`} checked=${!!checks[c.id]} disabled=${!puede} aria-label=${c.texto} onChange=${e => accionesDoD.tildarNivel(nivel, doc.id, c.id, e.target.checked)} />
      <div class="sc-crit-cuerpo"><p>${c.texto}</p>
        ${checks[c.id] && html`<p class="sc-info">Lo marcó ${nombreDe(checks[c.id].por, ctx)} · ${momento(checks[c.id].en)}</p>`}</div>
    </li>`)}</ul>
    ${extra}
  </details>`;
}
// Excepciones de DoD aprobadas en un sprint: deuda técnica para revisar en la retrospectiva
function DeudaDoD({ tareas, ctx, alAbrir }) {
  const l = tareas.filter(excepcionDoDAprobada);
  if (!l.length) return null;
  return html`<p class="sc-falta">Excepciones de DoD para la retrospectiva: ${l.map((t, i) => html`${i ? ', ' : ''}<button key=${t.id} class="btn-link" onClick=${() => alAbrir(t.id)}>${codigo(t, ctx)}</button>`)}.</p>`;
}
