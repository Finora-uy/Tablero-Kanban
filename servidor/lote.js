// POST /lote: muchas operaciones en una llamada. Cada una se guarda o falla por su cuenta.
import { docs, ErrorApi } from './supabase.js';
import { crearContexto } from './contexto.js';
import { ejecutar } from './escritura.js';
import { tramos } from './tarjetas.js';

const MAX = 500;
// [1, 2, 3, 7] → «FIN-1..3, FIN-7»
export function compactar(prefijo, numeros) {
  const tramos = [];
  for (const n of [...new Set(numeros)].sort((a, b) => a - b)) {
    const u = tramos.at(-1);
    if (u && u[1] === n - 1) u[1] = n; else tramos.push([n, n]);
  }
  return tramos.map(([a, b]) => `${prefijo}-${a}${b > a ? '..' + b : ''}`).join(', ');
}

export async function lote(quien, TIPOS, cuerpo) {
  if (!Array.isArray(cuerpo.ops) || !cuerpo.ops.length) throw new ErrorApi(422, 'sin_ops', 'Mandá {"ops":[{"op":"dor","tarjeta":"FIN-1..9","item":"valor","ok":true}]}');
  const c = await crearContexto(quien), todas = [], fallas = [], omitidas = [];
  const existen = cuerpo.ops.some(o => o && o.tarjeta !== undefined) ? new Map((await docs('tareas', '', 'id,numero:data->numero,archivada:data->archivada')).map(t => [t.numero, t])) : null;
  const prefijo = c.ctx().prefijo;
  cuerpo.ops.forEach((o, i) => {
    try {
      const { op, ...datos } = o || {}, tipo = Object.hasOwn(TIPOS, op) && op !== 'cargar' ? TIPOS[op] : null;
      if (!tipo) throw new ErrorApi(422, 'op_invalida', `op vale: ${Object.keys(TIPOS).filter(k => k !== 'cargar').join(', ')}`);
      if (!quien.alcances.includes(tipo.alcance)) throw new ErrorApi(403, 'sin_alcance', `Tu token no tiene el alcance «${tipo.alcance}».`);
      if (!tipo.indice) { todas.push({ i, tipo: op, datos }); return; }
      for (const [a, b] of tramos(c, datos.tarjeta)) {
        if (b - a >= MAX) throw new ErrorApi(422, 'muy_grande', `Un rango abarca hasta ${MAX} tarjetas.`);
        for (let n = a; n <= b; n++) {
          // En un rango, los números que no existen o están archivados se saltean y se informan
          const t = existen.get(n);
          if (a !== b && (!t || t.archivada)) omitidas.push(n);
          else todas.push({ i, tipo: op, numero: n, datos: { ...datos, tarjeta: String(n) } });
        }
      }
    } catch (e) { if (!(e instanceof ErrorApi)) throw e; fallas.push({ i, e }); }
  });
  if (todas.length > MAX) throw new ErrorApi(422, 'muy_grande', `Un lote admite hasta ${MAX} operaciones.`);
  const res = todas.length ? await ejecutar(quien, TIPOS, todas) : [];

  // Los que salieron bien solo se cuentan. Los errores iguales de una misma operación van juntos.
  const err = new Map(), falta = new Map(), ids = {};
  const juntar = (m, clave, base, numero) => { if (!m.has(clave)) m.set(clave, { ...base }); if (numero) (m.get(clave).tarjetas ||= []).push(numero); };
  const lista = m => [...m.values()].map(({ tarjetas, ...x }) => ({ ...x, ...(tarjetas ? { tarjetas: compactar(prefijo, tarjetas) } : {}) }));
  for (const { i, e } of fallas) juntar(err, `${i}`, { i, error: e.error, detalle: e.detalle });
  res.forEach((x, k) => {
    const { i, numero } = todas[k];
    // El detalle suele nombrar la tarjeta: se saca para poder agrupar
    if (x.error) { const detalle = numero ? x.error.detalle.replace(new RegExp(`${prefijo}-${numero}(?!\\d)`, 'g'), 'la tarjeta') : x.error.detalle; juntar(err, JSON.stringify([i, x.error.error, detalle]), { i, error: x.error.error, detalle, ...x.error.extra }, numero); return; }
    if (x.id) ids[i] = x.id;
    if (x.falta) juntar(falta, JSON.stringify([i, x.falta]), { i, falta: x.falta }, numero);
  });
  return {
    ok: res.filter(x => x.ok).length, ...(Object.keys(ids).length ? { ids } : {}), ...(err.size ? { err: lista(err).sort((a, b) => a.i - b.i) } : {}),
    ...(falta.size ? { falta: lista(falta) } : {}), ...(omitidas.length ? { omitidas: compactar(prefijo, omitidas) } : {}),
  };
}
