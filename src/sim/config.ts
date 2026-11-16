// Constantes de jogo. Unidade de distância = 1 tile. Unidade de altura = 1 "andar" (8 voxels).
export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;
export const MAP_SIZE = 96;

/** Raio máximo de visão (tiles). Fixo no mundo: tela maior não vê mais. */
export const VIEW_RADIUS = 12;
export const EYE_HEIGHT = 1.5;
export const BODY_HEIGHT = 1.1;
/** Dentro de arbusto, só é visto por quem estiver a esta distância ou menos. */
export const BUSH_REVEAL_DIST = 2;

export const PLAYER_RADIUS = 0.32;
export const PLAYER_SPEED = 4.3;
export const MAX_HP = 100;
export const MAX_CHI = 100;
/** O básico não gasta chi: acertar gera chi (AbilityDef.gain). A regeneração passiva é só um piso. */
export const CHI_REGEN = 4;
export const CHI_REGEN_STILL = 10;
/** Lentidão breve depois de atacar (s, multiplicador de velocidade). */
export const CAST_SLOW_BASIC = 0.18;
export const CAST_SLOW_TECH = 0.3;
export const CAST_SLOW_MUL = 0.6;
/** Queimadura aplicada pela Bola de Fogo (s). Técnicas de fogo aplicam mais. */
export const FIREBALL_BURN = 0.4;
export const KILL_HEAL = 10;
export const PLAYER_COUNT = 16;

/** XP acumulado para atingir maestria 2 e 3. */
export const MASTERY_XP = [0, 60, 150];
export const PILLAR_HEIGHT = 2;
export const AIR_LIFT_HEIGHT = 1.6;

export const BURN_DPS = 4;

export interface ZonePhase { wait: number; shrink: number; r: number; dps: number }
/** Fases da zona (cataclismo). Total ~5 min no protótipo; ajustar para 8-10 min depois. */
export const ZONE_PHASES: ZonePhase[] = [
  { wait: 45, shrink: 35, r: 30, dps: 2 },
  { wait: 35, shrink: 30, r: 19, dps: 4 },
  { wait: 30, shrink: 25, r: 10, dps: 7 },
  { wait: 25, shrink: 20, r: 4, dps: 11 },
  { wait: 20, shrink: 20, r: 0, dps: 16 },
];
