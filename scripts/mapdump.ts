// Desenha o mapa em texto, um nível por vez, e confere a geração.
// Uso: npx tsx scripts/mapdump.ts [semente] [nível|todos|nada] [x0 y0 x1 y1]
//      npx tsx scripts/mapdump.ts confere [quantas sementes]
import { FLOOR_H, NL } from '../src/sim/config';
import { BIOME_NAME, VOID, type GameMap } from '../src/sim/map';
import { generateMap } from '../src/sim/mapgen';
import { DX, DY, flood } from '../src/sim/nav';

const G = ['.', ':', '~', '-', '#', 'x', 'o', '=', '_', '+', ','];
const O: Record<string, string> = {
  tree: 'T', rock: 'r', bigrock: 'R', bush: '"', shrine: 'S', lantern: 'i', wall: 'W', window: 'w', parapet: 'p', column: 'I', cliff: 'M',
  crate: 'c', barrel: 'b', table: 't', shelf: 'h', screen: 's', furnace: 'F',
};
const ARROW = ['>', 'v', '<', '^'];

function draw(m: GameMap, L: number, x0: number, y0: number, x1: number, y1: number) {
  const S = m.size;
  console.log(`--- nível ${L} ---`);
  for (let y = y0; y <= y1; y++) {
    let row = '';
    for (let x = x0; x <= x1; x++) {
      const i = y * S + x, id = m.objAt[L][i], st = m.stairAt[L][i];
      if (st) row += ARROW[m.stairs[st - 1].dir];
      else if (id >= 0) row += O[m.objects[id].kind] ?? '?';
      else if (m.loot.some((l) => Math.floor(l.x) === x && Math.floor(l.y) === y && Math.round(l.z / FLOOR_H) === L)) row += '$';
      else if (L === 0 && m.spawns.some((s) => Math.floor(s.x) === x && Math.floor(s.y) === y)) row += '@';
      else if (L > 0 && m.floor[L][i] === VOID) row += m.roof[i] === L ? '^' : ' ';
      else row += G[m.floor[L][i]] ?? '?';
    }
    console.log(row);
  }
}

/** Confere o que tem de valer em todo mapa. Devolve a lista de problemas. */
function check(m: GameMap, seed: number): string[] {
  const S = m.size, N = S * S, bad: string[] = [];
  const gate = m.places[0];
  const reach = flood(m, Math.floor(gate.y - 17.5) * S + Math.floor(gate.x));
  if (m.spawns.length < 16) bad.push(`só ${m.spawns.length} surgimentos`);
  for (const s of m.spawns) if (!reach(Math.floor(s.y) * S + Math.floor(s.x))) bad.push('surgimento fora de alcance');
  for (const sh of m.shrines) {
    const L = Math.round(sh.z / FLOOR_H), x = Math.floor(sh.x), y = Math.floor(sh.y);
    if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => reach(L * N + (y + dy) * S + x + dx))) bad.push(`santuário fora de alcance em ${x},${y} nível ${L}`);
  }
  // Piso de andar de cima que ninguém alcança (fora o topo de muralha caída, que é cenário).
  let lost = 0, up = 0;
  for (let L = 1; L < NL; L++) for (let i = 0; i < N; i++) {
    if (m.floor[L][i] === VOID || m.block[L][i]) continue;
    up++;
    if (!reach(L * N + i)) { lost++; const b = m.buildings[m.bld[i] - 1]; if (b && b.kind !== 'wall' && lost < 4) bad.push(`piso sem acesso em ${i % S},${(i / S) | 0} nível ${L} (${b.name || b.kind})`); }
  }
  if (lost > up * 0.12) bad.push(`${lost} de ${up} tiles de andar de cima sem acesso`);
  for (const st of m.stairs) {
    if (!reach(st.level * N + st.y * S + st.x)) bad.push(`escada sem acesso em ${st.x},${st.y}`);
    const fi = (st.y - DY[st.dir]) * S + st.x - DX[st.dir];
    if (m.block[st.level][fi]) bad.push(`pé de escada tapado em ${st.x},${st.y}`);
  }
  if (m.loot.length < 100) bad.push(`só ${m.loot.length} itens`);
  if (bad.length) console.log(`semente ${seed}: ${bad.join('; ')}`);
  return bad;
}

if (process.argv[2] === 'confere') {
  const n = Number(process.argv[3]) || 40;
  let fail = 0, ms = 0, stairs = 0, up = 0, lootUp = 0, bld = 0;
  for (let seed = 1; seed <= n; seed++) {
    const t0 = performance.now();
    const m = generateMap(seed);
    ms += performance.now() - t0;
    if (check(m, seed).length) fail++;
    stairs += m.stairs.length; bld += m.buildings.length;
    lootUp += m.loot.filter((l) => l.z > 0).length;
    for (let L = 1; L < NL; L++) for (let i = 0; i < m.size * m.size; i++) if (m.floor[L][i] !== VOID) up++;
  }
  console.log(`${n} sementes: ${fail} com problema • ${(ms / n).toFixed(0)} ms por mapa • médias: ${(bld / n).toFixed(0)} construções, ${(stairs / n).toFixed(0)} escadas, ${(up / n).toFixed(0)} tiles de andar de cima, ${(lootUp / n).toFixed(0)} itens em andar de cima`);
} else {
  const seed = Number(process.argv[2]) || 1;
  const m = generateMap(seed);
  const S = m.size, which = process.argv[3] ?? '0';
  const [x0, y0, x1, y1] = process.argv.length >= 8 ? process.argv.slice(4, 8).map(Number) : [0, 0, S - 1, S - 1];
  if (which !== 'nada') for (let L = 0; L < NL; L++) if (which === 'todos' || Number(which) === L) draw(m, L, x0, y0, x1, y1);
  const count: Record<string, number> = {};
  for (const o of m.objects) count[o.kind] = (count[o.kind] ?? 0) + 1;
  const bio = new Array(BIOME_NAME.length).fill(0);
  for (let i = 0; i < S * S; i++) bio[m.biome[i]]++;
  console.log(`semente ${seed}: objetos ${JSON.stringify(count)}`);
  console.log(`surgimentos ${m.spawns.length} • itens ${m.loot.length} (${m.loot.filter((l) => l.rich).length} ricos, ${m.loot.filter((l) => l.z > 0).length} em andar de cima) • santuários ${m.shrines.length} • escadas ${m.stairs.length} • construções ${m.buildings.length}`);
  console.log('regiões: ' + BIOME_NAME.map((n, k) => `${n} ${((100 * bio[k]) / (S * S)).toFixed(0)}%`).join(' • '));
  console.log('marcos: ' + m.places.map((p) => `${p.name} (${Math.floor(p.x)},${Math.floor(p.y)})`).join(', '));
  check(m, seed);
}
