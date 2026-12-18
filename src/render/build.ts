import { FLOOR_H } from '../sim/config';
import {
  C_BASALT, C_RAMPART, G_PLANK, G_ROCK, G_STONE, G_TATAMI, G_WOOD, RC_CLAY, RC_COAL, RC_JADE, RC_SHINGLE, RC_SLATE, RC_THATCH, R_EAVE, R_FLAT, S_RAMP, S_STONE,
  W_BRICK, W_PAPER, W_PLASTER, W_RED, W_RUIN, W_STONE, W_WOOD, type Roof,
} from '../sim/map';
import { cached, h3, pick, vnoise } from './models';
import { mix, PAL, shade } from './palette';
import { VPF, VPT } from './scale';
import { bake, EMIT, Vox, type StackModel } from './voxel';

/**
 * Peças de arquitetura. Tudo ocupa um tile (32 voxels) e um andar (STOREY voxels de altura), e é montado por
 * tile: paredes ligam-se aos vizinhos pela máscara (1 leste, 2 sul, 4 oeste, 8 norte), telhados saem de uma
 * função de altura do telhado inteiro. Sem contorno de tinta: as peças se encostam e o contorno viraria grade.
 */
export const STOREY = Math.round(FLOOR_H * VPF);
const T = VPT;
const OPTS = { outline: 0, texRes: 1, buckets: 8 } as const;
/** Laterais sólidas (para a luz não acender a face que encosta no vizinho) a partir da máscara de vizinhos. */
const sides = (mask: number) => (mask & 4 ? 1 : 0) | (mask & 1 ? 2 : 0) | (mask & 8 ? 4 : 0) | (mask & 2 ? 8 : 0);

type Col = (x: number, y: number, z: number, along: number) => number;

function wallColor(mat: number, top: number): Col {
  switch (mat) {
    case W_PLASTER: return (x, y, z, a) => {
      if (z < 7) return (a + (z >> 2) * 4) % 8 === 0 || z % 4 === 3 ? PAL.stoneDark : pick(PAL.stone, (a + (z >> 2) * 4) >> 3, z >> 2, 0, 3);
      if (z >= top - 4 || z === 7) return z === top - 4 ? 0x3a1c16 : PAL.woodDark;
      if (a % 16 === 0) return PAL.woodDark;
      return mix(PAL.plaster, 0xb8a888, vnoise(x, y, z, 61, 0.15) * 0.5);
    };
    case W_WOOD: return (x, y, z, a) => {
      if (z < 3) return 0x3a2618;
      if (z >= top - 4) return z === top - 4 ? 0x2e1c12 : 0x4a2f20;
      if (a % 5 === 0) return 0x3e2a1a;
      return mix(0x6a4a30, 0x8a623c, h3((a / 5) | 0, 0, 0, 9) * 0.8 + vnoise(x, y, z, 62, 0.2) * 0.2);
    };
    case W_RED: return (x, y, z, a) => {
      if (z < 6) return (a + (z >> 1) * 5) % 10 === 0 || z === 5 ? PAL.stoneDark : pick(PAL.stone, (a + (z >> 1) * 5) / 10 | 0, z >> 1, 0, 5);
      if (z >= top - 3) return 0x3a1c16;
      if (z === top - 4 || z === top - 5) return PAL.gold;
      if (a % 16 === 0 || a % 16 === 15) return 0x7a221c;
      return mix(PAL.lacquer, 0x8f2a22, vnoise(x, y, z, 63, 0.12) * 0.6);
    };
    case W_BRICK: return (x, y, z, a) => {
      const row = (z / 3) | 0;
      if (z % 3 === 2 || (a + (row & 1) * 3) % 6 === 0) return 0x2e2422;
      return mix(0x7a3a2c, 0x94503a, h3(((a + (row & 1) * 3) / 6) | 0, row, 0, 11));
    };
    case W_PAPER: return (_x, _y, z, a) => {
      if (z < 3 || z >= top - 3 || a % 8 === 0 || z === 20) return 0x5a3a26;
      return z > 20 ? 0xefe8d2 : 0xe4dcc2;
    };
    case W_RUIN: return (x, y, z, a) => {
      const row = (z / 5) | 0, joint = z % 5 === 4 || (a + (row & 1) * 4) % 8 === 0;
      let c = joint ? 0x4c4840 : pick(PAL.stone, ((a + (row & 1) * 4) / 8) | 0, row, 0, 13);
      const moss = vnoise(x, y, z, 64, 0.11);
      if (moss > 0.6) c = mix(c, PAL.moss[0], Math.min(0.8, (moss - 0.6) * 3));
      return c;
    };
    default: return (_x, _y, z, a) => {
      const row = (z / 5) | 0;
      if (z % 5 === 4 || (a + (row & 1) * 4) % 8 === 0) return PAL.stoneDark;
      return pick(PAL.stone, ((a + (row & 1) * 4) / 8) | 0, row, 0, 7);
    };
  }
}

/** Preenche a cruz de parede (miolo + braços para os vizinhos) entre z0 e z1. `keep` filtra voxels (janela, ruína). */
function cross(v: Vox, mask: number, half: number, z0: number, z1: number, col: Col, keep?: (along: number, z: number, horiz: boolean, mid: number) => boolean) {
  const c0 = T / 2 - half, c1 = T / 2 + half - 1;
  const fill = (x0: number, y0: number, x1: number, y1: number, horiz: boolean) => {
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const along = horiz ? x : y;
      if (keep && !keep(along, z, horiz, horiz ? y - c0 : x - c0)) continue;
      v.set(x, y, z, col(x, y, z, along), 1);
    }
  };
  if (mask & 1) fill(c1 + 1, c0, T - 1, c1, true);
  if (mask & 4) fill(0, c0, c0 - 1, c1, true);
  if (mask & 2) fill(c0, c1 + 1, c1, T - 1, false);
  if (mask & 8) fill(c0, 0, c1, c0 - 1, false);
  // Miolo: segue o eixo do trecho; em quina, cruzamento ou ponta, vira pilar.
  const straightH = mask === 5, straightV = mask === 10;
  fill(c0, c0, c1, c1, straightH || (!straightV && (mask & 5) !== 0 && (mask & 10) === 0));
}

/** Parede de um andar. `win` abre a janela (só em trecho reto). */
export function wallModel(mat: number, mask: number, win = false): StackModel {
  return cached(`wl${mat}_${mask}_${win ? 1 : 0}`, () => {
    const v = new Vox(T, T, STOREY);
    const half = mat === W_PAPER ? 3 : 5;
    const ruin = mat === W_RUIN;
    const top = STOREY;
    const col = wallColor(mat, top);
    const horiz = (mask & 5) !== 0 && (mask & 10) === 0;
    const frame = mat === W_STONE || mat === W_RUIN || mat === W_BRICK ? 0x4a443c : 0x3a2618;
    cross(v, mask, half, 0, STOREY - 1, (x, y, z, a) => {
      if (win && z >= 10 && z <= 31 && a >= 8 && a <= 23 && (z === 10 || z === 31 || a === 8 || a === 23)) return frame;
      return col(x, y, z, a);
    }, (a, z, hz, mid) => {
      if (ruin && z > 22 + vnoise(a, mask * 7, 0, 65, 0.16) * 22) return false;
      if (!win || hz !== horiz || z < 11 || z > 30 || a < 9 || a > 22) return true;
      // Vão da janela: treliça fina no meio da espessura.
      return (mid === half - 1 || mid === half) && (a === 13 || a === 18 || z === 20);
    });
    return bake(v, { ...OPTS, seed: 300 + mat * 16 + mask, solidSides: sides(mask) });
  });
}

/** Parapeito: mureta baixa, barra o passo mas não o tiro. */
export function parapetModel(mat: number, mask: number): StackModel {
  return cached(`pp${mat}_${mask}`, () => {
    const v = new Vox(T, T, 11);
    const wood = mat === W_WOOD || mat === W_PLASTER || mat === W_RED;
    cross(v, mask, 3, 0, 9, (x, y, z, a) => {
      if (wood) return z >= 8 ? (mat === W_RED ? 0x7a221c : 0x3a2618) : a % 6 === 0 ? 0x4a2f20 : mat === W_RED ? PAL.lacquer : 0x7a5636;
      return z >= 8 ? PAL.stoneLight : z % 4 === 3 || a % 8 === 0 ? PAL.stoneDark : pick(PAL.stone, a >> 3, z >> 2, 0, 17);
    }, wood ? (a, z) => z >= 7 || z < 2 || a % 6 < 2 : undefined);
    return bake(v, { ...OPTS, seed: 340 + mat * 16 + mask, solidSides: sides(mask) });
  });
}

/** Coluna de um andar. */
export function columnModel(mat: number): StackModel {
  return cached('col' + mat, () => {
    const v = new Vox(T, T, STOREY);
    const wood = mat === W_WOOD, red = mat === W_RED || mat === W_PLASTER;
    const body = (x: number, y: number, z: number) => wood ? mix(0x6a4a30, 0x8a623c, h3(x, y, 0, 21)) : red ? mix(PAL.lacquer, 0x8f2a22, vnoise(x, y, z, 66, 0.2)) : pick(PAL.stone, x >> 2, z >> 3, y >> 2, 23);
    v.box(10, 10, 0, 21, 21, 3, () => PAL.stoneDark, 1);
    v.cyl(15.5, 15.5, 4, STOREY - 5, 4.4, body, 1);
    v.box(9, 9, STOREY - 4, 22, 22, STOREY - 1, () => (red ? PAL.gold : wood ? 0x3a2618 : PAL.stoneLight), 1);
    return bake(v, { ...OPTS, seed: 360 + mat });
  });
}

/**
 * Maciço: rocha de chapada, basalto ou pano de muralha. `open` marca os lados expostos (mesma máscara dos
 * vizinhos, invertida): a rocha natural é roída nesses lados para a parede não sair lisa.
 */
export function cliffModel(variant: number, open: number, seed: number): StackModel {
  const natural = variant !== C_RAMPART, key = natural ? seed % 3 : 0;
  return cached(`cl${variant}_${open}_${key}`, () => {
    const v = new Vox(T, T, STOREY);
    const basalt = variant === C_BASALT;
    for (let z = 0; z < STOREY; z++) for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      if (natural) {
        // Recuo irregular nas faces expostas, maior no alto (a base é mais larga).
        const cut = (d: number, a: number) => d < 1 + vnoise(a, z, key * 9, 70, 0.14) * 4.5 + (z / STOREY) * 1.5;
        if ((open & 1 && cut(T - 1 - x, y)) || (open & 4 && cut(x, y + 40)) || (open & 2 && cut(T - 1 - y, x + 80)) || (open & 8 && cut(y, x + 120))) continue;
      }
      let c: number;
      if (variant === C_RAMPART) {
        const row = (z / 8) | 0, a = x + y + (row & 1) * 8;
        c = z % 8 === 7 || a % 16 === 0 ? 0x4e4840 : pick(PAL.stone, (a / 16) | 0, row, 0, 31);
        if (z >= STOREY - 3) c = PAL.stoneLight;
      } else if (basalt) {
        // Colunas de basalto: faixas verticais escuras.
        const k = h3((x + y * 3) >> 2, 0, 0, 33);
        c = mix(0x2f2b30, 0x4a444a, k);
        if (((x + y * 3) & 3) === 0) c = 0x1f1c22;
        if (z > STOREY - 4) c = mix(c, 0x5a5458, 0.5);
      } else {
        // Estratos: camadas horizontais onduladas, veios claros.
        const band = Math.floor((z + vnoise(x, y, 0, 71, 0.07) * 6) / 5);
        c = mix(0x6d6862, 0x928b80, h3(band, 0, 0, 35));
        if ((z + ((vnoise(x, y, 0, 71, 0.07) * 6) | 0)) % 5 === 0) c = shade(c, 0.78);
        if (z > STOREY - 3) c = mix(c, 0xa59d8c, 0.5);
      }
      v.set(x, y, z, c, 1);
    }
    return bake(v, { ...OPTS, seed: 380 + variant * 16 + open, solidSides: sides(~open & 15) });
  });
}

/** Piso de andar de cima: laje fina com o desenho do material. Quatro variações para não repetir. */
export function floorModel(g: number, variant: number, flip: boolean): StackModel {
  return cached(`fl${g}_${variant}_${flip ? 1 : 0}`, () => {
    const v = new Vox(T, T, 3);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const a = flip ? y : x, b = flip ? x : y;
      let c: number;
      switch (g) {
        case G_WOOD: { const row = b >> 2; c = (b & 3) === 0 || (a + ((h3(row, variant, 0, 41) * 32) | 0)) % 32 === 0 ? 0x4a3220 : mix(0x9a6a3c, 0xb98a52, h3(row, variant, 1, 43)); break; }
        case G_PLANK: { const row = b >> 3; c = (b & 7) === 0 || (a + ((h3(row, variant, 0, 45) * 24) | 0)) % 32 === 0 ? 0x2e2018 : mix(0x7a5632, 0x9a7244, h3(row, variant, 1, 47)); break; }
        case G_TATAMI: c = a < 1 || a > 30 || b < 1 ? 0x3f4a34 : shade(mix(0xb7b47c, 0xc9c690, h3(variant, 0, 0, 49)), (b & 1) === 0 ? 0.92 : 1); break;
        case G_ROCK: { const n = vnoise(x + variant * 40, y, 0, 72, 0.12); c = mix(0x78726a, 0x938b7f, n); if (h3(x >> 1, y >> 1, variant, 51) > 0.97) c = 0xb6ae9e; else if (vnoise(x, y + variant * 30, 0, 73, 0.3) > 0.78) c = shade(c, 0.8); break; }
        case G_STONE: default: { const px = (x + (((y >> 4) + variant) & 1) * 8) & 15, py = y & 15; c = px === 0 || py === 0 ? 0x4a443c : mix(pick(PAL.stone, (x + (((y >> 4) + variant) & 1) * 8) >> 4, y >> 4, variant, 53), 0xa79f90, 0.2); if (px === 1 || py === 1) c = mix(c, 0xd8d0bc, 0.2); }
      }
      v.set(x, y, 2, c);
      v.set(x, y, 1, shade(c, 0.7)); v.set(x, y, 0, 0x2a2420);
    }
    return bake(v, { ...OPTS, seed: 400 + g * 8 + variant, solidSides: true, light: false });
  });
}

/** Degrau `k` de um lance de `len` tiles, subindo no sentido +x do modelo. `look` é S_WOOD, S_STONE ou S_RAMP. */
export function stairModel(look: number, len: number, k: number): StackModel {
  return cached(`st${look}_${len}_${k}`, () => {
    const v = new Vox(T, T, STOREY);
    const ramp = look === S_RAMP, m0 = ramp ? 0 : 3;
    for (let x = 0; x < T; x++) {
      const h = ((k + (x + 0.5) / T) / len) * STOREY;
      const top = Math.min(STOREY - 1, ramp ? Math.round(h + vnoise(x + k * 32, 0, 0, 74, 0.2) * 1.5) : Math.floor(h / 4) * 4 + 3);
      for (let y = m0; y < T - m0; y++) for (let z = 0; z <= top; z++) {
        let c: number;
        if (ramp) c = z >= top - 1 ? mix(0x8a8276, 0xa59d8c, vnoise(x + k * 32, y, 0, 75, 0.2)) : mix(0x5d5852, 0x7a746a, h3(x >> 2, y >> 2, z >> 2, 55));
        else if (look === S_STONE) c = z === top ? PAL.stoneLight : z % 4 === 3 ? PAL.stoneDark : pick(PAL.stone, x >> 3, z >> 2, y >> 3, 57);
        else c = y < m0 + 2 || y >= T - m0 - 2 ? 0x4a2f20 : z === top ? 0xb98a52 : z % 4 === 3 ? 0x3a2618 : 0x7a5636;
        v.set(x, y, z, c, 1);
      }
    }
    return bake(v, { ...OPTS, seed: 420 + look * 16 + len * 4 + k, solidSides: ramp ? 12 : 0 });
  });
}

// ---------------- Telhado ----------------
const ROOF_COL: Record<number, [number, number, number]> = {
  [RC_CLAY]: [0xb5562f, 0x8f3f22, 0xd47a48], [RC_SLATE]: [0x52687c, 0x3b4e60, 0x7a90a2], [RC_THATCH]: [0xc2a55a, 0x9c8040, 0xdcc480],
  [RC_SHINGLE]: [0x6b4a32, 0x503624, 0x8a6444], [RC_JADE]: [0x2f6b6b, 0x1f4a4f, 0xe0b040], [RC_COAL]: [0x3c363a, 0x28242a, 0x5a5258],
};
/** Beiral: quanto o telhado passa da parede, em voxels. */
const EAVE = 6;
const ROOF_M = EAVE + 1;

/**
 * Altura do telhado (voxels acima da base) no ponto (px, py), em voxels do mundo. É um telhado de quatro águas
 * sobre o retângulo inteiro: a cumeeira aparece sozinha onde as águas se encontram. Devolve -1 fora dele.
 */
function roofH(r: Roof, px: number, py: number): number {
  const d = Math.min(px - (r.x0 * T - EAVE), (r.x1 + 1) * T + EAVE - px, py - (r.y0 * T - EAVE), (r.y1 + 1) * T + EAVE - py);
  if (d < 0) return -1;
  if (r.style === R_FLAT) return d < 3 ? 4 : 2;
  return d * (r.style === R_EAVE ? 0.26 : 0.42);
}

/** Peça de telhado do tile (tx, ty): o modelo e a altura da base (voxels acima da laje). null = nada a desenhar. */
export function roofPiece(r: Roof, tx: number, ty: number): { model: StackModel; base: number } | null {
  const G = T + ROOF_M * 2, x0 = tx * T - ROOF_M, y0 = ty * T - ROOF_M;
  // Só as peças da borda desenham o beiral; as de dentro param no limite do tile.
  const mL = tx === r.x0 ? ROOF_M : 0, mR = tx === r.x1 ? ROOF_M : 0, mT = ty === r.y0 ? ROOF_M : 0, mB = ty === r.y1 ? ROOF_M : 0;
  let lo = 1e9, hi = -1;
  const hs = new Float32Array(G * G).fill(-1);
  for (let y = ROOF_M - mT; y < G - ROOF_M + mB; y++) for (let x = ROOF_M - mL; x < G - ROOF_M + mR; x++) {
    const h = roofH(r, x0 + x + 0.5, y0 + y + 0.5);
    hs[y * G + x] = h;
    if (h >= 0) { if (h < lo) lo = h; if (h > hi) hi = h; }
  }
  if (hi < 0) return null;
  const base = Math.floor(lo), H = Math.ceil(hi) - base + 4;
  // Peças iguais (toda a água de um lado, todas as quinas) dividem o mesmo modelo.
  const q = (x: number, y: number) => Math.round((hs[y * G + x] - base) * 4);
  const sig = `${q(ROOF_M, ROOF_M)},${q(G - ROOF_M - 1, ROOF_M)},${q(ROOF_M, G - ROOF_M - 1)},${q(G - ROOF_M - 1, G - ROOF_M - 1)},${q(G >> 1, G >> 1)},${mL}${mR}${mT}${mB}`;
  const flat = r.style === R_FLAT;
  const model = cached(`rf${r.color}_${r.style}_${sig}`, () => {
    const v = new Vox(G, G, H);
    const [mid, dark, light] = ROOF_COL[r.color] ?? ROOF_COL[RC_CLAY];
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      const h = hs[y * G + x];
      if (h < 0) continue;
      const wx = x0 + x, wy = y0 + y, top = Math.round(h - base);
      // De qual beirada o ponto está mais perto: as fiadas de telha correm paralelas a ela.
      const dl = wx - (r.x0 * T - EAVE), dr = (r.x1 + 1) * T + EAVE - wx, dt = wy - (r.y0 * T - EAVE), db = (r.y1 + 1) * T + EAVE - wy;
      const d = Math.min(dl, dr, dt, db), along = d === dl || d === dr ? wy : wx;
      const second = [dl, dr, dt, db].sort((p, q) => p - q)[1];
      let c: number;
      if (flat) c = d < 3 ? PAL.stoneLight : mix(0x7c766a, 0x948c7e, h3(wx >> 3, wy >> 3, 0, 59));
      else if (second - d < 1.6) c = light; // espigão e cumeeira
      else if (r.color === RC_THATCH) c = mix(mid, dark, vnoise(wx, wy, 0, 76, 0.35) * 0.7 + (Math.floor(d) % 6 === 0 ? 0.3 : 0));
      else if (Math.floor(d) % 5 === 0) c = dark; // sobreposição das fiadas
      else c = (along & 3) === 0 ? mix(mid, light, 0.35) : mix(mid, dark, h3(along >> 2, Math.floor(d / 5), 0, 61) * 0.35);
      if (d < 2 && !flat) c = dark;
      for (let z = Math.max(0, top - 3); z <= top; z++) v.set(x, y, z, z === top ? c : shade(c, 0.75), 1);
    }
    return bake(v, { ...OPTS, seed: 440 + r.color, solidSides: true });
  });
  return { model, base };
}

// ---------------- Mobília ----------------
export function crateModel(variant: number): StackModel {
  return cached('crate' + (variant % 2), () => {
    const v = new Vox(T, T, 18), s = variant % 2 ? 11 : 9, c0 = 16 - s, c1 = 15 + s, h = variant % 2 ? 17 : 14;
    v.box(c0, c0, 0, c1, c1, h, (x, y, z) => {
      const edge = (x === c0 || x === c1 ? 1 : 0) + (y === c0 || y === c1 ? 1 : 0) + (z === 0 || z === h ? 1 : 0);
      if (edge >= 2 || x - c0 < 2 || c1 - x < 2 || y - c0 < 2 || c1 - y < 2) return 0x5a3e24;
      return mix(0x9a7244, 0xb08a58, h3(x >> 2, y >> 2, z >> 2, 63));
    }, 1);
    return bake(v, { ...OPTS, outline: 2, seed: 460 + (variant % 2) });
  });
}
export function barrelModel(): StackModel {
  return cached('barrel', () => {
    const v = new Vox(T, T, 20);
    v.cyl(15.5, 15.5, 0, 18, (z) => 7.2 + Math.sin((z / 18) * Math.PI) * 1.6, (x, _y, z) => (z === 3 || z === 15 ? 0x3a3a40 : (x & 3) === 0 ? 0x5a3e24 : 0x8a6238), 1);
    v.cyl(15.5, 15.5, 18, 18, 6.2, () => 0x6a4a2c, 1);
    return bake(v, { ...OPTS, outline: 2, seed: 462 });
  });
}
export function tableModel(): StackModel {
  return cached('table', () => {
    const v = new Vox(T, T, 11);
    for (const [x, y] of [[5, 8], [26, 8], [5, 23], [26, 23]]) v.box(x - 1, y - 1, 0, x + 1, y + 1, 7, () => 0x4a2f20, 1);
    v.box(3, 6, 8, 28, 25, 9, (x, y, z) => (z === 9 ? ((y & 3) === 0 ? 0x7a5230 : 0xa87a4a) : 0x5a3a24), 1);
    v.cyl(11, 13, 10, 10, 2, () => 0xe8e0c8, 1); v.cyl(20, 19, 10, 10, 1.6, () => 0x6f9a8a, 1);
    return bake(v, { ...OPTS, outline: 2, seed: 464 });
  });
}
export function shelfModel(): StackModel {
  return cached('shelf', () => {
    const v = new Vox(T, T, 32);
    v.box(2, 11, 0, 29, 20, 31, (x, y, z) => (x < 4 || x > 27 || z % 10 === 0 || z > 29 || y > 18 ? 0x5a3a24 : 0), 1);
    // Rolos, potes e caixas nas prateleiras.
    for (let s = 0; s < 3; s++) for (let x = 5; x <= 25; x += 4) {
      const k = h3(x, s, 0, 65);
      if (k < 0.25) continue;
      const col = k > 0.8 ? 0xd8c090 : k > 0.6 ? 0x4a7a8a : k > 0.4 ? 0xb0362c : 0xe8e0c8;
      v.box(x, 12, s * 10 + 1, x + 2, 17, s * 10 + 3 + Math.floor(k * 4), () => col, 1);
    }
    return bake(v, { ...OPTS, outline: 2, seed: 466 });
  });
}
export function screenModel(): StackModel {
  return cached('screen', () => {
    const v = new Vox(T, T, 26);
    // Biombo de três folhas em ziguezague.
    for (let x = 2; x <= 29; x++) {
      const p = Math.floor((x - 2) / 9.34), f = ((x - 2) % 9.34) / 9.34, y = Math.round(13 + (p % 2 === 0 ? f : 1 - f) * 6);
      for (let z = 0; z <= 25; z++) {
        const edge = z < 2 || z > 23 || f < 0.12 || f > 0.9;
        v.set(x, y, z, edge ? 0x3a2618 : z > 14 && h3(x >> 1, z >> 1, 0, 67) > 0.72 ? 0xd88aa0 : 0xe9e2cc, 1);
        v.set(x, y + 1, z, edge ? 0x3a2618 : 0xd8d0b8, 1);
      }
    }
    return bake(v, { ...OPTS, outline: 2, seed: 468 });
  });
}
export function furnaceModel(): StackModel {
  return cached('furnace', () => {
    const v = new Vox(T, T, 36);
    const brick = (x: number, y: number, z: number) => (z % 3 === 2 || (x + y + ((z / 3) | 0) * 3) % 6 === 0 ? 0x2a2224 : mix(0x6a3a30, 0x84483a, h3((x + y) >> 2, (z / 3) | 0, 0, 69)));
    v.box(3, 3, 0, 28, 28, 20, brick, 1);
    v.box(7, 7, 21, 24, 24, 26, brick, 1);
    v.box(11, 11, 27, 20, 20, 35, brick, 1);
    // Boca acesa dos dois lados.
    for (const x of [3, 28]) v.box(x, 11, 3, x, 20, 11, (_x, y, z) => (Math.abs(y - 15.5) + (z - 3) * 0.6 < 5.5 ? (z < 6 ? 0xffd04a : 0xff7a2a) : 0x1a1214), EMIT);
    return bake(v, { ...OPTS, outline: 2, seed: 470 });
  });
}
