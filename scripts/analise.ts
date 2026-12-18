// Medição completa de uma leva de partidas de bots: ritmo, elementos, habilidades, estados, saque e mapa.
// Uso: npx tsx scripts/analise.ts [partidas]
import { ABILITIES } from '../src/sim/abilities';
import { DT } from '../src/sim/config';
import { BIOME_NAME, G_WATER } from '../src/sim/map';
import { ELEMENTS, type Effect, type Element, type Player } from '../src/sim/types';
import { World } from '../src/sim/world';

const N = Number(process.argv[2]) || 200;

// ---------------- De onde vem cada dano ----------------
let CUR = ''; // técnica sendo lançada (dano direto)
let CURFX = ''; // efeito aplicando dano em área
for (const d of Object.values(ABILITIES)) {
  const f = d.cast;
  d.cast = (w, p, a, x, y) => { const prev = CUR; CUR = d.id; try { f(w, p, a, x, y); } finally { CUR = prev; } };
}
const FX: Record<string, string> = { fire: 'fogo no chão', tornado: 'tornado', cyclone: 'cyclone', meteor: 'meteor', ring: 'inferno', fissure: 'fissure' };
type Any = Record<string, (...a: never[]) => unknown>;
const proto = World.prototype as unknown as Any;
const areaHit = proto.areaHit as (this: World, x: number, y: number, r: number, ex: number, fn: (t: Player) => void) => void;
proto.areaHit = function (this: World, x: number, y: number, r: number, ex: number, fn: (t: Player) => void) {
  let fx = '';
  if (!CUR) {
    for (const e of this.effects as Effect[]) if (e.x === x && e.y === y && FX[e.kind]) { fx = FX[e.kind]; break; }
    if (!fx) fx = 'fissure'; // a fenda bate à frente de si; o rastro de pedra não causa dano
  }
  const prev = CURFX; CURFX = fx;
  try { areaHit.call(this, x, y, r, ex, fn); } finally { CURFX = prev; }
} as never;

const dmg: Record<string, number> = {}, hits: Record<string, number> = {}, casts: Record<string, number> = {}, killsBy: Record<string, number> = {};
const lastCat = new Map<number, string>();
let burnStart: boolean[] = [];
const burnSeen = new Set<number>();
const dealt: Record<string, number> = {}, taken: Record<string, number> = {};
const damage = proto.damage as (this: World, t: Player, amount: number, src: Player | null, el: Element, silent?: boolean) => void;
proto.damage = function (this: World, t: Player, amount: number, src: Player | null, el: Element, silent?: boolean) {
  if (!t.alive || amount <= 0) return;
  let cat = 'outro';
  if (!src) {
    // No mesmo tick, a queimadura vem antes do dano da zona.
    if (burnStart[t.id] && !burnSeen.has(t.id)) { burnSeen.add(t.id); cat = 'queimadura'; } else cat = 'zona';
  } else if (CUR) cat = CUR;
  else if (CURFX) cat = CURFX;
  else {
    let bd = 1e9;
    for (const pr of this.projectiles) if (pr.owner === src.id && pr.hit.has(t.id)) { const d = Math.hypot(pr.x - t.x, pr.y - t.y); if (d < bd) { bd = d; cat = pr.kind; } }
  }
  const real = Math.min(amount, Math.max(0, t.hp));
  dmg[cat] = (dmg[cat] ?? 0) + real;
  if (!silent) hits[cat] = (hits[cat] ?? 0) + 1;
  lastCat.set(t.id, cat);
  if (src && src.id !== t.id) dealt[src.primary] = (dealt[src.primary] ?? 0) + real;
  taken[t.primary] = (taken[t.primary] ?? 0) + real;
  damage.call(this, t, amount, src, el, silent);
} as never;

// ---------------- Acumuladores ----------------
const E = ELEMENTS;
const z4 = () => Object.fromEntries(E.map((e) => [e, 0])) as Record<Element, number>;
const picks = z4(), wins = z4(), place = z4(), kills = z4(), deaths = z4(), surv = z4(), zoneDeaths = z4(), top3 = z4();
const vs: Record<string, number> = {};
// Momento da partida: começo (até 45 s), meio (até 100 s) e fim. Abates e mortes de cada elemento em cada um.
const PH = [45, 100, 1e9], phK = E.map(() => [0, 0, 0]), phD = E.map(() => [0, 0, 0]);
const rangeK = E.map(() => [0, 0, 0]);
const NB = BIOME_NAME.length;
const bTime = new Array(NB).fill(0), bDeaths = new Array(NB).fill(0);
const bKill = E.map(() => new Array(NB).fill(0)), bDeath = E.map(() => new Array(NB).fill(0)), bTimeEl = E.map(() => new Array(NB).fill(0));
let poiTime = 0, poiDeaths = 0, waterTime = 0, waterDeaths = 0, totalTime = 0, totalDeaths = 0;
const curve: number[] = new Array(20).fill(0);
let dur = 0, firstKill = 0, firstHit = 0, zoneKills = 0, nearest0 = 0, nearestMin = 1e9;
const phaseEnd = [0, 0, 0, 0, 0, 0];
const lvlT: number[][] = [[], []];
const loot: Record<string, number> = {}, left: Record<string, number> = {}, start: Record<string, number> = {};
let players = 0, secEl = 0, techExtra = 0, lvl2 = 0, lvl3 = 0, shrines = 0, combos = 0, swaps = 0;
const comboKind: Record<string, number> = {};
let burnT = 0, slowT = 0, stunT = 0, bushT = 0, hillT = 0, aliveT = 0, castSlowT = 0, wetT = 0;
let chiN = 0, chiSum = 0, chiFull = 0, chiLow = 0, fightN = 0, fightSum = 0, fightFull = 0, fightLow = 0;
const ttk: number[] = [];

for (let s = 1; s <= N; s++) {
  const w = new World(5000 + s, E[s % 4], 'B', 16, true);
  const m = w.map;
  for (const pk of w.pickups) start[pk.kind] = (start[pk.kind] ?? 0) + 1;
  let near = 0;
  for (const a of w.players) { let d = 1e9; for (const b of w.players) if (a !== b) d = Math.min(d, Math.hypot(a.x - b.x, a.y - b.y)); near += d; nearestMin = Math.min(nearestMin, d); }
  nearest0 += near / w.players.length;
  const fh = new Map<number, number>();
  const prevActive = w.players.map((p) => p.active);
  let gotKill = false, gotHit = false;
  lastCat.clear();
  while (!w.over && w.tick < 30 * 600) {
    burnStart = w.players.map((p) => p.burn > 0);
    burnSeen.clear();
    w.step(new Map());
    for (const e of w.events) {
      if (e.type === 'cast') casts[e.ability] = (casts[e.ability] ?? 0) + 1;
      else if (e.type === 'hit' && e.source >= 0) { if (!gotHit) { gotHit = true; firstHit += w.time; } if (!fh.has(e.target)) fh.set(e.target, w.time); }
      else if (e.type === 'combo') { combos++; comboKind[e.kind] = (comboKind[e.kind] ?? 0) + 1; }
      else if (e.type === 'shrine') shrines++;
      else if (e.type === 'levelUp') lvlT[e.level - 2].push(w.time);
      else if (e.type === 'pickup') {
        const k = e.label.endsWith('vida') ? 'erva' : e.label.endsWith('chi') ? 'chi' : e.label.startsWith('Técnica') ? 'técnica nova' : e.label.endsWith('maestria') ? 'pergaminho sem técnica nova' : e.label.startsWith('Novo') ? '2º elemento' : 'troca de elemento';
        loot[k] = (loot[k] ?? 0) + 1;
      } else if (e.type === 'kill') {
        const v = w.players[e.victim], b = m.biomeAt(v.x, v.y);
        if (!gotKill) { gotKill = true; firstKill += w.time; }
        totalDeaths++; bDeaths[b]++; deaths[v.primary]++; surv[v.primary] += w.time;
        bDeath[E.indexOf(v.primary)][b]++;
        const ph = PH.findIndex((t) => w.time < t);
        phD[E.indexOf(v.primary)][ph]++;
        if (e.killer >= 0) {
          const kk = w.players[e.killer], dist = Math.hypot(kk.x - v.x, kk.y - v.y);
          phK[E.indexOf(kk.primary)][ph]++;
          rangeK[E.indexOf(kk.primary)][dist < 3.5 ? 0 : dist < 7 ? 1 : 2]++;
        }
        if (m.places.some((p) => Math.hypot(p.x - v.x, p.y - v.y) < p.r)) poiDeaths++;
        if (m.groundAt(v.x, v.y, v.z) === G_WATER) waterDeaths++;
        const cat = lastCat.get(v.id) ?? 'outro';
        killsBy[cat] = (killsBy[cat] ?? 0) + 1;
        if (e.killer >= 0) {
          const k = w.players[e.killer];
          kills[k.primary]++; bKill[E.indexOf(k.primary)][b]++;
          vs[k.primary + '>' + v.primary] = (vs[k.primary + '>' + v.primary] ?? 0) + 1;
          const f = fh.get(v.id); if (f !== undefined) ttk.push(w.time - f);
        } else { zoneKills++; zoneDeaths[v.primary]++; }
      }
    }
    w.events.length = 0;
    for (const p of w.players) {
      if (!p.alive) continue;
      if (fh.has(p.id) && w.time - p.lastHitAt > 6) fh.delete(p.id);
      if (p.active !== prevActive[p.id]) { swaps++; prevActive[p.id] = p.active; }
      aliveT += DT;
      if (p.wet > 0) wetT += DT;
      if (p.burn > 0) burnT += DT; if (p.slow > 0) slowT += DT; if (p.stun > 0) stunT += DT; if (p.castSlowT > 0) castSlowT += DT;
      if (m.bushAt(p.x, p.y, p.z)) bushT += DT; if (p.z > 1) hillT += DT;
      if (w.tick % 15 === 0) {
        const b = m.biomeAt(p.x, p.y);
        bTime[b]++; totalTime++; bTimeEl[E.indexOf(p.primary)][b]++;
        if (m.places.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < q.r)) poiTime++;
        if (m.groundAt(p.x, p.y, p.z) === G_WATER) waterTime++;
        chiN++; chiSum += p.chi; if (p.chi >= 95) chiFull++; if (p.chi < 25) chiLow++;
        if (w.time - p.lastHitAt < 3) { fightN++; fightSum += p.chi; if (p.chi >= 95) fightFull++; if (p.chi < 25) fightLow++; }
      }
    }
    if (w.tick % (30 * 15) === 0) { const k = w.tick / (30 * 15) - 1; if (k < curve.length) curve[k] += w.aliveCount; }
  }
  for (let k = Math.floor(w.tick / (30 * 15)); k < curve.length; k++) curve[k] += 1;
  dur += w.time; phaseEnd[Math.min(5, w.zone.phase)]++;
  for (const pk of w.pickups) if (!pk.dead) left[pk.kind] = (left[pk.kind] ?? 0) + 1;
  for (const p of w.players) {
    players++; picks[p.primary]++; place[p.primary] += p.placement;
    if (p.placement <= 3) top3[p.primary]++;
    if (p.secondary) secEl++;
    techExtra += p.techs[p.primary].length - 1;
    if (p.level >= 2) lvl2++; if (p.level >= 3) lvl3++;
    if (p.id === w.winnerId) { wins[p.primary]++; surv[p.primary] += w.time; }
  }
}

// ---------------- Relatório ----------------
const pct = (a: number, b: number, d = 0) => (b ? ((100 * a) / b).toFixed(d) : '0') + '%';
const f = (n: number, d = 1) => n.toFixed(d);
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
const pad = (s: string | number, n: number) => String(s).padEnd(n);
const lp = (s: string | number, n: number) => String(s).padStart(n);
console.log(`\n# ${N} partidas de 16 bots\n`);
console.log('## Ritmo');
console.log(`duração média ${f(dur / N, 0)} s • 1º golpe aos ${f(firstHit / N, 0)} s • 1º abate aos ${f(firstKill / N, 0)} s • do 1º golpe à morte: mediana ${f(med(ttk))} s`);
console.log(`vivos a cada 15 s: ${curve.slice(0, 12).map((c) => f(c / N)).join(' ')}`);
console.log(`fase da zona ao acabar (0 a 5): ${phaseEnd.join(' ')} • mortes pela zona ${pct(zoneKills, totalDeaths)}`);
console.log(`distância ao inimigo mais próximo no início: média ${f(nearest0 / N)} tiles, mínima ${f(nearestMin)}`);

console.log('\n## Elementos (pelo elemento primário)');
console.log(pad('', 8) + ['jogadores', 'vitória', 'top 3', 'colocação', 'abates/j', 'dano causa', 'dano leva', 'sobrevive', 'morre zona'].map((h) => lp(h, 11)).join(''));
for (const e of E) {
  const n = picks[e];
  console.log(pad(e, 8) + [n, pct(wins[e], n, 1), pct(top3[e], n, 1), f(place[e] / n), f(kills[e] / n, 2), f((dealt[e] ?? 0) / n, 0), f((taken[e] ?? 0) / n, 0), f(surv[e] / n, 0) + ' s', pct(zoneDeaths[e], deaths[e])].map((v) => lp(v, 11)).join(''));
}
console.log('(vitória esperada: 6,3%; top 3 esperado: 18,8%)');
console.log('\nquem derruba quem (linha derruba coluna; % das trocas entre os dois que a linha ganhou):');
console.log(pad('', 8) + E.map((e) => lp(e, 8)).join(''));
for (const a of E) console.log(pad(a, 8) + E.map((b) => lp(a === b ? '-' : pct(vs[a + '>' + b] ?? 0, (vs[a + '>' + b] ?? 0) + (vs[b + '>' + a] ?? 0)), 8)).join(''));

console.log('\nmomento da partida (abates por morte do elemento em cada trecho) e distância do abate:');
console.log(pad('', 8) + ['até 45 s', '45-100 s', 'depois', '| perto', 'média', 'longe'].map((h) => lp(h, 10)).join(''));
for (let k = 0; k < 4; k++) {
  const tot = rangeK[k].reduce((a, b) => a + b, 0) || 1;
  console.log(pad(E[k], 8) + [0, 1, 2].map((q) => lp(phD[k][q] ? f(phK[k][q] / phD[k][q], 2) : '-', 10)).join('') + [0, 1, 2].map((q) => lp(pct(rangeK[k][q], tot), 10)).join(''));
}
console.log('(perto: menos de 3,5 tiles; média: até 7; longe: mais de 7)');
console.log('\n## Habilidades');
const tot = Object.values(dmg).reduce((a, b) => a + b, 0);
console.log(pad('', 16) + ['el.', 'tipo', 'usos/part.', 'acertos/uso', 'dano/uso', 'dano/chi', '% do dano', 'abates'].map((h) => lp(h, 12)).join(''));
const order = Object.values(ABILITIES).sort((a, b) => E.indexOf(a.element) - E.indexOf(b.element));
for (const d of order) {
  const c = casts[d.id] ?? 0, key = d.id;
  console.log(pad(d.name, 16) + [d.element, d.slot, f(c / N), c ? f((hits[key] ?? 0) / c, 2) : '-', c ? f((dmg[key] ?? 0) / c) : '-', d.chi && c ? f((dmg[key] ?? 0) / c / d.chi, 2) : '-', pct(dmg[key] ?? 0, tot, 1), killsBy[key] ?? 0].map((v) => lp(v, 12)).join(''));
}
for (const k of ['fogo no chão', 'queimadura', 'zona', 'outro']) console.log(pad(k, 16) + lp('', 60) + lp(pct(dmg[k] ?? 0, tot, 1), 12) + lp(killsBy[k] ?? 0, 12));

console.log('\n## Estados e posição (% do tempo vivo)');
console.log(`queimando ${pct(burnT, aliveT, 1)} • lento ${pct(slowT, aliveT, 1)} • atordoado ${pct(stunT, aliveT, 2)} • lento por atacar ${pct(castSlowT, aliveT, 1)} • em arbusto ${pct(bushT, aliveT, 1)} • em andar de cima ${pct(hillT, aliveT, 1)}`);
console.log(`molhado ${pct(wetT, aliveT, 1)}`);
console.log(`chi: médio ${f(chiSum / chiN, 0)}, cheio ${pct(chiFull, chiN)} do tempo, sem chi para técnica ${pct(chiLow, chiN)} • levando golpe: médio ${f(fightSum / fightN, 0)}, cheio ${pct(fightFull, fightN)}, sem chi ${pct(fightLow, fightN)}`);
console.log(`combos por partida: ${f(combos / N)} (${Object.entries(comboKind).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${f(v / N)}`).join(', ')})`);

console.log('\n## Progressão e saque (por jogador, salvo indicação)');
console.log(`maestria 2: ${pct(lvl2, players)} (mediana aos ${f(med(lvlT[0]), 0)} s) • maestria 3: ${pct(lvl3, players)} (mediana aos ${f(med(lvlT[1]), 0)} s) • 2º elemento: ${pct(secEl, players)} • trocas de elemento: ${f(swaps / players, 2)} • técnicas extras: ${f(techExtra / players, 2)}`);
console.log(`santuários usados por partida: ${f(shrines / N)}`);
console.log(`itens no chão ao começar (por partida): ${Object.entries(start).map(([k, v]) => `${k} ${f(v / N, 0)}`).join(', ')}`);
console.log(`coletas por partida: ${Object.entries(loot).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${f(v / N)}`).join(', ')}`);
console.log(`sobram no chão ao acabar (por partida, com o que os mortos deixam): ${Object.entries(left).map(([k, v]) => `${k} ${f(v / N, 0)}`).join(', ')}`);

console.log('\n## Mapa');
console.log(pad('', 24) + ['tempo', 'mortes', 'perigo'].map((h) => lp(h, 9)).join('') + '   abates/mortes por elemento: ' + E.join(' '));
for (let b = 0; b < NB; b++) {
  const kd = E.map((_, k) => (bDeath[k][b] ? f(bKill[k][b] / bDeath[k][b], 2) : '-'));
  console.log(pad(BIOME_NAME[b], 24) + [pct(bTime[b], totalTime), pct(bDeaths[b], totalDeaths), f((bDeaths[b] / totalDeaths) / (bTime[b] / totalTime), 2)].map((v) => lp(v, 9)).join('') + '   ' + kd.join('  '));
}
console.log('(perigo = fatia das mortes dividida pela fatia do tempo; 1 = na média)');
console.log(`dentro de marcos: ${pct(poiTime, totalTime)} do tempo, ${pct(poiDeaths, totalDeaths)} das mortes • na água: ${pct(waterTime, totalTime)} do tempo, ${pct(waterDeaths, totalDeaths)} das mortes`);
