// Base de las pruebas: SOLO contra un Supabase local (`npx supabase start`). Nunca contra la base del equipo.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';

const URL_LOCAL = 'http://127.0.0.1:54321';
let estado;
try {
  estado = JSON.parse(execFileSync('npx', ['--no-install', 'supabase', 'status', '-o', 'json'], { encoding: 'utf8', cwd: process.env.SUPABASE_DIR || process.cwd(), stdio: ['ignore', 'pipe', 'ignore'] }));
} catch (_) { throw new Error('No encontré Supabase local: corré `npx supabase init` y `npx supabase start` en esta carpeta (o indicá otra en SUPABASE_DIR).'); }
if (estado.API_URL !== URL_LOCAL) throw new Error('Las pruebas corren solo contra Supabase local.');
// Se pisan a propósito las variables del entorno: así un .env con la base real no se usa nunca
process.env.NEXT_PUBLIC_SUPABASE_URL = URL_LOCAL;
process.env.SUPABASE_SERVICE_ROLE_KEY = estado.SERVICE_ROLE_KEY;
delete process.env.VERCEL_ENV;
export const ANON = estado.ANON_KEY;
const CLAVE = estado.SERVICE_ROLE_KEY;

const contenedor = execFileSync('docker', ['ps', '--filter', 'publish=54322', '--format', '{{.Names}}'], { encoding: 'utf8' }).trim();
export const sql = texto => execFileSync('docker', ['exec', '-i', contenedor, 'psql', '-U', 'postgres', '-qtA', '-v', 'ON_ERROR_STOP=1'], { input: texto, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const lit = x => `'${String(x).replace(/'/g, "''")}'`;
export const poner = (coleccion, id, data) => sql(`insert into docs (coleccion, id, data) values (${lit(coleccion)}, ${lit(id)}, ${lit(JSON.stringify(data))}) on conflict (coleccion, id) do update set data = excluded.data;`);
export const doc = (coleccion, id) => JSON.parse(sql(`select data from docs where coleccion = ${lit(coleccion)} and id = ${lit(id)};`) || 'null');

async function crearUsuario(email) {
  const r = await fetch(URL_LOCAL + '/auth/v1/admin/users', { method: 'POST', headers: { apikey: CLAVE, Authorization: `Bearer ${CLAVE}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: randomUUID(), email_confirm: true }) });
  const x = await r.json();
  if (!x.id) throw new Error('No se pudo crear el usuario de prueba: ' + JSON.stringify(x));
  return x.id;
}
export const comoUsuario = (uid, consulta) => sql(`begin; select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true) \\g /dev/null\nset local role authenticated; ${consulta}; commit;`);
export const crearToken = (uid, alcances = ['horas', 'tarjetas'], nombre = 'prueba') => JSON.parse(comoUsuario(uid, `select api_token_crear(${lit(nombre)}, array[${alcances.map(lit)}]::text[])`));
export const hash = t => createHash('sha256').update(t).digest('hex');

// Equipo inventado: Ana (SM), Beto (PO) y Caro
export async function preparar() {
  for (const f of ['esquema.sql', 'api.sql']) sql(readFileSync(new URL('../supabase/' + f, import.meta.url), 'utf8'));
  sql(`truncate docs, equipo_permitido, github_prs, api_tokens, api_idempotencia; delete from auth.users where email like '%@prueba.test';`);
  const u = {};
  for (const [id, nombre] of [['ana', 'Ana'], ['beto', 'Beto'], ['caro', 'Caro']]) {
    const uid = await crearUsuario(`${id}@prueba.test`);
    sql(`insert into equipo_permitido (email) values ('${id}@prueba.test');`);
    poner('integrantes', id, { nombre, userId: uid, rol: '', color: 'azul' });
    u[id] = { uid, token: crearToken(uid).token };
  }
  poner('scrum', 'roles', { sm: 'ana', po: 'beto' });
  for (const n of [1, 2]) poner('sprints', 'sprint-' + n, { numero: n, semanas: 2 });
  return u;
}
export const tarea = (numero, data = {}) => poner('tareas', 't' + numero, { numero, titulo: `Tarjeta ${numero}`, tipo: 'tarea', columna: 'por-hacer', orden: numero * 1024, asignados: [], etiquetas: [], archivada: false, historial: [], ...data });
const { atender } = await import('../servidor/rutas.js');
export async function api(token, metodo, ruta, cuerpo, cabeceras = {}) {
  const r = await atender(new Request('http://localhost/api/v1/' + ruta, {
    method: metodo, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...cabeceras }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  }));
  return { status: r.status, ...(await r.json().then(x => ({ d: x }))) };
}
