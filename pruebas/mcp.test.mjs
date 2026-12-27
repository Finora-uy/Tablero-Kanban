import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { doc, preparar, tarea } from './base.mjs';
import { servir } from './servidor-local.mjs';

const { ana } = await preparar();
tarea(1); tarea(2);
const s = await servir(), url = `http://127.0.0.1:${s.address().port}`;
after(() => { s.close(); s.closeAllConnections(); });
const mcp = async (method, params, token = ana.token, id = 1) => {
  const r = await fetch(url + '/api/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ jsonrpc: '2.0', ...(id ? { id } : {}), method, params }) });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const usar = async (name, args, token) => { const { result } = await mcp('tools/call', { name, arguments: args }, token); return { error: !!result.isError, d: JSON.parse(result.content[0].text) }; };

test('se presenta y lista pocas herramientas', async () => {
  assert.equal((await mcp('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18');
  assert.deepEqual((await mcp('tools/list')).result.tools.map(t => t.name), ['opciones', 'horas', 'tarjetas', 'cambiar']);
  assert.equal((await mcp('notifications/initialized', {}, ana.token, null)).status, 202);
});
test('consulta y cambia a través de la API, con el token de quien llama', async () => {
  assert.equal((await usar('opciones')).d.yo, 'Ana');
  assert.deepEqual((await usar('cambiar', { ops: [{ op: 'dor', tarjeta: 'FIN-1..2', item: 'datos', ok: true }] })).d, { ok: 2 });
  assert.equal(doc('tareas', 't2').dor.checks.datos.por, 'ana');
  assert.deepEqual((await usar('tarjetas', { tarjeta: 'FIN-1', fields: 'dor' })).d.dor.ok, ['datos']);
  assert.equal((await usar('tarjetas', { num: 'FIN-1..9', limit: 1 })).d.cursor, 1);
});
test('un token inválido llega como error', async () => {
  const r = await usar('opciones', {}, 'fin_nada');
  assert.deepEqual([r.error, r.d.error], [true, 'token_invalido']);
});
test('el MCP no conoce la clave de Supabase', () => {
  const codigo = readFileSync(new URL('../api/mcp.js', import.meta.url), 'utf8');
  assert.doesNotMatch(codigo, /SERVICE_ROLE|SUPABASE|servidor\//);
});
