import type { Element } from '../sim/types';
import { INK, mix } from './palette';
import { bake, EMIT, Vox, type ColorFn, type StackModel } from './voxel';

export interface ElementLook {
  robe: number; trim: number; belt: number; pants: number; glow: number;
  /** Gola de dentro, faixas da canela e cor dos olhos. */
  inner: number; wrap: number; eye: number;
}
export const ELEMENT_LOOK: Record<Element, ElementLook> = {
  fire: { robe: 0xb8402a, trim: 0xf2b84a, belt: 0x3a1a14, pants: 0x4a2018, glow: 0xffd070, inner: 0xf6e3c4, wrap: 0x8a6a4a, eye: 0x8a3a16 },
  water: { robe: 0x2b6fb8, trim: 0xe6f6ff, belt: 0x173a66, pants: 0x1f3d66, glow: 0xbff4ff, inner: 0xf2f7fa, wrap: 0x9fb4c8, eye: 0x1f5a9a },
  earth: { robe: 0x9a6a38, trim: 0x6b8f3a, belt: 0x4a3424, pants: 0x4a3a24, glow: 0xffe2a0, inner: 0xe9dcb8, wrap: 0xb09a6a, eye: 0x3f6a2a },
  air: { robe: 0xe4ece6, trim: 0x4fb3c8, belt: 0x2f6f80, pants: 0x7a8f96, glow: 0xffffff, inner: 0xfff6e0, wrap: 0xd8cfb4, eye: 0x3f7f8a },
};

const SKINS = [0xf3cfa8, 0xdcaa7c, 0xb57f55, 0x80553a];
const HAIRS = [0x3a2a3a, 0x6a3c28, 0x26203a, 0xa8642e];
const STYLE_OFF: Record<Element, number> = { fire: 0, water: 1, air: 2, earth: 3 };

export const POSE_IDLE = 0, POSE_WALK_A = 1, POSE_WALK_B = 2, POSE_CAST = 3;

/** Voxels por unidade nos personagens: as medidas abaixo estão em unidades (o voxel do cenário). */
const U = 2;
const W = 28, H = 46;

type UCol = number | ((x: number, y: number, z: number) => number | null | undefined);

/** Pincel em unidades sobre um Vox com U voxels por unidade. As funções de cor também recebem unidades. */
class Brush {
  readonly v: Vox;
  private readonly o = (U - 1) / 2;
  constructor(w: number, d: number, h: number) { this.v = new Vox(w * U, d * U, h * U); }
  f(u: number) { return u * U + this.o; }
  u(f: number) { return (f - this.o) / U; }
  private c(col: UCol): ColorFn {
    if (typeof col !== 'function') return col;
    const o = this.o;
    return (x, y, z) => col((x - o) / U, (y - o) / U, (z - o) / U);
  }
  ell(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, col: UCol, mat = 0) {
    this.v.ellipsoid(this.f(cx), this.f(cy), this.f(cz), rx * U, ry * U, rz * U, this.c(col), mat);
  }
  line(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1: number, col: UCol, mat = 0) {
    this.v.line3(this.f(x0), this.f(y0), this.f(z0), this.f(x1), this.f(y1), this.f(z1), r0 * U, r1 * U, this.c(col), mat);
  }
  /** Cilindro vertical de z0 a z1 (unidades, inclusive). O raio pode variar com a altura. */
  cyl(cx: number, cy: number, z0: number, z1: number, r: number | ((z: number) => number), col: UCol, mat = 0) {
    const o = this.o;
    this.v.cyl(this.f(cx), this.f(cy), Math.round(z0 * U), Math.round(z1 * U) + U - 1, typeof r === 'function' ? (z) => r((z - o) / U) * U : r * U, this.c(col), mat);
  }
}

const cache = new Map<string, StackModel>();

/**
 * Personagem chibi (cabeça grande, olhos grandes), túnica de gola cruzada, faixa na cintura e mangas largas.
 * Frente = +x. Poses: parado, passo A, passo B, conjurando.
 */
export function playerModel(el: Element, look: number, pose = 0): StackModel {
  const key = `pl${el}${look}p${pose}`;
  let m = cache.get(key);
  if (!m) { m = build(el, look, pose); cache.set(key, m); }
  return m;
}

function build(el: Element, look: number, pose: number): StackModel {
  const b = new Brush(W, W, H);
  const v = b.v;
  const cx = 13.5, cy = 13.5;
  const L = ELEMENT_LOOK[el];
  const skin = SKINS[look % SKINS.length], hair = HAIRS[(look >> 1) % HAIRS.length];
  const hairLight = mix(hair, 0xffe8c0, 0.2), hairDark = mix(hair, INK, 0.3);
  const style = (look + STYLE_OFF[el]) % 4;
  const walk = pose === POSE_WALK_A ? 1 : pose === POSE_WALK_B ? -1 : 0;
  const cast = pose === POSE_CAST;
  const boots = 0x2e2026, sole = 0x1c1418;
  const robeDark = mix(L.robe, INK, 0.28);
  const TAU = Math.PI * 2;

  // ---------------- Pernas, faixas da canela e sapatos ----------------
  for (const side of [-1, 1]) {
    const y = cy + side * 2.5;
    // Conjurando: base aberta, perna do lado +y à frente.
    const sw = cast ? side * 2.4 : walk * side * 3.0;
    const lift = !cast && walk * side < 0 ? 1.3 : 0;
    const fx = cx + sw;
    b.line(cx - 0.2, y, 9.5, fx, y, 3 + lift, 2.0, 1.8, L.pants, 1);
    b.line(fx, y, 5.4 + lift, fx, y, 2.8 + lift, 1.95, 1.85, (_x, _y, z) => (Math.floor(z * 2) % 2 === 0 ? L.wrap : mix(L.wrap, INK, 0.22)), 13);
    b.ell(fx + 1.0, y, 1.3 + lift, 2.9, 2.0, 1.45, (_x, _y, z) => (z < 0.5 + lift ? sole : boots), 9);
  }

  // ---------------- Túnica: saia que abre embaixo, cintura e ombros ----------------
  const profile = (z: number): [number, number] => {
    if (z <= 12.5) { const t = Math.pow(Math.max(0, (z - 5) / 7.5), 0.8); return [5.3 - t * 1.1, 6.3 - t * 1.1]; }
    if (z <= 17.5) { const t = (z - 12.5) / 5; return [4.2 + t * 0.5, 5.2 + t * 0.9]; }
    const t = (z - 17.5) / 2.5;
    return [4.7 - t * 2.2, 6.1 - t * 3.4];
  };
  /** Meia largura do decote em V na altura z. */
  const vHalf = (z: number) => Math.max(0, (z - 14.2) * 0.62);
  /** Topo da barra da saia, com o desenho de cada elemento. */
  const hemTop = (ang: number): number => {
    const k = (((ang / TAU) % 1) + 1) % 1;
    if (el === 'fire') return 5.7 + Math.abs(((k * 11) % 1) - 0.5) * 2.6; // chamas
    if (el === 'water') return 6.2 + Math.sin(ang * 8) * 0.6; // ondas
    if (el === 'earth') return 5.8 + (Math.floor(k * 14) % 2 ? 0.9 : 0); // ameias
    return 5.8;
  };
  for (let fz = 5 * U; fz < 20 * U; fz++) {
    const z = b.u(fz);
    const [rx, ry] = profile(z);
    for (let fy = 0; fy < v.d; fy++) for (let fx = 0; fx < v.w; fx++) {
      const x = b.u(fx), y = b.u(fy);
      const dx = (x - cx + 0.3) / rx, dy = (y - cy) / ry;
      if (dx * dx + dy * dy > 1) continue;
      const front = x - cx > rx * 0.3;
      const oy = y - cy, vh = vHalf(z);
      let col = L.robe, mat = 2;
      if (z < hemTop(Math.atan2(oy, x - cx))) { col = L.trim; mat = 3; }
      else if (el === 'air' && z > 7 && z < 7.6) { col = L.trim; mat = 3; } // filete acima da barra
      else if (front && z > 14.2 && Math.abs(oy) < vh) { col = L.inner; mat = 7; }
      else if (front && z > 13.2 && Math.abs(oy) < vh + 1.0) { col = L.trim; mat = 3; }
      // A gola de cima cruza para o lado e some sob a faixa.
      else if (front && z > 12.8 && z <= 14.4 && Math.abs(oy - (14.6 - z) * 0.9) < 0.55) { col = L.trim; mat = 3; }
      // Costura da sobreposição na saia.
      else if (front && z < 10.8 && Math.abs(oy - 1.7) < 0.3) col = robeDark;
      else if (z < 9 && Math.sin(Math.atan2(oy, x - cx) * 7 + 1) > 0.86) col = robeDark; // pregas
      v.set(fx, fy, fz, col, mat);
    }
  }
  // Faixa da cintura com cordão e laço atrás.
  for (let fz = 22; fz <= 27; fz++) {
    const z = b.u(fz);
    const [rx, ry] = profile(z);
    for (let fy = 0; fy < v.d; fy++) for (let fx = 0; fx < v.w; fx++) {
      const dx = (b.u(fx) - cx + 0.3) / (rx + 0.4), dy = (b.u(fy) - cy) / (ry + 0.4);
      if (dx * dx + dy * dy > 1) continue;
      const cord = fz === 24 || fz === 25;
      v.set(fx, fy, fz, cord ? L.trim : L.belt, cord ? 14 : 4);
    }
  }
  b.ell(cx - 5.0, cy + 1.2, 12, 1.5, 2.1, 1.7, L.belt, 4);
  b.line(cx - 5.3, cy + 2.4, 11, cx - 6.6 - Math.abs(walk) * 0.8, cy + 3.4, 5.2, 0.9, 0.7, L.belt, 4);
  b.line(cx - 5.3, cy + 0.2, 11, cx - 6.2 - Math.abs(walk) * 0.5, cy - 0.6, 6.4, 0.9, 0.7, L.belt, 4);
  // Gola atrás do pescoço e pescoço.
  b.cyl(cx - 0.6, cy, 19, 19, 3.0, (x) => (x < cx + 0.6 ? L.trim : undefined), 3);
  b.cyl(cx + 0.2, cy, 19, 21, 1.9, skin, 6);

  // ---------------- Braços: manga larga com punho, mão à mostra ----------------
  const bare = el === 'earth'; // terra: manga curta e braçadeira de couro
  for (const side of [-1, 1]) {
    const sh: [number, number, number] = [cx + 0.1, cy + side * 5.5, 17.4];
    let hand: [number, number, number], elbow: [number, number, number];
    if (cast) {
      // Golpe: o braço +y estende, o outro guarda junto ao peito.
      if (side === 1) { hand = [cx + 10.4, cy + 1.8, 16.2]; elbow = [cx + 5.0, cy + 4.8, 16.6]; }
      else { hand = [cx + 4.4, cy - 4.4, 14.4]; elbow = [cx + 0.4, cy - 6.8, 14.8]; }
    } else {
      const sw = walk * side * 3.0;
      hand = [cx + 1.4 - sw, cy + side * 7.1, 10.3 + Math.abs(sw) * 0.25];
      elbow = [cx - 0.4 - sw * 0.35, cy + side * 6.8, 13.9];
    }
    const dl = Math.hypot(hand[0] - elbow[0], hand[1] - elbow[1], hand[2] - elbow[2]) || 1;
    const d: [number, number, number] = [(hand[0] - elbow[0]) / dl, (hand[1] - elbow[1]) / dl, (hand[2] - elbow[2]) / dl];
    const at = (k: number): [number, number, number] => [hand[0] - d[0] * k, hand[1] - d[1] * k, hand[2] - d[2] * k];
    b.line(sh[0], sh[1], sh[2], elbow[0], elbow[1], elbow[2], 2.1, 2.2, L.robe, 5);
    if (bare) {
      const w0 = at(0.6), w1 = at(2.6);
      b.ell(elbow[0], elbow[1], elbow[2], 2.5, 2.5, 2.4, L.robe, 5);
      b.line(elbow[0], elbow[1], elbow[2], w0[0], w0[1], w0[2], 1.5, 1.4, skin, 6);
      b.line(w1[0], w1[1], w1[2], w0[0], w0[1], w0[2], 1.9, 1.8, (x, y, z) => (Math.floor((x + y + z) * 1.5) % 3 === 0 ? 0x3e2818 : 0x5a3a24), 10);
    } else {
      // A cápsula passa do ponto final em um raio: a manga termina antes da mão e o punho é só a boca dela.
      const w0 = at(2.7);
      const cuff = (x: number, y: number, z: number) => ((x - hand[0]) * d[0] + (y - hand[1]) * d[1] + (z - hand[2]) * d[2] > -1.5 ? L.trim : undefined);
      b.line(elbow[0], elbow[1], elbow[2], w0[0], w0[1], w0[2], 2.2, 2.6, L.robe, 5);
      b.line(elbow[0], elbow[1], elbow[2], w0[0], w0[1], w0[2], 2.2, 2.6, cuff, 3);
    }
    const hp = at(-0.5);
    b.ell(hp[0], hp[1], hp[2], 1.6, 1.6, 1.6, skin, 6);
    if (cast && side === 1) b.ell(hand[0] + 1.6, hand[1], hand[2] + 0.2, 2.2, 2.2, 2.2, (x, y, z) => (Math.hypot(x - hand[0] - 1.6, y - hand[1], z - hand[2] - 0.2) < 1.2 ? 0xffffff : L.glow), EMIT);
  }

  // ---------------- Cabeça: grande e mais alta que funda, com bochecha cheia para o rosto ficar de pé ----------------
  const hx = cx + 0.7, hz = 27.6;
  b.ell(hx, cy, hz, 5.4, 6.3, 7.2, skin, 6);
  b.ell(hx + 0.5, cy, hz - 2.4, 5.0, 5.7, 5.4, skin, 6);
  for (const side of [-1, 1]) b.ell(hx - 0.6, cy + side * 6.3, hz - 1.8, 1.3, 0.9, 1.6, mix(skin, 0xc0504a, 0.18), 6);

  // Cabelo: casca sobre o crânio, franja em pontas e mechas na frente das orelhas.
  const parted = style === 1 || style === 3;
  const fringeZ = (y: number) => {
    const oy = y - cy, a = Math.abs(oy);
    if (a > 4.9) return hz - 3.6;
    const k = ((oy + 6 + (parted ? 0.7 : 0)) / 2.4) % 1;
    return hz + 2.4 + Math.abs(k - 0.5) * 2.6 + (parted ? oy * 0.13 : 0);
  };
  const hcx = hx - 0.8;
  const hairCol = (x: number, y: number, z: number) => {
    // Mechas: correm do topo para baixo, sem depender da altura (senão viram listras entre fatias).
    const s = Math.sin(Math.atan2(y - cy, x - hcx) * 7 + (z > hz + 7 ? 0.6 : 0));
    return s > 0.82 ? hairLight : s < -0.86 ? hairDark : hair;
  };
  b.ell(hcx, cy, hz + 0.7, 6.5, 7.1, 8.0, (x, y, z) => (x - hx > -0.3 && z < fringeZ(y) ? undefined : hairCol(x, y, z)), 8);

  // Rosto: pintado direto nos voxels finos, sobre a frente da pele.
  const faceX = new Int16Array(v.d * v.h).fill(-1);
  for (let fz = 40; fz < 62; fz++) for (let fy = 14; fy < 42; fy++) {
    for (let fx = v.w - 1; fx >= 0; fx--) {
      const m = v.mat(fx, fy, fz) & 0x7f;
      if (m === 8) break; // coberto pela franja
      if (m === 6) { faceX[fz * v.d + fy] = fx; break; }
    }
  }
  const dot = (fy: number, fz: number, col: number) => {
    const fx = faceX[fz * v.d + fy];
    if (fx < 0) return;
    for (let k = 0; k < 3; k++) v.set(fx - k, fy, fz, col, 0);
  };
  const eyeDark = mix(L.eye, INK, 0.5), lash = 0x1b1426;
  const brow = mix(hair, INK, 0.4);
  for (const side of [-1, 1]) {
    // Colunas do olho, da de dentro (perto do nariz) para a de fora.
    const cols = [0, 1, 2, 3].map((k) => (side < 0 ? 23 - k : 32 + k));
    // O brilho fica sempre do lado +y: é de onde vem a luz quando o boneco olha para a câmera.
    const hi = side < 0 ? cols[1] : cols[2];
    for (const fy of cols) {
      dot(fy, 53, lash);
      dot(fy, 52, fy === hi ? 0xffffff : lash);
      dot(fy, 51, fy === hi ? 0xffffff : eyeDark);
      dot(fy, 50, eyeDark);
      dot(fy, 49, L.eye);
      dot(fy, 48, mix(L.eye, 0xffffff, 0.45));
    }
    dot(cols[3] + side, 53, lash); // cílio
    // Sobrancelha: reta, franzida (fogo), grossa (terra) ou arqueada (ar).
    cols.forEach((fy, k) => {
      const dz = el === 'fire' ? (k < 2 ? 0 : 1) : el === 'air' ? (k === 0 || k === 3 ? 0 : 1) : 0;
      dot(fy, 56 + dz, brow);
      if (el === 'earth') dot(fy, 57, brow);
    });
    for (const k of [0, 1]) dot(side < 0 ? 19 - k : 36 + k, 47, mix(skin, 0xff6a7a, 0.42)); // bochecha corada
  }
  for (const fy of [27, 28]) dot(fy, 46, mix(skin, 0x6a2a2a, 0.6)); // boca

  // ---------------- Penteados ----------------
  const top = hz + 8.7;
  const hatted = el === 'earth' && look % 2 === 0;
  if (style === 0 && !hatted) {
    b.ell(hx - 1.6, cy, top + 1.7, 2.9, 2.9, 2.6, hairCol, 8);
    b.ell(hx - 1.6, cy, top - 0.4, 2.6, 2.6, 0.8, L.trim, 3);
  } else if (style === 1) {
    const sway = walk * 0.9;
    b.line(hx - 5.0, cy, hz + 5, hx - 9.0, cy, hz + 1.8, 2.3, 2.1, hairCol, 8);
    b.line(hx - 9.0, cy, hz + 1.8, hx - 10.2 - Math.abs(walk) * 0.8, cy + sway, hz - 7.5, 2.1, 0.9, hairCol, 8);
    b.ell(hx - 6.3, cy, hz + 4.3, 1.5, 2.4, 2.2, L.trim, 3);
  } else if (style === 2 && !hatted) {
    for (let k = 0; k < 8; k++) {
      const a = 1.0 + (k / 7) * (TAU - 2.0);
      b.line(hx - 1.4, cy, top - 2.6, hx - 1.4 + Math.cos(a) * 6.4, cy + Math.sin(a) * 6.4, top + 0.6 + (k % 3) * 0.9, 2.0, 0.5, hairCol, 8);
    }
    b.line(hx - 1.4, cy, top - 2, hx - 2.2, cy + 0.6, top + 2.6, 1.8, 0.5, hairCol, 8);
  } else if (style === 3) {
    b.ell(hx - 3.4, cy, hz - 4.6, 3.7, 6.7, 7.6, (x, y, z) => (x > hx - 1.3 ? undefined : hairCol(x, y, z)), 8);
    for (const side of [-1, 1]) b.line(hx + 1.6, cy + side * 5.9, hz - 2, hx + 2.0, cy + side * 5.5, hz - 8.6, 1.1, 0.7, hair, 8);
  }
  const band = (col: number, mat: number) => b.ell(hcx, cy, hz + 0.7, 6.8, 7.4, 8.3, (_x, _y, z) => (z > hz + 3.1 && z < hz + 4.5 ? col : undefined), mat);
  const bandTails = (col: number) => {
    b.ell(hcx - 6.6, cy, hz + 3.8, 1.2, 1.6, 1.3, col, 12);
    for (const side of [-1, 1]) b.line(hcx - 6.8, cy + side * 0.6, hz + 3.6, hcx - 9.6 - Math.abs(walk), cy + side * 2.6, hz - 1.5, 1.0, 0.8, col, 12);
  };

  // ---------------- Marcas de cada elemento (desenhos originais) ----------------
  if (el === 'fire') {
    // Ombreiras laqueadas com filete dourado e ponta virada para fora.
    for (const side of [-1, 1]) {
      b.ell(cx - 0.2, cy + side * 5.9, 18.7, 3.6, 3.1, 2.1, (_x, _y, z) => (z < 17.7 ? L.trim : 0x7a1e18), 11);
      b.line(cx - 0.3, cy + side * 7.6, 18.9, cx - 0.8, cy + side * 9.4, 20.4, 1.3, 0.5, L.trim, 11);
    }
  } else if (el === 'water') {
    // Cachecol grosso com ponta listrada ao vento.
    const scarf = (x: number) => (x < cx - 8.6 ? 0xf2fbff : Math.floor(x * 0.9) % 2 === 0 ? 0x9fd8ff : 0x7fc2f0);
    b.ell(cx - 0.1, cy, 19.7, 4.8, 5.2, 1.7, (x) => (Math.floor(x * 0.9) % 2 === 0 ? 0x9fd8ff : 0x7fc2f0), 11);
    b.line(cx - 3.6, cy + 3, 19.4, cx - 7.6, cy + 4.6, 16, 1.5, 1.3, scarf, 11);
    b.line(cx - 7.6, cy + 4.6, 16, cx - 9.8 - walk * 0.8, cy + 5.2 + Math.abs(walk) * 0.6, 12.6, 1.3, 0.8, scarf, 11);
  } else if (el === 'earth') {
    // Colar de contas de pedra e chapéu cônico de palha (ou faixa na testa).
    for (let k = 0; k < 9; k++) {
      const a = -1.9 + (k / 8) * 3.8;
      b.ell(cx + 0.3 + Math.cos(a) * 3.7, cy + Math.sin(a) * 4.7, 18.9 - Math.max(0, Math.cos(a)) * 1.9, 0.9, 0.9, 0.9, k % 2 ? 0xe2d3a8 : L.trim, 11);
    }
    if (hatted) {
      const z0 = Math.round(hz + 4.4), hh = 7.6;
      b.cyl(hx - 0.6, cy, z0, z0 + 7, (z) => 0.5 + 10.3 * Math.pow(Math.max(0, 1 - (z - z0) / hh), 0.85), (x, y, z) => {
        const r = Math.hypot(x - hx + 0.6, y - cy), a = Math.atan2(y - cy, x - hx + 0.6);
        if (z < z0 + 0.5 && r > 9.6) return 0x8a6a30; // aba
        if (z > z0 + 3.4 && z < z0 + 4.1) return L.trim; // cordão
        if (Math.floor(r * 1.25 + z * 0.6) % 3 === 0) return 0xb8924c;
        return Math.floor(((a / TAU) * 28 + 28) % 2) === 0 ? 0xdcb770 : 0xcfa85e;
      }, 12);
    } else { band(L.trim, 12); bandTails(L.trim); }
  } else {
    // Mantilha curta nos ombros, dois lenços ao vento e faixa na testa.
    b.ell(cx - 0.4, cy, 18.3, 5.3, 7.0, 1.7, (x, _y, z) => (x - cx > 2.4 ? undefined : z < 17.5 ? 0xf4fbff : L.trim), 11);
    for (const side of [-1, 1]) {
      const ex = cx - 9 - Math.abs(walk) * 1.5, ey = cy + side * (6.6 + walk * 0.5);
      b.line(cx - 2.2, cy + side * 4.6, 18.4, cx - 6.0, cy + side * 5.7, 13.5, 1.0, 1.3, 0x7fd0e0, 14);
      b.line(cx - 6.0, cy + side * 5.7, 13.5, ex, ey, 9, 1.3, 0.6, (_x, _y, z) => (z < 10.4 ? 0xf4fbff : 0x7fd0e0), 14);
    }
    band(L.trim, 12); bandTails(L.trim);
  }
  return bake(v, { seed: 120 + look, outline: 2.8, buckets: 8, hl: 0.5, sh: -0.12, jitter: 0, res: U, texRes: 1, smooth: 2, cavity: 0.66 });
}
