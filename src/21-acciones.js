
/* ===== Escrituras con manejo de errores ===== */
async function conManejo(promesa) {
  try { await promesa; return true; }
  catch (e) {
    const code = e && e.code;
    console.error('Error al guardar', e);
    if (code === 'invalid_argument' && estado.modo === 'nube' && estado.puedeEscribir !== true) {
      estado.puedeEscribir = false; notificar();
      avisar('No tenés permiso para editar este tablero. Pedile a quien lo creó que te invite con permiso de edición.', 'error');
    } else if (code === 'quota_exceeded') {
      avisar('El tablero llegó al máximo de documentos. Borrá tareas o comentarios viejos para seguir.', 'error');
    } else if (code === 'revoked' || code === 'not_granted') {
      estado.errorConexion = true; notificar();
    } else {
      avisar('No se pudo guardar el cambio. Revisá tu conexión y probá de nuevo.', 'error');
    }
    return false;
  }
}
const yo = () => resolverYo(estado);
const esFinal = colId => { const cfg = estado.config || CONFIG_BASE; const f = cfg.columnas.find(c => c.final) || cfg.columnas[cfg.columnas.length - 1]; return f && f.id === colId; };
// La columna de revisión es la que está justo antes de la final (En revisión)
const esRevision = colId => {
  const cfg = estado.config || CONFIG_BASE;
  const i = cfg.columnas.findIndex(c => c.final), fin = i >= 0 ? i : cfg.columnas.length - 1;
  return fin > 0 && cfg.columnas[fin - 1].id === colId;
};
// La columna "En curso" es la que está justo antes de la de revisión
const columnaEnCurso = () => {
  const cfg = estado.config || CONFIG_BASE;
  const i = cfg.columnas.findIndex(c => c.final), fin = i >= 0 ? i : cfg.columnas.length - 1;
  return fin > 1 ? cfg.columnas[fin - 2] : null;
};
// Regla del equipo: ninguna tarea pasa a En curso sin estimación en puntos
const tieneEstimacion = t => Number(t.estimacion) > 0;
const avisoSinEstimar = (t, col) => `${(estado.config || CONFIG_BASE).prefijo}-${t.numero ?? '?'} necesita una estimación en puntos antes de pasar a ${col.nombre}. Estimala en el detalle de la tarea.`;
const indiceColumna = colId => (estado.config || CONFIG_BASE).columnas.findIndex(c => c.id === colId);
// Responsables que todavía no dieron el OK (solo cuenta si hay 2 o más)
const faltanOk = t => {
  const asig = (t.asignados || []).filter(id => estado.integrantes.has(id));
  if (asig.length < 2) return [];
  const ok = t.aprobaciones || [];
  return asig.filter(id => !ok.includes(id));
};
const nombreColumna = colId => { const cfg = estado.config || CONFIG_BASE; const c = cfg.columnas.find(x => x.id === colId); return c ? c.nombre : 'otra columna'; };
const nombreMiembro = id => { const m = estado.integrantes.get(id); return m ? m.nombre : 'alguien'; };
const tareaPorId = id => { const t = estado.tareas.get(id); return t ? { ...t, id } : null; };
function tareasDeColumna(colId, excepto) {
  const l = [];
  for (const [id, t] of estado.tareas) if (t.columna === colId && !t.archivada && id !== excepto) l.push({ ...t, id });
  return ordenar(l);
}

const acciones = {
  async crearTarea(c) {
    const cfg = estado.config || CONFIG_BASE;
    const id = backend.nuevoId('tareas');
    let maxNum = 0;
    for (const t of estado.tareas.values()) if (t.numero > maxNum) maxNum = t.numero;
    let numero = maxNum + 1;
    try { numero = await backend.siguienteNumero(maxNum); } catch (_) {}
    const columna = c.columna && cfg.columnas.some(x => x.id === c.columna) ? c.columna : (cfg.columnas.find(x => x.id !== 'ideas') || cfg.columnas[0]).id;
    const enCursoCol = columnaEnCurso();
    if (enCursoCol && columna === enCursoCol.id && !tieneEstimacion(c)) {
      avisar(`Para crear una tarea directo en ${enCursoCol.nombre} tiene que tener estimación en puntos. Elegí la estimación o creala en otra columna.`, 'error');
      return null;
    }
    if (columna === 'listo') {
      avisar('Una tarea nueva no puede crearse en Listo: primero tiene que cumplir la Definition of Ready. Creala en otra columna y pasala a Listo desde el detalle.', 'error');
      return null;
    }
    if (esFinal(columna) && esTareaScrum(c)) {
      avisar(`Una tarea de Scrum nueva no puede crearse en ${nombreColumna(columna)}: primero tiene que cumplir la Definition of Done.`, 'error');
      return null;
    }
    const enCol = tareasDeColumna(columna);
    const orden = enCol.length ? enCol[enCol.length - 1].orden + 1024 : 1024;
    const ahora = ahoraISO();
    const t = {
      numero, titulo: c.titulo.trim(), descripcion: c.descripcion || '', tipo: c.tipo || 'tarea', columna, orden,
      // Las etiquetas Sprint no se heredan ni se crean sueltas: exigen DoR (ver asignarSprint)
      asignados: c.asignados || [], etiquetas: (c.etiquetas || []).filter(x => !ES_ID_SPRINT.test(x)), prioridad: c.prioridad || 'media',
      moscow: c.moscow || null, rf: c.rf || '', demo: c.demo || '', spike: c.spike || null, bug: c.bug || null,
      vence: c.vence || null, faseRoadmap: c.faseRoadmap || null, estimacion: c.estimacion != null && c.estimacion !== '' ? Number(c.estimacion) : null, hito: c.hito || null,
      subtareas: c.subtareas || [], criterios: c.criterios || [], enlaces: c.enlaces || [], dependeDe: [],
      bloqueada: false, motivoBloqueo: '', creadaPor: yo(), creadaEn: ahora, actualizadaEn: ahora, entroEnColumna: ahora,
      terminadaEn: esFinal(columna) ? ahora : null, archivada: false,
      historial: [{ en: ahora, quien: yo(), que: c.que || 'creó la tarea' }],
    };
    const ok = await conManejo(backend.crear('tareas/' + id, t));
    return ok ? { id, numero } : null;
  },
  actualizarTarea(id, cambios, que) {
    const t = estado.tareas.get(id);
    if (!t) return Promise.resolve(false);
    // Regla de la DoR: la etiqueta Sprint solo se pone (o saca) desde Scrum, con permiso y con la tarea lista
    if (cambios.etiquetas) {
      const motivo = motivoSprintBloqueado({ ...t, id }, cambios.etiquetas);
      if (motivo) { avisar(motivo, 'error'); notificar(); return Promise.resolve(false); }
    }
    const ahora = ahoraISO();
    const data = { ...cambios, actualizadaEn: ahora };
    if (que) data.historial = [...(t.historial || []), { en: ahora, quien: yo(), que }].slice(-40);
    return conManejo(backend.actualizar('tareas/' + id, data));
  },
  moverTarea(id, colId, orden, extra = {}) {
    const t = estado.tareas.get(id);
    if (!t) return Promise.resolve(false);
    const cambios = { orden, ...extra };
    let que = extra.__que || null;
    delete cambios.__que;
    if (colId && colId !== t.columna) {
      // No pasa a la columna final si faltan OK de algún responsable
      if (esFinal(colId)) {
        // Si tiene un único responsable, solo esa persona la pasa de revisión a la final
        const unicos = (t.asignados || []).filter(a => estado.integrantes.has(a));
        if (esRevision(t.columna) && unicos.length === 1 && unicos[0] !== yo()) {
          avisar(`Solo ${nombreMiembro(unicos[0])}, que es quien la tiene a cargo, puede pasarla a ${nombreColumna(colId)}.`, 'error');
          notificar();
          return Promise.resolve(false);
        }
        // No pasa a la columna final con subtareas sin tildar
        const sinTildar = (t.subtareas || []).filter(s => !s.hecho);
        if (sinTildar.length) {
          avisar(`Para pasarla a ${nombreColumna(colId)} falta tildar ${sinTildar.length === 1 ? '1 subtarea' : sinTildar.length + ' subtareas'}: ${sinTildar.slice(0, 2).map(s => '«' + s.texto + '»').join(', ')}${sinTildar.length > 2 ? ' y ' + (sinTildar.length - 2) + ' más' : ''}. Se tildan en el detalle de la tarea.`, 'error');
          notificar();
          return Promise.resolve(false);
        }
        const faltan = faltanOk(t);
        if (faltan.length) {
          avisar(`Para pasarla a ${nombreColumna(colId)} falta el OK de ${faltan.map(nombreMiembro).join(', ')}. Cada uno lo da en el detalle de la tarea, en ${(estado.config || CONFIG_BASE).columnas.find(c => esRevision(c.id))?.nombre || 'revisión'}.`, 'error');
          return Promise.resolve(false);
        }
        // Las tareas de Scrum, además, tienen que cumplir la Definition of Done (o tener una excepción aprobada)
        const sinDoD = motivoDoDBloqueado({ ...t, ...extra, id });
        if (sinDoD) { avisar(sinDoD, 'error'); notificar(); return Promise.resolve(false); }
      }
      // No pasa a En curso sin estimación en puntos
      const enCursoCol = columnaEnCurso();
      if (enCursoCol && colId === enCursoCol.id && !tieneEstimacion(t)) {
        avisar(avisoSinEstimar({ ...t, id }, enCursoCol), 'error');
        notificar(); // vuelve a dibujar el selector de estado en su valor real
        return Promise.resolve(false);
      }
      // Pasar a Listo es decisión del Product Owner y exige cumplir la DoR; al salir hacia atrás se pierde el «Listo»
      if (colId === 'listo') {
        const motivo = motivoListoBloqueado({ ...t, id });
        if (motivo) { avisar(motivo, 'error'); notificar(); return Promise.resolve(false); }
        if (esTareaScrum(t)) {
          cambios.dorOk = { por: yo(), en: ahoraISO() };
          extra.__que = extra.__que || 'la marcó como Listo: cumple la Definition of Ready';
          que = extra.__que;
        }
      } else if (t.columna === 'listo' && indiceColumna(colId) < indiceColumna('listo')) cambios.dorOk = null;
      // Cada vez que cambia a otra columna que no es la final, los OK empiezan de cero
      if (!esFinal(colId) && (t.aprobaciones || []).length) cambios.aprobaciones = [];
      if (t.rever) cambios.rever = null; // los pedidos de rever valen solo mientras sigue en revisión
      const ahora = ahoraISO();
      cambios.columna = colId; cambios.entroEnColumna = ahora; cambios.terminadaEn = esFinal(colId) ? ahora : null;
      que = extra.__que || `la movió a ${nombreColumna(colId)}`;
      // Quien la pasa a revisión desde antes (En curso) ya deja su OK, si es responsable
      const yoId = yo();
      if (esRevision(colId) && indiceColumna(t.columna) < indiceColumna(colId) && yoId && (t.asignados || []).includes(yoId)) {
        cambios.aprobaciones = [yoId];
        que += ' y dio su OK';
      }
      const cfg = estado.config || CONFIG_BASE;
      const col = cfg.columnas.find(c => c.id === colId);
      const n = tareasDeColumna(colId, id).length + 1;
      if (col && col.limiteWip && n > col.limiteWip) avisar(`${col.nombre} pasó su límite: ${n} de ${col.limiteWip} tareas.`, 'info');
    }
    return acciones.actualizarTarea(id, cambios, que);
  },
  // Deja la tarea al final de una columna
  moverAlFinal(id, colId) {
    const l = tareasDeColumna(colId, id);
    return acciones.moverTarea(id, colId, l.length ? l[l.length - 1].orden + 1024 : 1024);
  },
  async renumerar(colId, idsEnOrden) {
    for (let i = 0; i < idsEnOrden.length; i++) await backend.actualizar('tareas/' + idsEnOrden[i], { orden: (i + 1) * 1024 }).catch(() => {});
  },
  async duplicar(id) {
    const t = tareaPorId(id);
    if (!t) return null;
    const r = await acciones.crearTarea({
      ...t, columna: t.columna === 'listo' ? null : t.columna, titulo: t.titulo + ' (copia)', que: `la duplicó de ${estado.config?.prefijo || 'FIN'}-${t.numero}`,
      subtareas: (t.subtareas || []).map(x => ({ ...x, hecho: false })), criterios: (t.criterios || []).map(x => ({ ...x, hecho: false })),
    });
    if (r) avisar(`Creaste la copia ${(estado.config || CONFIG_BASE).prefijo}-${r.numero}.`);
    return r;
  },
  darOk(id, dar) {
    const t = estado.tareas.get(id), yoId = yo();
    if (!t || !yoId) return Promise.resolve(false);
    const ok = (t.aprobaciones || []).filter(x => x !== yoId);
    if (dar) ok.push(yoId);
    const cambios = { aprobaciones: ok };
    if (dar && t.rever && t.rever[yoId]) cambios.rever = { ...t.rever, [yoId]: null };
    return acciones.actualizarTarea(id, cambios, dar ? 'dio el OK' : 'retiró su OK');
  },
  // «Rever»: le quita el OK a un responsable, deja anotado qué revisar y le avisa por email
  async pedirRever(id, quienId, motivo) {
    const t = estado.tareas.get(id), yoId = yo();
    if (!t || !yoId || quienId === yoId) return false;
    const texto = (motivo || '').trim().slice(0, 500);
    const nombre = nombreMiembro(quienId);
    const ok = await acciones.actualizarTarea(id, {
      aprobaciones: (t.aprobaciones || []).filter(x => x !== quienId),
      rever: { ...(t.rever || {}), [quienId]: { por: yoId, en: ahoraISO(), motivo: texto } },
    }, `le pidió a ${nombre} que la revea`);
    if (!ok) return false;
    if (texto) await acciones.comentar(id, `Para rever (${nombre}): ${texto}`);
    if (extensiones.avisarRever) await extensiones.avisarRever(id, quienId, texto);
    else avisar(`Quedó pedido que ${nombre} la revea. El email solo se manda desde la versión web.`, 'info');
    return true;
  },
  archivar(id, archivar) { return acciones.actualizarTarea(id, { archivada: archivar }, archivar ? 'la archivó' : 'la sacó del archivo'); },
  async eliminarTarea(id) {
    const ok = await conManejo(backend.borrar('tareas/' + id));
    if (!ok) return false;
    for (const [cid, c] of estado.comentarios) if (c.tareaId === id) await backend.borrar('comentarios/' + cid).catch(() => {});
    return true;
  },
  comentar(tareaId, texto) {
    const id = backend.nuevoId('comentarios');
    return conManejo(backend.crear('comentarios/' + id, { tareaId, autor: yo(), texto, en: ahoraISO() }));
  },
  borrarComentario(id) { return conManejo(backend.borrar('comentarios/' + id)); },
  guardarConfig(cfg) { return conManejo(backend.crear('tablero/config', cfg)); },
  async guardarIntegrante(id, datos) {
    if (id) return (await conManejo(backend.actualizar('integrantes/' + id, datos))) ? id : null;
    const nid = backend.nuevoId('integrantes');
    const ok = await conManejo(backend.crear('integrantes/' + nid, { userId: null, ...datos, creadoEn: ahoraISO() }));
    return ok ? nid : null;
  },
  async borrarIntegrante(id) {
    const ok = await conManejo(backend.borrar('integrantes/' + id));
    if (!ok) return false;
    for (const [tid, t] of estado.tareas) {
      if ((t.asignados || []).includes(id)) await backend.actualizar('tareas/' + tid, { asignados: t.asignados.filter(x => x !== id) }).catch(() => {});
    }
    if (estado.yoId === id) { estado.yoId = null; guardar('finora-yo', ''); }
    return true;
  },
  async sumarme(datos) {
    const id = await acciones.guardarIntegrante(null, { ...datos, userId: estado.userId || null });
    if (id) { estado.yoId = id; guardar('finora-yo', id); notificar(); avisar(`¡Listo, ${datos.nombre}! Ya sos parte del tablero.`); }
    return id;
  },
  async soyYo(id) {
    estado.yoId = id; guardar('finora-yo', id);
    const m = estado.integrantes.get(id);
    if (estado.userId && m && !m.userId) await conManejo(backend.actualizar('integrantes/' + id, { userId: estado.userId }));
    notificar();
  },
  async dejarDeSerYo() {
    const id = yo();
    const m = id && estado.integrantes.get(id);
    if (m && estado.userId && m.userId === estado.userId) await conManejo(backend.actualizar('integrantes/' + id, { userId: null }));
    estado.yoId = null; guardar('finora-yo', ''); notificar();
  },
  async guardarHito(id, datos) {
    if (id) return conManejo(backend.actualizar('hitos/' + id, datos));
    return conManejo(backend.crear('hitos/' + backend.nuevoId('hitos'), { ...datos, creadoEn: ahoraISO() }));
  },
  async borrarHito(id) {
    const ok = await conManejo(backend.borrar('hitos/' + id));
    if (!ok) return false;
    for (const [tid, t] of estado.tareas) if (t.hito === id) await backend.actualizar('tareas/' + tid, { hito: null }).catch(() => {});
    return true;
  },
};

/* ===== Respaldo: exportar e importar ===== */
function respaldoJSON() {
  const obj = m => Object.fromEntries([...m]);
  return JSON.stringify({
    app: 'tablero-finora', version: 1, exportado: ahoraISO(), config: estado.config || CONFIG_BASE,
    integrantes: obj(estado.integrantes), tareas: obj(estado.tareas), comentarios: obj(estado.comentarios), hitos: obj(estado.hitos),
    horas: obj(estado.horas), disponibilidad: obj(estado.disponibilidad), ausencias: obj(estado.ausencias), fechas: obj(estado.fechas),
    roadmap: obj(estado.roadmap), roadmapFases: obj(estado.roadmapFases), roadmapItems: obj(estado.roadmapItems), roadmapPeriodos: obj(estado.roadmapPeriodos), sprints: obj(estado.sprints), scrum: obj(estado.scrum),
  }, null, 2);
}
function tareasCSV(ctx) {
  const esc = v => { const s = v == null ? '' : String(v); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const filas = [['Código', 'Título', 'Estado', 'Tipo', 'Prioridad', 'Responsables', 'Etiquetas', 'Vence', 'Puntos', 'Hito', 'Fase del roadmap', 'MoSCoW', 'Sprint', 'Bloqueada', 'Archivada', 'Creada', 'Terminada', 'Descripción']];
  const lista = [...ctx.tareas].sort((a, b) => (a.numero || 0) - (b.numero || 0));
  for (const t of lista) {
    filas.push([
      codigo(t, ctx), t.titulo, ctx.colPorId.get(t.columna)?.nombre || '', TIPO[t.tipo]?.nombre || '', PRIORIDAD[t.prioridad]?.nombre || '',
      (t.asignados || []).map(id => nombreDe(id, ctx)).join(', '), (t.etiquetas || []).map(id => ctx.etiquetasPorId.get(id)?.nombre).filter(Boolean).join(', '),
      t.vence ? fechaNum(t.vence) : '', t.estimacion ?? '', t.hito ? ctx.hitosPorId.get(t.hito)?.nombre || '' : '', t.faseRoadmap ? ctx.fasesRoadmapPorId.get(t.faseRoadmap)?.nombre || '' : '',
      MOSCOW_POR_ID[t.moscow]?.nombre || '', sprintDe(t, ctx)?.nombre || '',
      estaBloqueada(t, ctx) ? 'Sí' : 'No', t.archivada ? 'Sí' : 'No', t.creadaEn ? fechaNum(isoDe(new Date(t.creadaEn))) : '',
      t.terminadaEn ? fechaNum(isoDe(new Date(t.terminadaEn))) : '', t.descripcion || '',
    ]);
  }
  // Punto y coma: Excel en español (Uruguay) usa ; como separador de listas
  return '﻿' + filas.map(f => f.map(esc).join(';')).join('\r\n');
}
const puedeDescargar = () => !!estado.descargas || !window.claude;
async function guardarArchivo(nombre, contenido, mime) {
  if (estado.descargas) {
    try { await estado.descargas.save({ filename: nombre, data: contenido }); avisar('Archivo guardado.'); }
    catch (err) { if (!err || err.code !== 'declined') avisar('No se pudo guardar el archivo en esta vista.', 'error'); }
    return;
  }
  if (!window.claude) {
    const url = URL.createObjectURL(new Blob([contenido], { type: mime }));
    const a = document.createElement('a');
    a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return;
  }
  avisar('Descargar archivos no está disponible en esta vista.', 'error');
}
function validarRespaldo(datos) {
  if (!datos || datos.app !== 'tablero-finora') throw new Error('El archivo no es un respaldo del Tablero Finora.');
  const ops = [];
  if (datos.config && Array.isArray(datos.config.columnas)) ops.push(['tablero/config', datos.config]);
  for (const col of ['integrantes', 'hitos', 'tareas', 'comentarios', 'horas', 'disponibilidad', 'ausencias', 'fechas', 'roadmap', 'roadmapFases', 'roadmapItems', 'roadmapPeriodos', 'sprints', 'scrum']) {
    for (const [id, d] of Object.entries(datos[col] || {})) {
      if (ID_VALIDO.test(id) && d && typeof d === 'object' && !Array.isArray(d)) ops.push([`${col}/${id}`, d]);
    }
  }
  return ops;
}
async function importarRespaldo(ops, alProgresar) {
  for (let i = 0; i < ops.length; i++) {
    await backend.crear(ops[i][0], ops[i][1]);
    alProgresar(i + 1, ops.length);
  }
}

/* ===== Arranque: suscripciones y capacidades ===== */
const COLECCIONES = ['config', 'scrum', 'sprints', 'notas', 'integrantes', 'tareas', 'comentarios', 'hitos', 'horas', 'cronometros', 'disponibilidad', 'ausencias', 'fechas', 'roadmap', 'roadmapFases', 'roadmapItems', 'roadmapPeriodos'];
const subs = {};
function abrirSuscripcion(nombre) {
  if (subs[nombre]) { try { subs[nombre](); } catch (_) {} }
  const alError = err => {
    console.error('Suscripción', nombre, err);
    if (err && err.code === 'unavailable') { setTimeout(() => abrirSuscripcion(nombre), 1500 + Math.random() * 1500); return; }
    estado.errorConexion = true; notificar();
  };
  if (nombre === 'config') {
    subs.config = backend.observarDoc('tablero/config', d => {
      estado.config = d && Array.isArray(d.columnas) && d.columnas.length ? asegurarListo(d) : null;
      estado.cargado.config = true; notificar();
    }, alError);
  } else {
    subs[nombre] = backend.observarColeccion(nombre, m => { estado[nombre] = m; estado.cargado[nombre] = true; notificar(); }, alError);
  }
}
function usar(nombre) {
  const c = window.claude;
  if (!c || typeof c.use !== 'function') return Promise.resolve(null);
  return Promise.race([c.use(nombre).catch(() => null), dormir(12000).then(() => null)]);
}
async function iniciar() {
  const pUser = usar('user'), pRoom = usar('room'), pDescargas = usar('downloads');
  const db = await usar('db');
  backend = db ? crearBackendNube(db) : crearBackendLocal();
  estado.modo = backend.tipo;
  if (backend.tipo === 'local') estado.puedeEscribir = true;
  COLECCIONES.forEach(abrirSuscripcion);
  notificar();
  pUser.then(async user => {
    if (!user) return;
    const [id, puede] = await Promise.all([user.id().catch(() => null), user.can('data.write').catch(() => null)]);
    estado.userId = id;
    if (backend.tipo === 'nube') estado.puedeEscribir = puede;
    notificar();
  });
  pRoom.then(room => {
    if (!room) return;
    estado.room = room;
    room.onPeers(cambio => { estado.pares = cambio.peers; notificar(); }, () => { estado.pares = []; notificar(); });
    fijarPublicador(p => { room.presence(p).catch(() => {}); });
    notificar();
  });
  pDescargas.then(d => { estado.descargas = d; notificar(); });
}
