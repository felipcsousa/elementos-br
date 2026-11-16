import { MAP_SIZE } from './config';
import { Rng, makeNoise } from './rng';
import type { ObjKind, Shrine, WorldObject } from './types';

/** Chão. G_ROCK é pedra natural (planalto, cratera); G_PLANK é o tabuado de pontes e docas. */
export const G_GRASS = 0, G_SAND = 1, G_WATER = 2, G_DIRT = 3, G_STONE = 4, G_BURNT = 5, G_ROCK = 6, G_PLANK = 7;

/** Regiões do mapa: cada uma tem chão, vegetação, marco e som próprios. */
export const B_MEADOW = 0, B_FOREST = 1, B_GROVE = 2, B_HIGHLAND = 3, B_MARSH = 4, B_ASH = 5;
export const BIOME_NAME = ['Campina', 'Mata Fechada', 'Bosque das Cerejeiras', 'Planalto de Pedra', 'Alagado', 'Terra Queimada'];

/** Variantes de árvore e de arbusto (o renderer escolhe o modelo por elas). */
export const TREE_ROUND = 0, TREE_PINE = 1, TREE_CHERRY = 2, TREE_WARM = 3, TREE_BAMBOO = 4, TREE_DEAD = 5;
export const BUSH_WARM = 0, BUSH_COOL = 1, BUSH_FLOWER = 2, BUSH_REED = 3, BUSH_DRY = 4;

/** Altura de bloqueio de visão de cada objeto (andares). */
export const OBJ_H: Record<ObjKind, number> = { tree: 3, bigrock: 2, rock: 1, bush: 1, wall: 2, shrine: 2, hill: 0, lantern: 1 };
const OBJ_BLOCK: Record<ObjKind, boolean> = { tree: true, bigrock: true, rock: true, bush: false, wall: true, shrine: true, hill: false, lantern: true };

export interface Point { x: number; y: number }
/** Ponto de item. `rich` = dentro de um marco: sai mais pergaminho. */
export interface LootPoint extends Point { rich?: boolean }
/** Marco com nome (templo, vila, docas...): aparece no HUD quando o jogador está perto. */
export interface Place { name: string; x: number; y: number; r: number }

export class GameMap {
  readonly size = MAP_SIZE;
  readonly ground: Uint8Array;
  /** Altura do terreno (0 ou 1 = morro). */
  readonly gh: Uint8Array;
  /** Altura estática de objetos para linha de visão. */
  readonly objH: Float32Array;
  /** Altura dinâmica (muralhas, vapor, poeira). Recalculada a cada tick. */
  readonly dynH: Float32Array;
  readonly block: Uint8Array;
  readonly bush: Uint8Array;
  readonly objAt: Int32Array;
  /** Região de cada tile (B_*). */
  readonly biome: Uint8Array;
  objects: WorldObject[] = [];
  shrines: Shrine[] = [];
  spawns: Point[] = [];
  loot: LootPoint[] = [];
  places: Place[] = [];
  /** Tiles cujo chão mudou (ex.: grama queimada); o renderer consome. */
  dirtyTiles: number[] = [];

  constructor() {
    const n = this.size * this.size;
    this.ground = new Uint8Array(n);
    this.gh = new Uint8Array(n);
    this.objH = new Float32Array(n);
    this.dynH = new Float32Array(n);
    this.block = new Uint8Array(n);
    this.bush = new Uint8Array(n);
    this.objAt = new Int32Array(n).fill(-1);
    this.biome = new Uint8Array(n);
  }

  biomeAt(x: number, y: number): number {
    const tx = Math.floor(x), ty = Math.floor(y);
    return this.inBounds(tx, ty) ? this.biome[ty * this.size + tx] : B_MEADOW;
  }
  /** Nome do lugar onde o ponto está: o marco, se estiver dentro de um, ou a região. */
  placeName(x: number, y: number): string {
    for (const p of this.places) if (Math.hypot(p.x - x, p.y - y) < p.r) return p.name;
    return BIOME_NAME[this.biomeAt(x, y)];
  }

  idx(tx: number, ty: number) { return ty * this.size + tx; }
  inBounds(tx: number, ty: number) { return tx >= 0 && ty >= 0 && tx < this.size && ty < this.size; }

  losH(tx: number, ty: number): number {
    if (!this.inBounds(tx, ty)) return 99;
    const i = ty * this.size + tx;
    const o = this.objH[i], d = this.dynH[i];
    return this.gh[i] + (o > d ? o : d);
  }
  isBlocked(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return true;
    return this.block[ty * this.size + tx] === 1;
  }
  groundAt(x: number, y: number): number {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (!this.inBounds(tx, ty)) return G_GRASS;
    return this.ground[ty * this.size + tx];
  }
  heightAt(x: number, y: number): number {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (!this.inBounds(tx, ty)) return 0;
    return this.gh[ty * this.size + tx];
  }
  bushAt(x: number, y: number): boolean {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (!this.inBounds(tx, ty)) return false;
    return this.bush[ty * this.size + tx] === 1;
  }

  addObject(kind: ObjKind, tx: number, ty: number, rng: Rng, variant = -1): WorldObject | null {
    if (!this.inBounds(tx, ty)) return null;
    const i = this.idx(tx, ty);
    if (this.objAt[i] !== -1) return null;
    const rv = rng.int(0, 2);
    const o: WorldObject = { id: this.objects.length, kind, tx, ty, rot: rng.range(0, Math.PI * 2), variant: variant >= 0 ? variant : rv, alive: true };
    if (kind === 'wall') o.rot = rng.int(0, 3) * (Math.PI / 2);
    this.objects.push(o);
    this.objAt[i] = o.id;
    this.objH[i] = OBJ_H[kind];
    this.block[i] = OBJ_BLOCK[kind] ? 1 : 0;
    this.bush[i] = kind === 'bush' ? 1 : 0;
    return o;
  }

  /** Destrói um objeto (arbusto queimado). */
  removeObject(id: number) {
    const o = this.objects[id];
    if (!o || !o.alive) return;
    o.alive = false;
    const i = this.idx(o.tx, o.ty);
    this.objAt[i] = -1; this.objH[i] = 0; this.block[i] = 0; this.bush[i] = 0;
    this.setGround(o.tx, o.ty, G_BURNT);
  }

  setGround(tx: number, ty: number, g: number) {
    if (!this.inBounds(tx, ty)) return;
    const i = this.idx(tx, ty);
    if (this.ground[i] === g) return;
    if (g === G_BURNT && this.ground[i] !== G_GRASS && this.ground[i] !== G_DIRT) return;
    this.ground[i] = g;
    this.dirtyTiles.push(i);
  }

  isFreeLand(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return false;
    const i = this.idx(tx, ty);
    return this.block[i] === 0 && this.ground[i] !== G_WATER && this.objAt[i] === -1;
  }
}

/**
 * Gera o mapa. A ideia é dar lugares com identidade em vez de um campo uniforme:
 * - nove regiões (grade 3x3 com sementes deslocadas), com o templo sempre no centro;
 * - um rio em arco em volta do centro, que passa pelo alagado e sai por duas bordas;
 * - um marco por região (vila, ruínas, jardim, círculo de pedra, docas, cratera);
 * - estradas de terra ligando os marcos, com ponte de tábuas onde cruzam água.
 */
export function generateMap(seed: number): GameMap {
  const m = new GameMap();
  const rng = new Rng(seed);
  const nElev = makeNoise(seed + 11), nForest = makeNoise(seed + 23), nHill = makeNoise(seed + 37), nBush = makeNoise(seed + 41);
  const nWarp = makeNoise(seed + 53), nPatch = makeNoise(seed + 67);
  const S = m.size, C = S / 2;
  const reserved = new Uint8Array(S * S);
  const road = new Uint8Array(S * S);
  const at = (x: number, y: number) => y * S + x;
  const shuffle = <T>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = rng.int(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  /** Percorre os tiles de um disco. */
  const disc = (cx: number, cy: number, r: number, fn: (x: number, y: number, d: number) => void) => {
    for (let y = Math.max(2, Math.floor(cy - r)); y <= Math.min(S - 3, Math.ceil(cy + r)); y++)
      for (let x = Math.max(2, Math.floor(cx - r)); x <= Math.min(S - 3, Math.ceil(cx + r)); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d <= r) fn(x, y, d);
      }
  };

  // ---------------- 1. Regiões ----------------
  const pool = shuffle([B_FOREST, B_GROVE, B_HIGHLAND, B_MARSH, B_ASH, B_MEADOW, B_FOREST, rng.pick([B_GROVE, B_HIGHLAND, B_ASH])]);
  const sites: { x: number; y: number; biome: number }[] = [];
  for (let gy = 0; gy < 3; gy++) for (let gx = 0; gx < 3; gx++) {
    const center = gx === 1 && gy === 1;
    const j = center ? 0 : 5;
    const x = Math.max(13, Math.min(S - 14, Math.round((gx + 0.5) * (S / 3) + rng.range(-j, j))));
    const y = Math.max(13, Math.min(S - 14, Math.round((gy + 0.5) * (S / 3) + rng.range(-j, j))));
    sites.push({ x, y, biome: center ? B_MEADOW : pool.pop()! });
  }
  /** Outra região mais próxima e quanto o tile está para dentro da sua (0 na divisa, 1 no miolo). */
  const other = new Uint8Array(S * S), inner = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const wx = x + (nWarp(x * 0.045, y * 0.045) - 0.5) * 16, wy = y + (nWarp(x * 0.045 + 40, y * 0.045 + 17) - 0.5) * 16;
    let a = 0, b = 0, d1 = 1e9, d2 = 1e9;
    for (let k = 0; k < sites.length; k++) {
      const d = Math.hypot(sites[k].x - wx, sites[k].y - wy);
      if (d < d1) { d2 = d1; b = a; d1 = d; a = k; } else if (d < d2) { d2 = d; b = k; }
    }
    const i = at(x, y);
    m.biome[i] = sites[a].biome; other[i] = sites[b].biome; inner[i] = Math.min(1, (d2 - d1) / 7);
  }

  // ---------------- 2. Relevo, água e chão de cada região ----------------
  const WATER_T = [0.27, 0.26, 0.26, 0.19, 0.345, 0.17];
  const HILL_T = [0.66, 0.69, 0.7, 0.56, 9, 0.61];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = at(x, y), b = m.biome[i];
    const e = nElev(x * 0.055, y * 0.055);
    const k = 0.5 + 0.5 * inner[i];
    const thr = WATER_T[other[i]] + (WATER_T[b] - WATER_T[other[i]]) * k;
    const p = nPatch(x * 0.11, y * 0.11);
    // Perto da divisa, o chão próprio da região rareia.
    const deep = inner[i] + (p - 0.5) * 0.5 > 0.28;
    let g = G_GRASS;
    // Alagado: além dos lagos, poças espalhadas.
    if (e < thr || (b === B_MARSH && deep && e < thr + 0.16 && nBush(x * 0.21 + 9, y * 0.21) > 0.66)) g = G_WATER;
    else if (e < thr + 0.05) g = b === B_MARSH || b === B_FOREST ? G_DIRT : b === B_ASH || b === B_HIGHLAND ? G_ROCK : G_SAND;
    else if (b === B_ASH && deep) g = p > 0.63 ? G_ROCK : p > 0.3 ? G_BURNT : G_GRASS;
    else if (b === B_HIGHLAND && deep) g = p > 0.58 ? G_ROCK : p < 0.3 ? G_DIRT : G_GRASS;
    else if (b === B_MARSH && deep && p > 0.66) g = G_DIRT;
    m.ground[i] = g;
    if (g !== G_WATER && g !== G_SAND && e > thr + 0.11 && nHill(x * 0.06 + 50, y * 0.06) > HILL_T[b]) m.gh[i] = 1;
  }

  // ---------------- 3. Rio em arco ----------------
  const marsh = sites.find((s) => s.biome === B_MARSH)!;
  {
    const am = Math.atan2(marsh.y - C, marsh.x - C), rm = Math.hypot(marsh.x - C, marsh.y - C);
    const span = rng.range(2.0, 2.7), a0 = am - span * rng.range(0.35, 0.65), ph = rng.range(0, 50);
    for (let t = 0; t <= 1; t += 0.003) {
      const a = a0 + span * t;
      let r = 28 + (nWarp(t * 3.3 + ph, 7.7) - 0.5) * 13;
      r += (rm - r) * Math.exp(-((a - am) ** 2) / 0.16);
      const end = Math.max(0, Math.abs(t - 0.5) * 2 - 0.7) / 0.3;
      r += end * end * 30;
      const x = C + Math.cos(a) * r, y = C + Math.sin(a) * r;
      const w = 1.25 + nPatch(t * 9 + ph, 3.3) * 0.9;
      disc(x, y, w + 1.2, (tx, ty, d) => {
        const i = at(tx, ty);
        m.gh[i] = 0;
        if (d <= w) m.ground[i] = G_WATER;
        else if (m.ground[i] === G_GRASS) m.ground[i] = m.biome[i] === B_MARSH || m.biome[i] === B_FOREST ? G_DIRT : G_SAND;
      });
    }
  }

  // ---------------- 4. Marcos ----------------
  /** Limpa uma área para construção: sem morro e sem água. */
  const clear = (cx: number, cy: number, r: number, ground = -1) => disc(cx, cy, r, (x, y) => {
    const i = at(x, y);
    m.gh[i] = 0; reserved[i] = 1;
    if (ground >= 0) m.ground[i] = ground; else if (m.ground[i] === G_WATER) m.ground[i] = G_GRASS;
  });
  /** Recinto de muros com chão de pedra. `doors` lista os tiles do perímetro que ficam abertos. */
  const enclosure = (x0: number, y0: number, w: number, h: number, doors: Set<number>, broken: number) => {
    for (let y = y0 - 1; y <= y0 + h; y++) for (let x = x0 - 1; x <= x0 + w; x++) {
      if (!m.inBounds(x, y)) continue;
      const i = at(x, y);
      m.gh[i] = 0; reserved[i] = 1;
      if (m.ground[i] === G_WATER) m.ground[i] = G_GRASS;
    }
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const i = at(x, y);
      m.ground[i] = G_STONE;
      const edge = x === x0 || y === y0 || x === x0 + w - 1 || y === y0 + h - 1;
      if (edge && !doors.has(i) && !rng.chance(broken)) m.addObject('wall', x, y, rng);
    }
  };
  const placeShrine = (tx: number, ty: number) => {
    const o = m.addObject('shrine', tx, ty, rng);
    if (o) m.shrines.push({ id: o.id, x: tx + 0.5, y: ty + 0.5, cooldown: 0 });
  };
  const lootIn = (x0: number, y0: number, x1: number, y1: number, n: number, rich: number) => {
    for (let k = 0, tries = 0; k < n && tries < 60; tries++) {
      const tx = rng.int(x0, x1), ty = rng.int(y0, y1);
      if (!m.isFreeLand(tx, ty) || m.loot.some((l) => Math.floor(l.x) === tx && Math.floor(l.y) === ty)) continue;
      m.loot.push({ x: tx + 0.5, y: ty + 0.5, rich: k < rich });
      k++;
    }
  };
  /** Pontas de estrada de cada região (onde a estrada chega no marco). */
  const hub: Point[] = sites.map((s) => ({ x: s.x + 0.5, y: s.y + 0.5 }));

  // Templo do centro: pátio murado com quatro portões, santuário no meio e lanternas nos cantos.
  const T = { w: 15, h: 13, x0: sites[4].x - 7, y0: sites[4].y - 6, cx: sites[4].x, cy: sites[4].y };
  {
    const doors = new Set<number>();
    for (let k = -1; k <= 1; k++) {
      doors.add(at(T.cx + k, T.y0)); doors.add(at(T.cx + k, T.y0 + T.h - 1));
      doors.add(at(T.x0, T.cy + k)); doors.add(at(T.x0 + T.w - 1, T.cy + k));
    }
    clear(T.cx + 0.5, T.cy + 0.5, 11);
    enclosure(T.x0, T.y0, T.w, T.h, doors, 0.05);
    placeShrine(T.cx, T.cy);
    for (const [dx, dy] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) m.addObject('wall', T.cx + dx, T.cy + dy, rng, 0);
    for (const [dx, dy] of [[-5, -4], [5, -4], [-5, 4], [5, 4]]) m.addObject('lantern', T.cx + dx, T.cy + dy, rng);
    lootIn(T.x0 + 1, T.y0 + 1, T.x0 + T.w - 2, T.y0 + T.h - 2, 7, 5);
    m.places.push({ name: 'Templo do Centro', x: T.cx + 0.5, y: T.cy + 0.5, r: 9.5 });
  }

  sites.forEach((s, k) => {
    if (k === 4) return;
    const { x: sx, y: sy } = s;
    switch (s.biome) {
      case B_MEADOW: {
        // Vila: três casas com duas portas em volta de um largo de terra batida.
        clear(sx + 0.5, sy + 0.5, 10);
        const a0 = rng.range(0, Math.PI * 2);
        for (let h = 0; h < 3; h++) {
          const a = a0 + (h / 3) * Math.PI * 2;
          const wide = Math.abs(Math.cos(a)) < 0.7;
          const w = wide ? 6 : 5, hh = wide ? 5 : 6;
          const x0 = Math.round(sx + Math.cos(a) * 6.5 - w / 2), y0 = Math.round(sy + Math.sin(a) * 6.5 - hh / 2);
          const doors = new Set<number>();
          // Portas nos dois lados compridos, desencontradas.
          if (wide) { doors.add(at(x0 + 1 + (h % 3), y0)); doors.add(at(x0 + w - 2 - (h % 3), y0 + hh - 1)); }
          else { doors.add(at(x0, y0 + 1 + (h % 3))); doors.add(at(x0 + w - 1, y0 + hh - 2 - (h % 3))); }
          enclosure(x0, y0, w, hh, doors, 0);
          lootIn(x0 + 1, y0 + 1, x0 + w - 2, y0 + hh - 2, 2, 1);
        }
        disc(sx + 0.5, sy + 0.5, 3.2, (x, y) => { const i = at(x, y); if (m.ground[i] === G_GRASS) m.ground[i] = G_DIRT; });
        m.addObject('lantern', sx - 2, sy - 2, rng); m.addObject('lantern', sx + 2, sy + 2, rng);
        m.places.push({ name: 'Vila da Campina', x: sx + 0.5, y: sy + 0.5, r: 10 });
        break;
      }
      case B_FOREST: {
        // Ruínas tomadas pela mata: recinto maior, muros caídos, santuário no meio.
        const w = rng.int(8, 11), h = rng.int(7, 9);
        const x0 = sx - (w >> 1), y0 = sy - (h >> 1);
        const doors = new Set<number>();
        const dT = rng.int(x0 + 1, x0 + w - 3), dB = rng.int(x0 + 1, x0 + w - 3), dL = rng.int(y0 + 1, y0 + h - 3), dR = rng.int(y0 + 1, y0 + h - 3);
        for (let q = 0; q < 2; q++) { doors.add(at(dT + q, y0)); doors.add(at(dB + q, y0 + h - 1)); doors.add(at(x0, dL + q)); doors.add(at(x0 + w - 1, dR + q)); }
        enclosure(x0, y0, w, h, doors, 0.3);
        placeShrine(sx, sy);
        lootIn(x0 + 1, y0 + 1, x0 + w - 2, y0 + h - 2, 4, 2);
        m.places.push({ name: 'Ruínas da Mata', x: sx + 0.5, y: sy + 0.5, r: 7.5 });
        break;
      }
      case B_GROVE: {
        // Jardim: santuário dentro de um anel de lajes, lanternas e cerejeiras em roda.
        clear(sx + 0.5, sy + 0.5, 8);
        disc(sx + 0.5, sy + 0.5, 5, (x, y, d) => { if (Math.abs(d - 4) < 0.75 || d < 1.6) m.ground[at(x, y)] = G_STONE; });
        placeShrine(sx, sy);
        for (let q = 0; q < 4; q++) { const a = Math.PI / 4 + (q * Math.PI) / 2; m.addObject('lantern', Math.round(sx + Math.cos(a) * 2.9), Math.round(sy + Math.sin(a) * 2.9), rng); }
        for (let q = 0; q < 10; q++) {
          if (q % 5 === 0) continue; // duas entradas
          const a = (q / 10) * Math.PI * 2 + 0.2;
          m.addObject('tree', Math.round(sx + Math.cos(a) * 6.6), Math.round(sy + Math.sin(a) * 6.6), rng, TREE_CHERRY);
        }
        lootIn(sx - 3, sy - 3, sx + 3, sy + 3, 3, 1);
        m.places.push({ name: 'Jardim das Cerejeiras', x: sx + 0.5, y: sy + 0.5, r: 8 });
        break;
      }
      case B_HIGHLAND: {
        // Círculo de pedra: menires em roda sobre a rocha, santuário no meio.
        clear(sx + 0.5, sy + 0.5, 7, G_ROCK);
        placeShrine(sx, sy);
        for (let q = 0; q < 9; q++) { const a = (q / 9) * Math.PI * 2 + 0.35; m.addObject('bigrock', Math.round(sx + Math.cos(a) * 4.6), Math.round(sy + Math.sin(a) * 4.6), rng); }
        lootIn(sx - 3, sy - 3, sx + 3, sy + 3, 3, 1);
        m.places.push({ name: 'Círculo de Pedra', x: sx + 0.5, y: sy + 0.5, r: 7.5 });
        break;
      }
      case B_MARSH: {
        // Docas: tablado sobre um lago, com passarelas até a margem.
        disc(sx + 0.5, sy + 0.5, 8, (x, y, d) => {
          const i = at(x, y);
          m.gh[i] = 0; reserved[i] = 1;
          if (d < 6.2 + (nPatch(x * 0.3, y * 0.3) - 0.5) * 2) m.ground[i] = G_WATER;
        });
        for (let y = sy - 2; y <= sy + 2; y++) for (let x = sx - 2; x <= sx + 2; x++) m.ground[at(x, y)] = G_PLANK;
        const horiz = rng.chance(0.5);
        for (let q = -9; q <= 9; q++) for (const o of [0, 1]) {
          const x = horiz ? sx + q : sx - 1 + o, y = horiz ? sy - 1 + o : sy + q;
          if (m.inBounds(x, y) && x > 2 && y > 2 && x < S - 3 && y < S - 3 && m.ground[at(x, y)] === G_WATER) m.ground[at(x, y)] = G_PLANK;
        }
        m.addObject('lantern', sx - 2, sy - 2, rng); m.addObject('lantern', sx + 2, sy + 2, rng);
        lootIn(sx - 2, sy - 2, sx + 2, sy + 2, 4, 2);
        m.places.push({ name: 'Docas do Alagado', x: sx + 0.5, y: sy + 0.5, r: 8 });
        break;
      }
      default: {
        // Cratera: chão queimado, borda de rochas e santuário no fundo.
        clear(sx + 0.5, sy + 0.5, 8.5, G_BURNT);
        disc(sx + 0.5, sy + 0.5, 3.2, (x, y) => { m.ground[at(x, y)] = G_ROCK; });
        placeShrine(sx, sy);
        for (let q = 0; q < 14; q++) {
          if (q % 7 === 3 || !rng.chance(0.75)) continue; // vãos na borda
          const a = (q / 14) * Math.PI * 2;
          m.addObject(rng.chance(0.6) ? 'bigrock' : 'rock', Math.round(sx + Math.cos(a) * 7.2), Math.round(sy + Math.sin(a) * 7.2), rng, 3 + (q % 3));
        }
        lootIn(sx - 4, sy - 4, sx + 4, sy + 4, 3, 1);
        m.places.push({ name: 'Cratera', x: sx + 0.5, y: sy + 0.5, r: 8.5 });
      }
    }
  });

  // ---------------- 5. Estradas ----------------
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
        const i = at(tx, ty), g = m.ground[i];
        if (g === G_STONE || g === G_PLANK || m.objAt[i] !== -1) return;
        if (g === G_WATER) { m.ground[i] = G_PLANK; road[i] = 1; return; }
        if (d > 0.95) return;
        m.ground[i] = G_DIRT; m.gh[i] = 0; road[i] = 1;
      });
      // Lanterna na beira, de trecho em trecho.
      if (q % 26 === 13) lanternSpots.push({ x: x + nx * 1.9 * (q % 52 === 13 ? 1 : -1), y: y + ny * 1.9 * (q % 52 === 13 ? 1 : -1) });
    }
  };
  const gates: Point[] = [
    { x: T.cx + 0.5, y: T.y0 - 0.5 }, { x: T.x0 - 0.5, y: T.cy + 0.5 }, { x: T.x0 + T.w + 0.5, y: T.cy + 0.5 }, { x: T.cx + 0.5, y: T.y0 + T.h + 0.5 },
  ];
  [1, 3, 5, 7].forEach((k, q) => carve(gates[q], hub[k], k));
  // Anel externo: alguns trechos ficam de fora, para o mapa não virar uma grade.
  const ring = [[0, 1], [1, 2], [2, 5], [5, 8], [8, 7], [7, 6], [6, 3], [3, 0]];
  const skip = rng.int(0, 7);
  ring.forEach(([a, b], q) => { if (q !== skip && q !== (skip + 3) % 8) carve(hub[a], hub[b], 10 + q); });
  for (const l of lanternSpots) {
    const tx = Math.floor(l.x), ty = Math.floor(l.y);
    if (m.loot.some((p) => Math.floor(p.x) === tx && Math.floor(p.y) === ty)) continue; // não tapa um item
    if (m.isFreeLand(tx, ty) && !road[at(tx, ty)] && !m.gh[at(tx, ty)] && tx > 3 && ty > 3 && tx < S - 4 && ty < S - 4) m.addObject('lantern', tx, ty, rng);
  }

  // ---------------- 6. Borda e vegetação ----------------
  const BORDER_TREE = [TREE_ROUND, TREE_PINE, TREE_CHERRY, TREE_PINE, TREE_ROUND, TREE_DEAD];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (x > 1 && y > 1 && x < S - 2 && y < S - 2) continue;
    const i = at(x, y);
    if (m.ground[i] === G_WATER || m.ground[i] === G_PLANK) m.ground[i] = G_GRASS;
    m.gh[i] = 0;
    m.addObject('tree', x, y, rng, BORDER_TREE[m.biome[i]]);
  }
  const nearWater = (x: number, y: number) => m.ground[at(x - 1, y)] === G_WATER || m.ground[at(x + 1, y)] === G_WATER || m.ground[at(x, y - 1)] === G_WATER || m.ground[at(x, y + 1)] === G_WATER;
  for (let y = 2; y < S - 2; y++) for (let x = 2; x < S - 2; x++) {
    const i = at(x, y);
    if (reserved[i] || road[i] || m.objAt[i] !== -1) continue;
    const g = m.ground[i], b = m.biome[i];
    if (g === G_PLANK || g === G_STONE) continue;
    if (g === G_WATER) {
      // Juncos na água rasa do alagado.
      if (b === B_MARSH && nearWater(x, y) && rng.chance(0.22)) m.addObject('bush', x, y, rng, BUSH_REED);
      continue;
    }
    const hill = m.gh[i] === 1;
    const f = nForest(x * 0.07, y * 0.07), bu = nBush(x * 0.09, y * 0.09);
    const free = !m.block[at(x - 1, y)] && !m.block[at(x, y - 1)];
    const soil = g === G_GRASS || g === G_DIRT;
    const tree = (p: number, v: number) => soil && !hill && free && rng.chance(p) && !!m.addObject('tree', x, y, rng, v);
    // Na terra queimada a pedra é basalto (variantes 3 a 5).
    const rv = b === B_ASH ? 3 + rng.int(0, 2) : -1;
    const rocks = (pBig: number, pSmall: number) => free && (rng.chance(pBig) ? !!m.addObject('bigrock', x, y, rng, rv) : rng.chance(pSmall) && !!m.addObject('rock', x, y, rng, rv));
    const bush = (p: number, v: number) => g !== G_ROCK && rng.chance(p) && !!m.addObject('bush', x, y, rng, v);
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
        if (rocks(0.05, 0.045)) break;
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

  // ---------------- 7. Surgimento e itens ----------------
  // Tiles alcançáveis a pé a partir do portão do templo: ninguém nasce num bolsão fechado por árvores.
  const reach = new Uint8Array(S * S);
  {
    const queue = [at(T.cx, T.y0 - 1)];
    reach[queue[0]] = 1;
    for (let h = 0; h < queue.length; h++) {
      const i = queue[h], x = i % S, y = (i / S) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (!m.inBounds(nx, ny)) continue;
        const j = at(nx, ny);
        if (reach[j] || m.block[j]) continue;
        reach[j] = 1; queue.push(j);
      }
    }
  }
  // Ninguém nasce dentro do templo: o centro é disputado, não dado.
  for (let tries = 0; tries < 6000 && m.spawns.length < 24; tries++) {
    const tx = rng.int(5, S - 6), ty = rng.int(5, S - 6);
    if (!m.isFreeLand(tx, ty) || !reach[at(tx, ty)] || Math.hypot(tx - T.cx, ty - T.cy) < 13) continue;
    const p = { x: tx + 0.5, y: ty + 0.5 };
    if (m.spawns.some((s) => Math.hypot(s.x - p.x, s.y - p.y) < (tries < 3000 ? 11 : 8))) continue;
    m.spawns.push(p);
  }
  for (let tries = 0; tries < 3000 && m.loot.length < 86; tries++) {
    const tx = rng.int(3, S - 4), ty = rng.int(3, S - 4);
    if (!m.isFreeLand(tx, ty) || reserved[at(tx, ty)] || !reach[at(tx, ty)]) continue;
    m.loot.push({ x: tx + 0.5, y: ty + 0.5 });
  }
  return m;
}
