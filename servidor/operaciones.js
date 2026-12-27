// Todas las operaciones que escriben, y cómo se cargan los datos que necesitan
import { cargarHoras, cargarTarjetas, numeroDe } from './escritura.js';
import { ErrorApi } from './supabase.js';
import { OPS_HORAS } from './horas.js';

export const TIPOS = {
  ...OPS_HORAS,
  async cargar(c, ops) {
    const nums = [];
    // Un código mal escrito no se carga: el error lo da su propia operación
    for (const o of ops) for (const t of TIPOS[o.tipo].tarjetas(o.datos)) { try { nums.push(numeroDe(c, t)); } catch (e) { if (!(e instanceof ErrorApi)) throw e; } }
    await Promise.all([cargarTarjetas(c, nums), cargarHoras(c, ops.flatMap(o => (TIPOS[o.tipo].horas ? TIPOS[o.tipo].horas(o.datos) : [])))]);
  },
};
