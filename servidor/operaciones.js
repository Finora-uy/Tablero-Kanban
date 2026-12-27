// Todas las operaciones que escriben, y cómo se cargan los datos que necesitan
import { cargarHoras, cargarTarjetas, numeroDe } from './escritura.js';
import { ErrorApi } from './supabase.js';
import { OPS_HORAS } from './horas.js';
import { cargarHorasDe, cargarIndice, OPS_TARJETAS } from './tarjetas.js';

export const TIPOS = {
  ...OPS_HORAS,
  ...OPS_TARJETAS,
  async cargar(c, ops) {
    const nums = [];
    // Un código mal escrito no se carga: el error lo da su propia operación
    for (const o of ops) for (const t of TIPOS[o.tipo].tarjetas(o.datos)) { try { nums.push(numeroDe(c, t)); } catch (e) { if (!(e instanceof ErrorApi)) throw e; } }
    // Primero lo liviano; lo completo lo reemplaza
    if (ops.some(o => TIPOS[o.tipo].indice)) await cargarIndice(c);
    const deHoras = new Set(ops.filter(o => TIPOS[o.tipo].horasDe).map(o => { try { return numeroDe(c, o.datos.tarjeta); } catch (_) { return null; } }));
    await cargarHorasDe(c, [...c.r.estado.tareas].filter(([, t]) => deHoras.has(t.numero)).map(([id]) => id));
    await Promise.all([cargarTarjetas(c, nums), cargarHoras(c, ops.flatMap(o => (TIPOS[o.tipo].horas ? TIPOS[o.tipo].horas(o.datos) : [])))]);
  },
};
