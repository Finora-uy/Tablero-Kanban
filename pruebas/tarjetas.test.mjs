import test from 'node:test';
import assert from 'node:assert/strict';
import { api, crearToken, doc, poner, preparar, sql, tarea } from './base.mjs';

const { ana, beto, caro } = await preparar();
const patch = (t, ruta, x) => api(t, 'PATCH', 'tarjetas/' + ruta, x);
const marca = { por: 'ana', en: '2026-01-01T00:00:00.000Z' };
const DOD = ['codigo', 'revision', 'pruebas', 'aceptacion', 'exactitud', 'explicabilidad', 'seguridad', 'documentacion', 'defectos', 'seguimiento'];
const dodSalvo = (...no) => ({ checks: Object.fromEntries(DOD.filter(x => !no.includes(x)).map(x => [x, ['revision', 'aceptacion'].includes(x) ? { ...marca, por: 'beto' } : marca])) });
const hora = (id, t) => poner('horas', id, { miembro: 'ana', inicio: '2026-01-02T12:00:00.000Z', fin: '2026-01-02T13:30:00.000Z', minutos: 90, fecha: '2026-01-02', tarea: t });

test('GET /tarjetas: resumen, filtros, fields y páginas', async () => {
  tarea(1, { asignados: ['ana'], vence: '2026-04-01', etiquetas: ['ia', 'sprint-1'] });
  tarea(2, { columna: 'en-curso', estimacion: 3 }); tarea(3, { asignados: ['ana', 'beto'] }); tarea(4, { archivada: true });
  const g = async q => (await api(ana.token, 'GET', 'tarjetas' + q)).d;
  assert.deepEqual((await g('?num=1')).items, [{ tarjeta: 'FIN-1', titulo: 'Tarjeta 1', estado: 'Por hacer', responsables: ['Ana'], vence: '2026-04-01' }]);
  const nums = async q => (await g(q)).items.map(x => x.tarjeta);
  assert.deepEqual(await nums(''), ['FIN-1', 'FIN-2', 'FIN-3']);
  assert.deepEqual(await nums('?responsable=beto'), ['FIN-3']);
  assert.deepEqual(await nums('?responsable=sin&estado=en%20curso'), ['FIN-2']);
  assert.deepEqual(await nums('?sprint=1'.replace('=1', '=sprint%201')), ['FIN-1']);
  assert.deepEqual(await nums('?etiqueta=ia'), ['FIN-1']);
  assert.deepEqual(await nums('?num=FIN-2..FIN-9'), ['FIN-2', 'FIN-3']);
  const p1 = await g('?limit=2&fields=estado');
  assert.deepEqual(p1, { items: [{ tarjeta: 'FIN-1', estado: 'Por hacer' }, { tarjeta: 'FIN-2', estado: 'En curso' }], cursor: 2 });
  assert.deepEqual(await g('?limit=2&fields=estado&cursor=2'), { items: [{ tarjeta: 'FIN-3', estado: 'Por hacer' }] });
  assert.equal((await g('?fields=nada')).error, 'campo_desconocido');
});
test('GET /tarjetas/{n}: completa, con PR y horas; 404 si no existe', async () => {
  tarea(10, { asignados: ['ana'], descripcion: 'Texto', criterios: [{ id: 'c1', texto: 'Uno', hecho: false }], dependeDe: ['t1'], dor: { checks: { formulacion: marca } }, dod: { checks: { pruebas: { ...marca, na: 'es un documento' } } } });
  hora('h10', 't10');
  sql(`insert into github_prs (numero, titulo, tareas, estado, revision) values (7, 'feat: x', '{10}', 'abierto', 'aprobado')`);
  const { d } = await api(ana.token, 'GET', 'tarjetas/fin-10');
  assert.deepEqual([d.desc, d.depende, d.horas, d.criterios], ['Texto', ['FIN-1'], { Ana: 1.5 }, [{ texto: 'Uno', ok: false }]]);
  assert.deepEqual(d.prs, [{ numero: 7, titulo: 'feat: x', estado: 'abierto', revision: 'aprobado' }]);
  assert.deepEqual([d.dor.ok, d.dod.na], [['formulacion'], { pruebas: 'es un documento' }]);
  assert.ok(!JSON.stringify(d).includes('null'));
  assert.equal((await api(ana.token, 'GET', 'tarjetas/FIN-999')).status, 404);
});
test('DoD: la Revisión la marca alguien que no es responsable; el resto, los responsables', async () => {
  tarea(20, { asignados: ['ana'] });
  for (const item of ['revision', 'aceptacion']) {
    const r = await patch(ana.token, 'FIN-20/dod/' + item, { ok: true });
    assert.deepEqual([r.status, r.d.error], [403, 'revision_ajena']);
    assert.deepEqual((await patch(beto.token, 'FIN-20/dod/' + item, { ok: true })).d, { ok: true });
  }
  assert.equal((await patch(beto.token, 'FIN-20/dod/codigo', { ok: true })).d.error, 'no_responsable');
  assert.deepEqual((await patch(ana.token, 'FIN-20/dod/pruebas', { na: 'No tiene cálculos' })).d, { ok: true });
  const { checks } = doc('tareas', 't20').dod;
  assert.deepEqual([checks.revision.por, checks.revision.origen, checks.pruebas.na], ['beto', 'api', 'No tiene cálculos']);
  assert.match((await patch(ana.token, 'FIN-20/dod/seguimiento', { ok: true })).d.falta, /horas/);
  assert.equal((await patch(ana.token, 'FIN-20/dod/pruebas', { na: ' ' })).d.error, 'falta_motivo');
});
test('DoR: tilda los manuales, no los automáticos ni los del spike', async () => {
  tarea(30, {}); tarea(31, { tipo: 'inv' });
  assert.deepEqual((await patch(ana.token, 'FIN-30/dor/formulacion', { ok: true })).d, { ok: true });
  assert.equal((await patch(ana.token, 'FIN-30/dor/estimacion', { ok: true })).d.error, 'item_automatico');
  assert.match((await patch(ana.token, 'FIN-30/dor/demo', { ok: true })).d.falta, /revisión/);
  assert.equal((await patch(ana.token, 'FIN-31/dor/pregunta', { ok: true })).d.error, 'item_automatico');
  await patch(ana.token, 'FIN-31', { spike: { pregunta: '¿Sirve?', tiempo: '8 h', salida: 'informe' } });
  assert.deepEqual((await api(ana.token, 'GET', 'tarjetas/31?fields=dor')).d, { dor: { ok: ['pregunta', 'tiempo', 'salida'] } });
  // Volver a tildar no cambia quién lo tildó
  await patch(beto.token, 'FIN-30/dor/formulacion', { ok: true });
  assert.equal(doc('tareas', 't30').dor.checks.formulacion.por, 'ana');
  await patch(beto.token, 'FIN-30/dor/formulacion', { ok: false });
  assert.equal(doc('tareas', 't30').dor.checks.formulacion, null);
});
test('criterios: por posición o todos; «No aplica» todavía no existe', async () => {
  tarea(40, { criterios: [{ id: 'a', texto: 'Uno', hecho: false }, { id: 'b', texto: 'Dos', hecho: false }] });
  const hechos = () => doc('tareas', 't40').criterios.map(x => x.hecho);
  await patch(ana.token, 'FIN-40/criterios/2', { ok: true }); assert.deepEqual(hechos(), [false, true]);
  await patch(ana.token, 'FIN-40/criterios/todos', { ok: true }); assert.deepEqual(hechos(), [true, true]);
  assert.equal((await patch(ana.token, 'FIN-40/criterios/9', { ok: true })).status, 404);
  const antes = doc('tareas', 't40');
  assert.equal((await patch(ana.token, 'FIN-40/criterios/1', { na: 'x' })).d.error, 'no_disponible');
  assert.deepEqual(doc('tareas', 't40'), antes);
});
test('estado: En curso pide puntos y pasar a revisión deja el OK, como en la interfaz', async () => {
  tarea(50, { asignados: ['ana'] });
  assert.equal((await patch(ana.token, 'FIN-50/estado', { estado: 'En curso' })).status, 422);
  tarea(50, { asignados: ['ana', 'beto'], estimacion: 3 });
  assert.deepEqual((await patch(ana.token, 'FIN-50/estado', { estado: 'en curso' })).d, { ok: true });
  await patch(ana.token, 'FIN-50/estado', { estado: 'En revisión' });
  const t = doc('tareas', 't50');
  assert.deepEqual([t.columna, t.aprobaciones, t.historial.at(-1).quien, t.historial.at(-1).origen], ['revision', ['ana'], 'ana', 'api']);
  // Falta el OK de Beto; con su OK, pasa
  assert.match((await patch(ana.token, 'FIN-50/estado', { estado: 'Hecho' })).d.detalle, /OK de Beto/);
  assert.equal((await patch(caro.token, 'FIN-50', { ok: true })).d.error, 'no_responsable');
  await patch(beto.token, 'FIN-50', { ok: true });
  assert.equal((await patch(ana.token, 'FIN-50/estado', { estado: 'Hecho' })).status, 200);
  assert.ok(doc('tareas', 't50').terminadaEn);
});
test('estado Hecho: exige la DoD en las de Scrum, y solo la mueve su único responsable', async () => {
  const base = { asignados: ['ana'], etiquetas: ['scrum'], columna: 'revision', estimacion: 2 };
  tarea(60, { ...base, dod: dodSalvo('pruebas') }); hora('h60', 't60');
  assert.match((await patch(ana.token, 'FIN-60/estado', { estado: 'Hecho' })).d.detalle, /Definition of Done: Pruebas/);
  await patch(ana.token, 'FIN-60/dod/pruebas', { ok: true });
  assert.equal((await patch(beto.token, 'FIN-60/estado', { estado: 'Hecho' })).status, 403);
  assert.equal((await patch(ana.token, 'FIN-60/estado', { estado: 'Hecho' })).status, 200);
  // Sin horas registradas, «Seguimiento» no se cumple
  tarea(61, { ...base, dod: dodSalvo() });
  assert.match((await patch(ana.token, 'FIN-61/estado', { estado: 'Hecho' })).d.detalle, /Seguimiento/);
});
test('Listo es del PO, y el sprint lo ponen el SM o el PO con la DoR cumplida', async () => {
  tarea(70, { tipo: 'inv', etiquetas: ['scrum'], spike: { pregunta: 'a', tiempo: '8 h', salida: 'informe' } });
  assert.equal((await patch(caro.token, 'FIN-70/estado', { estado: 'Listo' })).status, 403);
  assert.equal((await patch(beto.token, 'FIN-70', { sprint: 'Sprint 2' })).status, 422);
  assert.equal((await patch(beto.token, 'FIN-70/estado', { estado: 'Listo' })).status, 200);
  assert.equal((await patch(caro.token, 'FIN-70', { sprint: 'Sprint 2' })).status, 403);
  assert.equal((await patch(ana.token, 'FIN-70', { sprint: 'Sprint 2' })).status, 200);
  assert.deepEqual(doc('tareas', 't70').etiquetas, ['scrum', 'sprint-2']);
  // Cambiar etiquetas no saca el sprint
  await patch(caro.token, 'FIN-70', { etiquetas: ['Scrum', 'Seguridad'] });
  assert.deepEqual(doc('tareas', 't70').etiquetas, ['scrum', 'seguridad', 'sprint-2']);
});
test('PATCH de campos: con nombres, todo o nada', async () => {
  tarea(80); tarea(81, { dependeDe: ['t80'] });
  assert.deepEqual((await patch(ana.token, 'FIN-80', { responsables: ['Ana', 'beto'], vence: '2026-05-01', rf: 'RF-12', moscow: 'must', depende: ['FIN-1'], desc: 'Nueva', demo: 'Se abre' })).d, { ok: true });
  const t = doc('tareas', 't80');
  assert.deepEqual([t.asignados, t.vence, t.rf, t.moscow, t.dependeDe, t.descripcion, t.origen], [['ana', 'beto'], '2026-05-01', 'RF-12', 'must', ['t1'], 'Nueva', 'api']);
  assert.equal((await patch(ana.token, 'FIN-80', { depende: ['FIN-81'] })).d.error, 'dependencia_circular');
  assert.equal((await patch(caro.token, 'FIN-80', { vence: null, sprint: 'Sprint 1' })).status, 403);
  assert.equal(doc('tareas', 't80').vence, '2026-05-01');
  assert.equal((await patch(ana.token, 'FIN-80', { numero: 5 })).d.error, 'campo_desconocido');
});
test('cambios a la vez en la misma tarjeta no se pisan', async () => {
  tarea(90);
  const l = ['formulacion', 'dependencias', 'datos', 'diseno'];
  const r = await Promise.all(l.map(i => patch(ana.token, `FIN-90/dor/${i}`, { ok: true })));
  assert.deepEqual(r.map(x => x.status), [200, 200, 200, 200]);
  assert.deepEqual(Object.keys(doc('tareas', 't90').dor.checks).sort(), [...l].sort());
});
test('alcance insuficiente: 403', async () => {
  assert.equal((await patch(crearToken(ana.uid, ['horas']).token, 'FIN-1/dor/valor', { ok: true })).d.error, 'sin_alcance');
});

test('lote: 100 tarjetas de una vez, con respuesta corta', async () => {
  for (let n = 101; n <= 200; n++) if (n !== 150) tarea(n, { archivada: n === 151 });
  const r = await api(ana.token, 'POST', 'lote', { ops: [{ op: 'dor', tarjeta: 'FIN-101..200', item: 'formulacion,datos', ok: true }] });
  assert.deepEqual(r.d, { ok: 98, omitidas: 'FIN-150..151' });
  assert.equal(sql(`select count(*) from docs where data->'dor'->'checks'->'datos'->>'por' = 'ana' and (data->>'numero')::int between 101 and 200`), '98');
});
test('lote: una operación que falla no frena al resto, y los errores iguales van juntos', async () => {
  tarea(210, { asignados: ['ana'] }); tarea(211, { asignados: ['ana'] }); tarea(212, { asignados: ['beto'] });
  const h = { op: 'horas', fecha: '2026-06-01', desde: '09:00', hasta: '10:00' };
  const r = await api(ana.token, 'POST', 'lote', { ops: [h, { ...h, desde: '09:30' }, { op: 'dod', tarjeta: 'FIN-210..212', item: 'revision', ok: true }, { op: 'nada' }, { op: 'estado', tarjeta: 'FIN-999', estado: 'Hecho' }, { ...h, desde: '10:00', hasta: '11:00', tarea: 'FIN-210' }] });
  assert.equal(r.status, 200);
  assert.equal(r.d.ok, 3);
  assert.deepEqual(Object.keys(r.d.ids), ['0', '5']);
  assert.deepEqual(r.d.err.map(e => [e.i, e.error, e.tarjetas]), [[1, 'superpuesta', undefined], [2, 'revision_ajena', 'FIN-210..211'], [3, 'op_invalida', undefined], [4, 'tarjeta_inexistente', 'FIN-999']]);
  assert.equal(r.d.err[0].id, r.d.ids[0]);
});
test('lote: varias operaciones sobre la misma tarjeta se encadenan', async () => {
  tarea(220, { asignados: ['ana'], estimacion: 1 });
  const r = await api(ana.token, 'POST', 'lote', { ops: [{ op: 'tarjeta', tarjeta: 220, rf: 'RF-1' }, { op: 'estado', tarjeta: 220, estado: 'En curso' }, { op: 'dod', tarjeta: 220, item: 'codigo', ok: true }] });
  assert.deepEqual(r.d, { ok: 3 });
  const t = doc('tareas', 't220');
  assert.deepEqual([t.rf, t.columna, t.dod.checks.codigo.por, t.historial.length], ['RF-1', 'en-curso', 'ana', 2]);
});
test('lote: respeta el alcance de cada operación y la Idempotency-Key', async () => {
  const t = crearToken(ana.uid, ['horas']).token, x = { ops: [{ op: 'horas', fecha: '2026-06-02', desde: '09:00', hasta: '10:00' }, { op: 'dor', tarjeta: 1, item: 'valor', ok: true }] }, cab = { 'Idempotency-Key': 'lote-1' };
  const a = await api(t, 'POST', 'lote', x, cab), b = await api(t, 'POST', 'lote', x, cab);
  assert.deepEqual([a.d.ok, a.d.err[0].error], [1, 'sin_alcance']);
  assert.deepEqual(b.d, a.d);
});
test('una vista previa no cambia tarjetas', async () => {
  const antes = doc('tareas', 't1');
  process.env.VERCEL_ENV = 'preview';
  try {
    assert.equal((await patch(ana.token, 'FIN-1/dor/valor', { ok: true })).d.error, 'solo_produccion');
    assert.equal((await api(ana.token, 'POST', 'lote', { ops: [{ op: 'dor', tarjeta: 1, item: 'valor', ok: true }] })).status, 403);
  } finally { delete process.env.VERCEL_ENV; }
  assert.deepEqual(doc('tareas', 't1'), antes);
});
