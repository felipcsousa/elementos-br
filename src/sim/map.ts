import { MAP_SIZE } from './config';
import { Rng, makeNoise } from './rng';
import type { ObjKind, Shrine, WorldObject } from './types';

export const G_GRASS = 0, G_SAND = 1, G_WATER = 2, G_DIRT = 3, G_STONE = 4, G_BURNT = 5;

/** Altura de bloqueio de visão de cada objeto (andares). */
export const OBJ_H: Record<ObjKind, number> = { tree: 3, bigrock: 2, rock: 1, bush: 1, wall: 2, shrine: 2, hill: 0 };
const OBJ_BLOCK: Record<ObjKind, boolean> = { tree: true, bigrock: true, rock: true, bush: false, wall: true, shrine: true, hill: false };

export interface Point { x: number; y: number }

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
  objects: WorldObject[] = [];
  shrines: Shrine[] = [];
  spawns: Point[] = [];
  loot: Point[] = [];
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

  addObject(kind: ObjKind, tx: number, ty: number, rng: Rng): WorldObject | null {
    const i = this.idx(tx, ty);
    if (this.objAt[i] !== -1) return null;
    const o: WorldObject = { id: this.objects.length, kind, tx, ty, rot: rng.range(0, Math.PI * 2), variant: rng.int(0, 2), alive: true };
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

interface Rect { x: number; y: number; w: number; h: number }

export function generateMap(seed: number): GameMap {
  const m = new GameMap();
  const rng = new Rng(seed);
  const nElev = makeNoise(seed + 11), nForest = makeNoise(seed + 23), nHill = makeNoise(seed + 37), nBush = makeNoise(seed + 41);
  const S = m.size;

  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = m.idx(x, y);
    const e = nElev(x * 0.055, y * 0.055);
    if (e < 0.31) m.ground[i] = G_WATER;
    else if (e < 0.36) m.ground[i] = G_SAND;
    else m.ground[i] = G_GRASS;
    if (m.ground[i] === G_GRASS && e > 0.42 && nHill(x * 0.06 + 50, y * 0.06) > 0.64) m.gh[i] = 1;
  }

  // Ruínas: recintos de muro com portas.
  const ruins: Rect[] = [];
  const reserved = new Uint8Array(S * S);
  for (let tries = 0; tries < 400 && ruins.length < 7; tries++) {
    const w = rng.int(6, 10), h = rng.int(6, 9);
    const x = rng.int(4, S - w - 5), y = rng.int(4, S - h - 5);
    let ok = true;
    for (let yy = y - 2; yy < y + h + 2 && ok; yy++) for (let xx = x - 2; xx < x + w + 2; xx++) {
      const i = m.idx(xx, yy);
      if (m.ground[i] === G_WATER || m.gh[i] === 1 || reserved[i]) { ok = false; break; }
    }
    if (!ok) continue;
    const r = { x, y, w, h };
    ruins.push(r);
    for (let yy = y - 1; yy < y + h + 1; yy++) for (let xx = x - 1; xx < x + w + 1; xx++) reserved[m.idx(xx, yy)] = 1;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) m.ground[m.idx(xx, yy)] = G_STONE;
    // Portas: uma por lado (largura 2).
    const doors = new Set<number>();
    const dTop = rng.int(x + 1, x + w - 3), dBot = rng.int(x + 1, x + w - 3);
    const dLeft = rng.int(y + 1, y + h - 3), dRight = rng.int(y + 1, y + h - 3);
    for (let k = 0; k < 2; k++) {
      doors.add(m.idx(dTop + k, y)); doors.add(m.idx(dBot + k, y + h - 1));
      doors.add(m.idx(x, dLeft + k)); doors.add(m.idx(x + w - 1, dRight + k));
    }
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      const edge = xx === x || yy === y || xx === x + w - 1 || yy === y + h - 1;
      if (!edge || doors.has(m.idx(xx, yy))) continue;
      if (rng.chance(0.18)) continue; // muro quebrado
      m.addObject('wall', xx, yy, rng);
    }
    for (let k = 0; k < 4; k++) m.loot.push({ x: rng.int(x + 1, x + w - 2) + 0.5, y: rng.int(y + 1, y + h - 2) + 0.5 });
  }

  // Santuários: centro das 4 primeiras ruínas + 2 soltos.
  const placeShrine = (tx: number, ty: number) => {
    for (let yy = ty - 1; yy <= ty + 1; yy++) for (let xx = tx - 1; xx <= tx + 1; xx++) reserved[m.idx(xx, yy)] = 1;
    const o = m.addObject('shrine', tx, ty, rng);
    if (o) m.shrines.push({ id: o.id, x: tx + 0.5, y: ty + 0.5, cooldown: 0 });
  };
  ruins.slice(0, 4).forEach((r) => placeShrine(r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2)));
  for (let tries = 0, placed = 0; tries < 200 && placed < 2; tries++) {
    const tx = rng.int(8, S - 9), ty = rng.int(8, S - 9);
    if (!m.isFreeLand(tx, ty) || reserved[m.idx(tx, ty)] || m.gh[m.idx(tx, ty)]) continue;
    placeShrine(tx, ty); placed++;
  }

  // Borda: anel de árvores.
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (x > 1 && y > 1 && x < S - 2 && y < S - 2) continue;
    const i = m.idx(x, y);
    m.ground[i] = G_GRASS; m.gh[i] = 0;
    m.addObject('tree', x, y, rng);
  }

  // Vegetação e rochas.
  for (let y = 2; y < S - 2; y++) for (let x = 2; x < S - 2; x++) {
    const i = m.idx(x, y);
    if (reserved[i] || m.objAt[i] !== -1) continue;
    const g = m.ground[i];
    if (g === G_WATER) continue;
    const hill = m.gh[i] === 1;
    const f = nForest(x * 0.07, y * 0.07);
    const neighborsFree = !m.block[m.idx(x - 1, y)] && !m.block[m.idx(x, y - 1)];
    if (g === G_GRASS && !hill && neighborsFree && rng.chance(f > 0.57 ? 0.34 : 0.022)) { m.addObject('tree', x, y, rng); continue; }
    if (neighborsFree && rng.chance(0.012)) { m.addObject('bigrock', x, y, rng); continue; }
    if (neighborsFree && rng.chance(0.015)) { m.addObject('rock', x, y, rng); continue; }
    if (g === G_GRASS && rng.chance(nBush(x * 0.09, y * 0.09) > 0.6 ? 0.42 : 0.018)) m.addObject('bush', x, y, rng);
  }

  // Pontos de surgimento espalhados.
  for (let tries = 0; tries < 4000 && m.spawns.length < 24; tries++) {
    const tx = rng.int(5, S - 6), ty = rng.int(5, S - 6);
    if (!m.isFreeLand(tx, ty)) continue;
    const p = { x: tx + 0.5, y: ty + 0.5 };
    if (m.spawns.some((s) => Math.hypot(s.x - p.x, s.y - p.y) < 11)) continue;
    m.spawns.push(p);
  }
  // Loot espalhado.
  for (let tries = 0; tries < 3000 && m.loot.length < 90; tries++) {
    const tx = rng.int(3, S - 4), ty = rng.int(3, S - 4);
    if (!m.isFreeLand(tx, ty)) continue;
    m.loot.push({ x: tx + 0.5, y: ty + 0.5 });
  }
  return m;
}
