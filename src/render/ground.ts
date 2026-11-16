import { CanvasSource, Rectangle, Texture } from 'pixi.js';
import { B_ASH, B_FOREST, B_GROVE, B_HIGHLAND, B_MARSH, G_BURNT, G_DIRT, G_GRASS, G_PLANK, G_ROCK, G_SAND, G_STONE, G_WATER, type GameMap } from '../sim/map';
import { mix, PAL, shade } from './palette';
import { VPT } from './scale';

/** Ordem de camadas: quem "passa por cima" na borda (a mais baixa ganha a sombra). */
const LAYER = [6, 1, 0, 2, 5, 3, 4, 7]; // por tipo: grass, sand, water, dirt, stone, burnt, rock, plank
const JAG = [0.32, 0.05, -0.3, 0.16, -0.12, 0.22, 0.2, -0.02];

/** Cor que a grama puxa em cada região e quanto (0 = grama padrão da campina). */
const GRASS_TINT: [number, number][] = [[0, 0], [0x1c4a3c, 0.5], [0x86c070, 0.3], [0xa9a258, 0.46], [0x40593a, 0.44], [0x6c644c, 0.62]];
/** Cores das folhas de capim pintadas por cima, por região: [escura, clara]. */
const BLADE: [string, string][] = [
  ['rgba(38,78,40,0.85)', 'rgba(150,196,92,0.8)'], ['rgba(16,52,44,0.85)', 'rgba(74,140,98,0.75)'], ['rgba(46,96,52,0.8)', 'rgba(176,220,120,0.8)'],
  ['rgba(96,92,44,0.8)', 'rgba(206,200,120,0.75)'], ['rgba(30,58,36,0.85)', 'rgba(120,160,84,0.75)'], ['rgba(58,52,40,0.8)', 'rgba(150,140,104,0.7)'],
];

/** Mistura a cor com uma tinta dada em RGB já multiplicado pela força `a`. */
function tint(c: number, r: number, g: number, b: number, a: number): number {
  const k = 1 - a;
  return ((((c >> 16) & 255) * k + r) << 16) | ((((c >> 8) & 255) * k + g) << 8) | ((c & 255) * k + b);
}

function hash2(x: number, y: number) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const SIN_MASK = 4095;
const SIN_K = 4096 / (Math.PI * 2);
const SIN_LUT = new Float32Array(4096);
for (let i = 0; i < 4096; i++) SIN_LUT[i] = Math.sin((i * Math.PI * 2) / 4096);

/** Grade de ruído de valor (interpolação bilinear suave) pré-calculada. */
class Lattice {
  readonly v: Float32Array;
  readonly n: number;
  private inv: number;
  private uLut: Float32Array;
  private xiLut: Int32Array;
  constructor(size: number, private step: number, seed: number) {
    this.n = Math.ceil(size / step) + 2;
    this.inv = 1 / step;
    this.v = new Float32Array(this.n * this.n);
    for (let i = 0; i < this.v.length; i++) this.v[i] = hash2(i % this.n + seed * 977, Math.floor(i / this.n) - seed * 131);
    this.uLut = new Float32Array(size);
    this.xiLut = new Int32Array(size);
    for (let x = 0; x < size; x++) {
      const fx = x * this.inv, xi = fx | 0;
      let u = fx - xi; u = u * u * (3 - 2 * u);
      this.xiLut[x] = xi;
      this.uLut[x] = u;
    }
  }
  at(x: number, y: number) {
    const yi = this.xiLut[y], xi = this.xiLut[x];
    const u = this.uLut[x], w = this.uLut[y];
    const n = this.n, i = yi * n + xi, v = this.v;
    const a = v[i], b = v[i + 1], c = v[i + n], d = v[i + n + 1];
    return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
  }
  /** Preenche `out[x0..x1]` para a linha `y` de uma vez. */
  row(y: number, x0: number, x1: number, out: Float32Array) {
    const yi = this.xiLut[y], w = this.uLut[y], n = this.n, base = yi * n;
    const v = this.v, xiLut = this.xiLut, uLut = this.uLut;
    let prevXi = -1, a = 0, da = 0;
    for (let x = x0; x <= x1; x++) {
      const xi = xiLut[x];
      if (xi !== prevXi) {
        prevXi = xi;
        const i = base + xi;
        const v00 = v[i], v10 = v[i + 1], v01 = v[i + n], v11 = v[i + n + 1];
        a = v00 + (v01 - v00) * w;
        da = (v10 + (v11 - v10) * w) - a;
      }
      out[x] = a + da * uLut[x];
    }
  }
}

/**
 * Pinta o chão como uma ilustração: manchas de cor amplas, bordas irregulares com linha escura,
 * lajes de pedra com bisel, água com profundidade e espuma, tufos de grama e sombras de contato.
 */
export class GroundPainter {
  readonly texture: Texture;
  /** Topo dos morros (transparente fora do platô), em fatias de um tile. */
  private hillSrc: CanvasSource | null = null;
  private hillTex = new Map<number, Texture>();
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private src: CanvasSource;
  private P: number;
  private nBig: Lattice; private nMid: Lattice; private nFine: Lattice;
  private rBig: Float32Array; private rMid: Float32Array; private rFine: Float32Array;
  private uTile: Float32Array; private i0Tile: Int32Array;
  private wdist: Float32Array;
  /** Tinta da grama por tile (RGB já multiplicado pela força, e a força) e quanto a rocha escurece (cinzas). */
  private tR: Float32Array; private tG: Float32Array; private tB: Float32Array; private tA: Float32Array; private ash: Float32Array;

  constructor(private m: GameMap) {
    const S = m.size;
    this.P = S * VPT;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.P; this.canvas.height = this.P;
    this.ctx = this.canvas.getContext('2d')!;
    this.nBig = new Lattice(this.P, 48, 1);
    this.nMid = new Lattice(this.P, 14, 2);
    this.nFine = new Lattice(this.P, 4, 3);
    this.rBig = new Float32Array(this.P);
    this.rMid = new Float32Array(this.P);
    this.rFine = new Float32Array(this.P);
    this.uTile = new Float32Array(this.P);
    this.i0Tile = new Int32Array(this.P);
    for (let x = 0; x < this.P; x++) {
      const fx = x / VPT - 0.5, i0 = fx >= 0 ? fx | 0 : (fx | 0) - 1;
      let u = fx - i0; u = u * u * (3 - 2 * u);
      this.i0Tile[x] = i0;
      this.uTile[x] = u;
    }
    this.wdist = new Float32Array(S * S);
    this.computeWaterDist();
    this.tR = new Float32Array(S * S); this.tG = new Float32Array(S * S); this.tB = new Float32Array(S * S);
    this.tA = new Float32Array(S * S); this.ash = new Float32Array(S * S);
    this.computeTint();
    // Em faixas, para não segurar um ImageData do mapa inteiro (~38 MB).
    for (let y = 0; y < S; y += 8) this.paintRegion(0, y, S - 1, Math.min(S - 1, y + 7));
    for (let ty = 0; ty < S; ty++) for (let tx = 0; tx < S; tx++) this.decorTile(tx, ty);
    for (let ty = 0; ty < S; ty++) for (let tx = 0; tx < S; tx++) this.shadowTile(tx, ty);
    this.src = new CanvasSource({ resource: this.canvas, scaleMode: 'linear' });
    this.texture = new Texture({ source: this.src });
    this.paintHills();
  }

  /** Grama do topo dos morros com borda orgânica (campo bilinear + ruído) e linha escura no beiral. */
  private paintHills() {
    const m = this.m, S = m.size, T = VPT;
    let any = false;
    for (let i = 0; i < S * S; i++) if (m.gh[i]) { any = true; break; }
    if (!any) return;
    const canvas = document.createElement('canvas');
    canvas.width = this.P; canvas.height = this.P;
    const ctx = canvas.getContext('2d')!;
    const gh = (x: number, y: number) => (x < 0 || y < 0 || x >= S || y >= S ? 0 : m.gh[y * S + x] ? 1 : 0);
    const img = ctx.createImageData(T, T), u32 = new Uint32Array(img.data.buffer);
    const rBig = this.rBig, rMid = this.rMid, rFine = this.rFine, uTile = this.uTile;
    for (let ty = 0; ty < S; ty++) for (let tx = 0; tx < S; tx++) {
      if (!m.gh[ty * S + tx]) continue;
      u32.fill(0);
      const ti = ty * S + tx, ta = this.tA[ti];
      const h00 = gh(tx - 1, ty - 1), h10 = gh(tx, ty - 1), h20 = gh(tx + 1, ty - 1);
      const h01 = gh(tx - 1, ty), h11 = 1, h21 = gh(tx + 1, ty);
      const h02 = gh(tx - 1, ty + 1), h12 = gh(tx, ty + 1), h22 = gh(tx + 1, ty + 1);
      const ox = tx * T;
      for (let py = 0; py < T; py++) {
        const gy = ty * T + py, v = uTile[gy];
        this.nBig.row(gy, ox, ox + T - 1, rBig);
        this.nMid.row(gy, ox, ox + T - 1, rMid);
        this.nFine.row(gy, ox, ox + T - 1, rFine);
        const topY = py < T >> 1;
        const ha0 = topY ? h00 : h01, ha1 = topY ? h10 : h11, ha2 = topY ? h20 : h21;
        const hb0 = topY ? h01 : h02, hb1 = topY ? h11 : h12, hb2 = topY ? h21 : h22;
        for (let px = 0; px < T; px++) {
          const gx = ox + px, u = uTile[gx];
          const leftX = px < T >> 1;
          const g00 = leftX ? ha0 : ha1, g10 = leftX ? ha1 : ha2;
          const g01 = leftX ? hb0 : hb1, g11 = leftX ? hb1 : hb2;
          const f = g00 * (1 - u) * (1 - v) + g10 * u * (1 - v) + g01 * (1 - u) * v + g11 * u * v;
          const nm = rMid[gx], nf = rFine[gx];
          const e = f + (nm - 0.5) * 0.22 + (nf - 0.5) * 0.06;
          if (e < 0.5) continue;
          let c = this.colorOf(G_GRASS, gx, gy, rBig[gx], nm, nf, 0, 0);
          if (ta > 0.01) c = tint(c, this.tR[ti], this.tG[ti], this.tB[ti], ta);
          c = mix(c, 0xfff0b0, 0.13);
          let a = 0xff000000;
          if (e < 0.535) { c = 0x24402a; a = 0xe6000000; } else if (e < 0.6) c = mix(c, PAL.grassLight, 0.5 * (0.6 - e) / 0.065 + 0.15);
          u32[py * T + px] = a | ((c & 0xff) << 16) | (c & 0xff00) | ((c >> 16) & 0xff);
        }
      }
      ctx.putImageData(img, tx * T, ty * T);
    }
    // Tufos por cima
    ctx.globalCompositeOperation = 'source-atop';
    const main = this.ctx;
    this.ctx = ctx;
    for (let ty = 0; ty < S; ty++) for (let tx = 0; tx < S; tx++) if (m.gh[ty * S + tx]) this.decorGrass(tx, ty);
    this.ctx = main;
    this.hillSrc = new CanvasSource({ resource: canvas, scaleMode: 'linear' });
  }

  /** Textura do topo do morro no tile (ou null se não for morro). */
  /**
   * Topo do morro no tile, com margem (em texels) para os lados que encostam em outro morro: cobre a emenda
   * entre tiles. A pintura é contínua, então a sobreposição não aparece. Null se o mapa não tem morro.
   */
  hillTop(tx: number, ty: number, l = 0, r = 0, t = 0, b = 0): Texture | null {
    if (!this.hillSrc) return null;
    const i = ty * this.m.size + tx;
    let tex = this.hillTex.get(i);
    if (!tex) {
      tex = new Texture({ source: this.hillSrc, frame: new Rectangle(tx * VPT - l, ty * VPT - t, VPT + l + r, VPT + t + b) });
      this.hillTex.set(i, tex);
    }
    return tex;
  }

  /** Campos de cor por região, borrados para a troca de uma região para outra levar alguns tiles. */
  private computeTint() {
    const m = this.m, S = m.size, n = S * S;
    for (let i = 0; i < n; i++) {
      const [c, a] = GRASS_TINT[m.biome[i]] ?? GRASS_TINT[0];
      this.tR[i] = ((c >> 16) & 255) * a; this.tG[i] = ((c >> 8) & 255) * a; this.tB[i] = (c & 255) * a; this.tA[i] = a;
      this.ash[i] = m.biome[i] === B_ASH ? 1 : 0;
    }
    const tmp = new Float32Array(n);
    for (const f of [this.tR, this.tG, this.tB, this.tA, this.ash]) {
      for (let pass = 0; pass < 2; pass++) {
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
          const a = f[y * S + (x > 0 ? x - 1 : x)], b = f[y * S + x], c = f[y * S + (x < S - 1 ? x + 1 : x)];
          tmp[y * S + x] = (a + b + c) / 3;
        }
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
          const a = tmp[(y > 0 ? y - 1 : y) * S + x], b = tmp[y * S + x], c = tmp[(y < S - 1 ? y + 1 : y) * S + x];
          f[y * S + x] = (a + b + c) / 3;
        }
      }
    }
  }

  private computeWaterDist() {
    const m = this.m, S = m.size;
    const q = new Int32Array(S * S);
    let tail = 0;
    this.wdist.fill(99);
    for (let i = 0; i < S * S; i++) if (m.ground[i] !== G_WATER) { this.wdist[i] = 0; q[tail++] = i; }
    for (let h = 0; h < tail; h++) {
      const i = q[h], x = i % S, y = (i / S) | 0, d = this.wdist[i] + 1;
      if (x + 1 < S && this.wdist[i + 1] > d) { this.wdist[i + 1] = d; q[tail++] = i + 1; }
      if (x > 0 && this.wdist[i - 1] > d) { this.wdist[i - 1] = d; q[tail++] = i - 1; }
      if (y + 1 < S && this.wdist[i + S] > d) { this.wdist[i + S] = d; q[tail++] = i + S; }
      if (y > 0 && this.wdist[i - S] > d) { this.wdist[i - S] = d; q[tail++] = i - S; }
    }
  }

  /** Repinta (pixels) os tiles do retângulo [x0..x1]×[y0..y1]. */
  private paintRegion(x0: number, y0: number, x1: number, y1: number) {
    const T = VPT, S = this.m.size, ground = this.m.ground, wdist = this.wdist;
    const W = (x1 - x0 + 1) * T, H = (y1 - y0 + 1) * T, ox = x0 * T, oy = y0 * T;
    const img = this.ctx.createImageData(W, H), u32 = new Uint32Array(img.data.buffer);
    const types = [0, 0, 0, 0], ws = [0, 0, 0, 0];
    const rBig = this.rBig, rMid = this.rMid, rFine = this.rFine, uTile = this.uTile, i0Tile = this.i0Tile;
    const endX = ox + W;
    for (let gy = oy, endY = oy + H; gy < endY; gy++) {
      const j0 = i0Tile[gy], v = uTile[gy];
      const r0 = (j0 < 0 ? 0 : j0 >= S ? S - 1 : j0) * S;
      const r1 = (j0 + 1 < 0 ? 0 : j0 + 1 >= S ? S - 1 : j0 + 1) * S;
      this.nBig.row(gy, ox, endX - 1, rBig);
      this.nMid.row(gy, ox, endX - 1, rMid);
      this.nFine.row(gy, ox, endX - 1, rFine);
      const rowOff = (gy - oy) * W - ox;
      let prevI0 = -99, t00 = 0, t10 = 0, t01 = 0, t11 = 0, sameCell = false, wA = 0, dwA = 0;
      let rA = 0, drA = 0, gA = 0, dgA = 0, bA = 0, dbA = 0, aA = 0, daA = 0, sA = 0, dsA = 0, tinted = false, ashy = false;
      const tR = this.tR, tG = this.tG, tB = this.tB, tA = this.tA, ash = this.ash;
      for (let gx = ox; gx < endX; gx++) {
        const i0 = i0Tile[gx], u = uTile[gx];
        if (i0 !== prevI0) {
          prevI0 = i0;
          const c0 = i0 < 0 ? 0 : i0 >= S ? S - 1 : i0;
          const c1 = i0 + 1 < 0 ? 0 : i0 + 1 >= S ? S - 1 : i0 + 1;
          const k00 = r0 + c0, k10 = r0 + c1, k01 = r1 + c0, k11 = r1 + c1;
          t00 = ground[k00]; t10 = ground[k10];
          t01 = ground[k01]; t11 = ground[k11];
          sameCell = t00 === t10 && t00 === t01 && t00 === t11;
          const d00 = wdist[k00], d10 = wdist[k10], d01 = wdist[k01], d11 = wdist[k11];
          wA = d00 + (d01 - d00) * v;
          dwA = (d10 + (d11 - d10) * v) - wA;
          // Campina pura e fora das cinzas: sem tinta, pula as contas por pixel.
          tinted = tA[k00] + tA[k10] + tA[k01] + tA[k11] > 0.02;
          ashy = ash[k00] + ash[k10] + ash[k01] + ash[k11] > 0.02;
          if (tinted) {
            rA = tR[k00] + (tR[k01] - tR[k00]) * v; drA = (tR[k10] + (tR[k11] - tR[k10]) * v) - rA;
            gA = tG[k00] + (tG[k01] - tG[k00]) * v; dgA = (tG[k10] + (tG[k11] - tG[k10]) * v) - gA;
            bA = tB[k00] + (tB[k01] - tB[k00]) * v; dbA = (tB[k10] + (tB[k11] - tB[k10]) * v) - bA;
            aA = tA[k00] + (tA[k01] - tA[k00]) * v; daA = (tA[k10] + (tA[k11] - tA[k10]) * v) - aA;
          }
          if (ashy) { sA = ash[k00] + (ash[k01] - ash[k00]) * v; dsA = (ash[k10] + (ash[k11] - ash[k10]) * v) - sA; }
        }
        const nb = rBig[gx], nm = rMid[gx], nf = rFine[gx];
        let best = t00, second = -1, margin = 1, waterW = t00 === G_WATER ? 1 : 0;
        if (!sameCell) {
          types[0] = t00; types[1] = t10; types[2] = t01; types[3] = t11;
          ws[0] = (1 - u) * (1 - v); ws[1] = u * (1 - v); ws[2] = (1 - u) * v; ws[3] = u * v;
          let bs = -9, ss = -9;
          waterW = 0;
          const noise = (nm - 0.5 + (nf - 0.5) * 0.35) * 1.3;
          for (let a = 0; a < 4; a++) {
            const t = types[a];
            if ((a >= 1 && types[0] === t) || (a >= 2 && types[1] === t) || (a === 3 && types[2] === t)) continue;
            let w = ws[a];
            for (let b = a + 1; b < 4; b++) if (types[b] === t) w += ws[b];
            if (t === G_WATER) waterW = w;
            const sc = w + noise * JAG[t];
            if (sc > bs) { ss = bs; second = best; bs = sc; best = t; } else if (sc > ss) { ss = sc; second = t; }
          }
          margin = bs - ss;
        }
        let c = this.colorOf(best, gx, gy, nb, nm, nf, waterW, wA + dwA * u);
        if (best === G_GRASS) { if (tinted) c = tint(c, rA + drA * u, gA + dgA * u, bA + dbA * u, aA + daA * u); }
        else if (ashy && (best === G_ROCK || best === G_DIRT)) c = mix(c, 0x35303a, (sA + dsA * u) * (best === G_ROCK ? 0.62 : 0.45));
        if (margin < 0.07 && second >= 0) {
          if (best === G_WATER) c = margin < 0.04 ? PAL.foam : mix(c, PAL.foam, 0.45);
          else if (second === G_WATER) c = mix(c, 0x3a2a20, 0.35 * (1 - margin / 0.07));
          else if (LAYER[best] < LAYER[second]) c = mix(c, 0x1a1428, 0.42 * (1 - margin / 0.07));
          else if (margin < 0.035) c = mix(c, 0xfff0c0, 0.12);
        }
        u32[rowOff + gx] = 0xff000000 | ((c & 0xff) << 16) | (c & 0xff00) | ((c >> 16) & 0xff);
      }
    }
    this.ctx.putImageData(img, ox, oy);
  }

  private colorOf(t: number, gx: number, gy: number, nb: number, nm: number, nf: number, waterW: number, waterD: number): number {
    switch (t) {
      case G_GRASS: {
        const k = Math.max(0, Math.min(1, nb * 1.4 - 0.2 + (nm - 0.5) * 0.45));
        let c = k < 0.5 ? mix(0x356a3a, PAL.grass[0], k * 2) : mix(PAL.grass[0], 0x86a84a, (k - 0.5) * 2);
        const stroke = SIN_LUT[((gx * 0.55 + gy * 0.2 + nm * 9) * SIN_K) & SIN_MASK];
        if (stroke > 0.82) c = mix(c, PAL.grassLight, 0.12);
        else if (stroke < -0.86) c = mix(c, PAL.grassDark, 0.14);
        return shade(c, 0.97 + nf * 0.06);
      }
      case G_SAND: {
        let c = mix(PAL.sand[1], PAL.sand[2], nb);
        if (SIN_LUT[((gy * 0.45 + gx * 0.12 + nm * 7) * SIN_K) & SIN_MASK] > 0.7) c = mix(c, 0xf4e2b4, 0.3);
        c = mix(c, 0xa88c58, Math.min(0.6, waterW * 1.4));
        return shade(c, 0.97 + nf * 0.05);
      }
      case G_DIRT: {
        let c = mix(PAL.dirt[1], PAL.dirt[2], nb * 0.8 + nm * 0.2);
        if (hash2(gx >> 1, gy >> 1) > 0.988) c = 0xc8a070;
        return shade(c, 0.95 + nf * 0.08);
      }
      case G_STONE: return this.flagstone(gx, gy, nb, nf);
      case G_ROCK: {
        // Rocha natural: placas largas, veios escuros e grãos claros.
        let c = mix(0x6d6862, 0x928b80, nb * 0.75 + nm * 0.25);
        const vein = SIN_LUT[((gx * 0.06 + gy * 0.17 + nm * 11) * SIN_K) & SIN_MASK];
        if (vein > 0.93) c = mix(c, 0x3c3836, 0.4);
        else if (vein < -0.9) c = mix(c, 0xb6ae9e, 0.22);
        if (hash2(gx >> 1, gy >> 1) > 0.985) c = mix(c, 0xcfc8b8, 0.4);
        return shade(c, 0.94 + nf * 0.1);
      }
      case G_PLANK: {
        // Tabuado: tábuas de 8 px com emendas desencontradas e pregos.
        const row = gy >> 3, py = gy & 7;
        const lx = gx + ((hash2(row, 11) * 40) | 0);
        const px = lx % 40;
        if (py === 0 || px === 0) return 0x2e2018;
        const h = hash2((lx / 40) | 0, row);
        let c = mix(0x7a5632, 0x9a7244, h);
        if (py === 1) c = mix(c, 0xd0a870, 0.22); else if (py === 7) c = mix(c, 0x2e2018, 0.3);
        if ((px === 3 || px === 37) && (py === 2 || py === 5)) c = 0x3a2a20;
        if (SIN_LUT[((gx * 0.5 + h * 30 + nm * 4) * SIN_K) & SIN_MASK] > 0.9) c = mix(c, 0x5a3e24, 0.3);
        return shade(c, 0.95 + nf * 0.08);
      }
      case G_BURNT: {
        // Cinzas: marrom acinzentado com manchas, brasas raras.
        let c = mix(0x3e3532, 0x5a4e46, nb * 0.7 + nm * 0.3);
        const h = hash2(gx, gy);
        if (h > 0.997) c = 0xff8a3a; else if (h > 0.97) c = mix(c, 0x8a7e70, 0.5);
        return shade(c, 0.94 + nf * 0.1);
      }
      case G_WATER: {
        const k = Math.min(1, Math.max(0, (waterD - 0.5 + (nm - 0.5) * 0.8) / 3));
        let c = k < 0.4 ? mix(PAL.waterShallow, PAL.waterMid, k / 0.4) : mix(PAL.waterMid, PAL.waterDeep, (k - 0.4) / 0.6);
        const sh = SIN_LUT[((gx * 0.11 + gy * 0.045 + nb * 12) * SIN_K) & SIN_MASK];
        if (sh > 0.94 && nf > 0.5) c = mix(c, 0x9fe0f0, 0.35);
        return c;
      }
      default: return 0xff00ff;
    }
  }

  private flagstone(gx: number, gy: number, nb: number, nf: number): number {
    const row = gy >> 4;
    const off = (row & 1) * 8 + ((hash2(row, 3) * 6) | 0);
    const lx = gx + off;
    const col = lx >> 4;
    const px = lx & 15, py = gy & 15;
    if (px === 0 || py === 0) return mix(0x4a443c, PAL.moss[0], nf > 0.62 ? 0.5 : 0);
    const h = hash2(col, row);
    let c = mix(PAL.stone[(h * 3) | 0], 0xa79f90, nb * 0.4);
    c = mix(c, 0x6f685d, hash2(col * 7, row * 3) * 0.25);
    if (px === 1 || py === 1) c = mix(c, 0xd8d0bc, 0.25);
    else if (px === 15 || py === 15) c = mix(c, 0x3a3430, 0.3);
    return shade(c, 0.96 + nf * 0.07);
  }

  // ---------------- Decoração (canvas) ----------------
  private decorTile(tx: number, ty: number) {
    const m = this.m, S = m.size;
    if (tx < 0 || ty < 0 || tx >= S || ty >= S) return;
    const i = ty * S + tx;
    if (m.gh[i]) return;
    const g = m.ground[i];
    const c = this.ctx, T = VPT;
    const ox = tx * T, oy = ty * T;
    const r = (k: number) => hash2(tx * 31 + k * 7, ty * 17 - k * 13);
    if (g === G_GRASS) {
      this.decorGrass(tx, ty);
    } else if (g === G_DIRT || g === G_SAND) {
      const n = Math.floor(r(0) * 3);
      for (let k = 0; k < n; k++) {
        const px = ox + 3 + r(k + 1) * (T - 6), py = oy + 3 + r(k + 5) * (T - 6), s = 1.4 + r(k + 9) * 1.8;
        c.fillStyle = 'rgba(40,26,20,0.45)'; c.beginPath(); c.ellipse(px + 0.5, py + 1, s, s * 0.7, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = g === G_SAND ? '#c8b07a' : '#b89470'; c.beginPath(); c.ellipse(px, py, s, s * 0.7, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(255,240,210,0.5)'; c.beginPath(); c.ellipse(px - s * 0.3, py - s * 0.25, s * 0.4, s * 0.25, 0, 0, Math.PI * 2); c.fill();
      }
    } else if (g === G_STONE) {
      if (r(0) < 0.35) {
        c.strokeStyle = 'rgba(40,34,30,0.6)'; c.lineWidth = 1;
        c.beginPath();
        let x = ox + r(1) * T, y = oy + r(2) * T;
        c.moveTo(x, y);
        for (let k = 0; k < 4; k++) { x += (r(k + 3) - 0.5) * 12; y += (r(k + 8) - 0.5) * 12; c.lineTo(x, y); }
        c.stroke();
      }
      if (r(20) < 0.3) {
        c.fillStyle = 'rgba(96,140,56,0.55)';
        for (let k = 0; k < 5; k++) { c.beginPath(); c.arc(ox + r(21 + k) * T, oy + r(26 + k) * T, 1.5 + r(31 + k) * 2.5, 0, Math.PI * 2); c.fill(); }
      }
    } else if (g === G_ROCK) {
      if (r(0) < 0.4) {
        c.strokeStyle = 'rgba(34,30,32,0.55)'; c.lineWidth = 1;
        c.beginPath();
        let x = ox + r(1) * T, y = oy + r(2) * T;
        c.moveTo(x, y);
        for (let k = 0; k < 4; k++) { x += (r(k + 3) - 0.5) * 16; y += (r(k + 8) - 0.5) * 16; c.lineTo(x, y); }
        c.stroke();
      }
    } else if (g === G_BURNT && m.biome[i] === B_ASH && r(0) < 0.16) {
      // Fendas de brasa na terra queimada.
      let x = ox + 4 + r(1) * (T - 8), y = oy + 4 + r(2) * (T - 8);
      const pts: number[] = [x, y];
      for (let k = 0; k < 5; k++) { x += (r(k + 3) - 0.5) * 11; y += (r(k + 8) - 0.5) * 11; pts.push(x, y); }
      const line = (w: number, style: string) => {
        c.strokeStyle = style; c.lineWidth = w; c.lineCap = 'round'; c.lineJoin = 'round';
        c.beginPath(); c.moveTo(pts[0], pts[1]);
        for (let k = 2; k < pts.length; k += 2) c.lineTo(pts[k], pts[k + 1]);
        c.stroke();
      };
      line(3, 'rgba(20,12,14,0.6)'); line(1.3, 'rgba(255,106,32,0.8)'); line(0.5, 'rgba(255,224,150,0.85)');
    } else if (g === G_WATER && r(0) < (m.biome[i] === B_MARSH ? 0.3 : 0.12) && this.wdist[i] >= 2) {
      // Vitórias-régias
      const px = ox + 6 + r(1) * (T - 12), py = oy + 6 + r(2) * (T - 12), s = 3.5 + r(3) * 2.5;
      c.fillStyle = 'rgba(10,30,50,0.4)'; c.beginPath(); c.ellipse(px + 1, py + 1.5, s, s * 0.8, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#4f9a4a'; c.beginPath(); c.moveTo(px, py); c.ellipse(px, py, s, s * 0.8, 0, 0.5, Math.PI * 2 - 0.1); c.closePath(); c.fill();
      c.strokeStyle = '#2a5e30'; c.lineWidth = 1; c.stroke();
      if (r(4) < 0.4) { c.fillStyle = '#f8c0d0'; c.beginPath(); c.arc(px + 1, py - 1, 1.8, 0, Math.PI * 2); c.fill(); }
    }
  }

  private decorGrass(tx: number, ty: number) {
    const c = this.ctx, T = VPT;
    const ox = tx * T, oy = ty * T;
    const r = (k: number) => hash2(tx * 31 + k * 7, ty * 17 - k * 13);
    const b = this.m.biome[ty * this.m.size + tx];
    const blade = BLADE[b] ?? BLADE[0];
    const n = (b === B_ASH || b === B_HIGHLAND ? 1 : 2) + Math.floor(r(0) * 4);
    c.lineCap = 'round';
    c.lineWidth = 1.3;
    for (let pass = 0; pass < 2; pass++) {
      const wantDark = pass === 0;
      let any = false;
      for (let k = 0; k < n; k++) {
        const dark = r(k + 21) < 0.55;
        if (dark !== wantDark) continue;
        if (!any) {
          c.strokeStyle = wantDark ? blade[0] : blade[1];
          c.beginPath();
          any = true;
        }
        const bx = ox + 3 + r(k + 1) * (T - 6), by = oy + 5 + r(k + 11) * (T - 8);
        const blades = 3 + Math.floor(r(k + 31) * 3);
        for (let b = 0; b < blades; b++) {
          const a = -Math.PI / 2 + (b - (blades - 1) / 2) * 0.38 + (r(k + b + 41) - 0.5) * 0.3;
          const L = 3.5 + r(k + b + 51) * 4;
          c.moveTo(bx + (b - blades / 2) * 1.2, by);
          c.quadraticCurveTo(bx + Math.cos(a) * L * 0.4, by + Math.sin(a) * L * 0.6, bx + Math.cos(a) * L, by + Math.sin(a) * L);
        }
      }
      if (any) c.stroke();
    }
    if (b === B_GROVE && r(80) < 0.4) {
      // Pétalas caídas.
      for (let k = 0; k < 6; k++) {
        const fx = ox + 2 + r(81 + k) * (T - 4), fy = oy + 2 + r(87 + k) * (T - 4);
        c.fillStyle = k % 2 ? '#ffc8de' : '#f79cc0';
        c.beginPath(); c.ellipse(fx, fy, 1.5, 0.9, r(60 + k) * 3, 0, Math.PI * 2); c.fill();
      }
    } else if (b === B_FOREST && r(80) < 0.07) {
      // Cogumelos.
      for (let k = 0; k < 3; k++) {
        const fx = ox + 5 + r(81 + k) * (T - 10), fy = oy + 6 + r(87 + k) * (T - 10);
        c.fillStyle = 'rgba(10,26,24,0.5)'; c.beginPath(); c.ellipse(fx + 0.5, fy + 1.6, 2.2, 1.2, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#efe6d2'; c.fillRect(fx - 0.6, fy - 0.2, 1.4, 2.2);
        c.fillStyle = '#c8452f'; c.beginPath(); c.ellipse(fx, fy - 0.6, 2.2, 1.5, 0, Math.PI, Math.PI * 2); c.fill();
        c.fillStyle = '#fff3dc'; c.fillRect(fx - 1, fy - 1.6, 0.8, 0.8);
      }
    } else if ((b === B_HIGHLAND || b === B_ASH) && r(80) < 0.28) {
      // Seixos.
      for (let k = 0; k < 3; k++) {
        const fx = ox + 3 + r(81 + k) * (T - 6), fy = oy + 3 + r(87 + k) * (T - 6), sz = 1.2 + r(70 + k) * 1.6;
        c.fillStyle = 'rgba(24,20,28,0.45)'; c.beginPath(); c.ellipse(fx + 0.5, fy + 0.9, sz, sz * 0.7, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = b === B_ASH ? '#5a5258' : '#9a9282'; c.beginPath(); c.ellipse(fx, fy, sz, sz * 0.7, 0, 0, Math.PI * 2); c.fill();
      }
    }
    if (b !== B_ASH && b !== B_FOREST && r(90) < (b === B_MARSH || b === B_HIGHLAND ? 0.04 : 0.11)) {
      const cols = ['#fff6e0', '#ffd860', '#f490b0', '#b8d8ff'];
      const fc = cols[Math.floor(r(91) * cols.length)];
      for (let k = 0; k < 4; k++) {
        const fx = ox + 4 + r(92 + k) * (T - 8), fy = oy + 4 + r(96 + k) * (T - 8);
        c.fillStyle = 'rgba(30,50,30,0.5)'; c.beginPath(); c.arc(fx + 0.6, fy + 0.8, 2, 0, Math.PI * 2); c.fill();
        c.fillStyle = fc; c.beginPath(); c.arc(fx, fy, 1.8, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#e0a020'; c.fillRect(fx - 0.5, fy - 0.5, 1, 1);
      }
    }
  }

  private shadowTile(tx: number, ty: number) {
    const m = this.m, S = m.size;
    if (tx < 0 || ty < 0 || tx >= S || ty >= S) return;
    const i = ty * S + tx;
    const c = this.ctx, T = VPT;
    const cx = (tx + 0.5) * T, cy = (ty + 0.5) * T;
    const blob = (r: number, a: number, dx = 0, dy = 0) => {
      const g = c.createRadialGradient(cx + dx, cy + dy, 0, cx + dx, cy + dy, r);
      g.addColorStop(0, `rgba(16,12,36,${a})`); g.addColorStop(0.6, `rgba(16,12,36,${a * 0.6})`); g.addColorStop(1, 'rgba(16,12,36,0)');
      c.fillStyle = g; c.fillRect(cx + dx - r, cy + dy - r, r * 2, r * 2);
    };
    if (m.gh[i]) {
      let edge = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = tx + dx, ny = ty + dy; if (nx >= 0 && ny >= 0 && nx < S && ny < S && !m.gh[ny * S + nx]) edge = true; }
      if (edge) blob(T * 1.05, 0.32);
    }
    const id = m.objAt[i];
    if (id < 0) return;
    const o = m.objects[id];
    if (!o.alive) return;
    switch (o.kind) {
      case 'tree': blob(T * 0.85, 0.42, 3, 4); break;
      case 'bigrock': blob(T * 0.7, 0.42, 2, 3); break;
      case 'rock': blob(T * 0.48, 0.38, 1, 2); break;
      case 'bush': blob(T * 0.6, 0.34, 1, 2); break;
      case 'wall': blob(T * 0.72, 0.36, 2, 3); break;
      case 'shrine': blob(T * 0.85, 0.4); break;
      case 'lantern': blob(T * 0.5, 0.4, 1, 2); break;
      default: break;
    }
  }

  /** Repinta um tile cujo chão mudou (e a vizinhança, por causa das bordas suaves). */
  repaint(tx: number, ty: number) {
    const S = this.m.size, T = VPT;
    const x0 = Math.max(0, tx - 1), y0 = Math.max(0, ty - 1), x1 = Math.min(S - 1, tx + 1), y1 = Math.min(S - 1, ty + 1);
    this.paintRegion(x0, y0, x1, y1);
    this.ctx.save();
    this.ctx.beginPath();
    this.ctx.rect(x0 * T, y0 * T, (x1 - x0 + 1) * T, (y1 - y0 + 1) * T);
    this.ctx.clip();
    for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) this.decorTile(x, y);
    for (let y = y0 - 2; y <= y1 + 2; y++) for (let x = x0 - 2; x <= x1 + 2; x++) this.shadowTile(x, y);
    this.ctx.restore();
  }

  update() { this.src.update(); }

  destroy() {
    for (const t of this.hillTex.values()) t.destroy();
    this.hillTex.clear();
    const hc = this.hillSrc?.resource as HTMLCanvasElement | undefined;
    this.hillSrc?.destroy();
    this.texture.destroy();
    this.src.destroy();
    // Solta a memória dos canvas grandes já (não espera o GC).
    this.canvas.width = this.canvas.height = 0;
    if (hc) hc.width = hc.height = 0;
  }
}
