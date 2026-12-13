
/* ===== Análisis Scrum: métricas oficiales del SQA («Métricas de Scrum» v1.0) =====
   Lo que el tablero no puede calcular se muestra como «Sin datos»: no se estima ni se completa. */
const NIVEL_METRICA = {
  verde: { nombre: 'Verde', tag: 'hecho', orden: 0 }, atencion: { nombre: 'Atención', tag: 'media', orden: 1 }, critico: { nombre: 'Crítico', tag: 'urgente', orden: 2 },
  cumple: { nombre: 'Cumple', tag: 'hecho' }, nocumple: { nombre: 'No cumple', tag: 'media' },
};
const nivelCompromiso = p => (p >= 90 ? 'verde' : p >= 75 ? 'atencion' : 'critico');
const diaDe = iso => isoDe(new Date(iso));
const porcentaje = (a, b) => (b ? a / b * 100 : null);

/* ----- En qué sprint estuvo cada tarea, según su historial ----- */
// «Sumar» y «sacar» de un sprint quedan anotados en la tarea; pasarla de un sprint a otro anota solo el nuevo.
const pasosSprint = t => (t.historial || []).map(ev => {
  const suma = /^la sumó al Sprint (\d+)/.exec(ev.que || '');
  if (suma) return { dia: diaDe(ev.en), sumo: true, sprint: 'sprint-' + suma[1] };
  const saca = /^la sacó del (?:Sprint (\d+)|sprint)/.exec(ev.que || '');
  return saca ? { dia: diaDe(ev.en), sumo: false, sprint: saca[1] ? 'sprint-' + saca[1] : null } : null;
}).filter(Boolean);
function sprintAl(pasos, dia) {
  const antes = pasos.filter(p => p.dia <= dia);
  if (antes.length) { const u = antes[antes.length - 1]; return u.sumo ? u.sprint : null; }
  const primero = pasos[0];
  return primero && !primero.sumo ? primero.sprint : null;
}

// Alcance de un sprint: lo comprometido el día de la planificación (el primero), lo agregado y retirado después,
// y lo que tenía al cerrar (lo que se pasa al sprint siguiente sigue contando en este)
function alcanceSprint(s, ctx) {
  const corte = ctx.hoy < s.fin ? ctx.hoy : s.fin;
  const comprometidas = [], agregadas = [], retiradas = [], finales = [];
  let sinRegistro = 0;
  for (const t of ctx.tareas) {
    const pasos = pasosSprint(t);
    const ahora = (t.etiquetas || []).includes(s.id);
    const entradas = pasos.filter(p => p.sumo && p.sprint === s.id);
    if (!ahora && !entradas.length && !pasos.some(p => p.sprint === s.id)) continue;
    if (t.archivada && !esHecha(t, ctx)) continue;
    const incierta = ahora && !entradas.length;
    if (incierta) sinRegistro++;
    const comprometida = incierta || sprintAl(pasos, s.inicio) === s.id;
    const agregada = !comprometida && entradas.some(p => p.dia > s.inicio && p.dia <= corte);
    const alCierre = incierta || sprintAl(pasos, corte) === s.id;
    if (comprometida) comprometidas.push(t);
    if (agregada) agregadas.push(t);
    if ((comprometida || agregada) && !alCierre) retiradas.push(t);
    if (alCierre) finales.push(t);
  }
  return { comprometidas, agregadas, retiradas, finales, sinRegistro };
}

/* ----- Métricas del sprint ----- */
const cumpleDoD = t => evaluarDoD(t).completa;
function metricasOficiales(s, ctx) {
  const a = alcanceSprint(s, ctx);
  const terminadas = a.finales.filter(t => esHecha(t, ctx) && diaDeCierre(t) <= s.fin);
  const conDoD = terminadas.filter(cumpleDoD);
  const completadas = conDoD.filter(t => a.comprometidas.includes(t));
  const horas = conDoD.reduce((n, t) => n + (ctx.horasPorTarea.get(t.id) || 0), 0) / 60;
  return {
    ...a, empezado: ctx.hoy >= s.inicio, planificado: ctx.hoy > s.inicio, cerrado: ctx.hoy > s.fin,
    velocidad: sumaPuntos(conDoD),
    fueraDeDoD: terminadas.filter(t => !cumpleDoD(t)),
    puntosComprometidos: sumaPuntos(a.comprometidas), puntosCompletados: sumaPuntos(completadas),
    horas, sinHoras: conDoD.filter(t => !ctx.horasPorTarea.get(t.id)).length,
    excepciones: terminadas.filter(t => excepcionDoDAprobada(t) && !cumpleDoD(t)),
  };
}

/* ----- Defectos (tareas de tipo Bug) ----- */
const ES_MOVIDA = /^(la movió a |la marcó como Listo|empezó a trabajarla)/;
function pasosEstado(t, ctx) {
  const final = 'la movió a ' + (ctx.colPorId.get(ctx.finalId) || {}).nombre;
  return (t.historial || []).filter(ev => ES_MOVIDA.test(ev.que || '')).map(ev => ({ dia: diaDe(ev.en), hecha: ev.que.startsWith(final) }));
}
function hechaAl(t, pasos, dia) {
  const antes = pasos.filter(p => p.dia <= dia);
  if (antes.length) return antes[antes.length - 1].hecha;
  return !!t.terminadaEn && diaDe(t.terminadaEn) <= dia;
}
function defectosSprint(s, ctx) {
  const corte = ctx.hoy < s.fin ? ctx.hoy : s.fin;
  const enSprint = d => d >= s.inicio && d <= corte;
  const filas = [...SEVERIDADES, { id: '', nombre: 'Sin severidad' }].map(x => ({ ...x, nuevos: [], resueltos: [], reabiertos: [], abiertos: [] }));
  for (const t of ctx.tareas) {
    if (t.tipo !== 'bug' || (t.archivada && !esHecha(t, ctx))) continue;
    const creado = t.creadaEn ? diaDe(t.creadaEn) : '';
    if (creado > corte) continue;
    const f = filas.find(x => x.id === ((t.bug || {}).severidad || '')) || filas[filas.length - 1];
    const pasos = pasosEstado(t, ctx);
    let hecha = false, resuelto = false, reabierto = false;
    for (const p of pasos) {
      if (p.hecha && !hecha && enSprint(p.dia)) resuelto = true;
      if (!p.hecha && hecha && enSprint(p.dia)) reabierto = true;
      hecha = p.hecha;
    }
    if (!pasos.length && t.terminadaEn && enSprint(diaDe(t.terminadaEn))) resuelto = true;
    if (enSprint(creado)) f.nuevos.push(t);
    if (resuelto) f.resueltos.push(t);
    if (reabierto) f.reabiertos.push(t);
    if (!hechaAl(t, pasos, corte)) f.abiertos.push(t);
  }
  return filas;
}

/* ----- Semana a semana ----- */
// Las semanas (lunes a domingo) del sprint. Si todavía no empezó, se suma la actual.
function semanasSprint(s, ctx) {
  const actual = lunesISO(ctx.hoy);
  const lunes = Array.from({ length: s.semanas }, (_, i) => sumarDias(s.inicio, i * 7));
  if (actual < s.inicio) lunes.unshift(actual);
  return lunes.map(l => {
    const domingo = sumarDias(l, 6);
    const n = l < s.inicio ? null : Math.floor(diasEntre(s.inicio, l) / 7) + 1;
    return { lunes: l, domingo, hasta: domingo < ctx.hoy ? domingo : ctx.hoy, futura: l > ctx.hoy, enCurso: l === actual,
      nombre: n ? `Semana ${n}` : 'Esta semana (antes del sprint)' };
  });
}

// D1 como lo define «Control de tiempo y esfuerzo»: puntos de las tareas que vencen en la semana (1 punto = 1 hora,
// repartidos entre sus responsables) sobre las horas disponibles de quienes cargaron su disponibilidad.
// D2: tareas con vencimiento en la semana que no llegaron a Hecho a tiempo.
function desviosSemana(w, ctx) {
  if (w.futura) return { d1: null, d2: null };
  const conDisp = ctx.miembros.filter(m => ctx.disponibilidad.has(m.id));
  const ids = new Set(conDisp.map(m => m.id));
  let disponibles = 0;
  for (const m of conDisp) {
    const sem = semanaDe(ctx, m.id);
    fechasDeSemana(w.lunes).forEach((f, i) => { if (f <= w.hasta && ausencia(ctx, m.id, f) === null) disponibles += minutosFranjas(sem[i]) / 60; });
  }
  const vencen = ctx.tareas.filter(t => (!t.archivada || esHecha(t, ctx)) && t.vence && t.vence >= w.lunes && t.vence <= w.hasta);
  let estimadas = 0, conEstimacion = 0, sinResponsable = 0;
  for (const t of vencen) {
    if (!tieneEstimacion(t)) continue;
    const asig = (t.asignados || []).filter(id => ctx.integrantes.has(id));
    if (!asig.length) { sinResponsable++; continue; }
    conEstimacion++;
    estimadas += puntosTarea(t) * HORAS_POR_PUNTO * asig.filter(id => ids.has(id)).length / asig.length;
  }
  const incumplidas = vencen.filter(t => !(esHecha(t, ctx) && (!diaDeCierre(t) || diaDeCierre(t) <= t.vence))).length;
  return {
    d1: conEstimacion && disponibles ? { valor: estimadas / disponibles * 100, estimadas, disponibles, sinResponsable } : null,
    d2: vencen.length ? { valor: incumplidas / vencen.length * 100, incumplidas, total: vencen.length } : null,
  };
}

const ES_GESTION_O_DOC = x => !!x && /gestion|documentacion|redaccion/.test(normalizar(x.nombre));
function seguimientoSemana(w, ctx) {
  const regs = w.futura ? [] : ctx.horas.filter(r => r.fecha >= w.lunes && r.fecha <= w.hasta);
  const min = l => l.reduce((a, r) => a + (r.minutos || 0), 0);
  const total = min(regs);
  const porTipo = new Map();
  for (const r of regs) porTipo.set(r.trabajo || '', (porTipo.get(r.trabajo || '') || 0) + (r.minutos || 0));
  const reparto = [...porTipo].map(([id, m]) => ({ nombre: (ctx.trabajosPorId.get(id) || {}).nombre || 'Sin tipo', min: m })).sort((a, b) => b.min - a.min);
  const sinReunion = regs.filter(r => !esReunionReg(r, ctx));
  return {
    total, reparto,
    gestionDoc: porcentaje(min(regs.filter(r => ES_GESTION_O_DOC(ctx.trabajosPorId.get(r.trabajo)))), total),
    reuniones: porcentaje(total - min(sinReunion), total),
    vinculadas: porcentaje(min(sinReunion.filter(r => r.tarea && ctx.porId.has(r.tarea))), min(sinReunion)),
  };
}

// Avance contra tiempo transcurrido de los hitos en curso. Sin fecha de inicio o sin tareas no se puede medir.
function avanceHitos(ctx) {
  return ctx.hitos.filter(x => !x.fin || x.fin >= ctx.hoy || ctx.tareas.some(t => t.hito === x.id && !t.archivada && !esHecha(t, ctx))).map(x => {
    const ts = ctx.tareas.filter(t => t.hito === x.id && (!t.archivada || esHecha(t, ctx)));
    const hechas = ts.filter(t => esHecha(t, ctx));
    const pts = sumaPuntos(ts);
    const avance = ts.length ? (pts ? sumaPuntos(hechas) / pts : hechas.length / ts.length) * 100 : null;
    const largo = x.inicio && x.fin ? diasEntre(x.inicio, x.fin) : 0;
    const tiempo = largo > 0 ? Math.min(100, Math.max(0, diasEntre(x.inicio, ctx.hoy) / largo * 100)) : null;
    const falta = !ts.length ? 'no tiene tareas' : tiempo === null ? 'falta la fecha de inicio o de fin' : null;
    return { x, avance, tiempo, falta };
  });
}

/* ----- Pantalla ----- */
const SinDatos = ({ por }) => html`<span class="an-nd">Sin datos${por ? html` <small>${por}</small>` : ''}</span>`;
const Nivel = ({ n }) => n ? html`<span class=${'tag ' + NIVEL_METRICA[n].tag}>${NIVEL_METRICA[n].nombre}</span>` : null;
const enPct = v => `${Math.round(v)} %`;

function MetricasSQA({ s, ctx, alAbrir }) {
  const m = metricasOficiales(s, ctx);
  const n = s.numero;
  const anterior = ctx.sprints.filter(x => x.numero < n && x.fin < ctx.hoy).pop();
  const velAnterior = anterior ? metricasOficiales(anterior, ctx).velocidad : null;
  const compromiso = porcentaje(m.puntosCompletados, m.puntosComprometidos);
  const codigos = tareas => tareas.map((t, i) => html`${i ? ', ' : ''}<button key=${t.id} class="btn-link" title=${t.titulo} onClick=${() => alAbrir(t.id)}>${codigo(t, ctx)}</button>`);
  const porEmpezar = 'el sprint no empezó';
  const fila = (nombre, calculo, valor, umbral, estado) => html`<tr>
    <th scope="row">${nombre}<small>${calculo}</small></th>
    <td class="an-valor">${valor}</td>
    <td>${umbral}</td>
    <td>${estado || ''}</td>
  </tr>`;

  const defectos = defectosSprint(s, ctx);
  const graves = defectos.filter(f => f.id === 'critica' || f.id === 'alta').reduce((a, f) => a + f.abiertos.length, 0);
  const total = k => defectos.reduce((a, f) => a + f[k].length, 0);

  const semanas = semanasSprint(s, ctx);
  const desvios = semanas.map(w => desviosSemana(w, ctx));
  const seguimiento = semanas.map(w => seguimientoSemana(w, ctx));
  const nivelD = { d1: nivelDeCarga, d2: nivelDeDesvio };
  const peorDe = k => desvios.filter(d => d[k]).map(d => nivelD[k](d[k].valor)).sort((a, b) => NIVEL_METRICA[b].orden - NIVEL_METRICA[a].orden)[0] || null;
  const vencidas = ctx.tareas.filter(t => estaVencida(t, ctx));
  const bloqueadas = ctx.tareas.filter(t => !t.archivada && !esHecha(t, ctx) && estaBloqueada(t, ctx));
  const hitos = avanceHitos(ctx);

  const cabeza = primera => html`<thead><tr><th scope="col">${primera}</th>${semanas.map(w => html`<th key=${w.lunes} scope="col">${w.nombre}${w.enCurso ? ' (en curso)' : ''}<small>${fechaCorta(w.lunes)} – ${fechaCorta(w.domingo)}</small></th>`)}</tr></thead>`;
  const porSemana = (nombre, calculo, celda) => html`<tr><th scope="row">${nombre}<small>${calculo}</small></th>
    ${semanas.map((w, i) => html`<td key=${w.lunes}>${w.futura ? html`<${SinDatos} />` : celda(i, w)}</td>`)}</tr>`;
  const conUmbral = (valor, cumple, detalle) => valor === null ? html`<${SinDatos} por="sin horas" />`
    : html`<span class="an-num">${enPct(valor)}</span> <${Nivel} n=${cumple(valor) ? 'cumple' : 'nocumple'} />${detalle && html`<small>${detalle}</small>`}`;

  return html`
    <section class="seccion">
      <div class="seccion-cab"><h3>Métricas del sprint</h3><span class="mono tenue">SQA · v1.0${m.cerrado ? '' : ' · provisorias'}</span></div>
      <div class="an-met-env"><table class="an-met">
        <thead><tr><th scope="col">Métrica</th><th scope="col">Valor</th><th scope="col">Umbral</th><th scope="col">Estado</th></tr></thead>
        <tbody>
          ${fila('Velocidad', 'Puntos terminados que cumplen la DoD',
            m.empezado ? html`<span class="an-num">${puntosTxt(m.velocidad)}</span>${m.fueraDeDoD.length > 0 && html`<small>No suman ${puntosTxt(sumaPuntos(m.fueraDeDoD))} en Hecho sin cumplir la DoD: ${codigos(m.fueraDeDoD)}</small>`}` : html`<${SinDatos} por=${porEmpezar} />`,
            'Estable o creciente',
            n <= 2 ? html`<span class="tenue">Sprint de calibración</span>` : velAnterior != null && m.cerrado ? html`<span class="tenue">${m.velocidad > velAnterior ? 'Creció' : m.velocidad === velAnterior ? 'Estable' : 'Bajó'} (${anterior.corto}: ${puntosTxt(velAnterior)})</span>` : '')}
          ${fila('Cumplimiento del compromiso', 'Puntos completados ÷ comprometidos × 100',
            !m.planificado ? html`<${SinDatos} por="el compromiso queda fijo después del día de la planificación" />`
              : compromiso === null ? html`<${SinDatos} por="no hay puntos comprometidos" />`
              : html`<span class="an-num">${enPct(compromiso)}</span><small>${numUY(m.puntosCompletados)} de ${numUY(m.puntosComprometidos)} puntos</small>`,
            'Meta 100 %. Verde ≥ 90 %, atención 75–89 %, crítico < 75 %',
            m.planificado && compromiso !== null ? (m.cerrado ? html`<${Nivel} n=${nivelCompromiso(compromiso)} />` : html`<span class="tenue">Se califica al cierre</span>`) : '')}
          ${fila('Cambios de alcance', 'Puntos agregados y retirados después de la planificación',
            !m.planificado ? html`<${SinDatos} por="todavía no pasó la planificación" />`
              : html`<span class="an-num">+${numUY(sumaPuntos(m.agregadas))} / −${numUY(sumaPuntos(m.retiradas))}</span>
                ${m.agregadas.length > 0 && html`<small>Agregadas: ${codigos(m.agregadas)}</small>`}${m.retiradas.length > 0 && html`<small>Retiradas: ${codigos(m.retiradas)}</small>`}`,
            'Sin umbral')}
          ${fila('Horas por punto', 'Horas reales ÷ puntos terminados',
            m.velocidad && m.horas ? html`<span class="an-num">${numUY(unDecimal(m.horas / m.velocidad))}</span><small>${horasTxt(m.horas)} en tareas terminadas${m.sinHoras ? `; ${m.sinHoras} sin horas cargadas` : ''}</small>`
              : html`<${SinDatos} por=${!m.velocidad ? 'no hay puntos terminados' : 'las terminadas no tienen horas'} />`,
            'Cercano a 1')}
          ${fila('Excepciones a la DoD', 'Ítems cerrados con excepción registrada en acta. Las de DEC-08 cuentan si están cargadas en la tarea',
            m.empezado ? html`<span class="an-num">${m.excepciones.length}</span>${m.excepciones.length > 0 && html`<small>${codigos(m.excepciones)}</small>`}` : html`<${SinDatos} por=${porEmpezar} />`,
            'Idealmente 0')}
        </tbody>
      </table></div>
      ${m.sinRegistro > 0 && m.planificado && html`<p class="tenue">${m.sinRegistro === 1 ? '1 tarea no tiene' : `${m.sinRegistro} tareas no tienen`} anotado cuándo entró al sprint: se cuenta como comprometida.</p>`}

      <h4 class="an-sub">Defectos detectados <span class="tenue">Ningún defecto crítico o alto abierto al cierre</span>
        ${m.empezado && html`<${Nivel} n=${graves ? 'nocumple' : 'cumple'} />`}</h4>
      ${!m.empezado ? html`<p><${SinDatos} por=${porEmpezar} /></p>` : html`<div class="an-met-env"><table class="an-met an-defectos">
        <thead><tr><th scope="col">Severidad</th><th scope="col">Nuevos</th><th scope="col">Resueltos</th><th scope="col">Reabiertos</th><th scope="col">${m.cerrado ? 'Abiertos al cierre' : 'Abiertos hoy'}</th></tr></thead>
        <tbody>${defectos.filter(f => f.id || f.nuevos.length + f.resueltos.length + f.reabiertos.length + f.abiertos.length > 0).map(f => html`<tr key=${f.id}>
          <th scope="row">${f.nombre}</th><td>${f.nuevos.length}</td><td>${f.resueltos.length}</td><td>${f.reabiertos.length}</td>
          <td>${f.abiertos.length}${f.abiertos.length > 0 && html` <small>${codigos(f.abiertos)}</small>`}</td>
        </tr>`)}
        <tr class="total"><th scope="row">Total</th><td>${total('nuevos')}</td><td>${total('resueltos')}</td><td>${total('reabiertos')}</td><td>${total('abiertos')}</td></tr></tbody>
      </table></div>`}
    </section>

    <section class="seccion">
      <div class="seccion-cab"><h3>Desvíos, semana a semana</h3></div>
      <div class="an-met-env"><table class="an-met an-semanas">
        <thead><tr><th scope="col">Métrica</th>${semanas.map(w => html`<th key=${w.lunes} scope="col">${w.nombre}${w.enCurso ? ' (en curso)' : ''}<small>${fechaCorta(w.lunes)} – ${fechaCorta(w.domingo)}</small></th>`)}<th scope="col">Peor nivel</th></tr></thead>
        <tbody>
          <tr><th scope="row">Carga horaria (D1)<small>Horas estimadas (puntos que vencen, 1 pt = 1 h) ÷ disponibles. Verde 50–100 %; atención 30–50 o 100–120; crítico menos de 30 o más de 120</small></th>
            ${semanas.map((w, i) => { const d = desvios[i].d1; return html`<td key=${w.lunes}>${d ? html`<span class="an-num">${enPct(d.valor)}</span> <${Nivel} n=${nivelDeCarga(d.valor)} />
              <small>${numUY(unDecimal(d.estimadas))} h de ${numUY(unDecimal(d.disponibles))} h${d.sinResponsable ? `; ${d.sinResponsable} sin responsable` : ''}</small>` : html`<${SinDatos} />`}</td>`; })}
            <td>${peorDe('d1') ? html`<${Nivel} n=${peorDe('d1')} />` : html`<${SinDatos} />`}</td></tr>
          <tr><th scope="row">Desvío de compromiso (D2)<small>Incumplidas ÷ con vencimiento. Verde ≤ 10 %; atención ≤ 20; crítico más de 20</small></th>
            ${semanas.map((w, i) => { const d = desvios[i].d2; return html`<td key=${w.lunes}>${d ? html`<span class="an-num">${enPct(d.valor)}</span> <${Nivel} n=${nivelDeDesvio(d.valor)} />
              <small>${d.incumplidas} de ${d.total} tareas</small>` : html`<${SinDatos} />`}</td>`; })}
            <td>${peorDe('d2') ? html`<${Nivel} n=${peorDe('d2')} />` : html`<${SinDatos} />`}</td></tr>
        </tbody>
      </table></div>
      <p class="tenue">Resumen › Tratamiento de desvíos calcula la carga con las horas registradas, no con las estimadas: la D1 puede dar distinto.</p>
    </section>

    <section class="seccion">
      <div class="seccion-cab"><h3>Seguimiento semanal</h3><span class="mono tenue">Tareas Scrum, ceremonias y horas sin tarea</span></div>
      <div class="an-met-env"><table class="an-met an-semanas">
        ${cabeza('Métrica')}
        <tbody>
          ${porSemana('Reparto por tipo de trabajo', 'Gestión y documentación ≥ 15 % de las horas', i => {
            const x = seguimiento[i];
            return conUmbral(x.gestionDoc, v => v >= 15, x.reparto.map(r => `${r.nombre} ${enPct(r.min / x.total * 100)}`).join(' · '));
          })}
          ${porSemana('Carga en reuniones', 'Horas de ceremonias Scrum ÷ totales, hasta 25 %', i => conUmbral(seguimiento[i].reuniones, v => v <= 25))}
          ${porSemana('Horas vinculadas a tareas', 'Con tarea ÷ totales sin ceremonias, ≥ 90 %', i => conUmbral(seguimiento[i].vinculadas, v => v >= 90))}
          ${porSemana('Tareas vencidas y bloqueadas', 'Ninguna vencida sin replanificar', (i, w) => !w.enCurso ? html`<${SinDatos} por="no se guarda cómo estaban entonces" />`
            : html`<span class="an-num">${vencidas.length} venc. · ${bloqueadas.length} bloq.</span> <${Nivel} n=${vencidas.length ? 'nocumple' : 'cumple'} />
              ${vencidas.length > 0 && html`<small>Vencidas: ${codigos(vencidas)}</small>`}${bloqueadas.length > 0 && html`<small>Bloqueadas: ${codigos(bloqueadas)}</small>`}`)}
        </tbody>
      </table></div>

      <h4 class="an-sub">Avance de hitos, a hoy <span class="tenue">% completado contra % de tiempo transcurrido, brecha ≤ 15 puntos</span></h4>
      ${!hitos.length ? html`<p><${SinDatos} por="no hay hitos en curso" /></p>` : html`<div class="an-met-env"><table class="an-met">
        <thead><tr><th scope="col">Hito</th><th scope="col">Completado</th><th scope="col">Tiempo</th><th scope="col">Brecha</th></tr></thead>
        <tbody>${hitos.map(h => { const brecha = h.falta ? null : Math.max(0, h.tiempo - h.avance); return html`<tr key=${h.x.id}>
          <th scope="row">${h.x.nombre}</th>
          <td>${h.avance === null ? html`<${SinDatos} />` : enPct(h.avance)}</td>
          <td>${h.tiempo === null ? html`<${SinDatos} />` : enPct(h.tiempo)}</td>
          <td>${brecha === null ? html`<${SinDatos} por=${h.falta} />` : html`<span class="an-num">${Math.round(brecha)} pts</span> <${Nivel} n=${brecha <= 15 ? 'cumple' : 'nocumple'} />`}</td>
        </tr>`; })}</tbody>
      </table></div>`}
    </section>`;
}
