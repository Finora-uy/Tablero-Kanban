/* ===== Planning poker: cartas y reglas de votación (sin dependencias, se prueban aparte) ===== */
const POKER_ESCALA = [1, 2, 3, 5, 8, 13];
const POKER_CARTAS = ['1', '2', '3', '5', '8', '13', '?', 'cafe'];
const POKER_SEGUNDOS = { avance: 5, debate: 60, pausa: 180 };
const esNumeroPoker = c => /^\d+$/.test(c) && POKER_ESCALA.includes(Number(c));
const textoCarta = c => c === 'cafe' ? '☕' : c;

// Votos más bajo y más alto (para que los expliquen en el debate)
function extremosPoker(votos) {
  const nums = Object.entries(votos || {}).filter(([, c]) => esNumeroPoker(c)).map(([id, c]) => [id, Number(c)]);
  if (nums.length < 2) return null;
  const min = Math.min(...nums.map(x => x[1])), max = Math.max(...nums.map(x => x[1]));
  if (min === max) return null;
  return { min, max, bajos: nums.filter(x => x[1] === min).map(x => x[0]), altos: nums.filter(x => x[1] === max).map(x => x[0]) };
}

// votos: { integrante: carta } · regla: 'primera' | 'segunda'
// Devuelve { tipo: 'guardar', valor, motivo } o { tipo: 'debate', regla (la de la próxima ronda), motivo }
function resultadoRonda(votos, regla) {
  const nums = Object.values(votos || {}).filter(esNumeroPoker).map(Number);
  const cuenta = new Map();
  nums.forEach(n => cuenta.set(n, (cuenta.get(n) || 0) + 1));
  // La más votada; si empatan, la más alta
  const ranking = [...cuenta].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const [moda, veces] = ranking[0] || [null, 0];
  const n = nums.length;
  const guardar = motivo => ({ tipo: 'guardar', valor: moda, motivo });
  // Menos de 3 estimaciones: no se guarda y la ronda no cuenta para pasar a la regla de segunda ronda
  if (n < 3) return { tipo: 'debate', regla, motivo: n === 0 ? 'Nadie estimó.' : `Hubo ${n === 1 ? 'una sola estimación' : 'solo 2 estimaciones'}: hacen falta al menos 3.` };
  if (regla === 'segunda') {
    const empate = ranking.filter(x => x[1] === veces).length > 1;
    return guardar(empate ? `Empate entre ${ranking.filter(x => x[1] === veces).map(x => x[0]).sort((a, b) => a - b).join(' y ')}: se guarda el más alto.` : `Fue el más votado (${veces} de ${n}).`);
  }
  if (n >= 5) {
    if (veces >= 4) return guardar(`Coincidieron ${veces} de ${n}.`);
    const i = POKER_ESCALA.indexOf(moda);
    if (veces === 3 && nums.filter(x => x !== moda).every(x => Math.abs(POKER_ESCALA.indexOf(x) - i) === 1)) return guardar('Coincidieron 3 y los otros 2 quedaron a un escalón.');
    return { tipo: 'debate', regla: 'segunda', motivo: 'No hubo consenso: explican el voto más bajo y el más alto, y se vota de nuevo con la regla de segunda ronda.' };
  }
  if (veces >= 3) return guardar(`Coincidieron ${veces} de ${n}.`);
  return { tipo: 'debate', regla: 'segunda', motivo: `De ${n} estimaciones no coincidieron 3: se debate y se vota de nuevo con la regla de segunda ronda.` };
}
