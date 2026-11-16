import type { GameMap } from './map';

/**
 * Linha de visão com altura: percorre as células entre os dois pontos (DDA) e compara a
 * altura de cada célula com a altura da reta de visada naquele trecho.
 * A célula de origem e a de destino não bloqueiam.
 */
export function sightClear(m: GameMap, x0: number, y0: number, h0: number, x1: number, y1: number, h1: number): boolean {
  let cx = Math.floor(x0), cy = Math.floor(y0);
  const ex = Math.floor(x1), ey = Math.floor(y1);
  if (cx === ex && cy === ey) return true;
  const dx = x1 - x0, dy = y1 - y0;
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tMaxX = dx > 0 ? (cx + 1 - x0) / dx : dx < 0 ? (x0 - cx) / -dx : Infinity;
  let tMaxY = dy > 0 ? (cy + 1 - y0) / dy : dy < 0 ? (y0 - cy) / -dy : Infinity;
  for (let guard = 0; guard < 256; guard++) {
    let tEnter: number;
    if (tMaxX < tMaxY) { tEnter = tMaxX; cx += stepX; tMaxX += tDeltaX; }
    else { tEnter = tMaxY; cy += stepY; tMaxY += tDeltaY; }
    if (tEnter >= 1) return true;
    if (cx === ex && cy === ey) return true;
    const tExit = Math.min(tMaxX, tMaxY, 1);
    const tm = (tEnter + tExit) * 0.5;
    const lineH = h0 + (h1 - h0) * tm;
    if (m.losH(cx, cy) > lineH) return false;
  }
  return true;
}

/**
 * Preenche `out` (size*size) com 1 nos tiles visíveis a partir do olho.
 * O alvo de cada tile é o topo do que existe nele (chão, arbusto, árvore...).
 */
export function computeVisibility(m: GameMap, ex: number, ey: number, eh: number, radius: number, out: Uint8Array) {
  out.fill(0);
  const S = m.size;
  const r2 = radius * radius;
  const x0 = Math.max(0, Math.floor(ex - radius)), x1 = Math.min(S - 1, Math.ceil(ex + radius));
  const y0 = Math.max(0, Math.floor(ey - radius)), y1 = Math.min(S - 1, Math.ceil(ey + radius));
  const etx = Math.floor(ex), ety = Math.floor(ey);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    const cx = tx + 0.5, cy = ty + 0.5;
    const ddx = cx - ex, ddy = cy - ey;
    if (ddx * ddx + ddy * ddy > r2) continue;
    if (Math.abs(tx - etx) <= 1 && Math.abs(ty - ety) <= 1) { out[ty * S + tx] = 1; continue; }
    const top = m.losH(tx, ty) + 0.05;
    if (sightClear(m, ex, ey, eh, cx, cy, top)) out[ty * S + tx] = 1;
  }
}
