import {
  BUSH_COOL, BUSH_DRY, BUSH_FLOWER, BUSH_REED, BUSH_WARM, B_ASH, B_FOREST, B_GROVE, B_HIGHLAND, B_MARSH, B_MEADOW, G_BURNT, G_COBBLE, G_DIRT,
  G_GRASS, G_PLANK, G_ROCK, G_SAND, G_STONE, G_TATAMI, G_WATER, G_WOOD, TREE_BAMBOO, TREE_CHERRY, TREE_DEAD, TREE_PINE, TREE_ROUND, TREE_WARM,
  type Point,
} from '../map';
import { type Gen } from './gen';
import type { Landmarks } from './landmarks';

/** Regiões, água e chão de cada uma, e o rio em arco. Preenche `g.sites`. */
export function terrain(g: Gen) {
  const { m, rng, nElev, nBush, nWarp, nPatch, S, C, N, sites, at, shuffle, disc } = g;
  // ---------------- Regiões ----------------
  const pool = shuffle([B_FOREST, B_GROVE, B_HIGHLAND, B_MARSH, B_ASH, B_MEADOW, B_FOREST, rng.pick([B_GROVE, B_HIGHLAND, B_ASH])]);
  for (let gy = 0; gy < 3; gy++) for (let gx = 0; gx < 3; gx++) {
    const center = gx === 1 && gy === 1;
    const j = center ? 0 : 5;
    const x = Math.max(21, Math.min(S - 22, Math.round((gx + 0.5) * (S / 3) + rng.range(-j, j))));
    const y = Math.max(21, Math.min(S - 22, Math.round((gy + 0.5) * (S / 3) + rng.range(-j, j))));
    sites.push({ x, y, biome: center ? B_MEADOW : pool.pop()! });
  }
  /** Outra região mais próxima e quanto o tile está para dentro da sua (0 na divisa, 1 no miolo). */
  const other = new Uint8Array(N), inner = new Float32Array(N);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const wx = x + (nWarp(x * 0.04, y * 0.04) - 0.5) * 20, wy = y + (nWarp(x * 0.04 + 40, y * 0.04 + 17) - 0.5) * 20;
    let a = 0, b = 0, d1 = 1e9, d2 = 1e9;
    for (let k = 0; k < sites.length; k++) {
      const d = Math.hypot(sites[k].x - wx, sites[k].y - wy);
      if (d < d1) { d2 = d1; b = a; d1 = d; a = k; } else if (d < d2) { d2 = d; b = k; }
    }
    const i = at(x, y);
    m.biome[i] = sites[a].biome; other[i] = sites[b].biome; inner[i] = Math.min(1, (d2 - d1) / 8);
  }

  // ---------------- Água e chão de cada região ----------------
  const WATER_T = [0.27, 0.26, 0.26, 0.19, 0.345, 0.17];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = at(x, y), b = m.biome[i];
    const e = nElev(x * 0.055, y * 0.055);
    const k = 0.5 + 0.5 * inner[i];
    const thr = WATER_T[other[i]] + (WATER_T[b] - WATER_T[other[i]]) * k;
    const p = nPatch(x * 0.11, y * 0.11);
    // Perto da divisa, o chão próprio da região rareia.
    const deep = inner[i] + (p - 0.5) * 0.5 > 0.28;
    let gt = G_GRASS;
    // Alagado: além dos lagos, poças espalhadas.
    if (e < thr || (b === B_MARSH && deep && e < thr + 0.16 && nBush(x * 0.21 + 9, y * 0.21) > 0.66)) gt = G_WATER;
    else if (e < thr + 0.05) gt = b === B_MARSH || b === B_FOREST ? G_DIRT : b === B_ASH || b === B_HIGHLAND ? G_ROCK : G_SAND;
    else if (b === B_ASH && deep) gt = p > 0.63 ? G_ROCK : p > 0.3 ? G_BURNT : G_GRASS;
    else if (b === B_HIGHLAND && deep) gt = p > 0.58 ? G_ROCK : p < 0.3 ? G_DIRT : G_GRASS;
    else if (b === B_MARSH && deep && p > 0.66) gt = G_DIRT;
    m.ground[i] = gt;
  }

  // ---------------- Rio em arco ----------------
  const marsh = sites.find((s) => s.biome === B_MARSH)!;
  {
    const am = Math.atan2(marsh.y - C, marsh.x - C), rm = Math.hypot(marsh.x - C, marsh.y - C);
    const span = rng.range(2.0, 2.7), a0 = am - span * rng.range(0.35, 0.65), ph = rng.range(0, 50);
    for (let t = 0; t <= 1; t += 0.0022) {
      const a = a0 + span * t;
      let r = 38 + (nWarp(t * 3.3 + ph, 7.7) - 0.5) * 15;
      r += (rm - r) * Math.exp(-((a - am) ** 2) / 0.16);
      const end = Math.max(0, Math.abs(t - 0.5) * 2 - 0.7) / 0.3;
      r += end * end * 40;
      const x = C + Math.cos(a) * r, y = C + Math.sin(a) * r;
      const w = 1.3 + nPatch(t * 9 + ph, 3.3) * 1.0;
      disc(x, y, w + 1.2, (tx, ty, d) => {
        const i = at(tx, ty);
        if (d <= w) m.ground[i] = G_WATER;
        else if (m.ground[i] === G_GRASS) m.ground[i] = m.biome[i] === B_MARSH || m.biome[i] === B_FOREST ? G_DIRT : G_SAND;
      });
    }
  }
}

/** Estradas de terra do templo aos marcos e o anel externo, com lanternas na beira. */
export function roads(g: Gen, lm: Landmarks) {
  const { m, rng, nWarp, road, keepFree, at, ok, disc, put, wipe, hasLoot } = g;
  const { hub, T, TR } = lm;
  const lanternSpots: Point[] = [];
  const carve = (a: Point, b: Point, k: number) => {
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 2) return;
    const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L, amp = Math.min(3.2, L * 0.09);
    const n = Math.ceil(L / 0.35);
    for (let q = 0; q <= n; q++) {
      const t = q / n;
      const off = Math.sin(t * Math.PI) * amp * (nWarp(t * 2.6 + k * 7.1, k * 3.3) - 0.5) * 2.4;
      const x = a.x + (b.x - a.x) * t + nx * off, y = a.y + (b.y - a.y) * t + ny * off;
      disc(x, y, 1.45, (tx, ty, d) => {
        const i = at(tx, ty), gt = m.ground[i];
        if (m.bld[i] || m.stairAt[0][i] || m.objAt[0][i] !== -1 || gt === G_STONE || gt === G_PLANK || gt === G_COBBLE || gt === G_WOOD || gt === G_TATAMI) return;
        if (gt === G_WATER) { m.ground[i] = G_PLANK; road[i] = 1; return; }
        if (d > 0.95) return;
        m.ground[i] = G_DIRT; road[i] = 1;
      });
      // Lanterna na beira, de trecho em trecho.
      if (q % 26 === 13) lanternSpots.push({ x: x + nx * 1.9 * (q % 52 === 13 ? 1 : -1), y: y + ny * 1.9 * (q % 52 === 13 ? 1 : -1) });
    }
  };
  const gates: Point[] = [
    { x: T.cx + 0.5, y: TR.y0 - 1.5 }, { x: TR.x0 - 1.5, y: T.cy + 0.5 }, { x: TR.x1 + 2.5, y: T.cy + 0.5 }, { x: T.cx + 0.5, y: TR.y1 + 2.5 },
  ];
  for (const gate of gates) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) wipe(Math.floor(gate.x) + dx, Math.floor(gate.y) + dy, 0);
  [1, 3, 5, 7].forEach((k, q) => carve(gates[q], hub[k], k));
  // Anel externo: alguns trechos ficam de fora, para o mapa não virar uma grade.
  const ring = [[0, 1], [1, 2], [2, 5], [5, 8], [8, 7], [7, 6], [6, 3], [3, 0]];
  const skip = rng.int(0, 7);
  ring.forEach(([a, b], q) => { if (q !== skip && q !== (skip + 3) % 8) carve(hub[a], hub[b], 10 + q); });
  for (const l of lanternSpots) {
    const tx = Math.floor(l.x), ty = Math.floor(l.y);
    if (!ok(tx, ty) || m.bld[at(tx, ty)] || m.peek[at(tx, ty)] || keepFree[at(tx, ty)] || hasLoot(tx, ty, 0)) continue; // não tapa item, porta nem pé de escada
    if (m.isFreeLand(tx, ty) && !road[at(tx, ty)]) put('lantern', tx, ty, 0);
  }
}

/** Árvores da borda e a vegetação de cada região, fora do que está reservado. */
export function vegetation(g: Gen) {
  const { m, rng, nForest, nBush, S, reserved, road, at, put } = g;
  const BORDER_TREE = [TREE_ROUND, TREE_PINE, TREE_CHERRY, TREE_PINE, TREE_ROUND, TREE_DEAD];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (x > 1 && y > 1 && x < S - 2 && y < S - 2) continue;
    const i = at(x, y);
    if (m.ground[i] === G_WATER || m.ground[i] === G_PLANK) m.ground[i] = G_GRASS;
    put('tree', x, y, 0, BORDER_TREE[m.biome[i]]);
  }
  const nearWater = (x: number, y: number) => m.ground[at(x - 1, y)] === G_WATER || m.ground[at(x + 1, y)] === G_WATER || m.ground[at(x, y - 1)] === G_WATER || m.ground[at(x, y + 1)] === G_WATER;
  for (let y = 2; y < S - 2; y++) for (let x = 2; x < S - 2; x++) {
    const i = at(x, y);
    if (reserved[i] || road[i] || m.bld[i] || m.peek[i] || m.objAt[0][i] !== -1 || m.stairAt[0][i]) continue;
    const gt = m.ground[i], b = m.biome[i];
    if (gt === G_PLANK || gt === G_STONE || gt === G_COBBLE) continue;
    if (gt === G_WATER) {
      // Juncos na água rasa do alagado.
      if (b === B_MARSH && nearWater(x, y) && rng.chance(0.22)) put('bush', x, y, 0, BUSH_REED);
      continue;
    }
    const f = nForest(x * 0.07, y * 0.07), bu = nBush(x * 0.09, y * 0.09);
    const open = !m.block[0][at(x - 1, y)] && !m.block[0][at(x, y - 1)];
    const soil = gt === G_GRASS || gt === G_DIRT;
    const tree = (p: number, v: number) => soil && open && rng.chance(p) && !!put('tree', x, y, 0, v);
    // Na terra queimada a pedra é basalto (variantes 3 a 5).
    const rv = b === B_ASH ? 3 + rng.int(0, 2) : -1;
    const rocks = (pBig: number, pSmall: number) => open && (rng.chance(pBig) ? !!put('bigrock', x, y, 0, rv) : rng.chance(pSmall) && !!put('rock', x, y, 0, rv));
    const bush = (p: number, v: number) => gt !== G_ROCK && rng.chance(p) && !!put('bush', x, y, 0, v);
    switch (b) {
      case B_FOREST:
        if (tree(f > 0.4 ? 0.33 : 0.1, rng.chance(0.85) ? TREE_PINE : TREE_ROUND)) break;
        if (rocks(0.008, 0.012)) break;
        bush(bu > 0.64 ? 0.26 : 0.02, BUSH_COOL);
        break;
      case B_GROVE:
        if (bu > 0.64 && tree(0.5, TREE_BAMBOO)) break; // touceiras de bambu
        if (tree(f > 0.55 ? 0.2 : 0.035, rng.chance(0.7) ? TREE_CHERRY : TREE_WARM)) break;
        if (rocks(0.004, 0.01)) break;
        bush(bu < 0.36 ? 0.3 : 0.02, BUSH_FLOWER);
        break;
      case B_HIGHLAND:
        if (rocks(0.04, 0.04)) break;
        if (tree(f > 0.62 ? 0.1 : 0.012, TREE_PINE)) break;
        bush(bu > 0.62 ? 0.16 : 0.012, BUSH_DRY);
        break;
      case B_MARSH:
        if (nearWater(x, y) && bush(0.34, BUSH_REED)) break;
        if (tree(f > 0.6 ? 0.14 : 0.02, TREE_ROUND)) break;
        if (rocks(0.004, 0.008)) break;
        bush(bu > 0.6 ? 0.3 : 0.03, rng.chance(0.5) ? BUSH_REED : BUSH_COOL);
        break;
      case B_ASH:
        if (tree(f > 0.5 ? 0.09 : 0.03, TREE_DEAD)) break;
        if (rocks(0.022, 0.03)) break;
        bush(bu > 0.62 ? 0.14 : 0.01, BUSH_DRY);
        break;
      default:
        if (tree(f > 0.6 ? 0.22 : 0.014, rng.chance(0.5) ? TREE_ROUND : TREE_WARM)) break;
        if (rocks(0.008, 0.012)) break;
        bush(bu > 0.6 ? 0.4 : 0.016, rng.chance(0.3) ? BUSH_FLOWER : BUSH_WARM);
    }
  }
}
