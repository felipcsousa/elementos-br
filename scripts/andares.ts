// Confere a física dos andares: sobe e desce cada escada do mapa, e pula de uma borda.
// Uso: npx tsx scripts/andares.ts [semente]
import { FLOOR_H } from '../src/sim/config';
import { DX, DY } from '../src/sim/nav';
import { emptyInput } from '../src/sim/types';
import { World } from '../src/sim/world';

const seed = Number(process.argv[2]) || 1;
const w = new World(seed, 'fire', 'Teste', 1, false);
const p = w.human, m = w.map;
const walk = (dx: number, dy: number, ticks: number) => {
  const inp = emptyInput();
  inp.moveX = dx; inp.moveY = dy; inp.aimX = p.x + dx; inp.aimY = p.y + dy;
  for (let i = 0; i < ticks; i++) { p.hp = 100; w.step(new Map([[p.id, inp]])); w.events.length = 0; }
};
let ok = 0, bad = 0;
for (const st of m.stairs) {
  const dx = DX[st.dir], dy = DY[st.dir];
  // Do pé: um tile antes do lance, andando no sentido da subida.
  p.x = st.x - dx * 0.6 + 0.5; p.y = st.y - dy * 0.6 + 0.5; p.z = st.level * FLOOR_H; p.vx = p.vy = 0;
  let up = false, down = false;
  for (let k = 0; k < 30 && !up; k++) { walk(dx, dy, 3); up = Math.abs(p.z - (st.level + 1) * FLOOR_H) < 0.01; }
  // De volta: desce pelo mesmo caminho.
  for (let k = 0; k < 30 && !down; k++) { walk(-dx, -dy, 3); down = Math.abs(p.z - st.level * FLOOR_H) < 0.01; }
  // De lado, no meio do lance: tem de barrar (degrau alto demais).
  const sx = st.x + dx * (st.len - 1) + 0.5, sy = st.y + dy * (st.len - 1) + 0.5;
  p.x = sx + dy * 1.0; p.y = sy + dx * 1.0; p.z = st.level * FLOOR_H; p.vx = p.vy = 0;
  const free = !w.blockedAt(p.x, p.y, 0.32, -1, p.z) && m.surfaceZ(p.x, p.y, p.z) === p.z;
  let side = true;
  if (free) { walk(-dy, -dx, 20); side = p.z < st.level * FLOOR_H + 1; }
  if (up && down && side) ok++; else { bad++; console.log(`escada em ${st.x},${st.y} nível ${st.level} (${st.len} tiles): sobe=${up} desce=${down} lado barrado=${side} z=${p.z.toFixed(2)}`); }
}
console.log(`semente ${seed}: ${ok} escadas certas, ${bad} com problema`);
// Queda: do alto da muralha do templo para o pátio.
const T = m.places[0];
p.x = T.x - 16; p.y = T.y - 8; p.z = FLOOR_H; p.vx = p.vy = 0;
const z0 = m.surfaceZ(p.x, p.y, p.z);
walk(1, 0, 25);
console.log(`queda da muralha: piso ${z0} -> ${p.z} em x=${p.x.toFixed(2)} (esperado 2.5 -> 0)`);
// Parapeito: do alto da muralha para fora não passa.
p.x = T.x - 16; p.y = T.y - 8; p.z = FLOOR_H; p.vx = p.vy = 0;
walk(-1, 0, 25);
console.log(`parapeito: z=${p.z} x=${p.x.toFixed(2)} (esperado ficar em 2.5, sem passar de ${(T.x - 16.5 - 0.5).toFixed(1)})`);
