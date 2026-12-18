// Análise de balanceamento com bots: dano por fonte, vitórias por elemento, mortes por região.
// Uso: npx tsx scripts/balance.ts [partidas]
import { ABILITIES } from '../src/sim/abilities';
import { G_SAND, G_STONE, G_WATER, VOID, type GameMap } from '../src/sim/map';
import { World } from '../src/sim/world';
import { ELEMENTS, type Player } from '../src/sim/types';

const N = Number(process.argv[2]) || 40;
let CUR = '';
for (const d of Object.values(ABILITIES)) {
  const f = d.cast;
  d.cast = (w, p, a, x, y) => { CUR = d.id; f(w, p, a, x, y); CUR = ''; };
}
const dealt: Record<string, number> = {}, taken: Record<string, number> = {}, envTaken: Record<string, number> = {}, place: Record<string, number> = {};
const dmgBy: Record<string, number> = {}, casts: Record<string, number> = {};
const proto = World.prototype as unknown as { damage: (t: Player, a: number, s: Player | null, e: string, silent?: boolean) => void };
const orig = proto.damage;
proto.damage = function (this: World, t, amount, src, el, silent) {
  let k = 'outro';
  if (!src) k = silent ? (el === 'fire' && t.burn > 0 ? 'queimadura/zona' : 'zona') : 'ambiente';
  else if (CUR) k = CUR;
  else {
    const st = new Error().stack ?? '';
    if (st.includes('updateProjectiles')) {
      let best = null as null | { kind: string; d: number };
      for (const pr of this.projectiles) if (pr.owner === src.id && pr.hit.has(t.id)) { const d = Math.hypot(pr.x - t.x, pr.y - t.y); if (!best || d < best.d) best = { kind: pr.kind, d }; }
      k = best ? best.kind : 'proj?';
    } else if (st.includes('updateEffects')) {
      let best = null as null | { kind: string; d: number };
      for (const e of this.effects) if (e.owner === src.id) { const d = Math.hypot(e.x - t.x, e.y - t.y) - e.r; if (!best || d < best.d) best = { kind: 'efeito:' + e.kind, d }; }
      k = best ? best.kind : 'efeito?';
    } else if (st.includes('updatePlayer')) k = 'queimadura';
  }
  const amt = amount;
  const real = Math.min(amt, Math.max(0, t.hp));
  dmgBy[k] = (dmgBy[k] ?? 0) + real;
  if (src && src.id !== t.id) dealt[src.active] = (dealt[src.active] ?? 0) + real;
  taken[t.primary] = (taken[t.primary] ?? 0) + real;
  if (!src) envTaken[t.primary] = (envTaken[t.primary] ?? 0) + real;
  orig.call(this, t, amount, src, el, silent);
};

function region(m: GameMap, x: number, y: number): string {
  const tx = Math.floor(x), ty = Math.floor(y), i = m.idx(tx, ty);
  if (m.ground[i] === G_STONE) return 'ruína';
  if (m.ground[i] === G_WATER) return 'água';
  if (m.floor[1][i] !== VOID) return 'construção';
  if (m.bush[0][i]) return 'arbusto';
  let trees = 0;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const o = m.inBounds(tx + dx, ty + dy) ? m.objAt[0][m.idx(tx + dx, ty + dy)] : -1;
    if (o >= 0 && m.objects[o].kind === 'tree') trees++;
  }
  if (trees >= 5) return 'floresta';
  if (m.ground[i] === G_SAND) return 'areia';
  return 'campo';
}

const duels: Record<string, number> = {};
const wins: Record<string, number> = {}, kills: Record<string, number> = {}, picks: Record<string, number> = {};
const deathsAt: Record<string, number> = {}, timeAt: Record<string, number> = {}, killerAt: Record<string, number> = {};
const lens: number[] = [], firstHitToDeath: number[] = [];
let lvl3 = 0, players = 0, zoneDeaths = 0;
for (let s = 1; s <= N; s++) {
  const w = new World(1000 + s, ELEMENTS[s % 4], 'B', 16, true);
  const firstHit = new Map<number, number>();
  let duel: Player[] | null = null;
  while (!w.over && w.tick < 30 * 600) {
    w.step(new Map());
    if (w.tick % 30 === 0) for (const p of w.players) if (p.alive) { const r = region(w.map, p.x, p.y); timeAt[r] = (timeAt[r] ?? 0) + 1; }
    for (const e of w.events) {
      if (e.type === 'cast') casts[e.ability] = (casts[e.ability] ?? 0) + 1;
      else if (e.type === 'hit' && e.source >= 0 && !firstHit.has(e.target)) firstHit.set(e.target, w.time);
      else if (e.type === 'kill') {
        const v = w.players[e.victim];
        const r = region(w.map, v.x, v.y); deathsAt[r] = (deathsAt[r] ?? 0) + 1;
        if (e.killer >= 0) {
          const k = w.players[e.killer]; kills[k.active] = (kills[k.active] ?? 0) + 1;
          const rk = region(w.map, k.x, k.y); killerAt[rk] = (killerAt[rk] ?? 0) + 1;
        } else zoneDeaths++;
        const fh = firstHit.get(e.victim);
        if (fh !== undefined && e.killer >= 0) firstHitToDeath.push(w.time - fh);
      }
    }
    // reinicia "primeiro golpe" se a vítima ficou 6 s sem apanhar: aproximado pelo lastHitAt
    for (const p of w.players) if (p.alive && firstHit.has(p.id) && w.time - p.lastHitAt > 6) firstHit.delete(p.id);
    if (!duel && w.aliveCount === 2) duel = w.players.filter((p) => p.alive);
    w.events.length = 0;
  }
  if (duel && w.winnerId >= 0) { const [a, b] = duel; const win = w.players[w.winnerId], lose = win === a ? b : a; const key = win.active + '>' + lose.active; duels[key] = (duels[key] ?? 0) + 1; }
  lens.push(w.time);
  for (const p of w.players) { players++; place[p.primary] = (place[p.primary] ?? 0) + p.placement; picks[p.primary] = (picks[p.primary] ?? 0) + 1; if (p.level >= 3) lvl3++; }
  if (w.winnerId >= 0) { const wp = w.players[w.winnerId]; wins[wp.primary] = (wins[wp.primary] ?? 0) + 1; }
}
const pct = (a: number, b: number) => ((100 * a) / b).toFixed(0) + '%';
const tot = Object.values(dmgBy).reduce((a, b) => a + b, 0);
console.log(`partidas ${N}, duração média ${(lens.reduce((a, b) => a + b, 0) / N).toFixed(0)} s, mortes na zona ${zoneDeaths}, chegaram a maestria 3: ${pct(lvl3, players)}`);
console.log('vitórias por elemento primário:', ELEMENTS.map((e) => `${e} ${wins[e] ?? 0}/${picks[e]}j`).join('  '));
console.log('abates por elemento ativo:', ELEMENTS.map((e) => `${e} ${kills[e] ?? 0}`).join('  '));
console.log('por jogador (primário): ' + ELEMENTS.map((e) => `${e}: causa ${((dealt[e] ?? 0) / picks[e]).toFixed(0)} recebe ${((taken[e] ?? 0) / picks[e]).toFixed(0)} (ambiente ${((envTaken[e] ?? 0) / picks[e]).toFixed(0)}) colocação ${((place[e] ?? 0) / (picks[e] || 1)).toFixed(1)}`).join(' | '));
const ttk = firstHitToDeath.sort((a, b) => a - b);
console.log(`do 1º golpe à morte: mediana ${ttk[ttk.length >> 1]?.toFixed(1)} s, p25 ${ttk[ttk.length >> 2]?.toFixed(1)} s, p75 ${ttk[(ttk.length * 3) >> 2]?.toFixed(1)} s`);
console.log('\ndano por fonte:');
for (const [k, v] of Object.entries(dmgBy).sort((a, b) => b[1] - a[1])) {
  const c = casts[k];
  console.log(`  ${k.padEnd(22)} ${pct(v, tot).padStart(4)}  ${c ? `casts ${String(c).padStart(5)}  dano/cast ${(v / c).toFixed(1).padStart(5)}  dano/chi ${ABILITIES[k].chi ? (v / c / ABILITIES[k].chi).toFixed(2) : '-'}` : ''}`);
}
console.log('\nusos sem dano direto:', Object.entries(casts).filter(([k]) => !dmgBy[k]).map(([k, c]) => `${k} ${c}`).join(', '));
const tt = Object.values(timeAt).reduce((a, b) => a + b, 0), td = Object.values(deathsAt).reduce((a, b) => a + b, 0), tk = Object.values(killerAt).reduce((a, b) => a + b, 0);
console.log('\nregião        tempo  mortes  posição do matador');
for (const r of Object.keys(timeAt).sort((a, b) => timeAt[b] - timeAt[a])) console.log(`  ${r.padEnd(10)} ${pct(timeAt[r], tt).padStart(5)} ${pct(deathsAt[r] ?? 0, td).padStart(6)} ${pct(killerAt[r] ?? 0, tk).padStart(8)}`);

console.log('\nduelo final (linha vence coluna, elemento ativo):');
console.log('         ' + ELEMENTS.map((e) => e.padStart(6)).join(''));
for (const a of ELEMENTS) console.log('  ' + a.padEnd(7) + ELEMENTS.map((b) => (a === b ? '-' : `${duels[a + '>' + b] ?? 0}/${(duels[a + '>' + b] ?? 0) + (duels[b + '>' + a] ?? 0)}`).padStart(6)).join(''));
