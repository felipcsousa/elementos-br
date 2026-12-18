import { CanvasSource, Rectangle, Texture } from 'pixi.js';
import { INK, mix, ramp } from './palette';

export { mix, shade } from './palette';

/** Bit de material "emissivo": cor pura, sem luz nem tinta. */
export const EMIT = 0x80;

/** Modelo voxel. Eixo x = frente do modelo, z = altura. Cada voxel tem cor e material. */
export class Vox {
  readonly c: Uint32Array;
  readonly m: Uint8Array;
  constructor(readonly w: number, readonly d: number, readonly h: number) {
    this.c = new Uint32Array(w * d * h);
    this.m = new Uint8Array(w * d * h);
  }
  i(x: number, y: number, z: number) { return (z * this.d + y) * this.w + x; }
  inside(x: number, y: number, z: number) { return x >= 0 && y >= 0 && z >= 0 && x < this.w && y < this.d && z < this.h; }
  set(x: number, y: number, z: number, col: number | null, mat = 0) {
    x = Math.round(x); y = Math.round(y); z = Math.round(z);
    if (!this.inside(x, y, z)) return;
    const i = this.i(x, y, z);
    if (col === null) { this.c[i] = 0; this.m[i] = 0; return; }
    this.c[i] = ((col & 0xffffff) | 0x1000000) >>> 0;
    this.m[i] = mat;
  }
  get(x: number, y: number, z: number): number {
    if (!this.inside(x, y, z)) return 0;
    return this.c[this.i(x, y, z)];
  }
  mat(x: number, y: number, z: number): number {
    if (!this.inside(x, y, z)) return 0;
    return this.m[this.i(x, y, z)];
  }
  has(x: number, y: number, z: number) { return this.get(x, y, z) !== 0; }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, col: ColorFn, mat = 0) {
    for (let z = Math.round(z0); z <= Math.round(z1); z++)
      for (let y = Math.round(y0); y <= Math.round(y1); y++)
        for (let x = Math.round(x0); x <= Math.round(x1); x++) this.paint(x, y, z, col, mat);
  }
  ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, col: ColorFn, mat = 0) {
    for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++)
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
          const dx = (x - cx) / rx, dy = (y - cy) / ry, dz = (z - cz) / rz;
          if (dx * dx + dy * dy + dz * dz <= 1) this.paint(x, y, z, col, mat);
        }
  }
  cyl(cx: number, cy: number, z0: number, z1: number, r: number | ((z: number) => number), col: ColorFn, mat = 0) {
    for (let z = Math.round(z0); z <= Math.round(z1); z++) {
      const rr = typeof r === 'function' ? r(z) : r;
      if (rr <= 0) continue;
      for (let y = Math.floor(cy - rr); y <= Math.ceil(cy + rr); y++)
        for (let x = Math.floor(cx - rr); x <= Math.ceil(cx + rr); x++)
          if ((x - cx) ** 2 + (y - cy) ** 2 <= rr * rr) this.paint(x, y, z, col, mat);
    }
  }
  /** Cápsula entre dois pontos (membros, galhos). */
  line3(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1: number, col: ColorFn, mat = 0) {
    const r = Math.max(r0, r1);
    const minX = Math.floor(Math.min(x0, x1) - r), maxX = Math.ceil(Math.max(x0, x1) + r);
    const minY = Math.floor(Math.min(y0, y1) - r), maxY = Math.ceil(Math.max(y0, y1) + r);
    const minZ = Math.floor(Math.min(z0, z1) - r), maxZ = Math.ceil(Math.max(z0, z1) + r);
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const L2 = dx * dx + dy * dy + dz * dz || 1;
    for (let z = minZ; z <= maxZ; z++) for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy + (z - z0) * dz) / L2));
      const px = x0 + dx * t - x, py = y0 + dy * t - y, pz = z0 + dz * t - z;
      const rr = r0 + (r1 - r0) * t;
      if (px * px + py * py + pz * pz <= rr * rr) this.paint(x, y, z, col, mat);
    }
  }
  paint(x: number, y: number, z: number, col: ColorFn, mat = 0) {
    if (!this.inside(x, y, z)) return;
    const c = typeof col === 'function' ? col(x, y, z) : col;
    if (c === undefined) return;
    this.set(x, y, z, c, mat);
  }
}
export type ColorFn = number | null | ((x: number, y: number, z: number) => number | null | undefined);

export interface BakeOpts {
  seed?: number;
  /** Raio do contorno em voxels (0 = sem contorno). */
  outline?: number;
  /** false = cor base sem luz direcional (usado nos pisos de andar). */
  light?: boolean;
  /** Número de direções de luz pré-assadas. */
  buckets?: number;
  /**
   * Laterais fora do modelo que contam como sólidas (blocos de terreno que se encostam).
   * true = todas; número = máscara (1: -x, 2: +x, 4: -y, 8: +y).
   */
  solidSides?: boolean | number;
  /** Limiares de banda (N·L). */
  hl?: number; sh?: number;
  /** Escurecimento perto do chão. */
  ao?: number;
  /** Variação aleatória de valor por voxel. */
  jitter?: number;
  /**
   * Voxels por unidade do modelo (padrão 1). Com 2, o modelo é desenhado na metade da escala:
   * mesmo tamanho na tela, o dobro de detalhe. Usado nos personagens.
   */
  res?: number;
  /** Texels por voxel na textura: 1 ou 2 (padrão TEX_RES). */
  texRes?: number;
  /** Passadas de suavização das normais: tira o serrilhado de luz entre fatias vizinhas. */
  smooth?: number;
  /**
   * Fração de vizinhança ocupada a partir da qual o voxel conta como reentrância (pescoço, axila, sob a aba
   * do chapéu) e desce uma faixa de luz. 0 = desligado.
   */
  cavity?: number;
}

function hash(x: number, y: number, z: number, s: number) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const SPHERE: number[] = [];
for (let z = -3; z <= 3; z++) for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
  if ((x || y || z) && x * x + y * y + z * z <= 9.5) SPHERE.push(x, y, z);
}

/** Os 8 vizinhos na mesma fatia, os de lado antes dos de quina. */
const NB8 = [1, 0, -1, 0, 0, 1, 0, -1, 1, 1, -1, 1, 1, -1, -1, -1];

/** Inclinação da luz: componente horizontal e vertical. */
const LH = 0.72, LZ = 0.69;

/**
 * Modelo assado para sprite stacking: uma textura por fatia z, com cel shading em 3 bandas,
 * linhas de tinta entre materiais e um atlas de contorno (silhueta dilatada).
 * A luz é fixa na tela; como o objeto gira, guardamos N direções de luz e escolhemos na hora.
 */
/**
 * Texels por voxel nas texturas assadas. Com 2, cada voxel vira 2×2 texels iguais e o filtro linear só
 * suaviza a borda: o modelo girado (vista isométrica, personagens) fica nítido sem serrilhar.
 */
export const TEX_RES: number = 2;

/** Debug (?perf): tempo acumulado de bakes de luz. */
export const bakeStats = { ms: 0, n: 0 };

export class StackModel {
  readonly w: number; readonly d: number; readonly h: number;
  readonly buckets: number;
  /** Voxels por unidade do modelo e texels por voxel. */
  readonly res: number;
  readonly K: number;
  readonly outline: { z: number; tex: Texture }[] = [];
  readonly slices: number[] = [];
  private lit: (Texture[] | undefined)[];
  private surfZOff: Int32Array;
  private surfXY: Uint16Array;
  private surfBase: Int32Array;
  private surfNorm: Float32Array;
  private surfCav: Uint8Array;
  private readonly pad = 1;

  private v: Vox | null;

  constructor(v: Vox, private o: BakeOpts) {
    this.v = v;
    this.w = v.w; this.d = v.d; this.h = v.h;
    this.buckets = o.light === false ? 1 : (o.buckets ?? 16);
    this.res = o.res ?? 1;
    this.K = o.texRes ?? TEX_RES;
    this.lit = new Array(this.buckets);
    const { zOff, xy, base, norm, cav } = this.prepare();
    this.surfZOff = zOff;
    this.surfXY = xy;
    this.surfBase = base;
    this.surfNorm = norm;
    this.surfCav = cav;
    if (o.outline) this.bakeOutline(o.outline);
    // Daqui em diante só as listas de superfície são usadas: solta a grade de voxels.
    this.v = null;
  }

  private occ(x: number, y: number, z: number): number {
    const v = this.v!;
    if (z < 0) return 1;
    if (z >= v.h) return 0;
    if (x < 0 || y < 0 || x >= v.w || y >= v.d) {
      const ss = this.o.solidSides;
      if (!ss) return 0;
      if (ss === true) return 1;
      const sx = x < 0 ? ss & 1 : x >= v.w ? ss & 2 : 1;
      const sy = y < 0 ? ss & 4 : y >= v.d ? ss & 8 : 1;
      return sx && sy ? 1 : 0;
    }
    return v.c[(z * v.d + y) * v.w + x] ? 1 : 0;
  }

  private prepare() {
    const v = this.v!, { w, d, h } = v, wd = w * d, cArr = v.c, mArr = v.m, seed = this.o.seed ?? 0;
    const ao = this.o.ao ?? 0.22, jit = this.o.jitter ?? 0.03;
    const useLight = this.o.light !== false;
    const xyList: number[] = [];
    const baseList: number[] = [];
    const normList: number[] = [];
    const cavList: number[] = [];
    const zOffList: number[] = [0];
    const cavT = this.o.cavity ?? 0;
    const smooth = this.o.smooth ?? 0;
    /** Índice de cada voxel na lista. */
    const surfAt = useLight ? new Int32Array(w * d * h).fill(-1) : null;
    const spLen = SPHERE.length;
    const spCount = spLen / 3;
    const spOff = new Int32Array(spCount);
    for (let k = 0, q = 0; k < spLen; k += 3, q++) {
      spOff[q] = SPHERE[k + 2] * wd + SPHERE[k + 1] * w + SPHERE[k];
    }

    for (let z = 0; z < h; z++) {
      const zStart = xyList.length;
      const zIn1 = z >= 0 && z + 1 < h;
      const zIn3 = z >= 3 && z + 3 < h;
      for (let y = 0; y < d; y++) {
        const yIn1 = y > 0 && y + 1 < d;
        const yIn3 = y >= 3 && y + 3 < d;
        const rowOff = (z * d + y) * w;
        for (let x = 0; x < w; x++) {
          const i = rowOff + x;
          const c = cArr[i];
          if (!c) continue;
          const mat = mArr[i];
          if (mat & EMIT) {
            xyList.push((y << 8) | x);
            baseList.push(c & 0xffffff);
            normList.push(0, 0, 0);
            cavList.push(2);
            continue;
          }
          let col = c & 0xffffff;
          const exposed = (x > 0 && x + 1 < w && yIn1 && zIn1)
            ? !(cArr[i + 1] && cArr[i - 1] && cArr[i + w] && cArr[i - w] && cArr[i + wd])
            : (!this.occ(x + 1, y, z) || !this.occ(x - 1, y, z) || !this.occ(x, y + 1, z) || !this.occ(x, y - 1, z) || !this.occ(x, y, z + 1));
          // Linhas de tinta entre materiais diferentes (só de um lado, para ficar fina).
          if (mat) {
            const m0 = x + 1 < w ? mArr[i + 1] & 0x7f : 0;
            const m1 = x > 0 ? mArr[i - 1] & 0x7f : 0;
            const m2 = y + 1 < d ? mArr[i + w] & 0x7f : 0;
            const m3 = y > 0 ? mArr[i - w] & 0x7f : 0;
            const m4 = z + 1 < h ? mArr[i + wd] & 0x7f : 0;
            const m5 = z > 0 ? mArr[i - wd] & 0x7f : 0;
            if (m0 > mat || m1 > mat || m2 > mat || m3 > mat || m4 > mat || m5 > mat) col = mix(col, INK, 0.62);
          }
          // Escurece perto do chão.
          if (z < 4) col = mix(col, 0x1a1830, ao * (1 - z / 4));
          // Variação mínima para não ficar chapado.
          if (jit) {
            const j = (hash(x, y, z, seed) - 0.5) * jit;
            col = mix(col, j > 0 ? 0xffffff : 0x000000, Math.abs(j));
          }
          let nx = 0, ny = 0, nz = 0, cav = 0;
          if (exposed && useLight) {
            let occN = 0;
            if (x >= 3 && x + 3 < w && yIn3 && zIn3) {
              for (let k = 0, q = 0; k < spLen; k += 3, q++) {
                if (cArr[i + spOff[q]]) { nx -= SPHERE[k]; ny -= SPHERE[k + 1]; nz -= SPHERE[k + 2]; occN++; }
              }
            } else {
              for (let k = 0; k < spLen; k += 3) {
                if (this.occ(x + SPHERE[k], y + SPHERE[k + 1], z + SPHERE[k + 2])) { nx -= SPHERE[k]; ny -= SPHERE[k + 1]; nz -= SPHERE[k + 2]; occN++; }
              }
            }
            const L = Math.hypot(nx, ny, nz);
            if (L < 0.5) { nz = 1; nx = ny = 0; } else { nx /= L; ny /= L; nz /= L; }
            if (cavT && occN > cavT * spCount) cav = 1;
          }
          if (surfAt) surfAt[i] = xyList.length;
          xyList.push((y << 8) | x);
          baseList.push(col);
          normList.push(nx, ny, nz);
          cavList.push(cav);
        }
      }
      if (xyList.length > zStart) {
        this.slices.push(z);
        zOffList.push(xyList.length);
      }
    }
    let norm = new Float32Array(normList);
    const n = xyList.length;
    const zOfP = new Int32Array(n);
    for (let si = 0; si + 1 < zOffList.length; si++) for (let p = zOffList[si]; p < zOffList[si + 1]; p++) zOfP[p] = this.slices[si];
    if (surfAt) {
      // A fatia de cima sobe 1 voxel na tela, mas o chão é achatado: sobra à mostra uma lasca do voxel logo
      // atrás da borda. Sem luz própria, ele riscava cada fatia com a cor base. Herda a luz do vizinho da borda.
      for (let pass = 0; pass < 2; pass++) {
        const src = pass ? norm.slice() : norm;
        const out = pass ? norm : norm.slice();
        for (let p = 0; p < n; p++) {
          const p3 = p * 3;
          if (cavList[p] === 2 || src[p3] || src[p3 + 1] || src[p3 + 2]) continue;
          const xy = xyList[p], x = xy & 0xff, y = xy >> 8, zb = zOfP[p] * d;
          for (let k = 0; k < 8; k++) {
            const xx = x + NB8[k * 2], yy = y + NB8[k * 2 + 1];
            if (xx < 0 || yy < 0 || xx >= w || yy >= d) continue;
            const q = surfAt[(zb + yy) * w + xx];
            if (q < 0) continue;
            const q3 = q * 3;
            if (!src[q3] && !src[q3 + 1] && !src[q3 + 2]) continue;
            out[p3] = src[q3]; out[p3 + 1] = src[q3 + 1]; out[p3 + 2] = src[q3 + 2];
            cavList[p] = cavList[q];
            break;
          }
        }
        norm = out;
      }
    }
    if (surfAt && smooth) {
      // Média das normais dos vizinhos (26 vizinhos): cada passada alisa um voxel a mais.
      for (let pass = 0; pass < smooth; pass++) {
        const out = new Float32Array(norm.length);
        for (let p = 0; p < n; p++) {
          const p3 = p * 3;
          if (!norm[p3] && !norm[p3 + 1] && !norm[p3 + 2]) continue;
          const xy = xyList[p], x = xy & 0xff, y = xy >> 8, z = zOfP[p];
          let sx = norm[p3] * 2, sy = norm[p3 + 1] * 2, sz = norm[p3 + 2] * 2;
          for (let dz = -1; dz <= 1; dz++) {
            const zz = z + dz;
            if (zz < 0 || zz >= h) continue;
            for (let dy = -1; dy <= 1; dy++) {
              const yy = y + dy;
              if (yy < 0 || yy >= d) continue;
              for (let dx = -1; dx <= 1; dx++) {
                const xx = x + dx;
                if (xx < 0 || xx >= w || (!dx && !dy && !dz)) continue;
                const q = surfAt[(zz * d + yy) * w + xx];
                if (q < 0) continue;
                const q3 = q * 3;
                sx += norm[q3]; sy += norm[q3 + 1]; sz += norm[q3 + 2];
              }
            }
          }
          const L = Math.hypot(sx, sy, sz) || 1;
          out[p3] = sx / L; out[p3 + 1] = sy / L; out[p3 + 2] = sz / L;
        }
        norm = out;
      }
    }
    if (surfAt) {
      // O miolo (sem luz mesmo depois de herdar da borda) nunca aparece: fora da lista, o modelo pesa bem menos.
      const zOff = [0], xy: number[] = [], base: number[] = [], nn: number[] = [], cav: number[] = [];
      for (let si = 0; si + 1 < zOffList.length; si++) {
        for (let p = zOffList[si]; p < zOffList[si + 1]; p++) {
          const p3 = p * 3;
          if (cavList[p] !== 2 && !norm[p3] && !norm[p3 + 1] && !norm[p3 + 2]) continue;
          xy.push(xyList[p]); base.push(baseList[p]); nn.push(norm[p3], norm[p3 + 1], norm[p3 + 2]); cav.push(cavList[p]);
        }
        zOff.push(xy.length);
      }
      return { zOff: new Int32Array(zOff), xy: new Uint16Array(xy), base: new Int32Array(base), norm: new Float32Array(nn), cav: new Uint8Array(cav) };
    }
    return {
      zOff: new Int32Array(zOffList),
      xy: new Uint16Array(xyList),
      base: new Int32Array(baseList),
      norm,
      cav: new Uint8Array(cavList),
    };
  }

  private atlas(cw: number, ch: number, count: number) {
    const K = this.K;
    const rows = Math.ceil(count / Math.max(1, Math.min(count, Math.floor(4096 / (cw * K)))));
    // Colunas justas: a última linha não deixa uma faixa vazia do tamanho do atlas.
    const cols = Math.ceil(count / rows);
    const canvas = document.createElement('canvas');
    canvas.width = cols * cw * K; canvas.height = rows * ch * K;
    return { canvas, cols };
  }

  private bakeOutline(R: number) {
    const v = this.v!, { w, d, h } = v, cArr = v.c;
    const P = Math.ceil(R) + 1;
    const cw = w + P * 2, ch = d + P * 2;
    const zs: number[] = [];
    for (let z = 0; z < h; z += 2 * this.res) zs.push(z);
    if (zs[zs.length - 1] !== h - 1) zs.push(h - 1);
    // Fatias vazias não precisam de contorno.
    const used = zs.filter((z) => {
      const zBase = z * d * w;
      for (let i = 0, n = d * w; i < n; i++) if (cArr[zBase + i]) return true;
      return false;
    });
    if (!used.length) return;
    const { canvas, cols } = this.atlas(cw, ch, used.length);
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(canvas.width, canvas.height);
    const u32 = new Uint32Array(img.data.buffer);
    const ink32 = 0xff000000 | ((INK & 0xff) << 16) | (INK & 0xff00) | ((INK >> 16) & 0xff);
    const offs: number[] = [];
    const Ri = Math.ceil(R);
    const [sideL, sideR, sideT, sideB] = this.solid();
    for (let oy = -Ri; oy <= Ri; oy++) for (let ox = -Ri; ox <= Ri; ox++) if (ox * ox + oy * oy <= R * R + 0.01) offs.push(ox, oy);
    const K = this.K, W = canvas.width;
    used.forEach((z, k) => {
      const cx0 = (k % cols) * cw, cy0 = Math.floor(k / cols) * ch;
      const zBase = z * d * w;
      for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) {
        if (!cArr[zBase + y * w + x]) continue;
        for (let q = 0; q < offs.length; q += 2) {
          // Lado encostado em outro bloco: o contorno não passa da borda (senão risca o topo do vizinho).
          const ox = x + offs[q], oy = y + offs[q + 1];
          if ((ox < 0 && sideL) || (ox >= w && sideR) || (oy < 0 && sideT) || (oy >= d && sideB)) continue;
          const px = (cx0 + P + ox) * K, py = (cy0 + P + oy) * K;
          const o = py * W + px;
          u32[o] = ink32;
          if (K === 2) { u32[o + 1] = ink32; u32[o + W] = ink32; u32[o + W + 1] = ink32; }
        }
      }
    });
    ctx.putImageData(img, 0, 0);
    const source = new CanvasSource({ resource: canvas, scaleMode: 'linear' });
    used.forEach((z, k) => {
      this.outline.push({ z, tex: new Texture({ source, frame: new Rectangle((k % cols) * cw * K, Math.floor(k / cols) * ch * K, cw * K, ch * K) }) });
    });
  }

  /** Lados encostados em outro bloco (-x, +x, -y, +y). */
  private solid(): [boolean, boolean, boolean, boolean] {
    const ss = this.o.solidSides;
    if (!ss) return [false, false, false, false];
    if (ss === true) return [true, true, true, true];
    return [!!(ss & 1), !!(ss & 2), !!(ss & 4), !!(ss & 8)];
  }

  /** Ângulo (no espaço do modelo) da luz do balde b. */
  bucketAngle(b: number) { return (b / this.buckets) * Math.PI * 2; }

  get(b: number): Texture[] {
    let t = this.lit[b];
    if (t) return t;
    const t0 = performance.now();
    t = this.bakeLit(b);
    bakeStats.ms += performance.now() - t0; bakeStats.n++;
    this.lit[b] = t;
    return t;
  }

  private bakeLit(b: number): Texture[] {
    const { w, d } = this, P = this.pad;
    const cw = w + P * 2, ch = d + P * 2;
    const count = this.slices.length;
    if (!count) return [];
    const { canvas, cols } = this.atlas(cw, ch, count);
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(canvas.width, canvas.height);
    const u32 = new Uint32Array(img.data.buffer);
    const th = this.bucketAngle(b);
    const lx = Math.cos(th) * LH, ly = Math.sin(th) * LH, lz = LZ;
    const hlT = this.o.hl ?? 0.58, shT = this.o.sh ?? 0.02;
    const [sL, sR, sT, sB] = this.solid();
    const K = this.K, W = canvas.width;
    const zOff = this.surfZOff, xyArr = this.surfXY, baseArr = this.surfBase, normArr = this.surfNorm, cavArr = this.surfCav;
    let lastBase = -1, lastRamp: Int32Array | null = null;

    for (let si = 0; si < count; si++) {
      const cx0 = (si % cols) * cw, cy0 = Math.floor(si / cols) * ch;
      for (let p = zOff[si], end = zOff[si + 1]; p < end; p++) {
        const xy = xyArr[p], x = xy & 0xff, y = xy >> 8;
        const base = baseArr[p];
        let col = base;
        const p3 = p * 3;
        const nx = normArr[p3], ny = normArr[p3 + 1], nz = normArr[p3 + 2];
        if (nx || ny || nz) {
          const dd = nx * lx + ny * ly + nz * lz;
          if (base !== lastBase) { lastBase = base; lastRamp = ramp(base); }
          let band = dd > hlT ? 2 : dd > shT ? 1 : 0;
          if (band && cavArr[p] === 1) band--;
          col = lastRamp![band];
        }
        const px = (cx0 + P + x) * K, py = (cy0 + P + y) * K;
        const c32 = 0xff000000 | ((col & 0xff) << 16) | (col & 0xff00) | ((col >> 16) & 0xff);
        const o = py * W + px;
        u32[o] = c32;
        if (K === 2) { u32[o + 1] = c32; u32[o + W] = c32; u32[o + W + 1] = c32; }
      }
      if (sL || sR || sT || sB) {
        // Lados encostados em outro bloco: repete a borda na margem, para o filtro linear não abrir fresta.
        const cp = (sx: number, sy: number, tx: number, ty: number) => {
          const a = (cy0 + P + sy) * K * W + (cx0 + P + sx) * K;
          const b2 = (cy0 + P + ty) * K * W + (cx0 + P + tx) * K;
          const c32 = u32[a];
          u32[b2] = c32;
          if (K === 2) { u32[b2 + 1] = c32; u32[b2 + W] = c32; u32[b2 + W + 1] = c32; }
        };
        if (sL) for (let y = 0; y < d; y++) cp(0, y, -1, y);
        if (sR) for (let y = 0; y < d; y++) cp(w - 1, y, w, y);
        if (sT) for (let x = sL ? -1 : 0; x < (sR ? w + 1 : w); x++) cp(x, 0, x, -1);
        if (sB) for (let x = sL ? -1 : 0; x < (sR ? w + 1 : w); x++) cp(x, d - 1, x, d);
      }
    }
    ctx.putImageData(img, 0, 0);
    const source = new CanvasSource({ resource: canvas, scaleMode: 'linear' });
    const out: Texture[] = [];
    for (let si = 0; si < count; si++) {
      out.push(new Texture({ source, frame: new Rectangle((si % cols) * cw * K, Math.floor(si / cols) * ch * K, cw * K, ch * K) }));
    }
    return out;
  }
}

export function bake(v: Vox, opts: BakeOpts = {}): StackModel {
  return new StackModel(v, opts);
}

/** Textura a partir de um canvas desenhado na hora. */
export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, nearest = false): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d')!);
  return new Texture({ source: new CanvasSource({ resource: canvas, scaleMode: nearest ? 'nearest' : 'linear' }) });
}
