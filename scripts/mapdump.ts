// Desenha o mapa em texto para revisar a geração. Uso: npx tsx scripts/mapdump.ts [semente]
import { BIOME_NAME, generateMap } from '../src/sim/map';

const seed = Number(process.argv[2]) || 1;
const m = generateMap(seed);
const S = m.size;
const G = ['.', ':', '~', '-', '#', 'x', 'o', '='];
const O: Record<string, string> = { tree: 'T', rock: 'r', bigrock: 'R', bush: '"', wall: 'W', shrine: 'S', lantern: 'i', hill: '?' };
const rows: string[] = [];
for (let y = 0; y < S; y++) {
  let row = '';
  for (let x = 0; x < S; x++) {
    const i = y * S + x, id = m.objAt[i];
    row += id >= 0 ? O[m.objects[id].kind] : m.gh[i] ? '^' : G[m.ground[i]];
  }
  rows.push(row);
}
for (const s of m.spawns) { const r = rows[Math.floor(s.y)]; rows[Math.floor(s.y)] = r.slice(0, Math.floor(s.x)) + '@' + r.slice(Math.floor(s.x) + 1); }
console.log(rows.join('\n'));
const count: Record<string, number> = {};
for (const o of m.objects) count[o.kind] = (count[o.kind] ?? 0) + 1;
const bio = new Array(BIOME_NAME.length).fill(0);
for (let i = 0; i < S * S; i++) bio[m.biome[i]]++;
console.log(`semente ${seed}: objetos ${JSON.stringify(count)} • surgimentos ${m.spawns.length} • itens ${m.loot.length} (${m.loot.filter((l) => l.rich).length} ricos) • santuários ${m.shrines.length}`);
console.log('regiões: ' + BIOME_NAME.map((n, k) => `${n} ${((100 * bio[k]) / (S * S)).toFixed(0)}%`).join(' • '));
console.log('marcos: ' + m.places.map((p) => p.name).join(', '));
