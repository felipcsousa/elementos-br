// Duelos 1 contra 1 entre elementos, em terreno real, sem zona. Mostra quem vence quem com o mesmo nível de bot.
// Uso: npx tsx scripts/duelos.ts [duelos por par]
import { KIT } from '../src/sim/abilities';
import { ELEMENTS, type Element } from '../src/sim/types';
import { World } from '../src/sim/world';

const N = Number(process.argv[2]) || 300;

function duel(seed: number, a: Element, b: Element, full: boolean): { win: Element | null; t: number; hp: number } {
  const w = new World(seed, a, 'A', 2, true);
  const [p, q] = w.players;
  q.primary = q.active = b;
  // Frente a frente a 8 tiles, num ponto livre em volta de quem nasceu primeiro.
  for (let k = 0; k < 24; k++) {
    const ang = (k / 24) * Math.PI * 2 + seed;
    const x = p.x + Math.cos(ang) * 8, y = p.y + Math.sin(ang) * 8;
    if (x > 4 && y > 4 && x < w.map.size - 4 && y < w.map.size - 4 && !w.blockedAt(x, y, 0.4, -1)) { q.x = q.px = x; q.y = q.py = y; break; }
  }
  w.zone.timer = 1e9; // sem cataclismo
  if (full) for (const pl of w.players) { pl.techs[pl.primary] = [...KIT[pl.primary].techs]; pl.level = 3; pl.xp = 150; }
  while (!w.over && w.time < 90) { w.step(new Map()); w.events.length = 0; }
  const win = w.over ? w.players[w.winnerId] : null;
  return { win: win ? win.primary : null, t: w.time, hp: win ? win.hp : 0 };
}

for (const full of [false, true]) {
  console.log(`\n## Duelos com ${full ? 'kit completo (3 técnicas e golpe supremo)' : 'kit inicial (1 técnica, sem supremo)'} — ${N} por par`);
  console.log('linha vence coluna:');
  const res: Record<string, { w: number; n: number; t: number; hp: number }> = {};
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
    const a = ELEMENTS[i], b = ELEMENTS[j];
    const r = { w: 0, n: 0, t: 0, hp: 0 };
    for (let s = 0; s < N; s++) {
      // Metade das vezes cada um é o jogador 0, para anular viés de posição.
      const d = s % 2 ? duel(9000 + s, a, b, full) : duel(9000 + s, b, a, full);
      if (!d.win) continue;
      r.n++; r.t += d.t; r.hp += d.hp;
      if (d.win === a) r.w++;
    }
    res[a + b] = r;
  }
  const cell = (a: Element, b: Element) => {
    if (a === b) return '-';
    const r = res[a + b] ?? res[b + a], aw = res[a + b] ? r.w : r.n - r.w;
    return ((100 * aw) / r.n).toFixed(0) + '%';
  };
  console.log(''.padEnd(8) + ELEMENTS.map((e) => e.padStart(8)).join('') + '   média');
  for (const a of ELEMENTS) {
    const row = ELEMENTS.filter((b) => b !== a).map((b) => parseFloat(cell(a, b)));
    console.log(a.padEnd(8) + ELEMENTS.map((b) => cell(a, b).padStart(8)).join('') + '   ' + (row.reduce((x, y) => x + y, 0) / 3).toFixed(0) + '%');
  }
  const all = Object.values(res);
  console.log(`duração média do duelo ${(all.reduce((x, r) => x + r.t, 0) / all.reduce((x, r) => x + r.n, 0)).toFixed(1)} s • vida que sobra ao vencedor ${(all.reduce((x, r) => x + r.hp, 0) / all.reduce((x, r) => x + r.n, 0)).toFixed(0)} • sem decisão em 90 s: ${(100 - (100 * all.reduce((x, r) => x + r.n, 0)) / (6 * N)).toFixed(0)}%`);
}
