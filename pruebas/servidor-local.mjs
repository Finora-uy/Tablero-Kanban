// Sirve la API y el MCP en tu compu contra Supabase local, con el mismo ruteo que vercel.json
import http from 'node:http';
import { atender } from '../servidor/rutas.js';
import * as mcp from '../api/mcp.js';

export const servir = (puerto = 0) => new Promise(listo => {
  const s = http.createServer(async (req, res) => {
    const partes = [];
    for await (const p of req) partes.push(p);
    const u = new URL(req.url, `http://${req.headers.host}`), v1 = u.pathname.match(/^\/api\/v1\/(.*)$/);
    if (v1) { u.pathname = '/api/tablero'; u.searchParams.set('ruta', decodeURI(v1[1])); }
    const pedido = new Request(u, { method: req.method, headers: Object.entries(req.headers).filter(([k]) => k !== 'connection'), body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(partes) });
    const r = v1 ? await atender(pedido) : u.pathname === '/api/mcp' && mcp[req.method] ? await mcp[req.method](pedido) : new Response(null, { status: 404 });
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  }).listen(puerto, '127.0.0.1', () => listo(s));
});
