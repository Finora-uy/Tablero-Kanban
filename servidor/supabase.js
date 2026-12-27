// Acceso a Supabase desde el servidor de la API. La clave secret vive solo en las variables de Vercel.
export class ErrorApi extends Error {
  constructor(status, error, detalle, extra) { super(detalle || error); Object.assign(this, { status, error, detalle, extra }); }
}
const urlBase = () => (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/$/, '');
const esLocal = () => { try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(urlBase()).hostname); } catch (_) { return false; } };

// Solo producción escribe en la base real. Una vista previa de un PR nunca escribe;
// en tu compu (sin VERCEL_ENV) se puede escribir únicamente en un Supabase local.
export const puedeEscribir = () => process.env.VERCEL_ENV === 'production' || (!process.env.VERCEL_ENV && esLocal());
export const configurado = () => !!(urlBase() && process.env.SUPABASE_SERVICE_ROLE_KEY);

async function pedir(ruta, opciones = {}) {
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  // Las claves nuevas (sb_secret_…) no son un JWT: van solo en `apikey`
  const r = await fetch(urlBase() + '/rest/v1/' + ruta, {
    ...opciones,
    headers: { apikey: clave, ...(clave.startsWith('sb_') ? {} : { Authorization: `Bearer ${clave}` }), 'Content-Type': 'application/json', ...opciones.headers },
  });
  const texto = await r.text();
  if (!r.ok) {
    console.error('api: Supabase', r.status, ruta.split('?')[0], texto.slice(0, 300));
    throw new ErrorApi(503, 'base_no_disponible', 'La base no respondió bien. Probá de nuevo en un rato.');
  }
  return texto ? JSON.parse(texto) : null;
}
export const rpc = (nombre, args) => pedir('rpc/' + nombre, { method: 'POST', body: JSON.stringify(args) });
// Lee todas las filas aunque pasen el máximo por respuesta (1000)
export async function leer(tabla, consulta, orden = 'id') {
  const filas = [];
  for (let desde = 0; ; desde += 1000) {
    const lote = await pedir(`${tabla}?${consulta}&order=${orden}&limit=1000&offset=${desde}`);
    filas.push(...lote);
    if (lote.length < 1000) return filas;
  }
}
export const docs = (coleccion, filtro = '', campos = 'id,data,actualizado') => leer('docs', `coleccion=eq.${coleccion}${filtro}&select=${campos}`);
