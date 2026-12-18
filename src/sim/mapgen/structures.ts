import { NL } from '../config';
import {
  BUSH_DRY, C_BASALT, C_RAMPART, C_ROCK, G_COBBLE, G_DIRT, G_GRASS, G_PLANK, G_ROCK, G_STONE, G_WATER, S_RAMP, S_STONE, TREE_PINE, VOID, W_STONE,
  W_WOOD, type Building, type Point,
} from '../map';
import { DX, DY } from '../nav';
import { each, inR, shrink, sideTile, type Gen, type Rect } from './gen';

/**
 * Muralha: anel de dois tiles, maciço embaixo e caminho de ronda em cima, com parapeito do lado de fora.
 * `gates` são os lados com portão (o caminho passa por cima); `stairs` são escadas do pátio até o alto;
 * `breaks` são trechos caídos (lado, início, tamanho).
 */
export function rampart(g: Gen, R: Rect, name: string, gates: number[], stairs: [number, number][], breaks: [number, number, number][]) {
  const { m, rng, reserved, keepFree, at, put, wipe, kindAt, newB, claim, addStair } = g;
  const B = newB(name, 'wall');
  const In = shrink(R, 2), mx = (R.x0 + R.x1) >> 1, my = (R.y0 + R.y1) >> 1;
  each(R, (x, y, edge) => {
    if (inR(In, x, y)) return;
    const i = at(x, y);
    reserved[i] = 1; wipe(x, y, 0);
    if (m.ground[i] === G_WATER) m.ground[i] = G_GRASS;
    for (const [s, t0, n] of breaks) {
      const t = s % 2 === 0 ? y - R.y0 : x - R.x0;
      const on = s === 0 ? x > In.x1 : s === 2 ? x < In.x0 : s === 1 ? y > In.y1 : y < In.y0;
      if (on && t >= t0 && t < t0 + n) { m.ground[i] = G_DIRT; if (rng.chance(0.25)) put('rock', x, y, 0); return; }
    }
    claim(B, x, y);
    const gate = (gates.includes(0) && x > In.x1 && Math.abs(y - my) <= 1) || (gates.includes(2) && x < In.x0 && Math.abs(y - my) <= 1) ||
      (gates.includes(1) && y > In.y1 && Math.abs(x - mx) <= 1) || (gates.includes(3) && y < In.y0 && Math.abs(x - mx) <= 1);
    if (gate) m.ground[i] = G_COBBLE; else put('cliff', x, y, 0, C_RAMPART);
    m.floor[1][i] = G_STONE;
    if (edge) put('parapet', x, y, 1, W_STONE);
  });
  for (const [s, t] of stairs) {
    const [bx, by] = sideTile(R, s, t);
    const ix = -DX[s], iy = -DY[s];
    if (kindAt(bx + ix, by + iy, 0) !== 'cliff') continue; // trecho caído
    addStair(bx + ix * 4, by + iy * 4, s, 3, 0, S_STONE, B);
    for (const k of [5, 6]) { wipe(bx + ix * k, by + iy * k, 0); reserved[at(bx + ix * k, by + iy * k)] = keepFree[at(bx + ix * k, by + iy * k)] = 1; }
  }
  return B;
}

/**
 * Chapada: maciço de rocha com topo andável, rampas escavadas na borda, e opcionalmente um segundo patamar
 * (`tier`) e um túnel com câmara por baixo (`tunnel`). Devolve o centro do patamar mais alto e as bocas.
 */
export function mesa(g: Gen, cx: number, cy: number, r: number, o: { variant: number; top: number; tier?: boolean; tunnel?: boolean; name?: string }) {
  const { m, rng, nPatch, S, N, reserved, keepFree, sites, at, key, ok, put, wipe, kindAt, free, newB, claim, addStair, lootIn } = g;
  const B = newB(o.name ?? '', 'mesa');
  const ox = Math.floor(cx), oy = Math.floor(cy);
  const sh = (x: number, y: number, rr: number) => Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < rr * (0.78 + 0.4 * nPatch(x * 0.17 + cx, y * 0.17 + cy));
  const cells: number[] = [], keep = new Set<number>();
  // A chapada não invade o terreno do marco vizinho: fica do lado de cá da divisa.
  const owner = (x: number, y: number) => { let b = 0, bd = 1e9; for (let k = 0; k < sites.length; k++) { const d = Math.hypot(sites[k].x - x, sites[k].y - y); if (d < bd) { bd = d; b = k; } } return b; };
  const own = owner(cx, cy);
  for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
    if (!ok(x, y) || !sh(x, y, r)) continue;
    const i = at(x, y);
    if (m.bld[i] || reserved[i] || owner(x, y) !== own) continue;
    wipe(x, y, 0); put('cliff', x, y, 0, o.variant);
    m.floor[1][i] = o.top; m.ground[i] = G_ROCK;
    claim(B, x, y); cells.push(i);
  }
  const isTop = (x: number, y: number, L: number) => m.inBounds(x, y) && m.bld[at(x, y)] === B.id && kindAt(x, y, L - 1) === 'cliff' && m.floor[L][at(x, y)] !== VOID;
  const mouths: Point[] = [];
  /** Rampa escavada na borda, subindo para o nível L na direção do centro. `out` é a direção para fora. */
  const ramp = (L: number, out: number, sx = ox, sy = oy): boolean => {
    let k = 0;
    while (k < 30 && isTop(sx + DX[out] * (k + 1), sy + DY[out] * (k + 1), L)) k++;
    const len = Math.min(3, k - 1);
    if (len < 1 || !isTop(sx, sy, L) || m.block[L][at(sx, sy)]) return false;
    const px = sx + DX[out] * k, py = sy + DY[out] * k, ax = px + DX[out], ay = py + DY[out];
    if (!ok(ax, ay) || m.block[L - 1][at(ax, ay)] || m.stairAt[L - 1][at(ax, ay)]) return false;
    if (L === 1 ? m.ground[at(ax, ay)] === G_WATER || m.bld[at(ax, ay)] !== 0 : !m.hasFloor(L - 1, at(ax, ay))) return false;
    const ex = px - DX[out] * len, ey = py - DY[out] * len;
    if (L < NL - 1 && m.block[L][at(ex, ey)]) return false; // a saída cairia dentro do patamar de cima
    // A saída tem de continuar ligada ao grosso do topo depois de a rampa comer os tiles dela.
    const cut = new Set<number>();
    for (let q = 0; q < len; q++) cut.add(at(px - DX[out] * q, py - DY[out] * q));
    let seed = -1, sd = 1e9;
    for (const i of cells) { const x = i % S, y = (i / S) | 0, d = Math.hypot(x - ox, y - oy); if (d < sd && isTop(x, y, L) && !m.block[L][i] && !cut.has(i)) { sd = d; seed = i; } }
    const main = new Set<number>([seed]), queue = [seed];
    for (let h = 0; h < queue.length && seed >= 0; h++) for (let d = 0; d < 4; d++) {
      const nx = (queue[h] % S) + DX[d], ny = ((queue[h] / S) | 0) + DY[d], j = at(nx, ny);
      if (main.has(j) || cut.has(j) || !isTop(nx, ny, L) || m.block[L][j]) continue;
      main.add(j); queue.push(j);
    }
    if (!main.has(at(ex, ey)) || main.size < 6) return false;
    // A chegada precisa de um vizinho livre do lado de fora, que fica reservado (nada nasce ali).
    const open: number[] = [];
    for (let d = 0; d < 4; d++) {
      const nx = ax + DX[d], ny = ay + DY[d], j = at(nx, ny);
      if (!ok(nx, ny) || (nx === px && ny === py) || m.block[L - 1][j] || m.stairAt[L - 1][j]) continue;
      if (L === 1 ? m.bld[j] === 0 && m.ground[j] !== G_WATER : m.hasFloor(L - 1, j)) open.push(j);
    }
    if (!open.length) return false;
    for (const j of open) { keep.add((L - 1) * N + j); if (L === 1) reserved[j] = keepFree[j] = 1; }
    addStair(px, py, (out + 2) & 3, len, L - 1, S_RAMP, B);
    wipe(ex, ey, L); keep.add(key(L, ex, ey));
    for (const q of [1, 2, 3]) {
      const tx = px + DX[out] * q, ty = py + DY[out] * q;
      if (!ok(tx, ty)) break;
      const i = at(tx, ty);
      keep.add(key(L - 1, tx, ty));
      if (L === 1 && !m.bld[i]) { wipe(tx, ty, 0); reserved[i] = 1; if (m.ground[i] !== G_WATER) m.ground[i] = G_DIRT; }
    }
    if (L === 1) mouths.push({ x: px + DX[out] * 2 + 0.5, y: py + DY[out] * 2 + 0.5 });
    return true;
  };
  const axis = rng.int(0, 1);
  let top = 1;
  // Patamar de cima primeiro, para as rampas de baixo não saírem dentro dele.
  if (o.tier && NL > 2) {
    const r2 = r * 0.42;
    for (let y = Math.floor(cy - r2 - 1); y <= cy + r2 + 1; y++) for (let x = Math.floor(cx - r2 - 1); x <= cx + r2 + 1; x++) {
      if (!sh(x, y, r2) || !isTop(x, y, 1)) continue;
      put('cliff', x, y, 1, o.variant);
      m.floor[2][at(x, y)] = o.top;
    }
    if (ramp(2, 1 - axis) || ramp(2, 3 - axis) || ramp(2, axis) || ramp(2, axis + 2)) top = 2;
    // Patamar sem rampa possível: fica só a rocha, sem piso em cima.
    else for (const i of cells) m.floor[2][i] = VOID;
  }
  let ramps = 0;
  for (const d of [axis, axis + 2, 1 - axis, 3 - axis]) { if (ramps >= (r >= 8 ? 3 : 2)) break; if (ramp(1, d)) ramps++; }
  // O centro pode não servir (forma torta, vizinho no caminho): tenta a partir de outros pontos do topo.
  for (let q = 0; q < cells.length && ramps === 0; q += 3) for (let d = 0; d < 4 && ramps === 0; d++) if (ramp(1, d, cells[q] % S, (cells[q] / S) | 0)) ramps++;
  if (o.tunnel && r >= 7) {
    const t4 = 1 - axis;
    for (const sgn of [1, -1]) for (let k = 0; k < 40; k++) {
      let any = false;
      for (const w2 of [0, 1]) {
        const tx = ox + (t4 === 0 ? k * sgn : w2), ty = oy + (t4 === 1 ? k * sgn : w2);
        if (kindAt(tx, ty, 0) === 'cliff' && m.bld[at(tx, ty)] === B.id) { wipe(tx, ty, 0); any = true; }
      }
      if (!any && k > 2) {
        // Boca do túnel: limpa a chegada.
        for (const q of [0, 1, 2]) for (const w2 of [0, 1]) {
          const tx = ox + (t4 === 0 ? (k + q) * sgn : w2), ty = oy + (t4 === 1 ? (k + q) * sgn : w2);
          if (!ok(tx, ty) || m.bld[at(tx, ty)]) continue;
          wipe(tx, ty, 0); reserved[at(tx, ty)] = 1;
          if (m.ground[at(tx, ty)] !== G_WATER) m.ground[at(tx, ty)] = G_DIRT;
        }
        mouths.push({ x: ox + (t4 === 0 ? (k + 1) * sgn : 0) + 0.5, y: oy + (t4 === 1 ? (k + 1) * sgn : 0) + 0.5 });
        break;
      }
    }
    for (let dy = -2; dy <= 3; dy++) for (let dx = -2; dx <= 3; dx++) if (kindAt(ox + dx, oy + dy, 0) === 'cliff' && m.bld[at(ox + dx, oy + dy)] === B.id && !m.stairAt[0][at(ox + dx, oy + dy)]) wipe(ox + dx, oy + dy, 0);
    put('lantern', ox - 2, oy - 2, 0); put('lantern', ox + 3, oy + 3, 0);
    lootIn({ x0: ox - 2, y0: oy - 2, x1: ox + 3, y1: oy + 3 }, 0, 4, 3);
  }
  // Topo: pedras, moitas secas e um pinheiro ou outro.
  for (const i of cells) {
    const x = i % S, y = (i / S) | 0;
    for (let L = 1; L <= top; L++) {
      if (!free(x, y, L) || m.block[L][i] || keep.has(key(L, x, y)) || (L < NL - 1 && m.floor[L + 1][i] !== VOID)) continue;
      const q = rng.next();
      if (q < 0.03) put('rock', x, y, L, o.variant === C_BASALT ? 3 + rng.int(0, 2) : -1);
      else if (q < 0.045) put('bigrock', x, y, L, o.variant === C_BASALT ? 3 + rng.int(0, 2) : -1);
      else if (q < 0.1) put('bush', x, y, L, BUSH_DRY);
      else if (q < 0.115 && o.variant === C_ROCK) put('tree', x, y, L, TREE_PINE);
    }
  }
  return { B, top, mouths, ox, oy };
}

/** Plataforma de tábuas sobre estacas (nível 1). Embaixo continua o que havia: água, na maioria. */
export function deckAt(g: Gen, R: Rect, B: Building) {
  const { m, at, ok, put, claim } = g;
  each(R, (x, y, edge) => {
    if (!ok(x, y)) return;
    const i = at(x, y);
    m.floor[1][i] = G_PLANK; claim(B, x, y);
    if (edge && (x + y) % 4 === 0 && m.objAt[0][i] === -1) put('column', x, y, 0, W_WOOD);
  });
}
