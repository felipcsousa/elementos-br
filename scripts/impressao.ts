// Impressão digital do mapa e da partida: o mesmo código dá sempre os mesmos números.
// Serve para conferir que uma refatoração não mudou o comportamento: rode antes e depois e compare.
// Uso: npx tsx scripts/impressao.ts [sementes de mapa] [sementes de partida]
import { NL } from '../src/sim/config';
import { generateMap } from '../src/sim/mapgen';
import { World } from '../src/sim/world';

/** FNV-1a de 32 bits sobre números (arredondados a 4 casas) e textos. */
class Hash {
  private h = 0x811c9dc5;
  num(v: number) { this.str(Number.isFinite(v) ? v.toFixed(4) : String(v)); return this; }
  str(s: string) { for (let i = 0; i < s.length; i++) { this.h ^= s.charCodeAt(i); this.h = Math.imul(this.h, 0x01000193); } this.h ^= 0x7c; return this; }
  arr(a: ArrayLike<number>) { for (let i = 0; i < a.length; i++) { this.h ^= a[i] & 0xffff; this.h = Math.imul(this.h, 0x01000193); } return this; }
  get hex() { return (this.h >>> 0).toString(16).padStart(8, '0'); }
}

function mapPrint(seed: number): string {
  const m = generateMap(seed), h = new Hash();
  h.arr(m.ground).arr(m.roof).arr(m.bld).arr(m.peek).arr(m.biome);
  for (let L = 0; L < NL; L++) h.arr(m.floor[L]).arr(m.block[L]).arr(m.objAt[L]).arr(m.bush[L]).arr(m.win[L]).arr(m.stairAt[L]).arr(Array.from(m.objH[L], (v) => v * 10));
  for (const o of m.objects) h.str(o.kind).num(o.tx).num(o.ty).num(o.level).num(o.rot).num(o.variant);
  for (const s of m.shrines) h.num(s.id).num(s.x).num(s.y).num(s.z);
  for (const s of m.spawns) h.num(s.x).num(s.y);
  for (const l of m.loot) h.num(l.x).num(l.y).num(l.z).str(String(!!l.rich));
  for (const p of m.places) h.str(p.name).num(p.x).num(p.y).num(p.r);
  for (const s of m.stairs) h.num(s.x).num(s.y).num(s.dir).num(s.len).num(s.level).num(s.look).num(s.bld);
  for (const b of m.buildings) h.str(b.name).str(b.kind).num(b.group).num(b.x0).num(b.y0).num(b.x1).num(b.y1);
  for (const r of m.roofs) h.num(r.x0).num(r.y0).num(r.x1).num(r.y1).num(r.hx0).num(r.hy0).num(r.hx1).num(r.hy1).num(r.level).num(r.style).num(r.color).num(r.bld);
  return h.hex;
}

function matchPrint(seed: number): string {
  const w = new World(seed, 'fire', 'Bot0', 16, true), h = new Hash();
  while (!w.over && w.tick < 30 * 60 * 8) {
    w.step(new Map());
    for (const e of w.events) { h.str(e.type); if ('x' in e) h.num(e.x).num(e.y); if ('z' in e && e.z !== undefined) h.num(e.z); }
    w.events.length = 0;
    if (w.tick % 15 === 0) for (const p of w.players) h.num(p.x).num(p.y).num(p.z).num(p.hp).num(p.chi);
  }
  return `${h.hex}@${w.tick}`;
}

const nm = Number(process.argv[2] ?? 40), ns = Number(process.argv[3] ?? 6);
const maps = new Hash(), each: string[] = [];
for (let s = 1; s <= nm; s++) maps.str(mapPrint(s));
for (let s = 1; s <= ns; s++) each.push(matchPrint(s));
console.log(`mapas 1..${nm}: ${maps.hex}`);
console.log(`partidas 1..${ns}: ${each.join(' ')}`);
