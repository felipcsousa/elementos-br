import { FLOOR_H, MAP_SIZE, NL, STEP_UP } from './config';
import { DX, DY } from './nav';
import type { Rng } from './rng';
import type { ObjKind, Shrine, WorldObject } from './types';

/**
 * Chão. G_ROCK é pedra natural (chapada, cratera); G_PLANK é o tabuado de pontes, docas e palafitas;
 * G_WOOD e G_TATAMI são pisos de dentro de casa; G_COBBLE é o calçamento de pátio e praça.
 */
export const G_GRASS = 0, G_SAND = 1, G_WATER = 2, G_DIRT = 3, G_STONE = 4, G_BURNT = 5, G_ROCK = 6, G_PLANK = 7, G_WOOD = 8, G_TATAMI = 9, G_COBBLE = 10;
/** Num andar de cima: não há piso neste tile. */
export const VOID = 255;

/** Regiões do mapa: cada uma tem chão, vegetação, marco e som próprios. */
export const B_MEADOW = 0, B_FOREST = 1, B_GROVE = 2, B_HIGHLAND = 3, B_MARSH = 4, B_ASH = 5;
/** Região em que cada elemento está em casa. */
export const HOME_BIOME: Record<string, number> = { fire: 5, water: 4, earth: 3, air: 2 };
export const BIOME_NAME = ['Campina', 'Mata Fechada', 'Bosque das Cerejeiras', 'Planalto de Pedra', 'Alagado', 'Terra Queimada'];

/** Variantes de árvore e de arbusto (o renderer escolhe o modelo por elas). */
export const TREE_ROUND = 0, TREE_PINE = 1, TREE_CHERRY = 2, TREE_WARM = 3, TREE_BAMBOO = 4, TREE_DEAD = 5;
export const BUSH_WARM = 0, BUSH_COOL = 1, BUSH_FLOWER = 2, BUSH_REED = 3, BUSH_DRY = 4;
/** Material de parede (variante de 'wall', 'window' e 'parapet'). */
export const W_STONE = 0, W_PLASTER = 1, W_WOOD = 2, W_RED = 3, W_RUIN = 4, W_BRICK = 5, W_PAPER = 6;
/** Variante de maciço ('cliff'): rocha do planalto, basalto, muralha. */
export const C_ROCK = 0, C_BASALT = 1, C_RAMPART = 2;
/** Jeito do lance de escada: degraus de madeira, de pedra, ou rampa escavada na rocha. */
export const S_WOOD = 0, S_STONE = 1, S_RAMP = 2;
/** Forma e cor de telhado. */
export const R_HIP = 0, R_GABLE = 1, R_EAVE = 2, R_FLAT = 3;
export const RC_CLAY = 0, RC_SLATE = 1, RC_THATCH = 2, RC_SHINGLE = 3, RC_JADE = 4, RC_COAL = 5;

/** Altura de bloqueio de visão de cada objeto, a partir do piso em que está. */
export const OBJ_H: Record<ObjKind, number> = {
  tree: 3, bigrock: 2, rock: 1, bush: 1, shrine: 2, lantern: 1,
  wall: FLOOR_H, window: FLOOR_H, parapet: 0.6, column: FLOOR_H, cliff: FLOOR_H,
  crate: 1, barrel: 1, table: 0.6, shelf: 2, screen: 1.6, furnace: 2.2,
};
/** Janela: o vão fica entre estas alturas; abaixo e acima é parede. */
export const WIN_LO = 0.7, WIN_HI = 1.9;

export interface Point { x: number; y: number }
/** Ponto de item. `rich` = dentro de um marco ou num andar de cima: sai mais pergaminho. */
export interface LootPoint extends Point { z: number; rich?: boolean }
/** Marco com nome (templo, vila, palafitas...): aparece no HUD quando o jogador está perto. */
export interface Place { name: string; x: number; y: number; r: number }
/** Lance de escada: começa em (x, y) no nível `level` e sobe `len` tiles na direção `dir` até o nível de cima. */
export interface Stair { x: number; y: number; dir: number; len: number; level: number; look: number; bld: number }
/** Construção ou maciço. `group` junta as peças que abrem juntas quando o jogador entra. */
export interface Building { id: number; name: string; kind: 'house' | 'hall' | 'tower' | 'wall' | 'mesa' | 'stilt'; group: number; x0: number; y0: number; x1: number; y1: number }
/** Telhado: retângulo (com vão no meio quando é beiral) apoiado sobre o nível `level - 1`. */
export interface Roof { x0: number; y0: number; x1: number; y1: number; hx0: number; hy0: number; hx1: number; hy1: number; level: number; style: number; color: number; bld: number }

export class GameMap {
  readonly size = MAP_SIZE;
  /** Chão do térreo. */
  readonly ground: Uint8Array;
  /** Piso de cada nível. floor[0] é `ground`; nos de cima, VOID onde não há piso. */
  readonly floor: Uint8Array[] = [];
  /** Por nível: barra o passo. */
  readonly block: Uint8Array[] = [];
  /** Por nível: altura do que tapa a visão, a partir do piso do nível. */
  readonly objH: Float32Array[] = [];
  /** Por nível: altura dinâmica (muralhas, vapor, poeira). Recalculada a cada tick. */
  readonly dynH: Float32Array[] = [];
  readonly objAt: Int32Array[] = [];
  readonly bush: Uint8Array[] = [];
  /** Por nível: parede com janela (vê-se e atira-se pelo vão). */
  readonly win: Uint8Array[] = [];
  /** Por nível: lance de escada que começa aqui (índice em `stairs` + 1). */
  readonly stairAt: Uint16Array[] = [];
  /** Telhado: 0 = céu aberto; k = laje na altura k * FLOOR_H. */
  readonly roof: Uint8Array;
  /** Construção que ocupa o tile (id), em qualquer nível. */
  readonly bld: Uint16Array;
  /** Soleira: quem pisa aqui, de fora, enxerga dentro da construção. */
  readonly peek: Uint16Array;
  /** Região de cada tile (B_*). */
  readonly biome: Uint8Array;
  objects: WorldObject[] = [];
  shrines: Shrine[] = [];
  spawns: Point[] = [];
  loot: LootPoint[] = [];
  places: Place[] = [];
  stairs: Stair[] = [];
  buildings: Building[] = [];
  roofs: Roof[] = [];
  /** Tiles cujo chão mudou (ex.: grama queimada); o renderer consome. */
  dirtyTiles: number[] = [];

  constructor() {
    const n = this.size * this.size;
    this.ground = new Uint8Array(n);
    for (let L = 0; L < NL; L++) {
      this.floor.push(L === 0 ? this.ground : new Uint8Array(n).fill(VOID));
      this.block.push(new Uint8Array(n));
      this.objH.push(new Float32Array(n));
      this.dynH.push(new Float32Array(n));
      this.objAt.push(new Int32Array(n).fill(-1));
      this.bush.push(new Uint8Array(n));
      this.win.push(new Uint8Array(n));
      this.stairAt.push(new Uint16Array(n));
    }
    this.roof = new Uint8Array(n);
    this.bld = new Uint16Array(n);
    this.peek = new Uint16Array(n);
    this.biome = new Uint8Array(n);
  }

  biomeAt(x: number, y: number): number {
    const tx = Math.floor(x), ty = Math.floor(y);
    return this.inBounds(tx, ty) ? this.biome[ty * this.size + tx] : B_MEADOW;
  }
  /** Nome do lugar onde o ponto está: o marco, se estiver dentro de um, ou a região. */
  placeName(x: number, y: number): string {
    for (const p of this.places) if (Math.hypot(p.x - x, p.y - y) < p.r) return p.name;
    return BIOME_NAME[this.biomeAt(x, y)];
  }

  idx(tx: number, ty: number) { return ty * this.size + tx; }
  inBounds(tx: number, ty: number) { return tx >= 0 && ty >= 0 && tx < this.size && ty < this.size; }

  /** Nível em que está quem tem os pés na altura z (no alto da escada já conta o de cima). */
  levelOf(z: number): number {
    const L = Math.floor((z + STEP_UP) / FLOOR_H);
    return L < 0 ? 0 : L >= NL ? NL - 1 : L;
  }
  hasFloor(L: number, i: number): boolean { return L === 0 || this.floor[L][i] !== VOID; }
  /** Dá para ficar de pé neste tile deste nível. */
  stand(L: number, i: number): boolean { return (L === 0 || this.floor[L][i] !== VOID) && this.block[L][i] === 0; }
  /** Barra o corpo de quem está no nível L: objeto, ou o telhado vizinho que começa nessa altura. */
  solid(tx: number, ty: number, L: number): boolean {
    if (!this.inBounds(tx, ty)) return true;
    const i = ty * this.size + tx;
    return this.block[L][i] === 1 || (L > 0 && this.roof[i] === L);
  }
  /** Há laje ou telhado acima de quem está no nível L neste tile. */
  covered(tx: number, ty: number, L: number): boolean {
    if (!this.inBounds(tx, ty)) return false;
    const i = ty * this.size + tx;
    if (this.roof[i] > L) return true;
    for (let K = L + 1; K < NL; K++) if (this.floor[K][i] !== VOID) return true;
    return false;
  }

  /** Altura do degrau da escada no ponto (x, y). */
  stairZ(s: Stair, x: number, y: number): number {
    const tx = Math.floor(x), ty = Math.floor(y), dx = DX[s.dir], dy = DY[s.dir];
    const k = (tx - s.x) * dx + (ty - s.y) * dy;
    const f = dx > 0 ? x - tx : dx < 0 ? tx + 1 - x : dy > 0 ? y - ty : ty + 1 - y;
    return (s.level + (k + f) / s.len) * FLOOR_H;
  }
  /**
   * Altura do piso em (x, y) para quem está com os pés em z: o piso mais alto que se alcança com um degrau.
   * Devolve -1 quando não dá para pisar ali: degrau alto demais (lado da escada) ou telhado no caminho da queda.
   */
  surfaceZ(x: number, y: number, z: number): number {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (!this.inBounds(tx, ty)) return -1;
    const i = ty * this.size + tx;
    for (let L = this.levelOf(z); L >= 0; L--) {
      const s = this.stairAt[L][i];
      if (s) { const h = this.stairZ(this.stairs[s - 1], x, y); return h <= z + STEP_UP ? h : -1; }
      if (L === 0 || this.floor[L][i] !== VOID) return L * FLOOR_H;
      if (this.roof[i] === L) return -1;
    }
    return 0;
  }

  /** Nível do piso mais alto deste tile que não passa de `top` (0 = térreo). */
  floorLevel(i: number, top: number): number {
    let L = top;
    while (L > 0 && this.floor[L][i] === VOID) L--;
    return L;
  }
  /**
   * Altura do piso mais alto que fica na altura h ou abaixo dela; em escada, é o degrau daquele ponto.
   * É a pergunta de quem cai ou pousa (efeito, impacto de projétil): sempre há resposta. Para quem anda,
   * use `surfaceZ`, que também diz quando o passo é barrado.
   */
  floorZ(x: number, y: number, h: number): number {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (!this.inBounds(tx, ty)) return 0;
    const i = ty * this.size + tx;
    for (let K = Math.min(NL - 1, Math.floor((h + 0.3) / FLOOR_H)); K >= 0; K--) {
      const st = this.stairAt[K][i];
      if (st) { const hs = this.stairZ(this.stairs[st - 1], x, y); if (hs <= h + 0.3) return hs; }
      if (K > 0 && this.floor[K][i] !== VOID) return K * FLOOR_H;
    }
    return 0;
  }
  /** Lance de escada em que pisa quem tem os pés em (x, y, z), ou null. */
  stairUnder(x: number, y: number, z: number): Stair | null {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (!this.inBounds(tx, ty)) return null;
    // No lance, a altura vai do piso de baixo até logo abaixo do de cima: o nível de baixo é a parte inteira.
    const s = this.stairAt[Math.max(0, Math.min(NL - 1, Math.floor(z / FLOOR_H)))][ty * this.size + tx];
    return s ? this.stairs[s - 1] : null;
  }
  /** Há laje (piso de andar ou telhado) entre as alturas lo e hi neste tile? Vale para a visão e para o tiro. */
  slabBetween(i: number, lo: number, hi: number): boolean {
    for (let K = 1; K < NL; K++) { const s = K * FLOOR_H; if (lo < s && hi > s && this.floor[K][i] !== VOID) return true; }
    const r = this.roof[i];
    return r > 0 && lo < r * FLOOR_H && hi > r * FLOOR_H;
  }
  /** O objeto do nível L deste tile tapa a altura `rel` (medida do piso do nível)? Janela deixa passar pelo vão. */
  blocksAt(i: number, L: number, rel: number): boolean {
    return this.objH[L][i] > rel && !(this.win[L][i] === 1 && rel > WIN_LO && rel < WIN_HI);
  }

  /** Material do piso em que está quem tem os pés em z. */
  groundAt(x: number, y: number, z = 0): number {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (!this.inBounds(tx, ty)) return G_GRASS;
    const i = ty * this.size + tx;
    return this.floor[this.floorLevel(i, this.levelOf(z))][i];
  }
  bushAt(x: number, y: number, z = 0): boolean {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (!this.inBounds(tx, ty)) return false;
    return this.bush[this.levelOf(z)][ty * this.size + tx] === 1;
  }

  addObject(kind: ObjKind, tx: number, ty: number, rng: Rng, variant = -1, level = 0): WorldObject | null {
    if (!this.inBounds(tx, ty)) return null;
    const i = this.idx(tx, ty);
    if (this.objAt[level][i] !== -1) return null;
    const rv = rng.int(0, 2), rot = rng.range(0, Math.PI * 2);
    const o: WorldObject = { id: this.objects.length, kind, tx, ty, level, rot, variant: variant >= 0 ? variant : rv, alive: true };
    if (kind !== 'tree' && kind !== 'rock' && kind !== 'bigrock' && kind !== 'bush') o.rot = Math.floor(rot / (Math.PI / 2)) * (Math.PI / 2);
    this.objects.push(o);
    this.objAt[level][i] = o.id;
    this.objH[level][i] = OBJ_H[kind];
    this.block[level][i] = kind === 'bush' ? 0 : 1;
    this.bush[level][i] = kind === 'bush' ? 1 : 0;
    this.win[level][i] = kind === 'window' ? 1 : 0;
    return o;
  }

  /** Tira o que houver no tile (só durante a geração). */
  removeAt(tx: number, ty: number, level = 0) {
    if (!this.inBounds(tx, ty)) return;
    const i = this.idx(tx, ty), id = this.objAt[level][i];
    if (id < 0) return;
    this.objects[id].alive = false;
    this.objAt[level][i] = -1; this.objH[level][i] = 0; this.block[level][i] = 0; this.bush[level][i] = 0; this.win[level][i] = 0;
  }

  /** Destrói um objeto (arbusto queimado). */
  removeObject(id: number) {
    const o = this.objects[id];
    if (!o || !o.alive) return;
    this.removeAt(o.tx, o.ty, o.level);
    if (o.level === 0) this.setGround(o.tx, o.ty, G_BURNT);
  }

  setGround(tx: number, ty: number, g: number) {
    if (!this.inBounds(tx, ty)) return;
    const i = this.idx(tx, ty);
    if (this.ground[i] === g) return;
    if (g === G_BURNT && this.ground[i] !== G_GRASS && this.ground[i] !== G_DIRT) return;
    this.ground[i] = g;
    this.dirtyTiles.push(i);
  }

  isFreeLand(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return false;
    const i = this.idx(tx, ty);
    return this.block[0][i] === 0 && this.ground[i] !== G_WATER && this.objAt[0][i] === -1 && this.stairAt[0][i] === 0;
  }
}
