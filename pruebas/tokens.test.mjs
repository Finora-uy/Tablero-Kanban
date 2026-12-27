import test from 'node:test';
import assert from 'node:assert/strict';
import { api, comoUsuario, crearToken, hash, preparar, sql } from './base.mjs';

const u = await preparar();

test('un token válido entra y sabe quién es', async () => {
  const r = await api(u.ana.token, 'GET', 'opciones');
  assert.equal(r.status, 200);
  assert.equal(r.d.yo, 'Ana');
  assert.deepEqual(r.d.dodNoResponsable, ['revision', 'aceptacion']);
  assert.ok(r.d.sprints.includes('Sprint 2'));
});
test('sin token o con uno inventado: 401', async () => {
  assert.equal((await api(null, 'GET', 'opciones')).status, 401);
  assert.equal((await api('fin_' + '0'.repeat(64), 'GET', 'opciones')).d.error, 'token_invalido');
});
test('se guarda solo el hash, y nadie lo lee desde el navegador', () => {
  assert.equal(sql(`select count(*) from api_tokens where hash = '${hash(u.ana.token)}'`), '1');
  assert.equal(sql(`select count(*) from api_tokens t where t::text like '%${u.ana.token}%'`), '0');
  assert.throws(() => comoUsuario(u.ana.uid, 'select hash from api_tokens'), /permission denied/);
  assert.throws(() => comoUsuario(u.ana.uid, `select api_entrar('x')`), /permission denied/);
  assert.equal(comoUsuario(u.ana.uid, 'select count(*) from api_tokens'), '1');
});
test('anota el último uso', async () => {
  await api(u.beto.token, 'GET', 'opciones');
  assert.equal(sql(`select ultimo_uso is not null from api_tokens where hash = '${hash(u.beto.token)}'`), 't');
});
test('revocado deja de servir, y solo lo revoca su dueño', async () => {
  const t = crearToken(u.ana.uid);
  assert.throws(() => comoUsuario(u.beto.uid, `select api_token_revocar('${t.id}')`), /no existe/);
  comoUsuario(u.ana.uid, `select api_token_revocar('${t.id}')`);
  assert.equal((await api(t.token, 'GET', 'opciones')).status, 401);
});
test('quien sale del equipo pierde el acceso al instante', async () => {
  sql(`delete from equipo_permitido where email = 'caro@prueba.test'`);
  assert.equal((await api(u.caro.token, 'GET', 'opciones')).status, 401);
  sql(`insert into equipo_permitido (email) values ('caro@prueba.test')`);
});
test('ruta inexistente y método inválido', async () => {
  assert.equal((await api(u.ana.token, 'GET', 'nada')).status, 404);
  assert.equal((await api(u.ana.token, 'POST', 'opciones', {})).status, 405);
});
test('fuera de producción no escribe nada, ni el último uso', async () => {
  const t = crearToken(u.ana.uid);
  for (const entorno of ['preview', 'development']) {
    process.env.VERCEL_ENV = entorno;
    try {
      assert.equal((await api(t.token, 'GET', 'opciones')).status, 200);
      assert.equal((await api(t.token, 'POST', 'opciones', {})).d.error, 'solo_produccion');
    } finally { delete process.env.VERCEL_ENV; }
  }
  assert.equal(sql(`select ultimo_uso is null from api_tokens where id = '${t.id}'`), 't');
  // Sin VERCEL_ENV pero apuntando a una base remota, tampoco
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://ejemplo.supabase.co';
  try { assert.equal((await api(t.token, 'POST', 'opciones', {})).d.error, 'solo_produccion'); } finally { process.env.NEXT_PUBLIC_SUPABASE_URL = url; }
});
