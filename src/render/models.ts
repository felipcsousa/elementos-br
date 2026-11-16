import type { Element } from '../sim/types';
import { mix, PAL, shade } from './palette';
import { bake, EMIT, Vox, type StackModel } from './voxel';

export { VPF, VPT } from './scale';

function h3(x: number, y: number, z: number, s = 0) {
  let h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791) ^ (s * 2654435761);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const pick = (arr: number[], x: number, y: number, z: number, s = 0) => arr[Math.floor(h3(x, y, z, s) * arr.length)];

/** Ruído suave 3D barato (valor interpolado), para manchas de cor. */
function vnoise(x: number, y: number, z: number, s: number, f: number) {
  x *= f; y *= f; z *= f;
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const tx = x - xi, ty = y - yi, tz = z - zi;
  const sm = (t: number) => t * t * (3 - 2 * t);
  const u = sm(tx), v = sm(ty), w = sm(tz);
  let r = 0;
  for (let k = 0; k < 8; k++) {
    const dx = k & 1, dy = (k >> 1) & 1, dz = (k >> 2) & 1;
    r += h3(xi + dx, yi + dy, zi + dz, s) * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  }
  return r;
}

const cache = new Map<string, StackModel>();
function cached(key: string, make: () => StackModel): StackModel {
  let m = cache.get(key);
  if (!m) { m = make(); cache.set(key, m); }
  return m;
}

/** Cor de folhagem: mais escura embaixo, manchas suaves. */
function foliage(pal: number[], seed: number, z0: number, z1: number) {
  return (x: number, y: number, z: number) => {
    const k = Math.max(0, Math.min(1, (z - z0) / (z1 - z0)));
    const n = vnoise(x, y, z, seed, 0.18);
    const t = Math.max(0, Math.min(0.999, k * 0.75 + (n - 0.5) * 0.7 + 0.15));
    const i = t * (pal.length - 1);
    const a = Math.floor(i);
    return mix(pal[a], pal[Math.min(pal.length - 1, a + 1)], i - a);
  };
}

const bark = (x: number, y: number, z: number) => mix(pick(PAL.bark, x, y, Math.floor(z / 3)), 0x2a1a14, h3(x, y, 0, 7) > 0.8 ? 0.35 : 0);

// ---------------- Vegetação ----------------
function treeRound(variant: number): StackModel {
  const v = new Vox(50, 50, 62);
  const cx = 24.5, cy = 24.5;
  const blossom = variant === 2;
  // Tronco com leve inclinação e raízes
  v.line3(cx, cy, 0, cx + 1.2, cy - 0.8, 32, 3.4, 2.2, bark, 1);
  for (let k = 0; k < 4; k++) {
    const a = k * 1.7 + variant;
    v.line3(cx, cy, 2, cx + Math.cos(a) * 6, cy + Math.sin(a) * 6, 0, 2.2, 1.1, bark, 1);
  }
  // Galhos que sobem até os tufos
  const clusters: [number, number, number, number, number][] = [];
  const n = 6;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + variant * 0.7;
    const r = 11 + h3(k, 1, variant) * 3;
    clusters.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, 36 + h3(k, 2, variant) * 7, 8.5 + h3(k, 3, variant) * 2.5, 7 + h3(k, 4, variant) * 1.5]);
  }
  clusters.push([cx + 1, cy - 1, 41, 14.5, 11]);
  clusters.push([cx + 2, cy - 2, 51, 9.5, 7.5]);
  for (const [x, y, z] of clusters.slice(0, 3)) v.line3(cx + 1, cy - 0.5, 24, (x + cx) / 2, (y + cy) / 2, z - 4, 1.6, 1.1, bark, 1);
  const pal = blossom ? [0xb85a7c, ...PAL.blossom] : variant === 3 ? [0x2f5a24, ...PAL.leafWarm] : [0x1f5a40, ...PAL.leaf];
  const col = foliage(pal, 3 + variant, 28, 58);
  clusters.forEach(([x, y, z, r, rz], k) => v.ellipsoid(x, y, z, r, r, rz, col, 2 + k));
  return bake(v, { seed: 10 + variant, outline: 2 });
}

function treePine(): StackModel {
  const v = new Vox(42, 42, 66);
  const cx = 20.5, cy = 20.5;
  v.cyl(cx, cy, 0, 22, (z) => 2.6 + Math.max(0, 3 - z) * 0.6, bark, 1);
  const tiers = 5;
  for (let k = 0; k < tiers; k++) {
    const zb = 12 + k * 9.5, H = 15, R = 18.5 - k * 3.1;
    const pal = [0x163f33, ...PAL.pine, 0x3b8a62];
    const col = foliage(pal, 21 + k, 10, 64);
    for (let z = Math.floor(zb); z <= zb + H; z++) {
      const t = (z - zb) / H;
      for (let y = 0; y < 42; y++) for (let x = 0; x < 42; x++) {
        const dx = x - cx, dy = y - cy;
        const d = Math.hypot(dx, dy);
        // Borda serrilhada e caída nas pontas
        const ang = Math.atan2(dy, dx);
        const saw = 1 + 0.12 * Math.sin(ang * 9 + k);
        const rr = R * (1 - t) * saw;
        if (d > rr) continue;
        const droop = (d / Math.max(1, R)) * 3.2;
        if (z - zb < droop - 1 && d > rr * 0.4) continue;
        v.paint(x, y, z, col, 2 + k);
      }
    }
  }
  v.ellipsoid(cx, cy, 63, 1.4, 1.4, 2.5, 0x3b8a62, 9);
  return bake(v, { seed: 21, outline: 2 });
}

export function treeModel(variant: number): StackModel {
  return cached('tree' + variant, () => (variant === 1 ? treePine() : treeRound(variant)));
}

export function bushModel(variant: number): StackModel {
  return cached('bush' + variant, () => {
    const v = new Vox(34, 34, 20);
    const pal = variant === 1 ? [0x1f5a40, ...PAL.leaf] : [0x2f5e2c, ...PAL.leafWarm];
    const col = foliage(pal, 30 + variant, 0, 18);
    const blobs: [number, number, number, number, number][] = [
      [16.5, 16.5, 6, 12, 8], [10, 12, 9, 7, 6.5], [23, 20, 9, 7, 6.5], [15, 23, 10, 6, 5.5], [21, 10, 11, 6, 5.5],
    ];
    blobs.forEach(([x, y, z, r, rz], k) => v.ellipsoid(x, y, z, r, r * 0.95, rz, col, 2 + k));
    if (variant === 2) {
      for (let i = 0; i < 18; i++) {
        const x = 5 + Math.floor(h3(i, 7, 2) * 24), y = 5 + Math.floor(h3(i, 8, 2) * 24);
        for (let z = 19; z >= 0; z--) if (v.has(x, y, z)) {
          const c = i % 3 === 0 ? 0xfff2c8 : 0xf08aa8;
          v.set(x, y, z, c); v.set(x + 1, y, z, c);
          break;
        }
      }
    }
    return bake(v, { seed: 30 + variant, outline: 2 });
  });
}

// ---------------- Pedras e ruínas ----------------
function facetRock(v: Vox, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, seed: number, planes: number, mossFrom: number) {
  const P: number[][] = [];
  for (let k = 0; k < planes; k++) {
    const a = h3(k, 1, seed) * Math.PI * 2, el = (h3(k, 2, seed) - 0.25) * 1.3;
    P.push([Math.cos(a) * Math.cos(el), Math.sin(a) * Math.cos(el), Math.sin(el), 0.78 + h3(k, 3, seed) * 0.22]);
  }
  P.push([0, 0, 1, 0.92]);
  for (let z = 0; z < v.h; z++) for (let y = 0; y < v.d; y++) for (let x = 0; x < v.w; x++) {
    const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
    let inside = true, best = -1, bestV = -9;
    for (let k = 0; k < P.length; k++) {
      const p = P[k];
      const d = px * p[0] + py * p[1] + pz * p[2];
      if (d > p[3]) { inside = false; break; }
      if (d - p[3] > bestV) { bestV = d - p[3]; best = k; }
    }
    if (!inside || px * px + py * py + pz * pz > 1.25) continue;
    const tone = [PAL.stone[0], PAL.stone[1], PAL.stone[2], 0x857e72][best % 4];
    v.set(x, y, z, mix(tone, 0x5e5850, h3(x >> 2, y >> 2, z >> 2, seed) * 0.25), 1 + (best % 12));
  }
  // Musgo no topo
  for (let y = 0; y < v.d; y++) for (let x = 0; x < v.w; x++) {
    for (let z = v.h - 1; z >= 0; z--) {
      if (!v.has(x, y, z)) continue;
      if (z >= mossFrom && vnoise(x, y, 0, seed + 9, 0.2) > 0.48) {
        v.set(x, y, z, pick(PAL.moss, x, y, z), 20);
        if (vnoise(x, y, 3, seed + 4, 0.3) > 0.55) v.set(x, y, z - 1, PAL.moss[0], 20);
      }
      break;
    }
  }
}

export function rockModel(big: boolean, variant: number): StackModel {
  return cached(`rock${big ? 'B' : 's'}${variant}`, () => {
    if (big) {
      const v = new Vox(36, 36, 34);
      facetRock(v, 17.5, 17.5, 8, 15, 13.5, 24, 40 + variant, 10, 20);
      return bake(v, { seed: 45 + variant, outline: 2 });
    }
    const v = new Vox(26, 26, 18);
    facetRock(v, 12.5, 12.5, 3, 11, 9.5, 14, 50 + variant, 8, 10);
    return bake(v, { seed: 55 + variant, outline: 2 });
  });
}

/** Trecho de muro de ruína: base de pedra, reboco claro, pilares laqueados e telhado. Eixo x = ao longo do muro. */
export function wallModel(variant: number): StackModel {
  return cached('wall' + variant, () => {
    const v = new Vox(32, 24, 37);
    const broken = variant > 0;
    const topAt = (x: number) => (broken ? 15 + Math.floor(vnoise(x, 0, 0, 60 + variant, 0.22) * 14) : 99);
    for (let x = 0; x < 32; x++) {
      const top = topAt(x);
      // Base de pedra em blocos
      for (let z = 0; z <= 7; z++) for (let y = 3; y <= 20; y++) {
        const row = Math.floor(z / 4);
        const joint = (x + row * 4) % 8 === 0 || z % 4 === 3;
        v.set(x, y, z, joint ? 0x5e5850 : pick(PAL.stone, Math.floor((x + row * 4) / 8), row, 0, variant), 1);
      }
      // Reboco
      for (let z = 8; z <= Math.min(26, top); z++) for (let y = 5; y <= 18; y++) {
        const crack = broken && Math.abs(z - top + 3 - Math.sin(x * 0.9) * 2) < 0.6;
        v.set(x, y, z, crack ? 0x8a7d66 : mix(PAL.plaster, 0xb8a888, vnoise(x, y, z, 61, 0.15) * 0.5), crack ? 0 : 2);
      }
      // Viga superior
      if (top >= 27) for (let z = 24; z <= 26; z++) for (let y = 4; y <= 19; y++) v.set(x, y, z, PAL.lacquer, 3);
    }
    // Pilares nas pontas (metade em cada trecho: juntos formam um pilar inteiro)
    for (const x0 of [0, 29]) {
      const top = Math.min(27, Math.max(topAt(x0), topAt(x0 + 2)));
      v.box(x0, 4, 8, x0 + 2, 19, top, PAL.lacquer, 3);
    }
    // Telhado de telhas
    for (let k = 0; k <= 7; k++) {
      const z = 28 + k;
      const y0 = Math.round(1 + k * 1.45), y1 = Math.round(22 - k * 1.45);
      for (let x = 0; x < 32; x++) {
        if (topAt(x) < 30) continue;
        for (let y = y0; y <= y1; y++) {
          const ridge = k === 7;
          const stripe = (x % 4 === 0);
          const c = ridge ? PAL.roofDark : stripe ? 0x245757 : pick(PAL.roof, x, y, z);
          v.set(x, y, z, c, ridge ? 5 : 4);
        }
      }
    }
    if (broken) {
      // Entulho no pé do muro
      for (let i = 0; i < 10; i++) {
        const x = Math.floor(h3(i, 1, variant) * 30) + 1, y = h3(i, 2, variant) < 0.5 ? 1 : 22;
        v.ellipsoid(x, y, 1, 1.8, 1.4, 1.5, pick(PAL.stone, i, 0, 0), 1);
      }
    }
    return bake(v, { seed: 50 + variant, outline: 2 });
  });
}

/** Pilar de canto das ruínas. */
export function wallPostModel(): StackModel {
  return cached('wallpost', () => {
    const v = new Vox(30, 30, 42);
    const c = 14.5;
    v.box(4, 4, 0, 25, 25, 7, (x, y, z) => ((x + (z >> 2) * 4) % 8 === 0 || z % 4 === 3 ? 0x5e5850 : pick(PAL.stone, x >> 3, y >> 3, z >> 2)), 1);
    v.box(8, 8, 8, 21, 21, 29, PAL.lacquer, 3);
    v.box(7, 7, 25, 22, 22, 26, PAL.gold, 6);
    for (let k = 0; k <= 8; k++) {
      const s = 14 - k * 1.5;
      const curl = k === 0 ? 1 : 0;
      v.box(c - s, c - s, 30 + k, c + s, c + s, 30 + k, (x, y) => (k === 8 ? PAL.roofDark : (x + y) % 4 === 0 ? 0x245757 : pick(PAL.roof, x, y, k)), 4);
      if (curl) for (const [x, y] of [[c - s, c - s], [c + s, c - s], [c - s, c + s], [c + s, c + s]]) v.set(x, y, 31, PAL.roofDark, 5);
    }
    v.ellipsoid(c, c, 40, 1.6, 1.6, 2, PAL.gold, 6);
    return bake(v, { seed: 59, outline: 2 });
  });
}

export function shrineModel(): StackModel {
  return cached('shrine', () => {
    const v = new Vox(32, 32, 54);
    const c = 15.5;
    const stone = (x: number, y: number, z: number) => mix(pick([0x8c8a96, 0x7d7b88, 0x9a98a4], x >> 1, y >> 1, z >> 1), 0x5a5866, h3(x, y, z, 3) * 0.15);
    v.box(2, 2, 0, 29, 29, 3, stone, 1);
    v.box(6, 6, 4, 25, 25, 6, stone, 2);
    v.cyl(c, c, 7, 19, (z) => 4.2 - (z - 7) * 0.06, stone, 3);
    v.box(7, 7, 20, 24, 24, 22, stone, 4);
    // Caixa de luz com janelas brilhantes
    v.box(9, 9, 23, 22, 22, 33, (x, y, z) => {
      const win = z >= 25 && z <= 31 && ((x > 11 && x < 20) || (y > 11 && y < 20));
      return win ? (z > 29 ? 0xe8ffff : 0x7ff3ff) : 0x5a5866;
    }, 5);
    for (let z = 25; z <= 31; z++) for (let a = 12; a <= 19; a++) {
      const col = z > 29 ? 0xe8ffff : 0x7ff3ff;
      v.set(9, a, z, col, EMIT); v.set(22, a, z, col, EMIT); v.set(a, 9, z, col, EMIT); v.set(a, 22, z, col, EMIT);
    }
    // Telhado em pagode com beiral curvo
    for (let k = 0; k <= 9; k++) {
      const s = 15 - k * 1.45;
      const z = 34 + k;
      v.box(c - s, c - s, z, c + s, c + s, z, (x, y) => (k >= 8 ? PAL.roofDark : (x + y) % 4 === 0 ? 0x245757 : pick(PAL.roof, x, y, z)), 6);
    }
    for (const [x, y] of [[0, 0], [31, 0], [0, 31], [31, 31]]) v.box(x === 0 ? 0 : 30, y === 0 ? 0 : 30, 35, x === 0 ? 1 : 31, y === 0 ? 1 : 31, 36, PAL.gold, 7);
    v.cyl(c, c, 44, 47, 1.4, PAL.gold, 7);
    v.ellipsoid(c, c, 50, 2.4, 2.4, 3.2, (x, y, z) => (z > 50 ? 0xffffff : 0x9ff8ff), EMIT);
    return bake(v, { seed: 60, outline: 2 });
  });
}

/**
 * Bloco de morro (um por tile). `open` diz quais lados dão para o vazio (1: -x, 2: +x, 4: -y, 8: +y):
 * lados fechados encostam no vizinho (sem sombra nem contorno), cantos expostos são arredondados.
 */
export function hillModel(open: number): StackModel {
  return cached('hill' + open, () => {
    const H = 16, R = 13;
    const v = new Vox(32, 32, H);
    if (open === 0) return bake(v, { seed: 70, light: false });
    const o = (bit: number) => (open & bit) !== 0;
    // Centros dos cantos arredondados (só quando os dois lados do canto estão abertos)
    const corners: [number, number][] = [];
    if (o(1) && o(4)) corners.push([R, R]);
    if (o(2) && o(4)) corners.push([31 - R, R]);
    if (o(1) && o(8)) corners.push([R, 31 - R]);
    if (o(2) && o(8)) corners.push([31 - R, 31 - R]);
    const inside = (x: number, y: number, z: number) => {
      // Encosta levemente inclinada: o topo recua um pouco nos lados abertos
      const inset = Math.max(0, z - 10) * 0.35;
      if ((o(1) && x < inset) || (o(2) && x > 31 - inset) || (o(4) && y < inset) || (o(8) && y > 31 - inset)) return false;
      for (const [cx, cy] of corners) {
        const qx = (cx === R ? x < cx : x > cx), qy = (cy === R ? y < cy : y > cy);
        if (qx && qy && Math.hypot(x - cx, y - cy) > R - inset) return false;
      }
      return true;
    };
    for (let x = 0; x < 32; x++) for (let y = 0; y < 32; y++) for (let z = 0; z < H; z++) {
      if (!inside(x, y, z)) continue;
      let c: number, m = 1;
      if (z >= H - 2) {
        c = mix(pick(PAL.grass, x >> 2, y >> 2, z), PAL.grassLight, h3(x, y, z, 2) > 0.92 ? 0.25 : 0.06);
        m = 2;
      } else if (z === H - 3) { c = PAL.grassDark; m = 2; }
      else {
        const band = Math.floor((z + Math.sin(x * 0.4 + y * 0.3) * 1.2) / 3);
        c = [0x8a6a48, 0x7a5a3c, 0x96785a, 0x6e5034][band % 4];
        if (h3(x, y, z, 77) > 0.94) c = 0xa89a88;
      }
      v.set(x, y, z, c, m);
    }
    return bake(v, { seed: 70 + open, solidSides: 15 & ~open, ao: 0.3, hl: 0.8, sh: -0.05 });
  });
}

// ---------------- Efeitos sólidos ----------------
/** Muralha de terra (o eixo y é o comprimento). */
export function earthWallModel(variant: number): StackModel {
  return cached('ewall' + variant, () => {
    const v = new Vox(18, 34, 36);
    const strata = [0x9a6e44, 0x8a613b, 0xa87a4d, 0x7a5434];
    for (let y = 0; y < 34; y++) {
      const top = 26 + Math.floor(vnoise(0, y, 0, 80 + variant, 0.35) * 9);
      for (let z = 0; z <= top; z++) {
        const half = 7.5 - Math.max(0, z - 22) * 0.35 + Math.sin(y * 0.7 + z * 0.3) * 0.6;
        for (let x = 0; x < 18; x++) {
          if (Math.abs(x - 8.5) > half) continue;
          const band = Math.floor((z + Math.sin(y * 0.5) * 1.5) / 5);
          v.set(x, y, z, z >= top - 1 && h3(x, y, z) > 0.5 ? PAL.moss[0] : strata[band % 4], 1 + (band % 6));
        }
      }
    }
    return bake(v, { seed: 80 + variant, outline: 2 });
  });
}

export function pillarModel(): StackModel {
  return cached('pillar', () => {
    const v = new Vox(30, 30, 32);
    const c = 14.5, R = 13;
    for (let z = 0; z < 32; z++) for (let y = 0; y < 30; y++) for (let x = 0; x < 30; x++) {
      const dx = x - c, dy = y - c;
      let face = -1, mx = -9;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3;
        const d = dx * Math.cos(a) + dy * Math.sin(a);
        if (d > mx) { mx = d; face = k; }
      }
      if (mx > R * 0.87) continue;
      const top = z >= 30;
      const col = top ? mix(0xa88858, 0x8a6a42, h3(x, y, z) * 0.4) : mix([0x6e5038, 0x7a5b3e, 0x634832][face % 3], 0x4a3626, (z % 8 === 7) ? 0.5 : 0);
      v.set(x, y, z, col, top ? 8 : 1 + face);
    }
    return bake(v, { seed: 90, outline: 2 });
  });
}

export function rockBallModel(): StackModel {
  return cached('rockball', () => {
    const v = new Vox(14, 14, 14);
    v.ellipsoid(6.5, 6.5, 6.5, 6.2, 6.2, 6.2, (x, y, z) => mix(pick([0x8a6a42, 0x7a5b37, 0x9a7a4d], x >> 1, y >> 1, z >> 1), 0x4a3626, h3(x, y, z) * 0.2), 1);
    return bake(v, { seed: 95, outline: 1.5, buckets: 8 });
  });
}

// ---------------- Itens ----------------
export function scrollModel(el: Element | null, big: boolean): StackModel {
  return cached(`scroll${el}${big}`, () => {
    const L = big ? 22 : 18, r = big ? 4 : 3.2;
    const v = new Vox(14, L + 4, 10);
    const rib = el ? ELEMENT_LOOK[el].trim : 0xc0a060;
    const cap = big ? PAL.gold : PAL.woodDark;
    for (let y = 0; y < L + 4; y++) for (let x = 0; x < 14; x++) for (let z = 0; z < 10; z++) {
      const dx = x - 6.5, dz = z - r;
      const end = y < 2 || y > L + 1;
      const rr = end ? r + 1 : r;
      if (dx * dx + dz * dz > rr * rr) continue;
      const mid = Math.abs(y - (L + 3) / 2) < 1.6;
      v.set(x, y, z, end ? cap : mid ? rib : pick([0xf0e2bc, 0xe4d2a6], x, y, z), end ? 1 : mid ? 2 : 3);
    }
    return bake(v, { seed: 100, outline: 1.5, buckets: 8 });
  });
}

export function herbModel(): StackModel {
  return cached('herb', () => {
    const v = new Vox(18, 18, 14);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      v.line3(8.5, 8.5, 1, 8.5 + Math.cos(a) * 6, 8.5 + Math.sin(a) * 6, 3, 1.2, 2.4, (x, y, z) => mix(0x3e9a43, 0x7cd36a, z / 5), 1 + k);
    }
    v.cyl(8.5, 8.5, 1, 7, 0.8, 0x3e7a33, 7);
    v.ellipsoid(8.5, 8.5, 9.5, 2.6, 2.6, 2.6, (x, y, z) => (z > 10 ? 0xffffff : 0xd8ffb0), EMIT);
    return bake(v, { seed: 110, outline: 1.5, buckets: 8 });
  });
}

// ---------------- Personagens ----------------
export interface ElementLook { robe: number; trim: number; belt: number; pants: number; glow: number }
export const ELEMENT_LOOK: Record<Element, ElementLook> = {
  fire: { robe: 0xb8402a, trim: 0xf2b84a, belt: 0x3a1a14, pants: 0x4a2018, glow: 0xffd070 },
  water: { robe: 0x2b6fb8, trim: 0xdff4ff, belt: 0x173a66, pants: 0x1f3d66, glow: 0xbff4ff },
  earth: { robe: 0x9a6a38, trim: 0x6b8f3a, belt: 0x4a3424, pants: 0x4a3a24, glow: 0xffe2a0 },
  air: { robe: 0xdfe9e4, trim: 0x4fb3c8, belt: 0x2f6f80, pants: 0x7a8f96, glow: 0xffffff },
};
/** Compatibilidade: cor de túnica/detalhe por elemento. */
export const ELEMENT_ROBE = ELEMENT_LOOK;

const SKINS = [0xf3cfa8, 0xdcaa7c, 0xb57f55, 0x80553a];
const HAIRS = [0x3a2a3a, 0x6a3c28, 0x26203a, 0xa8642e];

export const POSE_IDLE = 0, POSE_WALK_A = 1, POSE_WALK_B = 2, POSE_CAST = 3;

/**
 * Personagem chibi (cabeça grande, olhos grandes), túnica com gola cruzada e faixa na cintura.
 * Frente = +x. Poses: parado, passo A, passo B, conjurando.
 */
export function playerModel(el: Element, look: number, pose = 0): StackModel {
  return cached(`pl${el}${look}p${pose}`, () => {
    const v = new Vox(28, 28, 44);
    const cx = 13.5, cy = 13.5;
    const L = ELEMENT_LOOK[el];
    const skin = SKINS[look % SKINS.length], hair = HAIRS[(look >> 1) % HAIRS.length];
    const style = (look + (el === 'fire' ? 0 : el === 'water' ? 1 : el === 'air' ? 2 : 3)) % 4;
    const s = pose === POSE_WALK_A ? 1 : pose === POSE_WALK_B ? -1 : 0;
    const boots = 0x2e2026;

    // Pernas e botas
    for (const side of [-1, 1]) {
      const y = cy + side * 2.6;
      const fx = cx + s * side * 2.8, lift = s * side < 0 ? 1.2 : 0;
      v.line3(cx, y, 9, fx, y, 2.5 + lift, 1.9, 1.7, L.pants, 1);
      v.ellipsoid(fx + 1, y, 1.3 + lift, 2.8, 1.9, 1.4, boots, 9);
    }
    // Túnica: saia que abre embaixo + tronco
    for (let z = 5; z <= 19; z++) {
      const k = (z - 5) / 14;
      const rx = z <= 13 ? 5.6 - k * 1.2 : 4.6 - (z - 13) * 0.05;
      const ry = z <= 13 ? 6.6 - k * 1.4 : 5.8 - Math.max(0, z - 17) * 0.5;
      for (let y = 0; y < 28; y++) for (let x = 0; x < 28; x++) {
        const dx = (x - cx + 0.3) / rx, dy = (y - cy) / ry;
        if (dx * dx + dy * dy > 1) continue;
        // Gola cruzada: faixa diagonal na frente
        const front = x - cx > rx * 0.45;
        const cross = front && z >= 12 && Math.abs((y - cy) - (z - 15.5) * 0.9) < 0.9;
        const hem = z <= 6;
        v.set(x, y, z, cross || hem ? L.trim : L.robe, cross || hem ? 3 : 2);
      }
    }
    // Faixa da cintura com nó atrás
    for (let z = 11; z <= 12; z++) for (let y = 0; y < 28; y++) for (let x = 0; x < 28; x++) {
      const dx = (x - cx + 0.3) / 5.2, dy = (y - cy) / 6.1;
      if (dx * dx + dy * dy <= 1) v.set(x, y, z, L.belt, 4);
    }
    v.ellipsoid(cx - 5.2, cy + 1.5, 11.5, 1.4, 1.8, 1.6, L.belt, 4);
    v.line3(cx - 5.4, cy + 2.2, 10.5, cx - 6.4 - Math.abs(s), cy + 3, 5, 0.8, 0.7, L.belt, 4);
    // Gola
    v.cyl(cx, cy, 18, 19, 3.2, L.trim, 3);

    // Braços com mangas largas
    for (const side of [-1, 1]) {
      const sh: [number, number, number] = [cx, cy + side * 5.4, 17];
      let hand: [number, number, number];
      if (pose === POSE_CAST) hand = [cx + 10, cy + side * 3.2, 15];
      else hand = [cx + 2.2 - s * side * 2.4, cy + side * 6.6, 10.5];
      const elbow: [number, number, number] = pose === POSE_CAST ? [cx + 5, cy + side * 5.5, 16] : [(sh[0] + hand[0]) / 2 - 0.8, cy + side * 6.4, 13.5];
      v.line3(sh[0], sh[1], sh[2], elbow[0], elbow[1], elbow[2], 2, 2, L.robe, 5);
      v.line3(elbow[0], elbow[1], elbow[2], hand[0] - (pose === POSE_CAST ? 1.5 : 0.4), hand[1], hand[2] + 0.6, 2, 2.5, L.robe, 5);
      if (pose === POSE_CAST) v.ellipsoid(hand[0], hand[1], hand[2], 1.9, 1.9, 1.9, (x, y, z) => (z > hand[2] ? 0xffffff : L.glow), EMIT);
      else v.ellipsoid(hand[0], hand[1], hand[2] - 0.6, 1.5, 1.5, 1.5, skin, 6);
      if (el === 'earth') v.cyl(hand[0] - 1.2, hand[1], hand[2], hand[2] + 1.6, 2.4, 0x5a3a24, 10);
    }

    // Cabeça grande, mais alta que funda: na vista de cima o rosto precisa aparecer.
    const hx = cx + 0.6, hz = 27.4;
    v.cyl(cx, cy, 19, 21, 1.9, skin, 6);
    const fringe = (y: number) => hz + 3.4 + (Math.round(y) % 3 === 0 ? 0.9 : 0);
    v.ellipsoid(hx - 0.7, cy, hz + 0.6, 5.9, 7.0, 8.0, (x, y, z) => (x - hx > -0.2 && z < fringe(y) ? undefined : hair), 8);
    v.ellipsoid(hx, cy, hz, 5.2, 6.3, 7.4, skin, 6);
    // Rosto: olhos grandes com brilho, boca e bochechas
    const front = (y: number, z: number) => { for (let x = 27; x >= 0; x--) if ((v.mat(x, y, z) & 0x7f) === 6) return x; return -1; };
    for (const [ya, yb] of [[9, 10], [17, 18]]) {
      for (const y of [ya, yb]) for (let z = 23; z <= 26; z++) {
        const fx = front(y, z);
        if (fx < 0) continue;
        const inner = y === 10 || y === 17;
        const c = z === 26 && inner ? 0xffffff : z === 23 ? 0x4a3a66 : 0x1b1426;
        v.set(fx, y, z, c, 0);
        v.set(fx - 1, y, z, c, 0);
      }
    }
    for (const y of [13, 14]) { const fx = front(y, 21); if (fx >= 0) v.set(fx, y, 21, mix(skin, 0x6a2a2a, 0.5), 0); }
    for (const y of [7, 8, 19, 20]) { const fx = front(y, 22); if (fx >= 0) v.set(fx, y, 22, mix(skin, 0xff6a7a, 0.35), 0); }

    // Penteados (o chapéu da terra substitui o topo)
    const top = hz + 8.4;
    const hatted = el === 'earth' && look % 2 === 0;
    if (!hatted) {
      if (style === 0) { v.ellipsoid(hx - 1.8, cy, top + 1.2, 2.8, 2.8, 2.4, hair, 8); v.cyl(hx - 1.8, cy, top - 1, top - 1, 2.3, L.trim, 3); }
      else if (style === 1) { v.line3(hx - 5.5, cy, hz + 4, hx - 10, cy, hz - 6, 2.5, 1.4, hair, 8); v.cyl(hx - 6.2, cy, hz + 2, hz + 3, 1.8, L.trim, 3); }
      else if (style === 2) for (let k = 0; k < 5; k++) { const a = k * 1.3; v.line3(hx - 1, cy, top - 2, hx - 1 + Math.cos(a) * 5.5, cy + Math.sin(a) * 5.5, top + 0.5 + (k % 2), 1.7, 0.7, hair, 8); }
      else v.box(hx - 8, cy - 6, 17, hx - 5, cy + 6, hz + 2, (x, y, z) => (Math.abs(y - cy) > 5.8 - (hz - z) * 0.04 ? undefined : hair), 8);
    }
    const band = (col: number, mat: number) => v.ellipsoid(hx - 0.7, cy, hz + 0.6, 6.1, 7.2, 8.2, (x, y, z) => (z === Math.round(hz + 3.5) || z === Math.round(hz + 4.5) ? col : undefined), mat);

    // Marcas de cada elemento (desenhos originais)
    if (el === 'fire') {
      for (const side of [-1, 1]) v.ellipsoid(cx - 0.4, cy + side * 5.6, 18.5, 3.4, 2.8, 1.9, (x, y, z) => (z <= 17 ? L.trim : 0x7a1e18), 11);
    } else if (el === 'water') {
      v.cyl(cx - 0.3, cy, 18, 20, 4.4, 0x9fd8ff, 11);
      v.line3(cx - 3.5, cy + 3, 19, cx - 10 - s, cy + 5, 13, 1.7, 1, 0x9fd8ff, 11);
    } else if (el === 'earth') {
      if (hatted) {
        const z0 = Math.round(hz + 5);
        v.cyl(hx - 0.5, cy, z0, z0 + 7, (z) => 11.5 - (z - z0) * 1.5, (x, y, z) => (z === z0 ? 0x9a7a3a : (Math.round(Math.atan2(y - cy, x - hx) * 4) % 2 === 0 ? 0xd9b26a : 0xc9a05a)), 12);
      } else band(L.trim, 12);
    } else {
      for (const side of [-1, 1]) v.line3(cx - 2, cy + side * 4.5, 18, cx - 9 - Math.abs(s) * 1.5, cy + side * 6.5, 6, 1.6, 2.4, 0x7fd0e0, 11);
      band(L.trim, 12);
    }
    return bake(v, { seed: 120 + look, outline: 2, buckets: 8, hl: 0.5, sh: -0.12, jitter: 0 });
  });
}

export { shade };
