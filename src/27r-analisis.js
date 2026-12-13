
/* ===== Análisis Scrum: burndown del sprint y métricas ===== */

// Días en los que se espera avanzar: lunes a viernes, sin feriados
const esDiaHabil = (iso, ctx) => (aFecha(iso).getDay() + 6) % 7 < 5 && !esFeriado(ctx, iso);
// El día en que se terminó una tarea. Las que no tienen la fecha (importadas) cuentan desde el inicio.
function diaDeCierre(t) {
  const c = t.terminadaEn || t.entroEnColumna || t.actualizadaEn;
  return c ? isoDe(new Date(c)) : '';
}
// Terminadas a tiempo: lo que se cerró después del último día no cuenta para ese sprint
const hechasEnSprint = (s, tareas, ctx) => tareas.filter(t => esHecha(t, ctx) && diaDeCierre(t) <= s.fin);
const sumaPuntos = l => l.reduce((a, t) => a + puntosTarea(t), 0);
const unDecimal = n => Math.round(n * 10) / 10;

// Lo que falta al final de cada día. El primer punto es el arranque del sprint, con todo por hacer.
// La línea ideal baja parejo solo en días hábiles (fines de semana y feriados quedan planos).
function datosBurndown(s, ctx) {
  const { tareas, puntos: total } = resumenSprint(s, ctx);
  const dias = [];
  for (let d = s.inicio; d <= s.fin; d = sumarDias(d, 1)) dias.push(d);
  const habiles = dias.filter(d => esDiaHabil(d, ctx)).length;
  const cierres = tareas.filter(t => esHecha(t, ctx)).map(t => ({ dia: diaDeCierre(t), pts: puntosTarea(t) }));
  let pasados = 0;
  const puntos = [{ fecha: null, habil: false, ideal: total, real: ctx.hoy >= s.inicio ? total : null, cerrados: 0 }];
  for (const fecha of dias) {
    const habil = esDiaHabil(fecha, ctx);
    if (habil) pasados++;
    const hasta = cierres.filter(c => c.dia <= fecha).reduce((a, c) => a + c.pts, 0);
    const cerrados = cierres.filter(c => c.dia === fecha || (fecha === s.inicio && c.dia < fecha)).reduce((a, c) => a + c.pts, 0);
    puntos.push({ fecha, habil, ideal: habiles ? total * (1 - pasados / habiles) : total, real: fecha <= ctx.hoy ? total - hasta : null, cerrados: fecha <= ctx.hoy ? cerrados : 0 });
  }
  return { total, habiles, puntos };
}

function metricasSprint(s, ctx) {
  const { tareas, puntos, sinEstimar } = resumenSprint(s, ctx);
  const hechas = hechasEnSprint(s, tareas, ctx);
  const puntosHechos = sumaPuntos(hechas), faltan = puntos - puntosHechos;
  const b = datosBurndown(s, ctx);
  const estado = ctx.hoy < s.inicio ? 'futuro' : ctx.hoy > s.fin ? 'terminado' : 'en-curso';
  // Hábiles que quedan, contando hoy
  const restantes = b.puntos.filter(p => p.fecha && p.habil && p.fecha >= ctx.hoy).length;
  // La ideal con la que se compara es la de «al empezar hoy»: a la mañana nadie está atrasado por lo de hoy
  const previos = b.puntos.filter(p => !p.fecha || p.fecha < ctx.hoy);
  const idealHoy = previos.length ? previos[previos.length - 1].ideal : puntos;
  const abiertas = tareas.filter(t => !esHecha(t, ctx));
  const demoras = hechas.filter(t => t.creadaEn && diaDeCierre(t)).map(t => Math.max(0, diasEntre(isoDe(new Date(t.creadaEn)), diaDeCierre(t))));
  return {
    estado, tareas, hechas, puntos, puntosHechos, faltan, sinEstimar, restantes,
    desvio: faltan - idealHoy,
    ritmo: restantes ? faltan / restantes : null,
    enCurso: abiertas.filter(t => t.columna === 'en-curso'),
    enRevision: abiertas.filter(t => t.columna === 'revision'),
    bloqueadas: abiertas.filter(t => estaBloqueada(t, ctx)),
    sinDoR: abiertas.filter(t => !estadoDoRTarea(t).ok),
    demora: demoras.length ? demoras.reduce((a, d) => a + d, 0) / demoras.length : null,
  };
}

// Comprometido contra hecho de cada sprint, y el promedio de los que ya terminaron (la velocidad)
function velocidades(ctx) {
  const lista = ctx.sprints.map(s => {
    const m = metricasOficiales(s, ctx);
    return { s, puntos: m.planificado ? m.puntosComprometidos : resumenSprint(s, ctx).puntos, hechos: m.velocidad, terminado: m.cerrado };
  });
  const cerrados = lista.filter(x => x.terminado && x.puntos > 0);
  return { lista, cerrados: cerrados.length, media: cerrados.length ? cerrados.reduce((a, x) => a + x.hechos, 0) / cerrados.length : null };
}

/* ----- Gráfico de burndown (lo usan esta sección y la de Scrum) ----- */
function GraficoBurndown({ s, ctx, alto = 260 }) {
  const ref = useRef(null);
  const ancho = Math.max(360, useAncho(ref) || 640);
  const b = datosBurndown(s, ctx);
  if (b.total === 0) return html`<div ref=${ref}><p class="tenue">${s.nombre} todavía no tiene tareas con puntos. Cuando las tenga, acá se ve cuántos puntos faltan cada día contra lo ideal.</p></div>`;
  const izq = 34, der = 14, arriba = 16, abajo = 38;
  const n = b.puntos.length;
  const { tope, paso } = ejeLindo(b.total);
  const marcas = [];
  for (let v = 0; v <= tope + paso / 2; v += paso) marcas.push(unDecimal(v));
  const tramo = (ancho - izq - der) / (n - 1);
  const x = i => izq + i * tramo;
  const y = v => arriba + (1 - v / tope) * (alto - arriba - abajo);
  const linea = clave => b.puntos.map((p, i) => p[clave] == null ? null : `${x(i).toFixed(1)},${y(p[clave]).toFixed(1)}`).filter(Boolean).join(' ');
  const cadaCuanto = Math.max(1, Math.ceil(34 / tramo));
  const hoy = b.puntos.findIndex(p => p.fecha === ctx.hoy);
  const reales = b.puntos.map((p, i) => ({ ...p, i })).filter(p => p.real != null);
  const ultimo = reales[reales.length - 1];
  const tip = p => !p.fecha ? `Arranque del sprint: ${puntosTxt(b.total)}`
    : `${mayus(DIAS[aFecha(p.fecha).getDay()])} ${fechaCorta(p.fecha)}${p.habil ? '' : ' (no hábil)'} · ideal ${numUY(unDecimal(p.ideal))}`
      + (p.real == null ? '' : ` · faltan ${numUY(p.real)}${p.cerrados ? ` · se cerraron ${numUY(p.cerrados)}` : ''}`);
  return html`<div ref=${ref} class="an-burn-env">
    <svg width=${ancho} height=${alto} class="an-burn" role="group" aria-label=${`Burndown de ${s.nombre}: ${b.total} puntos comprometidos`}>
      ${b.puntos.map((p, i) => p.fecha && !p.habil ? html`<rect key=${'f' + i} class="finde" x=${x(i - 1)} y=${arriba} width=${tramo} height=${alto - arriba - abajo} />` : null)}
      ${marcas.map(v => html`<g key=${v}><line class=${v ? 'grilla' : 'eje'} x1=${izq} x2=${ancho - der} y1=${y(v)} y2=${y(v)} /><text class="eje-texto" x=${izq - 6} y=${y(v) + 4} text-anchor="end">${numUY(v)}</text></g>`)}
      ${b.puntos.map((p, i) => p.fecha && (i - 1) % cadaCuanto === 0 ? html`<text key=${'e' + i} class="eje-texto" x=${x(i)} y=${alto - abajo + 16} text-anchor="middle">${aFecha(p.fecha).getDate()}</text>` : null)}
      <text class="eje-texto" x=${izq} y=${alto - 4}>${fechaCorta(s.inicio)}</text>
      <text class="eje-texto" x=${ancho - der} y=${alto - 4} text-anchor="end">${fechaCorta(s.fin)}</text>
      ${hoy >= 0 && html`<g><line class="hoy" x1=${x(hoy)} x2=${x(hoy)} y1=${arriba} y2=${alto - abajo} /><text class="eje-texto" x=${x(hoy)} y=${arriba - 5} text-anchor="middle">hoy</text></g>`}
      <polyline class="ideal" points=${linea('ideal')} />
      <polyline class="real" points=${linea('real')} style=${`stroke:var(--c-${s.color})`} />
      ${reales.map(p => html`<circle key=${'p' + p.i} class="punto" cx=${x(p.i)} cy=${y(p.real)} r="4" style=${`fill:var(--c-${s.color})`} />`)}
      ${ultimo && ultimo.fecha && html`<text class="valor" x=${Math.min(x(ultimo.i), ancho - der - 4)} y=${y(ultimo.real) < arriba + 14 ? y(ultimo.real) + 18 : y(ultimo.real) - 9} text-anchor=${ultimo.i > n - 3 ? 'end' : 'middle'}>${numUY(ultimo.real)}</text>`}
      ${b.puntos.map((p, i) => html`<rect key=${'z' + i} class="zona" tabindex="0" aria-label=${tip(p)} data-tip=${tip(p)} x=${x(i) - tramo / 2} y=${arriba} width=${tramo} height=${alto - arriba - abajo} />`)}
    </svg>
    <p class="an-leyenda"><span class="sc-ley"><i class="ideal-muestra"></i>Ideal (solo días hábiles)</span><span class="sc-ley" style=${`--sp:var(--c-${s.color})`}><i></i>Lo que falta</span></p>
  </div>`;
}

function TablaBurndown({ s, ctx }) {
  const b = datosBurndown(s, ctx);
  if (!b.total) return null;
  return html`<details class="an-tabla"><summary>Ver los datos día por día</summary>
    <div class="an-tabla-env"><table>
      <thead><tr><th scope="col">Día</th><th scope="col">Se cerraron</th><th scope="col">Faltan</th><th scope="col">Ideal</th></tr></thead>
      <tbody>${b.puntos.filter(p => p.fecha).map(p => html`<tr key=${p.fecha} class=${p.habil ? '' : 'no-habil'}>
        <th scope="row">${DIAS[aFecha(p.fecha).getDay()].slice(0, 3)} ${fechaCorta(p.fecha)}</th>
        <td>${p.real == null ? '—' : numUY(p.cerrados)}</td><td>${p.real == null ? '—' : numUY(p.real)}</td><td>${numUY(unDecimal(p.ideal))}</td>
      </tr>`)}</tbody>
    </table></div>
  </details>`;
}

/* ----- La sección ----- */
// Acá solo cuentan las tareas con la etiqueta «Scrum». De las reuniones solo cuentan las ceremonias Scrum;
// del resto de las horas se sacan las cargadas en otras tareas y se quedan las que no tienen tarea.
const conEtiquetaScrum = t => (t.etiquetas || []).includes('scrum');
function contextoScrum(ctx) {
  const horas = ctx.horas.filter(r => esCeremonia(r.trabajo)
    || (!esReunionReg(r, ctx) && (!ctx.porId.has(r.tarea) || conEtiquetaScrum(ctx.porId.get(r.tarea)))));
  const horasPorTarea = new Map();
  for (const r of horas) if (r.tarea) horasPorTarea.set(r.tarea, (horasPorTarea.get(r.tarea) || 0) + (r.minutos || 0));
  return { ...ctx, tareas: ctx.tareas.filter(conEtiquetaScrum), horas, horasPorTarea };
}

function VistaAnalisis({ ctx: todo, e, alAbrir, alIrAScrum }) {
  const ctx = contextoScrum(todo);
  const [sel, setSel] = useState(null);
  if (!e.cargado.sprints) return html`<div class="cargando"><${Isotipo} t=${48} /><p>Cargando los sprints…</p></div>`;
  const actual = ctx.sprints.find(s => ctx.hoy >= s.inicio && ctx.hoy <= s.fin)
    || ctx.sprints.find(s => s.inicio > ctx.hoy) || ctx.sprints[ctx.sprints.length - 1];
  const s = ctx.sprintsPorId.get(sel) || actual;
  if (!s) return html`<div class="vista"><div class="vista-cab"><div><h2>Análisis Scrum</h2></div></div>
    <div class="vacio-vista"><${Icono} n="calendario" t=${28} /><p>Todavía no hay sprints. Cuando se creen en la sección Scrum, acá aparecen el burndown y las métricas.</p><button class="btn" onClick=${alIrAScrum}>Ir a Scrum</button></div></div>`;
  const m = metricasSprint(s, ctx);
  const v = velocidades(ctx);
  const max = Math.max(1, ...v.lista.map(x => Math.max(x.puntos, x.hechos)));
  const falta = diasEntre(ctx.hoy, s.inicio);
  const momentoSprint = m.estado === 'futuro' ? `Empieza ${falta === 1 ? 'mañana' : `en ${falta} días`}`
    : m.estado === 'terminado' ? 'Terminado' : `En curso · quedan ${m.restantes} día${m.restantes === 1 ? '' : 's'} hábil${m.restantes === 1 ? '' : 'es'} (con hoy)`;
  const desvio = unDecimal(m.desvio);
  const ritmoMal = m.estado === 'en-curso' && desvio > 0;
  const dato = (titulo, valor, nota, clase = '') => html`<div class="an-dato"><dt>${titulo}</dt><dd class=${clase}>${valor}</dd><p>${nota}</p></div>`;
  const lista = (titulo, tareas) => tareas.length > 0 && html`<li><strong>${titulo}:</strong> ${tareas.map((t, i) => html`${i ? ', ' : ''}<button class="btn-link" title=${t.titulo} onClick=${() => alAbrir(t.id)}>${codigo(t, ctx)}</button>`)}</li>`;
  // Están en el sprint pero les falta la etiqueta: se avisa, para que no desaparezcan sin que se note
  const sinEtiqueta = todo.tareas.filter(t => !conEtiquetaScrum(t) && (t.etiquetas || []).includes(s.id) && (!t.archivada || esHecha(t, todo)));
  const porMoscow = MOSCOW.map(x => { const l = m.tareas.filter(t => t.moscow === x.id); return { x, total: l.length, hechas: l.filter(t => m.hechas.includes(t)).length }; }).filter(x => x.total);

  return html`<div class="vista">
    <div class="vista-cab">
      <div><h2>Análisis Scrum</h2><p>${s.nombre} · ${fechaLarga(s.inicio)} – ${fechaLarga(s.fin)} · ${momentoSprint}</p></div>
      <label class="an-elegir">Sprint
        <select class="entrada" id="an-sprint" value=${s.id} onChange=${ev => setSel(ev.target.value)}>${ctx.sprints.map(x => html`<option key=${x.id} value=${x.id}>${x.nombre}</option>`)}</select>
      </label>
    </div>

    <p class="tenue">Solo cuentan las tareas con la etiqueta «Scrum». De las reuniones solo cuentan las de «Ceremonia Scrum»; las horas cargadas en otras tareas tampoco cuentan.</p>
    ${sinEtiqueta.length > 0 && html`<div class="banner alerta"><${Icono} n="candado" /><span><strong>${sinEtiqueta.length === 1 ? '1 tarea del sprint no tiene' : `${sinEtiqueta.length} tareas del sprint no tienen`} la etiqueta Scrum y no se ${sinEtiqueta.length === 1 ? 'cuenta' : 'cuentan'}:</strong> ${sinEtiqueta.map((t, i) => html`${i ? ', ' : ''}<button key=${t.id} class="btn-link" title=${t.titulo} onClick=${() => alAbrir(t.id)}>${codigo(t, ctx)}</button>`)}.</span></div>`}

    <${MetricasSQA} s=${s} ctx=${ctx} alAbrir=${alAbrir} />

    <div class="an-apoyo"><h3>Apoyo al seguimiento diario</h3><p class="tenue">No son métricas oficiales: el burndown y estas cifras sirven para el día a día. Acá «hecho» es todo lo que está en Hecho.</p></div>

    <dl class="an-datos">
      ${dato('Puntos hechos', `${numUY(m.puntosHechos)} de ${numUY(m.puntos)}`, m.puntos ? `${Math.round(m.puntosHechos / m.puntos * 100)} % de los puntos del sprint` : 'El sprint no tiene puntos todavía')}
      ${dato('Faltan', puntosTxt(m.faltan), `${m.tareas.length - m.hechas.length} de ${m.tareas.length} tarea${m.tareas.length === 1 ? '' : 's'} sin terminar`)}
      ${m.estado === 'en-curso' && m.puntos > 0
        ? dato('Contra la ideal', desvio > 0 ? `${numUY(desvio)} atrás` : desvio < 0 ? `${numUY(-desvio)} adelante` : 'En línea', 'Puntos, comparado con la ideal al empezar hoy', desvio > 0 ? 'sc-alerta' : '')
        : dato('Contra la ideal', '—', m.estado === 'futuro' ? 'Se compara cuando empiece' : m.estado === 'terminado' ? (m.faltan ? `Cerró con ${puntosTxt(m.faltan)} sin terminar` : 'Cerró completo') : 'Sin puntos para comparar')}
      ${dato('Ritmo necesario', m.estado !== 'terminado' && m.ritmo != null && m.puntos ? numUY(unDecimal(m.ritmo)) : '—', 'Puntos por día hábil para llegar', ritmoMal ? 'sc-alerta' : '')}
      ${dato('Velocidad promedio', v.media == null ? '—' : puntosTxt(unDecimal(v.media)), v.media == null ? 'Aparece al terminar el primer sprint' : `Puntos que cumplen la DoD, promedio de ${v.cerrados} sprint${v.cerrados === 1 ? '' : 's'} terminado${v.cerrados === 1 ? '' : 's'}`)}
      ${dato('De creada a hecha', m.demora == null ? '—' : `${numUY(unDecimal(m.demora))} días`, 'Promedio de las terminadas en este sprint')}
    </dl>

    <section class="seccion">
      <div class="seccion-cab"><h3>Burndown de ${s.corto}</h3><span class="mono tenue">Puntos que faltan, día por día</span></div>
      <${GraficoBurndown} s=${s} ctx=${ctx} />
      <${TablaBurndown} s=${s} ctx=${ctx} />
      <p class="tenue">Cuenta las tareas que hoy están en el sprint: si se suma o se saca una a mitad de camino, la línea se recalcula desde el primer día.</p>
    </section>

    <div class="an-dos">
      <section class="seccion">
        <div class="seccion-cab"><h3>Velocidad por sprint</h3><span class="mono tenue">Puntos</span></div>
        <ul class="an-vel">${v.lista.map(x => html`<li key=${x.s.id} class=${x.s.id === s.id ? 'elegido' : ''}>
          <button class="btn-link" onClick=${() => setSel(x.s.id)}>${x.s.corto}</button>
          <span class="an-barra" tabindex="0" data-tip=${`${x.s.nombre}: ${numUY(x.hechos)} con DoD de ${numUY(x.puntos)} comprometidos`}>
            <span class="comprometido" style=${`width:${x.puntos / max * 100}%`}></span><span class="hecho" style=${`width:${x.hechos / max * 100}%`}></span>
          </span>
          <span class="mono">${numUY(x.hechos)}/${numUY(x.puntos)}${x.terminado ? '' : html` <span class="tenue">${x.s.inicio > ctx.hoy ? 'por venir' : 'en curso'}</span>`}</span>
        </li>`)}</ul>
        <p class="an-leyenda"><span class="sc-ley an-ley-comp"><i></i>Comprometido</span><span class="sc-ley an-ley-hecho"><i></i>Terminado con DoD</span></p>
      </section>

      <section class="seccion">
        <div class="seccion-cab"><h3>Estado del sprint</h3></div>
        <dl class="sc-datos">
          <div><dt>En curso</dt><dd>${m.enCurso.length}</dd></div>
          <div><dt>En revisión</dt><dd>${m.enRevision.length}</dd></div>
          <div><dt>Bloqueadas</dt><dd class=${m.bloqueadas.length ? 'sc-alerta' : ''}>${m.bloqueadas.length}</dd></div>
          <div><dt>Sin estimar</dt><dd class=${m.sinEstimar ? 'sc-alerta' : ''}>${m.sinEstimar}</dd></div>
          ${porMoscow.map(x => html`<div key=${x.x.id}><dt>${x.x.nombre} hechas</dt><dd>${x.hechas}/${x.total}</dd></div>`)}
        </dl>
        ${(m.bloqueadas.length > 0 || m.sinDoR.length > 0 || m.sinEstimar > 0) && html`<ul class="an-atencion">
          ${lista('Bloqueadas', m.bloqueadas)}
          ${lista('Sin estimar', m.tareas.filter(t => !tieneEstimacion(t)))}
          ${lista('Con la DoR incompleta', m.sinDoR)}
        </ul>`}
      </section>
    </div>
  </div>`;
}
