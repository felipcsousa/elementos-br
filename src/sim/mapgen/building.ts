import {
  G_DIRT, G_GRASS, G_SAND, G_STONE, G_WATER, R_EAVE, S_STONE, S_WOOD, VOID, W_BRICK, W_RUIN, W_STONE, type Building, type Point,
} from '../map';
import { DX, DY, flood } from '../nav';
import type { ObjKind } from '../types';
import { each, inR, shrink, sideLen, sideTile, type Gen, type Rect } from './gen';

/** Opções de uma construção gerada. Lados: 0 leste, 1 sul, 2 oeste, 3 norte. */
export interface BOpt {
  floors: number;
  /** Nível do primeiro piso (1 = sobre palafitas). */
  base?: number;
  mat: number; imat?: number;
  /** Piso de cada andar. */
  fl: number[];
  /** Quanto cada andar encolhe em relação ao de baixo. Com `eave`, a sobra vira beiral; sem, terraço. */
  inset?: number; eave?: boolean;
  roof: number; rc: number;
  /** Tamanho mínimo de cômodo (0 = salão único). */
  rooms?: number;
  /** Térreo sem divisórias, mesmo com `rooms`. */
  hall?: boolean;
  /** Vão central nos andares de cima (galeria em volta, com parapeito). */
  atrium?: boolean;
  /** Último andar aberto, com parapeito em vez de parede. */
  deck?: boolean;
  doors: number[]; dw?: number;
  /** Portas no meio exato de cada lado. */
  cd?: boolean;
  /** Chance de cada trecho de parede ter caído; também abre buracos no piso de cima. */
  ruin?: number;
  openTop?: boolean;
  /** Sem janelas. */
  blind?: boolean;
  loot?: number; furn?: number; stuff?: ObjKind[];
  /** Santuário no meio deste andar (0 = térreo). */
  shrine?: number;
  name?: string; kind?: Building['kind']; group?: number;
}

/** Um andar da construção: índice, nível no mapa, retângulo com as paredes, interior, e se é mirante aberto. */
interface Storey { f: number; L: number; R: Rect; I: Rect; deck: boolean }
/** Vão de porta num lado: posição ao longo dele e largura. `at` negativo = lado sem porta. */
interface Door { at: number; width: number }
const NO_DOOR: Door = { at: -9, width: 0 };
const FURNITURE_MID: ObjKind[] = ['table', 'screen', 'crate'];
const isStructure = (kind: string) => kind === 'wall' || kind === 'window' || kind === 'parapet' || kind === 'column';

/**
 * Construção de um ou mais andares: paredes com portas e janelas, cômodos, escadas entre os andares,
 * terraço ou beiral quando o andar de cima é menor, mobília, itens e telhado.
 * Devolve a construção, o ponto em frente à porta principal e o vão central, se houver.
 *
 * As fases rodam em ordem fixa (ver o fim da função): cada uma sorteia e põe objetos, e a ordem dos sorteios
 * decide o mapa de cada semente.
 */
export function building(g: Gen, x0: number, y0: number, w: number, h: number, o: BOpt) {
  const { m, rng, nPatch, S, N, reserved, at, key, put, wipe, kindAt, free, newB, claim, addStair, placeShrine, lootIn } = g;
  const base = o.base ?? 0, inset = o.inset ?? 0, ruin = o.ruin ?? 0;
  const B = newB(o.name ?? '', o.kind ?? 'house', o.group);
  const storeys: Storey[] = [];
  for (let f = 0; f < o.floors; f++) {
    const R = { x0: x0 + f * inset, y0: y0 + f * inset, x1: x0 + w - 1 - f * inset, y1: y0 + h - 1 - f * inset };
    storeys.push({ f, L: base + f, R, I: shrink(R, 1), deck: !!o.deck && f === o.floors - 1 && f > 0 });
  }
  /** Tiles que ficam livres (escada e patamares), vãos de porta, e o tile logo para dentro de cada porta. */
  const core = new Set<number>(), gaps = new Set<number>(), doorIn = new Set<number>();
  /** Porta de cada lado de cada andar. */
  const doors: Door[][] = [];
  let hub: Point = { x: x0 + w / 2, y: y0 + h + 1.5 }, hubNode = -1;
  let atr: Rect | null = null;
  /** O que se alcança a pé a partir da porta, depois do conserto. */
  let seen: (node: number) => boolean = () => true;

  /** Terreno: reserva a pegada com uma folga e tira água e objetos de baixo. */
  const prepare = () => each({ x0: x0 - 1, y0: y0 - 1, x1: x0 + w, y1: y0 + h }, (x, y) => {
    if (!m.inBounds(x, y)) return;
    const i = at(x, y);
    reserved[i] = 1;
    if (base === 0) { wipe(x, y, 0); if (m.ground[i] === G_WATER) m.ground[i] = G_GRASS; }
  });

  /** Pisos de cada andar; onde o de cima é menor, a sobra vira terraço com parapeito ou beiral. Por fim, o telhado. */
  const layFloors = () => {
    for (const { f, L, R } of storeys) {
      each(R, (x, y, edge) => {
        claim(B, x, y);
        const hole = ruin > 0 && f > 0 && !edge && nPatch(x * 0.37 + 5, y * 0.37 + B.id) < ruin * 1.5;
        if (L === 0) m.ground[at(x, y)] = o.fl[f]; else if (!hole) m.floor[L][at(x, y)] = o.fl[f];
      });
      if (f === 0 || inset === 0) continue;
      const P = storeys[f - 1].R, mx = (P.x0 + P.x1) >> 1, my = (P.y0 + P.y1) >> 1;
      each(P, (x, y, edge) => {
        if (inR(R, x, y)) return;
        const i = at(x, y);
        if (o.eave) { m.roof[i] = L; return; }
        m.floor[L][i] = G_STONE;
        // Parapeito na borda, com um vão no meio de cada lado para pular.
        if (edge && !((x === mx && (y === P.y0 || y === P.y1)) || (y === my && (x === P.x0 || x === P.x1)))) put('parapet', x, y, L, o.mat);
      });
      if (o.eave) m.roofs.push({ x0: P.x0, y0: P.y0, x1: P.x1, y1: P.y1, hx0: R.x0, hy0: R.y0, hx1: R.x1, hy1: R.y1, level: L, style: R_EAVE, color: o.rc, bld: B.id });
    }
    if (o.openTop || o.deck) return;
    const top = base + o.floors, RT = storeys[o.floors - 1].R;
    each(RT, (x, y) => { m.roof[at(x, y)] = top; });
    m.roofs.push({ ...RT, hx0: 0, hy0: 0, hx1: -1, hy1: -1, level: top, style: o.roof, color: o.rc, bld: B.id });
  };

  /** Sorteia a posição das portas antes das escadas, para nenhuma escada nascer na frente de uma. */
  const planDoors = () => {
    for (const { f, L, R, deck } of storeys) {
      const sides = f === 0 || (inset >= 2 && !o.eave) ? o.doors : [];
      doors.push([NO_DOOR, NO_DOOR, NO_DOOR, NO_DOOR]);
      for (let s = 0; s < 4; s++) {
        const len = sideLen(R, s), width = f === 0 ? Math.min(o.dw ?? 1, len - 4) : 1;
        if (deck || !sides.includes(s) || width <= 0 || len < width + 4) continue;
        const j = o.cd ? 0 : Math.max(0, ((len - width) >> 1) - 2);
        const d0 = ((len - width) >> 1) + rng.int(-j, j);
        doors[f][s] = { at: d0, width };
        for (let t = d0; t < d0 + width; t++) { const [x, y] = sideTile(R, s, t); doorIn.add(key(L, x - DX[s], y - DY[s])); }
      }
    }
  };

  /** Escadas: encostadas numa parede do andar de cima, trocando de parede a cada andar e longe das portas. */
  const placeStairs = () => {
    const c0 = rng.int(0, 3);
    let prevWall = -1;
    /** Onde se chega neste andar: a saída da escada de baixo, ou a porta, no térreo. */
    let arrive: [number, number] | null = null;
    for (const k of doorIn) if (((k / N) | 0) === base) { arrive = [(k % N) % S, ((k % N) / S) | 0]; break; }
    /** Dá para andar, pelo piso do andar L, de `from` até `to` sem pisar nos tiles de `run`? */
    const walk = (L: number, I: Rect, from: [number, number], to: [number, number], run: Set<number>) => {
      const q = [from], visited = new Set<number>([at(from[0], from[1])]);
      for (let k = 0; k < q.length; k++) {
        const [x, y] = q[k];
        if (x === to[0] && y === to[1]) return true;
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d], ny = y + DY[d], i = at(nx, ny);
          if (!inR(I, nx, ny) || visited.has(i) || run.has(i) || !m.hasFloor(L, i) || m.stairAt[L][i] || m.objAt[L][i] !== -1) continue;
          visited.add(i); q.push([nx, ny]);
        }
      }
      return false;
    };
    const wallOf = (hz: boolean, c: number) => (hz ? 0 : 2) + (c >= 2 ? 1 : 0);
    for (let f = 0; f + 1 < o.floors; f++) {
      const L = base + f, I = storeys[f + 1].I;
      const iw = I.x1 - I.x0 + 1, ih = I.y1 - I.y0 + 1;
      // Oito jeitos de encostar o lance: ao longo do lado comprido primeiro, e nunca na mesma parede do andar de baixo.
      const cands: [boolean, number][] = [];
      for (const hz of iw >= ih ? [true, false] : [false, true]) for (let q = 0; q < 4; q++) cands.push([hz, (c0 + q) % 4]);
      cands.sort((a, b) => Number(wallOf(a[0], a[1]) === prevWall) - Number(wallOf(b[0], b[1]) === prevWall));
      for (const [hz, c] of cands) {
        const len = Math.min(3, (hz ? iw : ih) - 2);
        if (len < 1) continue;
        const far = c >= 2, rev = c % 2 === 1;
        const dir = hz ? (rev ? 2 : 0) : (rev ? 3 : 1);
        const ax = hz ? (rev ? I.x1 : I.x0) : (far ? I.x1 : I.x0), ay = hz ? (far ? I.y1 : I.y0) : (rev ? I.y1 : I.y0);
        /** Tile k do lance: 0 é o pé (onde se chega), 1 a len são os degraus, len + 1 é a saída no andar de cima. */
        const tile = (k: number): [number, number] => [ax + DX[dir] * k, ay + DY[dir] * k];
        let fits = true;
        for (let k = 0; k <= len && fits; k++) {
          const [x, y] = tile(k), i = at(x, y);
          fits = m.hasFloor(L, i) && !m.stairAt[L][i] && m.objAt[L][i] === -1 && !(k > 0 && doorIn.has(key(L, x, y)));
        }
        const [ex, ey] = tile(len + 1);
        if (!fits || doorIn.has(key(L + 1, ex, ey))) continue;
        const run = new Set<number>();
        for (let k = 1; k <= len; k++) run.add(at(...tile(k)));
        if (arrive && (run.has(at(arrive[0], arrive[1])) || !walk(L, storeys[f].I, arrive, [ax, ay], run))) continue;
        arrive = [ex, ey];
        core.add(key(L, ax, ay));
        for (let k = 1; k <= len; k++) { core.add(key(L, ...tile(k))); core.add(key(L + 1, ...tile(k))); }
        core.add(key(L + 1, ex, ey));
        if (inR(I, ...tile(len + 2))) core.add(key(L + 1, ...tile(len + 2)));
        // O piso de cima precisa existir na saída (ruína pode ter aberto um buraco ali).
        m.floor[L + 1][at(ex, ey)] = o.fl[f + 1];
        addStair(...tile(1), dir, len, L, o.mat === W_STONE || o.mat === W_RUIN || o.mat === W_BRICK ? S_STONE : S_WOOD, B);
        prevWall = wallOf(hz, c);
        break;
      }
    }
  };

  /** Vão central nos andares de cima, com galeria e parapeito em volta, e colunas embaixo. */
  const carveAtrium = () => {
    if (!o.atrium) return;
    for (const { f, L, I } of storeys) {
      if (f === 0) continue;
      const gallery = Math.min(I.x1 - I.x0, I.y1 - I.y0) >= 10 ? 3 : 2;
      const Hl = shrink(I, gallery), Pr = shrink(I, gallery - 1);
      if (Hl.x1 - Hl.x0 < 1 || Hl.y1 - Hl.y0 < 1) continue;
      each(Hl, (x, y) => { m.floor[L][at(x, y)] = VOID; });
      const mx = (Pr.x0 + Pr.x1) >> 1;
      each(Pr, (x, y, edge) => { if (edge && x !== mx && !core.has(key(L, x, y)) && !m.stairAt[L - 1][at(x, y)]) put('parapet', x, y, L, o.mat); });
      if (f !== 1) continue;
      atr = Hl;
      for (const [cx, cy] of [[Pr.x0, Pr.y0], [Pr.x1, Pr.y0], [Pr.x0, Pr.y1], [Pr.x1, Pr.y1]]) if (!core.has(key(base, cx, cy)) && !m.stairAt[base][at(cx, cy)]) put('column', cx, cy, base, o.mat);
    }
  };

  /** Santuário no meio do andar pedido; sem piso no meio (vão, escada), no tile de piso mais perto. */
  const shrineIn = ({ L, I }: Storey) => {
    let sx = (I.x0 + I.x1) >> 1, sy = (I.y0 + I.y1) >> 1;
    const occupied = (x: number, y: number) => !free(x, y, L) || core.has(key(L, x, y));
    for (let r = 0; r < 4 && occupied(sx, sy); r++) each(shrink({ x0: sx, y0: sy, x1: sx, y1: sy }, -1 - r), (x, y) => { if (inR(I, x, y) && !occupied(x, y) && occupied(sx, sy)) { sx = x; sy = y; } });
    placeShrine(sx, sy, L);
  };

  /** Paredes de fora: vão nas portas (com soleira no térreo), janela a cada três tiles, parapeito no mirante. */
  const raiseWalls = () => {
    for (const { f, L, R, deck } of storeys) for (let s = 0; s < 4; s++) {
      const len = sideLen(R, s), door = doors[f][s];
      for (let t = 0; t < len; t++) {
        const [x, y] = sideTile(R, s, t);
        if (t >= door.at && t < door.at + door.width) {
          gaps.add(key(L, x, y)); wipe(x, y, L);
          if (f > 0) { wipe(x + DX[s], y + DY[s], L); continue; }
          for (let k = 1; k <= 2; k++) {
            const px = x + DX[s] * k, py = y + DY[s] * k;
            if (!m.inBounds(px, py)) break;
            const pi = at(px, py);
            m.peek[pi] = B.id; reserved[pi] = 1; wipe(px, py, base);
            if (base === 0 && (m.ground[pi] === G_GRASS || m.ground[pi] === G_WATER || m.ground[pi] === G_SAND)) m.ground[pi] = G_DIRT;
          }
          if (hubNode < 0) { hub = { x: x + DX[s] * 2 + 0.5, y: y + DY[s] * 2 + 0.5 }; hubNode = key(base, x + DX[s], y + DY[s]); }
          continue;
        }
        const corner = t === 0 || t === len - 1;
        if (deck) { if (corner || t !== len >> 1) put('parapet', x, y, L, o.mat); continue; }
        if (!corner && ruin && rng.chance(ruin)) continue;
        const nearDoor = t >= door.at - 1 && t <= door.at + door.width;
        put(!corner && !nearDoor && !o.blind && t % 3 === 1 ? 'window' : 'wall', x, y, L, o.mat);
      }
    }
  };

  /** Cômodos: divide o interior ao meio, repetidamente, deixando uma porta em cada divisória. */
  const splitRooms = () => {
    const mn = o.rooms ?? 0, imat = o.imat ?? o.mat;
    if (!mn) return;
    const wallAt = (L: number, x: number, y: number) => {
      const i = at(x, y);
      if (core.has(key(L, x, y)) || doorIn.has(key(L, x, y)) || !m.hasFloor(L, i) || m.stairAt[L][i] || (L > 0 && m.stairAt[L - 1][i])) return;
      put('wall', x, y, L, imat);
    };
    const partition = (L: number, a: Rect, depth: number) => {
      const W = a.x1 - a.x0 + 1, Hh = a.y1 - a.y0 + 1;
      const cv = W >= 2 * mn + 1, ch = Hh >= 2 * mn + 1;
      if ((!cv && !ch) || (depth >= 1 && W * Hh < mn * mn * 3 && rng.chance(0.4))) return;
      const vert = cv && (!ch || rng.chance(W > Hh ? 0.8 : 0.2));
      if (vert) {
        const sx = rng.int(a.x0 + mn, a.x1 - mn), gw = Hh >= 6 ? 2 : 1, gap = rng.int(a.y0, a.y1 - gw + 1);
        for (let y = a.y0; y <= a.y1; y++) { if (y >= gap && y < gap + gw) gaps.add(key(L, sx, y)); else wallAt(L, sx, y); }
        partition(L, { ...a, x1: sx - 1 }, depth + 1); partition(L, { ...a, x0: sx + 1 }, depth + 1);
      } else {
        const sy = rng.int(a.y0 + mn, a.y1 - mn), gw = W >= 6 ? 2 : 1, gap = rng.int(a.x0, a.x1 - gw + 1);
        for (let x = a.x0; x <= a.x1; x++) { if (x >= gap && x < gap + gw) gaps.add(key(L, x, sy)); else wallAt(L, x, sy); }
        partition(L, { ...a, y1: sy - 1 }, depth + 1); partition(L, { ...a, y0: sy + 1 }, depth + 1);
      }
    };
    // Ficam sem divisória: a galeria em volta do vão, o térreo de um salão e o mirante.
    for (const { f, L, I, deck } of storeys) if (!(o.atrium && f >= 1) && !(o.hall && f === 0) && !deck) partition(L, I, 0);
  };

  /** Mobília: caixotes e estantes junto às paredes, mesas e biombos no meio. Nunca na frente de porta ou escada. */
  const furnish = () => {
    const chance = o.furn ?? 0.1, stuff = o.stuff ?? ['crate', 'barrel', 'shelf', 'crate'];
    for (const { L, I, deck } of storeys) {
      if (deck) continue;
      each(I, (x, y) => {
        if (core.has(key(L, x, y)) || !free(x, y, L)) return;
        let walls = 0;
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d], ny = y + DY[d], k = kindAt(nx, ny, L);
          if (gaps.has(key(L, nx, ny)) || core.has(key(L, nx, ny))) return;
          if (k === 'wall' || k === 'window') walls++;
        }
        if (walls >= 1 ? rng.chance(chance) : rng.chance(chance * 0.3)) put(walls >= 1 ? rng.pick(stuff) : rng.pick(FURNITURE_MID), x, y, L);
      });
    }
  };

  /**
   * Conserto: todo tile de piso tem de ser alcançável a partir da porta. Tira o móvel do caminho ou, sem móvel,
   * abre a divisória; o que continuar ilhado (piso de ruína solto) deixa de ser piso.
   */
  const repair = () => {
    const box = { x0: x0 - 3, y0: y0 - 3, x1: x0 + w + 2, y1: y0 + h + 2 };
    /** Abre um bloqueio entre um tile ilhado e um já alcançado. Devolve se havia tile ilhado e se abriu algo. */
    const open = (): { pending: boolean; fixed: boolean } => {
      let pending = false;
      for (const { L, R, I } of storeys) for (let y = R.y0; y <= R.y1; y++) for (let x = R.x0; x <= R.x1; x++) {
        const i = at(x, y);
        if (seen(L * N + i) || !m.stand(L, i) || (L > 0 && m.stairAt[L - 1][i]) || gaps.has(key(L, x, y))) continue;
        pending = true;
        for (const soft of [true, false]) for (let d = 0; d < 4; d++) {
          const bx = x + DX[d], by = y + DY[d];
          if (!inR(I, bx, by) || !m.block[L][at(bx, by)]) continue;
          const kd = kindAt(bx, by, L);
          if (kd === 'shrine' || soft === isStructure(kd)) continue;
          for (let e = 0; e < 4; e++) {
            const cx = bx + DX[e], cy = by + DY[e];
            if (inR(R, cx, cy) && seen(L * N + at(cx, cy))) { wipe(bx, by, L); return { pending, fixed: true }; }
          }
        }
      }
      return { pending, fixed: false };
    };
    for (let pass = 0; pass < 80 && hubNode >= 0; pass++) {
      seen = flood(m, hubNode, box);
      const { pending, fixed } = open();
      if (!pending) return;
      if (fixed) continue;
      for (const { f, L, R } of storeys) if (f > 0) each(R, (x, y) => { const i = at(x, y); if (!seen(L * N + i) && m.stand(L, i) && !m.stairAt[L - 1][i]) m.floor[L][i] = VOID; });
      return;
    }
  };

  /** Itens: os melhores ficam nos andares de cima. */
  const stock = () => {
    for (let k = 0; k < (o.loot ?? 0); k++) {
      const { f, L, I } = storeys[o.floors - 1 - (k % o.floors)];
      lootIn(I, L, 1, f > 0 || k === 0 ? 1 : 0, seen);
    }
  };

  prepare();
  layFloors();
  planDoors();
  placeStairs();
  carveAtrium();
  if (o.shrine !== undefined) shrineIn(storeys[o.shrine]);
  raiseWalls();
  splitRooms();
  furnish();
  repair();
  stock();
  return { B, hub, atr: atr as Rect | null };
}
