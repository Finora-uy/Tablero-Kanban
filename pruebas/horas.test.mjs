import test from 'node:test';
import assert from 'node:assert/strict';
import { api, crearToken, doc, poner, preparar, sql, tarea } from './base.mjs';

const u = await preparar();
const { ana, beto } = u;
tarea(1, { etiquetas: ['ia'] });
tarea(267, { columna: 'hecho', terminadaEn: '2026-01-01T12:00:00.000Z' });
tarea(3, { archivada: true });
const dia = '2026-03-10';
const cargar = (t, x, cab) => api(t, 'POST', 'horas', { fecha: dia, ...x }, cab);
const cuantas = () => Number(sql(`select count(*) from docs where coleccion = 'horas'`));

test('carga una entrada con nombres humanos, en hora de Uruguay y a nombre de quien la hace', async () => {
  const r = await cargar(ana.token, { desde: '09:00', hasta: '10:30', desc: 'Repaso', etapa: 'sprint 2', trabajo: 'gestion', tarea: 'FIN-1' });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.d), ['id']);
  const h = doc('horas', r.d.id);
  assert.deepEqual([h.miembro, h.inicio, h.fin, h.minutos, h.fecha, h.etapa, h.trabajo, h.tarea, h.creadoPor, h.origen],
    ['ana', '2026-03-10T12:00:00.000Z', '2026-03-10T13:30:00.000Z', 90, dia, 'sprint-2', 'gestion', 't1', 'ana', 'api']);
  assert.equal(sql(`select actualizado_por from docs where id = '${r.d.id}'`), ana.uid);
});
test('superpuesta: 409 con el id que choca; pegada o de otro integrante, no', async () => {
  const r = await cargar(ana.token, { desde: '10:00', hasta: '11:00' });
  assert.equal(r.status, 409);
  assert.equal(r.d.error, 'superpuesta');
  assert.equal(doc('horas', r.d.id).miembro, 'ana');
  assert.equal((await cargar(ana.token, { desde: '10:30', hasta: '11:00' })).status, 200);
  assert.equal((await cargar(beto.token, { desde: '09:00', hasta: '10:00' })).status, 200);
});
test('dos cargas iguales a la vez: entra una sola', async () => {
  const l = await Promise.all([1, 2, 3, 4].map(() => cargar(ana.token, { desde: '20:00', hasta: '21:00' })));
  assert.deepEqual(l.map(x => x.status).sort(), [200, 409, 409, 409]);
});
test('acepta una tarjeta en Hecho hace meses, y rechaza inexistentes y archivadas', async () => {
  assert.equal((await cargar(ana.token, { desde: '12:00', hasta: '13:00', tarea: 'fin-267' })).status, 200);
  assert.equal((await cargar(ana.token, { desde: '13:00', hasta: '14:00', tarea: 'FIN-999' })).status, 404);
  assert.equal((await cargar(ana.token, { desde: '13:00', hasta: '14:00', tarea: 'FIN-3' })).d.error, 'tarjeta_archivada');
});
test('sin etapa toma la de la tarjeta; una reunión va a Reunión', async () => {
  const a = await cargar(ana.token, { desde: '14:00', hasta: '14:30', tarea: 'FIN-1' });
  assert.equal(doc('horas', a.d.id).etapa, 'etq:ia');
  const b = await cargar(ana.token, { desde: '14:30', hasta: '15:00', trabajo: 'daily' });
  assert.deepEqual([doc('horas', b.d.id).trabajo, doc('horas', b.d.id).etapa], ['ceremonia-daily', 'reunion']);
});
test('valida franja, fecha y campos', async () => {
  const error = async x => { const r = await cargar(ana.token, x); assert.equal(r.status, 422); return r.d.error; };
  assert.equal(await error({ desde: '11:00', hasta: '11:00' }), 'franja_invalida');
  assert.equal(await error({ desde: '11:00', hasta: '09:00' }), 'franja_invalida');
  assert.equal(await error({ desde: '9:00', hasta: '10:00' }), 'hora_invalida');
  assert.equal(await error({ fecha: '2026-02-30', desde: '09:00', hasta: '10:00' }), 'fecha_invalida');
  assert.equal(await error({ fecha: '2099-01-01', desde: '09:00', hasta: '10:00' }), 'fecha_futura');
  assert.equal(await error({ desde: '16:00', hasta: '17:00', trabajo: 'ceremonia' }), 'ceremonia');
  assert.equal(await error({ desde: '16:00', hasta: '17:00', etapa: 'nada que ver' }), 'no_encontrado');
  assert.equal(await error({ desde: '16:00', hasta: '17:00', usuario: 'Beto' }), 'campo_desconocido');
});
test('una sesión que cruza la medianoche ocupa también el día siguiente', async () => {
  assert.equal((await cargar(beto.token, { fecha: '2026-03-20', desde: '23:00', hasta: '01:00' })).status, 200);
  const r = await api(beto.token, 'GET', 'horas?fecha=2026-03-21');
  assert.deepEqual(r.d.items.map(({ id, ...x }) => x), [{ fecha: '2026-03-20', desde: '23:00', hasta: '01:00' }]);
  assert.equal((await cargar(beto.token, { fecha: '2026-03-21', desde: '00:30', hasta: '02:00' })).status, 409);
});
test('GET /horas: lo mínimo, ordenado, y de cualquier integrante por nombre', async () => {
  const r = await api(beto.token, 'GET', `horas?usuario=ana&fecha=${dia}`);
  const { id, ...primera } = r.d.items[0];
  assert.deepEqual(primera, { desde: '09:00', hasta: '10:30', tarea: 'FIN-1', desc: 'Repaso' });
  assert.deepEqual(r.d.items.map(x => x.desde), [...r.d.items.map(x => x.desde)].sort());
});
test('PATCH corrige franja y tarea; no pisa a otras ni edita ajenas', async () => {
  const { d: { id } } = await cargar(ana.token, { desde: '17:00', hasta: '18:00', desc: 'A corregir' });
  assert.deepEqual((await api(ana.token, 'PATCH', 'horas/' + id, { hasta: '18:30', tarea: 'FIN-267' })).d, { ok: true });
  assert.deepEqual([doc('horas', id).minutos, doc('horas', id).tarea, doc('horas', id).descripcion], [90, 't267', 'A corregir']);
  assert.equal((await api(ana.token, 'PATCH', 'horas/' + id, { hasta: '20:30' })).status, 409);
  assert.equal((await api(beto.token, 'PATCH', 'horas/' + id, { hasta: '18:00' })).d.error, 'ajena');
  assert.equal((await api(ana.token, 'PATCH', 'horas/nohay', { hasta: '18:00' })).status, 404);
  assert.equal((await api(ana.token, 'PATCH', 'horas/' + id, {})).d.error, 'sin_cambios');
});
test('una entrada vieja ya superpuesta (de la interfaz) se puede corregir sin tocar la franja', async () => {
  for (const id of ['v1', 'v2']) poner('horas', id, { miembro: 'ana', inicio: '2026-04-01T12:00:30.000Z', fin: '2026-04-01T13:00:00.000Z', minutos: 60, fecha: '2026-04-01', etapa: null, trabajo: null, tarea: null, descripcion: '', creadoPor: 'ana' });
  assert.equal((await api(ana.token, 'PATCH', 'horas/v1', { tarea: 'FIN-1' })).status, 200);
});
test('Idempotency-Key: el reintento no duplica', async () => {
  const antes = cuantas(), x = { fecha: '2026-05-05', desde: '09:00', hasta: '10:00' }, cab = { 'Idempotency-Key': 'k1' };
  const a = await cargar(ana.token, x, cab), b = await cargar(ana.token, x, cab);
  assert.deepEqual([b.status, b.d], [200, a.d]);
  assert.equal(cuantas(), antes + 1);
  assert.equal((await cargar(ana.token, { ...x, hasta: '11:00' }, cab)).d.error, 'clave_repetida');
  // Un error no gasta la clave: se corrige y se reintenta
  const k2 = { 'Idempotency-Key': 'k2' };
  assert.equal((await cargar(ana.token, x, k2)).status, 409);
  assert.equal((await cargar(ana.token, { ...x, desde: '10:00', hasta: '11:00' }, k2)).status, 200);
});
test('alcance insuficiente: 403, pero leer sí', async () => {
  const t = crearToken(ana.uid, ['tarjetas']).token;
  assert.equal((await cargar(t, { desde: '01:00', hasta: '02:00' })).d.error, 'sin_alcance');
  assert.equal((await api(t, 'GET', 'horas')).status, 200);
});
test('una vista previa no guarda horas', async () => {
  const antes = cuantas();
  process.env.VERCEL_ENV = 'preview';
  try { assert.equal((await cargar(ana.token, { desde: '01:00', hasta: '02:00' })).status, 403); } finally { delete process.env.VERCEL_ENV; }
  assert.equal(cuantas(), antes);
});
