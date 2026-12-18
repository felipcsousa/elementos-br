import { FLOOR_H, NL } from '../config';
import { G_GRASS, G_WATER, VOID, GameMap, type Building } from '../map';
import { DX, DY } from '../nav';
import { Rng, makeNoise } from '../rng';
import type { ObjKind } from '../types';

export interface Rect { x0: number; y0: number; x1: number; y1: number }
export interface Site { x: number; y: number; biome: number }

export const inR = (r: Rect, x: number, y: number) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
export const shrink = (r: Rect, k: number): Rect => ({ x0: r.x0 + k, y0: r.y0 + k, x1: r.x1 - k, y1: r.y1 - k });
/** Lados de um retângulo: 0 leste, 1 sul, 2 oeste, 3 norte. Comprimento do lado e o tile na posição t ao longo dele. */
export const sideLen = (r: Rect, s: number) => (s % 2 === 0 ? r.y1 - r.y0 + 1 : r.x1 - r.x0 + 1);
export const sideTile = (r: Rect, s: number, t: number): [number, number] => [s === 0 ? r.x1 : s === 2 ? r.x0 : r.x0 + t, s === 1 ? r.y1 : s === 3 ? r.y0 : r.y0 + t];
export const each = (r: Rect, fn: (x: number, y: number, edge: boolean) => void) => {
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) fn(x, y, x === r.x0 || x === r.x1 || y === r.y0 || y === r.y1);
};

/**
 * Estado e ferramentas de uma geração de mapa: o mapa em construção, o sorteio, os ruídos, as marcações de
 * terreno reservado e os ajudantes que todas as etapas usam (pôr e tirar objeto, escada, santuário, itens).
 */
export function makeGen(seed: number) {
  const m = new GameMap();
  const rng = new Rng(seed);
  const nElev = makeNoise(seed + 11), nForest = makeNoise(seed + 23), nBush = makeNoise(seed + 41);
  const nWarp = makeNoise(seed + 53), nPatch = makeNoise(seed + 67);
  const S = m.size, C = S / 2, N = S * S;
  const reserved = new Uint8Array(N), road = new Uint8Array(N);
  /** Chegadas de escada e de rampa: nada nasce em cima. */
  const keepFree = new Uint8Array(N);
  const at = (x: number, y: number) => y * S + x;
  const key = (L: number, x: number, y: number) => L * N + y * S + x;
  const ok = (x: number, y: number) => x >= 4 && y >= 4 && x < S - 4 && y < S - 4;
  const shuffle = <T>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = rng.int(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  /** Percorre os tiles de um disco. */
  const disc = (cx: number, cy: number, r: number, fn: (x: number, y: number, d: number) => void) => {
    for (let y = Math.max(2, Math.floor(cy - r)); y <= Math.min(S - 3, Math.ceil(cy + r)); y++)
      for (let x = Math.max(2, Math.floor(cx - r)); x <= Math.min(S - 3, Math.ceil(cx + r)); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d <= r) fn(x, y, d);
      }
  };
  /** Sementes das nove regiões, preenchidas por `terrain`. */
  const sites: Site[] = [];

  const put = (kind: ObjKind, x: number, y: number, L = 0, variant = -1) => m.addObject(kind, x, y, rng, variant, L);
  const wipe = (x: number, y: number, L = 0) => m.removeAt(x, y, L);
  const kindAt = (x: number, y: number, L: number) => { if (!m.inBounds(x, y)) return ''; const id = m.objAt[L][at(x, y)]; return id < 0 ? '' : m.objects[id].kind; };
  /** Tile de piso livre (sem objeto, escada nem água). */
  const free = (x: number, y: number, L = 0) => {
    if (!m.inBounds(x, y)) return false;
    const i = at(x, y);
    return m.hasFloor(L, i) && m.objAt[L][i] === -1 && !m.stairAt[L][i] && !(L === 0 && m.ground[i] === G_WATER);
  };
  /** Limpa uma área para construção: sem água e sem nada em cima. */
  const clear = (cx: number, cy: number, r: number, ground = -1) => disc(cx, cy, r, (x, y) => {
    const i = at(x, y);
    if (m.bld[i]) return;
    reserved[i] = 1;
    if (ground >= 0) m.ground[i] = ground; else if (m.ground[i] === G_WATER) m.ground[i] = G_GRASS;
  });
  const newB = (name: string, kind: Building['kind'], group = 0): Building => {
    const b: Building = { id: m.buildings.length + 1, name, kind, group, x0: S, y0: S, x1: 0, y1: 0 };
    if (!group) b.group = b.id;
    m.buildings.push(b);
    return b;
  };
  const claim = (b: Building, x: number, y: number) => {
    const i = at(x, y);
    m.bld[i] = b.id; reserved[i] = 1;
    if (x < b.x0) b.x0 = x; if (y < b.y0) b.y0 = y; if (x > b.x1) b.x1 = x; if (y > b.y1) b.y1 = y;
  };
  /** Já há construção no retângulo (com folga)? */
  const taken = (r: Rect, pad = 2) => {
    for (let y = r.y0 - pad; y <= r.y1 + pad; y++) for (let x = r.x0 - pad; x <= r.x1 + pad; x++) {
      if (!ok(x, y) || m.bld[at(x, y)] || m.stairAt[0][at(x, y)]) return true;
    }
    return false;
  };
  const addStair = (x: number, y: number, dir: number, len: number, level: number, look: number, b: Building) => {
    m.stairs.push({ x, y, dir, len, level, look, bld: b.id });
    for (let k = 0; k < len; k++) {
      const tx = x + DX[dir] * k, ty = y + DY[dir] * k, i = at(tx, ty);
      wipe(tx, ty, level);
      if (level + 1 < NL) { wipe(tx, ty, level + 1); m.floor[level + 1][i] = VOID; }
      m.stairAt[level][i] = m.stairs.length;
      reserved[i] = 1;
      if (!m.bld[i]) m.bld[i] = b.id;
    }
    // O pé da escada fica livre: nada nasce ali depois, e o que já estava (lanterna, moita) sai.
    const fx = x - DX[dir], fy = y - DY[dir];
    if (m.inBounds(fx, fy)) {
      const fi = at(fx, fy), k = kindAt(fx, fy, level);
      reserved[fi] = keepFree[fi] = 1;
      if (k === 'lantern' || k === 'tree' || k === 'bush' || k === 'rock' || k === 'bigrock') wipe(fx, fy, level);
    }
  };
  const placeShrine = (tx: number, ty: number, L = 0) => {
    wipe(tx, ty, L);
    const o = put('shrine', tx, ty, L);
    if (o) m.shrines.push({ id: o.id, x: tx + 0.5, y: ty + 0.5, z: L * FLOOR_H, cooldown: 0 });
    return !!o;
  };
  /** Santuário no tile livre mais perto de (cx, cy) que não feche passagem (os oito vizinhos livres). */
  const shrineNear = (cx: number, cy: number, L: number) => {
    for (let r = 0; r <= 5; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      let open = true;
      for (let qy = -1; qy <= 1 && open; qy++) for (let qx = -1; qx <= 1; qx++) if (!free(cx + dx + qx, cy + dy + qy, L)) { open = false; break; }
      if (open) return placeShrine(cx + dx, cy + dy, L);
    }
    return false;
  };
  const hasLoot = (x: number, y: number, L: number) => m.loot.some((l) => Math.floor(l.x) === x && Math.floor(l.y) === y && Math.round(l.z / FLOOR_H) === L);
  const lootIn = (r: Rect, L: number, n: number, rich: number, can?: (node: number) => boolean) => {
    for (let k = 0, tries = 0; k < n && tries < 80; tries++) {
      const x = rng.int(r.x0, r.x1), y = rng.int(r.y0, r.y1);
      if (!free(x, y, L) || hasLoot(x, y, L) || (can && !can(key(L, x, y)))) continue;
      m.loot.push({ x: x + 0.5, y: y + 0.5, z: L * FLOOR_H, rich: k < rich });
      k++;
    }
  };
  return {
    m, rng, nElev, nForest, nBush, nWarp, nPatch, S, C, N, reserved, road, keepFree, sites, at, key, ok, shuffle, disc, put, wipe, kindAt, free, clear, newB, claim, taken, addStair, placeShrine, shrineNear, hasLoot, lootIn,
  };
}
export type Gen = ReturnType<typeof makeGen>;
