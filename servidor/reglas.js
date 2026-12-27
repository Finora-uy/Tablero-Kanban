// Las reglas del tablero viven en src/2x-*.js (la interfaz). La API no las copia: ejecuta esos mismos archivos
// con un estado propio por pedido, sin pantalla. Si cambia una regla en la interfaz, cambia también acá.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// La interfaz usa la zona del navegador; el servidor corre en UTC
process.env.TZ = 'America/Montevideo';

const carpeta = fileURLToPath(new URL('../src/', import.meta.url));
const EXPORTA = ['estado', 'acciones', 'accionesHoras', 'accionesScrum', 'accionesDoD', 'armarContexto', 'asegurarListo', 'armarInicioFin', 'elegirTarea',
  'criteriosDoR', 'evaluarDoR', 'evaluarDoD', 'puedeTildarDoD', 'quienTildaDoD', 'etapasDeTarea', 'sprintDe', 'esHecha', 'esRevision', 'horaDe', 'isoDe', 'hoyISO', 'fechaLarga',
  'normalizar', 'uid', 'DOR_HISTORIA', 'DOR_SPIKE', 'DOR_BUG', 'DOD_ITEM', 'MOSCOW', 'SALIDAS_SPIKE', 'SEVERIDADES', 'CONFIG_BASE', 'ES_ID_SPRINT'];
let fabrica = null;
function compilar() {
  const codigo = readdirSync(carpeta).filter(f => /^2[0-7][a-z]?-.*\.js$/.test(f)).sort().map(f => readFileSync(join(carpeta, f), 'utf8')).join('\n');
  const salida = EXPORTA.join(', ');
  return new Function('preact', 'preactHooks', 'htm', 'window', 'setTimeout', `${codigo}\nreturn { ${salida}, usarBackend: b => { backend = b; } };`);
}
// Una copia nueva de las reglas, con su estado vacío: dos pedidos a la vez no comparten nada
export function nuevasReglas() {
  fabrica = fabrica || compilar();
  return fabrica({}, {}, { bind: () => () => null }, {}, () => 0); // sin temporizadores: los avisos en pantalla no hacen falta
}
