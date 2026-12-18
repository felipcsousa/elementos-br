// Constantes de jogo. Unidade de distância = 1 tile. Unidade de altura = 1 "andar" (8 voxels).
export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;
export const MAP_SIZE = 128;
/** Níveis de piso: térreo, 1º andar e 2º andar. */
export const NL = 3;
/** Altura de um andar, em unidades de altura (pé-direito de construção, chapada, muralha). */
export const FLOOR_H = 2.5;
/** Degrau máximo que se sobe andando. Queda não tem limite. */
export const STEP_UP = 0.9;
/** Altura em que o projétil voa acima do piso de quem atira. */
export const SHOT_H = 0.9;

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
/**
 * Chi: construir e gastar. O jogador começa com a reserva de uma técnica e a regeneração passiva só enche até
 * essa reserva. Acima dela, chi vem de acertar o básico (AbilityDef.gain), de apanhar e de itens. A barra cheia
 * paga o golpe supremo. Assim gastar agora compete com guardar.
 */
export const CHI_START = 30;
export const CHI_FLOOR = 30;
export const CHI_REGEN = 3;
export const CHI_REGEN_STILL = 6;
/** Fração do dano recebido de outro jogador que vira chi: quem está perdendo a troca não fica sem resposta. */
export const CHI_FROM_DAMAGE = 0.4;
export const CHI_ORB = 40;
/** Na região do próprio elemento, o básico rende mais chi (fogo na terra queimada, água no alagado...). */
export const HOME_CHI_BONUS = 1.25;

/**
 * Reações: uma técnica (não o básico) que acerta um alvo molhado ou em chamas tem efeito extra.
 * Molhado vem de golpe de água, de poça ou de pisar na água.
 */
export const WET_HIT = 3;
export const WET_GROUND = 1.5;
/** Molhado + ar: congela (atordoa). O mesmo alvo não congela de novo por alguns segundos. */
export const FREEZE_STUN = 0.9;
export const FREEZE_IMMUNE = 3;
/** Molhado + terra: enlameado (lento). */
export const MIRE_SLOW = 2.2;
/** Molhado + fogo: explosão de vapor (dano extra e nuvem). */
export const SCALD_DAMAGE = 10;
/** Molhado + técnica de água: encharcado (lento curto). */
export const SOAK_SLOW = 0.8;
export const CHI_SHRINE = 50;
/** Lentidão breve depois de atacar (s, multiplicador de velocidade). */
export const CAST_SLOW_BASIC = 0.18;
export const CAST_SLOW_TECH = 0.3;
export const CAST_SLOW_MUL = 0.6;
/** Queimadura aplicada pela Bola de Fogo (s). Técnicas de fogo aplicam mais. */
export const FIREBALL_BURN = 0.6;
export const KILL_HEAL = 10;

/**
 * Traço de cada elemento. A ideia não é todo mundo vencer igual: cada um tem um jeito de jogar e um momento
 * da partida em que manda.
 *
 * Fogo, o agressor: a queimadura da Bola de Fogo acumula a cada acerto, e derrubar alguém devolve vida e chi
 * para emendar a próxima luta. Forte no começo e no meio; não tem como se sustentar numa luta longa.
 */
export const FIRE_BURN_MAX = 3;
/** O fogo já começa com chi para duas técnicas: sai na frente enquanto os outros ainda estão carregando. */
export const FIRE_CHI_START = 55;
export const FIRE_KILL_HEAL = 22;
export const FIRE_KILL_CHI = 25;
/** Água, o fôlego: sobre água ou poça (inclusive as que ela mesma deixa), recupera vida. Ganha a luta longa. */
export const WATER_REGEN = 2.2;
/**
 * Terra, a fortaleza: pele de pedra. Leva menos dano dos outros jogadores e menos empurrão, e a pele engrossa
 * a cada nível de maestria: 5%, 9% e 13% a menos de dano. Começa comum e termina a partida difícil de derrubar.
 * Testado e descartado: defesa só parada (alvo parado leva o dobro dos tiros; 4% de vitórias), 18% desde o
 * início (a terra mandava já nos primeiros 45 s) e 18% na maestria 3 (75% nos duelos de kit completo).
 */
export const EARTH_ARMOR = [0.95, 0.91, 0.87];
export const EARTH_KNOCK = 0.6;
/** Ar, o andarilho: fora de combate há alguns segundos, corre mais. Escolhe a luta e chega antes ao saque. */
export const AIR_FREE_DELAY = 3;
export const AIR_FREE_SPEED = 1.16;
/** Fora de combate o ar também recupera o fôlego: bate, some, volta inteiro. Dentro da zona apenas. */
export const AIR_FREE_REGEN = 3;
/**
 * E a Lâmina de Vento fere mais de longe: o dano cresce com a distância percorrida, até AIR_FAR_BONUS a mais
 * a partir de AIR_FAR_MAX tiles. De perto não ganha nada: encurralado no círculo final, o ar perde a vantagem.
 */
export const AIR_FAR_MIN = 4;
export const AIR_FAR_MAX = 8;
export const AIR_FAR_BONUS = 0.45;
export const PLAYER_COUNT = 16;
/**
 * Segundo elemento por pergaminho. Desligado: dobrava cargas e impulsos sem custo, vinha por sorte e trocava o
 * boneco no meio da partida. O código continua (pergaminho, troca com X, HUD) para quando a ideia for revista.
 */
export const SECOND_ELEMENT: boolean = false;

/** XP acumulado para atingir maestria 2 e 3. Maestria 2 dá uma carga a mais no básico; a 3 libera o supremo. */
export const MASTERY_XP = [0, 70, 180];
export const PILLAR_HEIGHT = 2;
export const AIR_LIFT_HEIGHT = 1.6;

export const BURN_DPS = 4;

export interface ZonePhase { wait: number; shrink: number; r: number; dps: number }
/**
 * Fases da zona (cataclismo): 4 min 40 s até fechar de vez. Os primeiros 45 s são de saque; o dano já pesa na
 * primeira fase. Apertar mais cedo junta os jogadores e encurta a partida (medido: 205 s de zona dão 119 s de jogo).
 */
export const ZONE_PHASES: ZonePhase[] = [
  { wait: 45, shrink: 35, r: 43, dps: 3 },
  { wait: 30, shrink: 30, r: 28, dps: 5 },
  { wait: 25, shrink: 25, r: 16, dps: 8 },
  { wait: 20, shrink: 25, r: 6, dps: 12 },
  { wait: 20, shrink: 25, r: 0, dps: 18 },
];
