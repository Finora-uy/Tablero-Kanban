// Servidor MCP del tablero (Vercel Function, HTTP sin sesión). Es una capa fina: reenvía a /api/v1 con el token
// de quien llama. No lee ni conoce la clave de Supabase, y no tiene reglas propias.
const VERSIONES = ['2025-11-25', '2025-06-18', '2025-03-26'];
const texto = description => ({ type: 'string', description });

const HERRAMIENTAS = [
  { name: 'opciones', description: 'Valores válidos: integrantes, estados, sprints, etapas, trabajos, etiquetas, ítems de DoR y DoD. Pedila una vez por sesión.', inputSchema: { type: 'object', properties: {} }, ruta: () => ['GET', 'opciones'] },
  {
    name: 'horas', description: 'Horas cargadas de un día o rango (por defecto, las tuyas de hoy).',
    inputSchema: { type: 'object', properties: { usuario: texto('nombre, yo o todos'), fecha: texto('AAAA-MM-DD'), hasta: texto('AAAA-MM-DD') } },
    ruta: a => ['GET', 'horas', a],
  },
  {
    name: 'tarjetas', description: 'Con `tarjeta` (FIN-12), una completa. Sin ella, la lista filtrada; `cursor` pide la página siguiente.',
    inputSchema: { type: 'object', properties: { tarjeta: texto('FIN-n'), responsable: texto('nombre, yo o sin'), estado: texto(''), sprint: texto(''), etiqueta: texto(''), num: texto('FIN-1..99'), fields: texto('campos separados por coma'), limit: { type: 'integer' }, cursor: { type: 'integer' } } },
    ruta: ({ tarjeta, ...a }) => ['GET', tarjeta ? 'tarjetas/' + encodeURIComponent(tarjeta) : 'tarjetas', a],
  },
  {
    name: 'cambiar',
    description: `Aplica una o muchas operaciones; cada una se guarda o falla sola. tarjeta admite rangos (FIN-1..99) y listas. ops:
{op:"horas",fecha,desde:"09:00",hasta,desc,etapa,trabajo,tarea} · {op:"horas_editar",id,...lo que cambia}
{op:"dor",tarjeta,item,ok} · {op:"dod",tarjeta,item,ok | na:"motivo"} · {op:"criterio",tarjeta,item:1|"todos",ok}
{op:"estado",tarjeta,estado} · {op:"tarjeta",tarjeta,titulo,desc,responsables:[],vence,etiquetas:[],sprint,rf,moscow,depende:[],demo,spike:{pregunta,tiempo,salida},bug:{pasos,severidad,esperado},ok}`,
    inputSchema: { type: 'object', required: ['ops'], properties: { ops: { type: 'array', items: { type: 'object', required: ['op'], properties: { op: { type: 'string' } } } }, clave: texto('única por pedido: un reintento con la misma no duplica') } },
    ruta: ({ ops, clave }) => ['POST', 'lote', null, { ops }, clave],
  },
];

// A dónde se reenvía. En Vercel sale de sus variables, nunca del pedido: el token no puede terminar en otro sitio.
function base(request) {
  const host = process.env.VERCEL_ENV === 'production' ? process.env.VERCEL_PROJECT_PRODUCTION_URL : process.env.VERCEL_URL;
  return host ? `https://${host}` : new URL(request.url).origin;
}
async function llamar(request, { name, arguments: args }) {
  const h = HERRAMIENTAS.find(x => x.name === name);
  if (!h) return null;
  const [method, ruta, q, cuerpo, clave] = h.ruta(args || {});
  const consulta = new URLSearchParams(Object.entries(q || {}).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString();
  const r = await fetch(`${base(request)}/api/v1/${ruta}${consulta ? '?' + consulta : ''}`, {
    method, redirect: 'error', body: cuerpo && JSON.stringify(cuerpo),
    headers: { Authorization: request.headers.get('authorization') || '', 'Content-Type': 'application/json', ...(clave ? { 'Idempotency-Key': String(clave) } : {}) },
  });
  return { content: [{ type: 'text', text: await r.text() }], ...(r.ok ? {} : { isError: true }) };
}

const json = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
export function GET() { return new Response(null, { status: 405, headers: { Allow: 'POST' } }); }
export async function POST(request) {
  let m;
  try { m = await request.json(); } catch (_) { m = null; }
  if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.method !== 'string') return json(400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Pedido inválido' } });
  if (m.id === undefined) return new Response(null, { status: 202 }); // notificación
  const bien = result => json(200, { jsonrpc: '2.0', id: m.id, result }), mal = (code, message) => json(200, { jsonrpc: '2.0', id: m.id, error: { code, message } });
  if (m.method === 'initialize') {
    const pedida = m.params && m.params.protocolVersion;
    return bien({ protocolVersion: VERSIONES.includes(pedida) ? pedida : VERSIONES[0], capabilities: { tools: {} }, serverInfo: { name: 'tablero-finora', version: '1.0.0' } });
  }
  if (m.method === 'ping') return bien({});
  if (m.method === 'tools/list') return bien({ tools: HERRAMIENTAS.map(({ ruta, ...h }) => h) });
  if (m.method === 'tools/call') {
    try { return bien(await llamar(request, m.params || {}) || { content: [{ type: 'text', text: 'Herramienta desconocida' }], isError: true }); }
    catch (e) { console.error('mcp', e); return mal(-32603, 'No se pudo hablar con la API'); }
  }
  return mal(-32601, 'Método desconocido');
}
