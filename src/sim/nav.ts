import { NL } from './config';
import { VOID, type GameMap } from './map';

/**
 * Grafo de passagem do mapa com andares. Um nó é (nível, tile): `nível * size² + índice do tile`.
 * Tile de escada é nó do nível de baixo. As arestas seguem a física de `World.moveCircle`:
 * mesmo nível, escada pelo pé ou pelo topo, e queda de uma borda sem parapeito (só para baixo).
 * Serve ao gerador (o que é alcançável) e aos bots (caminho).
 */
export const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];

export function neighbors(m: GameMap, node: number, out: number[]): number {
  const S = m.size, N = S * S;
  const L = (node / N) | 0, i = node - L * N, x = i % S, y = (i / S) | 0;
  let n = 0;
  const st = m.stairAt[L][i];
  if (st) {
    const s = m.stairs[st - 1], k = (x - s.x) * DX[s.dir] + (y - s.y) * DY[s.dir];
    const ui = (y + DY[s.dir]) * S + x + DX[s.dir], bi = (y - DY[s.dir]) * S + x - DX[s.dir];
    if (k < s.len - 1) out[n++] = L * N + ui; else if (L + 1 < NL && m.stand(L + 1, ui)) out[n++] = (L + 1) * N + ui;
    if (k > 0 || m.stand(L, bi)) out[n++] = L * N + bi;
    // De lado só se sai (um pulo para o piso de baixo); entrar pelo meio da escada é degrau alto demais.
    for (const d of [(s.dir + 1) & 3, (s.dir + 3) & 3]) {
      const j = (y + DY[d]) * S + x + DX[d];
      // No alto do lance, se o vizinho tem piso no andar de cima a física sobe para ele em vez de descer.
      if (m.stand(L, j) && !m.stairAt[L][j] && !(k === s.len - 1 && L + 1 < NL && m.floor[L + 1][j] !== VOID)) out[n++] = L * N + j;
    }
    return n;
  }
  for (let d = 0; d < 4; d++) {
    const nx = x + DX[d], ny = y + DY[d];
    if (!m.inBounds(nx, ny)) continue;
    const j = ny * S + nx;
    const sj = m.stairAt[L][j];
    if (sj) { const s = m.stairs[sj - 1]; if (s.dir === d && s.x === nx && s.y === ny) out[n++] = L * N + j; continue; }
    if (L > 0) {
      const sd = m.stairAt[L - 1][j];
      if (sd) {
        const s = m.stairs[sd - 1];
        // Topo de uma escada que sobe até aqui: desce por ela quem vem da saída.
        if (s.x + DX[s.dir] * (s.len - 1) === nx && s.y + DY[s.dir] * (s.len - 1) === ny && s.dir === ((d + 2) & 3)) out[n++] = (L - 1) * N + j;
        continue;
      }
    }
    if (m.stand(L, j)) { out[n++] = L * N + j; continue; }
    if (L === 0 || m.floor[L][j] !== VOID || m.block[L][j]) continue;
    // Queda: até o primeiro piso de baixo, se não houver telhado no caminho nem nada em cima do pouso.
    for (let K = L; K > 0; K--) {
      if (m.roof[j] === K) break;
      if (m.stairAt[K - 1][j]) break;
      if (K - 1 === 0 || m.floor[K - 1][j] !== VOID) { if (!m.block[K - 1][j]) out[n++] = (K - 1) * N + j; break; }
    }
  }
  return n;
}

let mark = new Uint32Array(0), stamp = 0;
const nb: number[] = [];

/** Marca tudo o que se alcança a pé a partir de `start`. Devolve o teste; vale até a próxima chamada. */
export function flood(m: GameMap, start: number, box?: { x0: number; y0: number; x1: number; y1: number }): (node: number) => boolean {
  const S = m.size, N = S * S;
  if (mark.length !== N * NL) mark = new Uint32Array(N * NL);
  const id = ++stamp;
  const queue = [start];
  mark[start] = id;
  for (let h = 0; h < queue.length; h++) {
    const c = neighbors(m, queue[h], nb);
    for (let k = 0; k < c; k++) {
      const v = nb[k];
      if (mark[v] === id) continue;
      if (box) { const i = v % N, x = i % S, y = (i / S) | 0; if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) continue; }
      mark[v] = id; queue.push(v);
    }
  }
  return (node) => mark[node] === id;
}

/** Nó em que está quem tem os pés em (x, y, z). -1 fora do mapa. */
export function nodeAt(m: GameMap, x: number, y: number, z: number): number {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (!m.inBounds(tx, ty)) return -1;
  const i = ty * m.size + tx, N = m.size * m.size;
  for (let L = m.levelOf(z); L > 0; L--) if (m.stairAt[L][i] || m.floor[L][i] !== VOID) return L * N + i;
  return i;
}

/** Ponto de um caminho: centro do tile, nível e se é degrau de escada. */
export interface Waypoint { x: number; y: number; level: number; stair: boolean }

export function waypoint(m: GameMap, node: number): Waypoint {
  const N = m.size * m.size, i = node % N, level = (node / N) | 0;
  return { x: (i % m.size) + 0.5, y: ((i / m.size) | 0) + 0.5, level, stair: m.stairAt[level][i] !== 0 };
}

/** Caminho a pé de um nó a outro (sem o de partida). null se o destino não é pisável ou não há caminho. */
export function route(m: GameMap, start: number, goal: number): Waypoint[] | null {
  const N = m.size * m.size;
  if (goal < 0 || !m.stand((goal / N) | 0, goal % N)) return null;
  const path = findPath(m, start, goal);
  return path && path.map((v) => waypoint(m, v));
}

// ---------------- A* ----------------
let gCost = new Float32Array(0), from = new Int32Array(0), seenAt = new Uint32Array(0), run = 0;
const heap: number[] = [], heapF: number[] = [];
function push(node: number, f: number) {
  let i = heap.length;
  heap.push(node); heapF.push(f);
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heapF[p] <= f) break;
    heap[i] = heap[p]; heapF[i] = heapF[p]; i = p;
  }
  heap[i] = node; heapF[i] = f;
}
function pop(): number {
  const top = heap[0], last = heap.pop()!, lf = heapF.pop()!;
  const n = heap.length;
  if (n > 0) {
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= n) break;
      if (c + 1 < n && heapF[c + 1] < heapF[c]) c++;
      if (heapF[c] >= lf) break;
      heap[i] = heap[c]; heapF[i] = heapF[c]; i = c;
    }
    heap[i] = last; heapF[i] = lf;
  }
  return top;
}

/**
 * Caminho mais curto entre dois nós, como lista de nós (sem o de partida). Vazio se já está lá; null se não
 * achou dentro do limite de expansão. Trocar de andar custa um pouco mais, para não subir à toa.
 */
export function findPath(m: GameMap, start: number, goal: number, limit = 6000): number[] | null {
  if (start < 0 || goal < 0) return null;
  if (start === goal) return [];
  const S = m.size, N = S * S;
  if (gCost.length !== N * NL) { gCost = new Float32Array(N * NL); from = new Int32Array(N * NL); seenAt = new Uint32Array(N * NL); }
  const id = ++run;
  const gi = goal % N, gx = gi % S, gy = (gi / S) | 0, gl = (goal / N) | 0;
  const hOf = (v: number) => { const i = v % N; return Math.abs((i % S) - gx) + Math.abs(((i / S) | 0) - gy) + Math.abs(((v / N) | 0) - gl) * 1.5; };
  heap.length = 0; heapF.length = 0;
  gCost[start] = 0; seenAt[start] = id; from[start] = -1;
  push(start, hOf(start));
  for (let exp = 0; heap.length && exp < limit; exp++) {
    const fu = heapF[0], u = pop();
    if (fu > gCost[u] + hOf(u) + 1e-6) { exp--; continue; } // entrada antiga: o nó já foi alcançado por caminho melhor
    if (u === goal) {
      const path: number[] = [];
      for (let v = u; v !== start; v = from[v]) path.push(v);
      return path.reverse();
    }
    const c = neighbors(m, u, nb), gu = gCost[u];
    for (let k = 0; k < c; k++) {
      const v = nb[k];
      const g = gu + (((v / N) | 0) === ((u / N) | 0) ? 1 : 1.6);
      if (seenAt[v] === id && gCost[v] <= g) continue;
      seenAt[v] = id; gCost[v] = g; from[v] = u;
      push(v, g + hOf(v));
    }
  }
  return null;
}
