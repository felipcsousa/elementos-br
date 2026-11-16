/**
 * Paleta e rampas de cor da direção de arte.
 * Sombras puxam para azul-violeta e luzes para amarelo quente (luz quente, sombra fria).
 */

export const INK = 0x1a1220; // tinta do contorno

export function rgb2hsl(c: number): [number, number, number] {
  const r = ((c >> 16) & 255) / 255, g = ((c >> 8) & 255) / 255, b = (c & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h: number;
  if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hsl2rgb(h: number, s: number, l: number): number {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => {
    t = (t + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const k = h / 360;
  return (Math.round(f(k + 1 / 3) * 255) << 16) | (Math.round(f(k) * 255) << 8) | Math.round(f(k - 1 / 3) * 255);
}

function hueToward(h: number, target: number, amt: number) {
  const d = ((target - h + 540) % 360) - 180;
  return h + Math.sign(d) * Math.min(Math.abs(d), amt);
}

const rampCache = new Map<number, Int32Array>();

/** [sombra, base, luz] de uma cor. */
export function ramp(c: number): Int32Array {
  let r = rampCache.get(c);
  if (r) return r;
  const [h, s, l] = rgb2hsl(c);
  const grey = s < 0.08;
  // Cores claras perdem saturação na sombra (senão pele vira laranja).
  const sh = hsl2rgb(grey ? 250 : hueToward(h, 250, 14), grey ? 0.08 : Math.min(1, s * (0.55 + 0.55 * (1 - l)) + 0.03), l * 0.68);
  const hl = hsl2rgb(grey ? 45 : hueToward(h, 50, 9), grey ? 0.1 : Math.min(1, s * 1.06), l + (1 - l) * 0.2 + 0.03);
  r = new Int32Array([sh, c, hl]);
  rampCache.set(c, r);
  return r;
}

export function shade(col: number, f: number): number {
  const k = (f * 256) | 0;
  const r = (((col >> 16) & 255) * k) >> 8, g = (((col >> 8) & 255) * k) >> 8, b = ((col & 255) * k) >> 8;
  return ((r > 255 ? 255 : r) << 16) | ((g > 255 ? 255 : g) << 8) | (b > 255 ? 255 : b);
}

export function mix(a: number, b: number, t: number): number {
  const k = (t * 256 + 0.5) | 0;
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (((ar + (((br - ar) * k + 128) >> 8)) & 255) << 16) | (((ag + (((bg - ag) * k + 128) >> 8)) & 255) << 8) | ((ab + (((bb - ab) * k + 128) >> 8)) & 255);
}

export const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

/** Paleta mestra. */
export const PAL = {
  grass: [0x4f8a3a, 0x3f7a34, 0x5f9a42, 0x6fa648],
  grassDark: 0x2f5e2c,
  grassLight: 0x8cbc58,
  leaf: [0x2f7a52, 0x3f9160, 0x5aa86a],
  leafWarm: [0x4e8a34, 0x63a03e, 0x7cb44a],
  pine: [0x1f5a46, 0x24664f, 0x2d7458],
  blossom: [0xe88aa8, 0xf4b6c8, 0xf9cfd9],
  bark: [0x5b3a29, 0x4c2f22, 0x6a4632],
  stone: [0x8b8478, 0x7e776c, 0x9a9386],
  stoneDark: 0x5e5850,
  stoneLight: 0xb0a898,
  moss: [0x6b8f3a, 0x7a9f42],
  lacquer: 0xb0362c,
  woodDark: 0x5a2a20,
  roof: [0x2f6b6b, 0x2a6060],
  roofDark: 0x1f4a4f,
  gold: 0xe0b040,
  plaster: 0xdccdaa,
  sand: [0xe3c98f, 0xd9bd80, 0xead39e],
  dirt: [0x9a6e44, 0x8a613b, 0xa87a4d],
  waterDeep: 0x173f6e,
  waterMid: 0x1f5f8f,
  waterShallow: 0x2f8fb0,
  foam: 0xd8f4ff,
  burnt: [0x2e2724, 0x372e29, 0x262020],
  fog: 0x0d0a1f,
};
