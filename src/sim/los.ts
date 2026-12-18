import { FLOOR_H, NL } from './config';
import type { GameMap } from './map';

/**
 * Linha de visão em três dimensões: percorre as células entre os dois pontos (DDA) e compara, em cada uma,
 * a altura da reta de visada com o que há ali. Alturas absolutas (0 = térreo, FLOOR_H = 1º andar).
 * Tapam a visão: objetos do nível em que a reta passa (parede, árvore, vapor) e lajes (piso de andar, telhado)
 * que a reta atravessa. A célula de origem e a de destino só tapam pelas lajes: não se vê através do piso.
 */
export function sightClear(m: GameMap, x0: number, y0: number, h0: number, x1: number, y1: number, h1: number): boolean {
  let cx = Math.floor(x0), cy = Math.floor(y0);
  const ex = Math.floor(x1), ey = Math.floor(y1);
  const S = m.size;
  // No mesmo andar a reta não cruza laje nenhuma.
  const flat = Math.floor(h0 / FLOOR_H) === Math.floor(h1 / FLOOR_H);
  if (cx === ex && cy === ey) return flat || !m.inBounds(cx, cy) || !m.slabBetween(cy * S + cx, Math.min(h0, h1), Math.max(h0, h1));
  const dx = x1 - x0, dy = y1 - y0;
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tMaxX = dx > 0 ? (cx + 1 - x0) / dx : dx < 0 ? (x0 - cx) / -dx : Infinity;
  let tMaxY = dy > 0 ? (cy + 1 - y0) / dy : dy < 0 ? (y0 - cy) / -dy : Infinity;
  let tIn = 0;
  for (let guard = 0; guard < 256; guard++) {
    const tOut = Math.min(tMaxX, tMaxY, 1);
    const first = guard === 0, last = cx === ex && cy === ey;
    if (!m.inBounds(cx, cy)) return false;
    const i = cy * S + cx;
    const hA = h0 + (h1 - h0) * tIn, hB = h0 + (h1 - h0) * tOut;
    if (!flat && m.slabBetween(i, Math.min(hA, hB), Math.max(hA, hB))) return false;
    if (!first && !last) {
      const lineH = (hA + hB) * 0.5;
      let K = Math.floor(lineH / FLOOR_H);
      if (K < 0) K = 0; else if (K >= NL) K = NL - 1;
      const rel = lineH - K * FLOOR_H;
      if (m.dynH[K][i] > rel || m.blocksAt(i, K, rel)) return false;
    }
    if (last || tOut >= 1) return true;
    if (tMaxX < tMaxY) { cx += stepX; tMaxX += tDeltaX; } else { cy += stepY; tMaxY += tDeltaY; }
    tIn = tOut;
  }
  return true;
}

/**
 * Preenche `out` (size*size) com 1 nos tiles visíveis a partir do olho. `ez` é a altura dos pés de quem olha:
 * o alvo de cada tile é o topo do que existe no piso mais alto que não passa do nível dele.
 */
export function computeVisibility(m: GameMap, ex: number, ey: number, eh: number, radius: number, out: Uint8Array, ez = 0) {
  out.fill(0);
  const S = m.size;
  const r2 = radius * radius;
  const x0 = Math.max(0, Math.floor(ex - radius)), x1 = Math.min(S - 1, Math.ceil(ex + radius));
  const y0 = Math.max(0, Math.floor(ey - radius)), y1 = Math.min(S - 1, Math.ceil(ey + radius));
  const etx = Math.floor(ex), ety = Math.floor(ey), top = m.levelOf(ez);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    const cx = tx + 0.5, cy = ty + 0.5;
    const ddx = cx - ex, ddy = cy - ey;
    if (ddx * ddx + ddy * ddy > r2) continue;
    const i = ty * S + tx;
    if (Math.abs(tx - etx) <= 1 && Math.abs(ty - ety) <= 1) { out[i] = 1; continue; }
    const K = m.floorLevel(i, top);
    // O topo de parede fica logo abaixo da laje de cima, senão a própria laje esconderia a parede.
    const h = K * FLOOR_H + Math.min(FLOOR_H - 0.15, Math.max(m.objH[K][i], m.dynH[K][i]) + 0.05);
    if (sightClear(m, ex, ey, eh, cx, cy, h)) out[i] = 1;
  }
}
