// Todo lo que necesita un pedido: quién es, las reglas con los datos cargados y cómo buscar por nombre.
import { docs, ErrorApi } from './supabase.js';
import { nuevasReglas } from './reglas.js';

const mapa = filas => new Map(filas.map(f => [f.id, f.data]));

export async function crearContexto(quien) {
  const r = nuevasReglas();
  const [tablero, integrantes, sprints, scrum] = await Promise.all([docs('tablero', '&id=eq.config'), docs('integrantes'), docs('sprints'), docs('scrum')]);
  const cfg = tablero[0] && tablero[0].data;
  Object.assign(r.estado, {
    modo: 'nube', puedeEscribir: true, userId: quien.usuario, yoId: null,
    config: r.asegurarListo(cfg && Array.isArray(cfg.columnas) && cfg.columnas.length ? cfg : null),
    integrantes: mapa(integrantes), sprints: mapa(sprints), scrum: mapa(scrum),
  });
  const yo = [...r.estado.integrantes].find(([, m]) => m.userId === quien.usuario);
  if (!yo) throw new ErrorApi(403, 'sin_perfil', 'Tu cuenta no tiene perfil en el tablero: entrá una vez y sumate.');
  return { r, yo: yo[0], alcances: quien.alcances, ctx: () => r.armarContexto(r.estado) };
}

// Busca por id, nombre exacto, comienzo o parte del nombre (sin mayúsculas ni tildes). Falla si no hay una sola opción.
export function buscar(c, lista, texto, que) {
  const n = c.r.normalizar, q = n(String(texto ?? '').trim());
  const nombres = x => [x.id, x.nombre, x.corto, x.github].filter(Boolean).map(n);
  const pruebas = [s => s === q, s => s.startsWith(q), s => s.includes(q)];
  if (q) for (const prueba of pruebas) {
    const l = lista.filter(x => nombres(x).some(prueba));
    if (l.length === 1) return l[0];
    if (l.length > 1) throw new ErrorApi(422, 'ambiguo', `${que} «${texto}» puede ser: ${l.slice(0, 6).map(x => x.nombre).join(', ')}`);
  }
  throw new ErrorApi(422, 'no_encontrado', `${que} «${texto}» no existe. Ver GET /opciones`);
}
