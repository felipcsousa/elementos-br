export type Element = 'fire' | 'water' | 'earth' | 'air';
export const ELEMENTS: Element[] = ['fire', 'water', 'earth', 'air'];

export interface PlayerInput {
  /** Direção de movimento em coordenadas do mundo (já convertida pela câmera). */
  moveX: number; moveY: number;
  /** Ponto mirado em coordenadas do mundo. */
  aimX: number; aimY: number;
  basic: boolean; tech: boolean; dash: boolean; ult: boolean;
  /** -1 = nada; 0..2 = seleciona técnica diretamente. */
  selectTech: number;
  /** 0, +1 ou -1 (borda). */
  cycleTech: number;
  swapElement: boolean;
  interact: boolean;
}

export function emptyInput(): PlayerInput {
  return { moveX: 0, moveY: 0, aimX: 0, aimY: 0, basic: false, tech: false, dash: false, ult: false, selectTech: -1, cycleTech: 0, swapElement: false, interact: false };
}

export interface Player {
  id: number; name: string; isBot: boolean; alive: boolean;
  x: number; y: number; px: number; py: number; vx: number; vy: number;
  facing: number;
  hp: number; chi: number;
  primary: Element; secondary: Element | null; active: Element;
  /** Técnicas conhecidas por elemento (ids). */
  techs: Record<Element, string[]>;
  /** Índice da técnica selecionada por elemento. */
  sel: Record<Element, number>;
  cd: Record<string, number>;
  /** Cargas do básico e tempo até a próxima carga, por habilidade. */
  ammo: Record<string, number>; ammoT: Record<string, number>;
  /** Lentidão breve depois de atacar. */
  castSlowT: number;
  xp: number; level: number;
  burn: number; slow: number; stun: number; wet: number;
  dashT: number; dashVX: number; dashVY: number; dashTrail: string;
  kbX: number; kbY: number;
  /** Elevação extra (pilar, salto de ar), em andares. */
  elev: number;
  pillarId: number; airT: number; airDur: number;
  healT: number;
  kills: number; damage: number; lastHitBy: number; lastHitAt: number; placement: number;
  shrineT: number;
  moving: boolean; idleT: number;
}

export interface Projectile {
  id: number; owner: number; element: Element; kind: string;
  x: number; y: number; px: number; py: number; vx: number; vy: number;
  r: number; dmg: number; knock: number; life: number; maxLife: number;
  pierce: boolean; hit: Set<number>; dead: boolean;
}

export type EffectKind =
  | 'fire' | 'puddle' | 'steam' | 'mud' | 'ice' | 'dust' | 'rubble'
  | 'wall' | 'pillar' | 'tornado' | 'cyclone' | 'meteor' | 'ring' | 'fissure';

export interface Effect {
  id: number; kind: EffectKind;
  x: number; y: number; r: number;
  life: number; maxLife: number;
  owner: number; hp: number;
  vx: number; vy: number;
  angle: number;
  /** Acumulador de tempo para ticks de dano etc. */
  t: number;
  /** Dado genérico (ex.: tornado de fogo = 1, progresso da fenda). */
  data: number;
  hit: Set<number> | null;
  dead: boolean;
}

export type PickupKind = 'herb' | 'chi' | 'tech' | 'element';
export interface Pickup { id: number; kind: PickupKind; element: Element | null; tech: string | null; x: number; y: number; dead: boolean }

export type ObjKind = 'tree' | 'rock' | 'bigrock' | 'bush' | 'wall' | 'shrine' | 'hill' | 'lantern';
export interface WorldObject { id: number; kind: ObjKind; tx: number; ty: number; rot: number; variant: number; alive: boolean }

export interface Shrine { id: number; x: number; y: number; cooldown: number }

export type GameEvent =
  | { type: 'hit'; x: number; y: number; amount: number; element: Element; target: number; source: number }
  | { type: 'kill'; killer: number; victim: number; element: Element | null }
  | { type: 'cast'; who: number; ability: string; element: Element; x: number; y: number; angle: number }
  | { type: 'combo'; kind: string; x: number; y: number }
  | { type: 'impact'; kind: string; element: Element; x: number; y: number }
  | { type: 'pickup'; who: number; label: string }
  | { type: 'burnObj'; objId: number }
  | { type: 'levelUp'; who: number; level: number }
  | { type: 'zone'; phase: number; element: Element }
  | { type: 'heal'; who: number; amount: number }
  | { type: 'shrine'; who: number; x: number; y: number }
  | { type: 'spike'; x: number; y: number };
