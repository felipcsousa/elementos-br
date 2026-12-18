import { PILLAR_HEIGHT } from './config';
import type { Element, Player } from './types';
import type { World } from './world';

export type Slot = 'basic' | 'tech' | 'dash' | 'ult';

export interface AbilityDef {
  id: string; name: string; element: Element; slot: Slot;
  chi: number; cd: number; desc: string;
  /** Básico: cargas guardadas, tempo para recarregar uma e chi ganho ao acertar. */
  charges?: number; recharge?: number; gain?: number;
  /** Alcance em que um bot considera usar. */
  botRange: number;
  cast: (w: World, p: Player, ang: number, ax: number, ay: number) => void;
}

const defs: AbilityDef[] = [
  // ---------------- FOGO ----------------
  { id: 'fireball', name: 'Bola de Fogo', element: 'fire', slot: 'basic', chi: 0, cd: 0.2, botRange: 9,
    charges: 4, recharge: 0.6, gain: 10,
    desc: 'Projétil rápido. Chamusca o alvo e incendeia arbustos. Acertar gera chi.',
    cast: (w, p, a) => w.spawnProjectile(p, 'fireball', 'fire', a, 15, 0.22, 7, 1.5, 10) },
  { id: 'flame_cone', name: 'Sopro de Chamas', element: 'fire', slot: 'tech', chi: 25, cd: 1.2, botRange: 3.6,
    desc: 'Cone curto de fogo. Muito dano de perto.',
    cast: (w, p, a) => {
      w.coneHit(p, a, 0.55, 3.8, (t) => { w.damage(t, 23, p, 'fire'); t.burn = Math.max(t.burn, 2); });
      for (let d = 1; d <= 3; d++) for (const o of [-0.35, 0, 0.35]) w.fireTouch(p.x + Math.cos(a + o) * d, p.y + Math.sin(a + o) * d, p.id);
    } },
  { id: 'fire_line', name: 'Rastro Ardente', element: 'fire', slot: 'tech', chi: 25, cd: 1.5, botRange: 5,
    desc: 'Linha de fogo no chão que bloqueia passagem.',
    cast: (w, p, a) => {
      for (let k = 0; k < 7; k++) {
        const d = 1.2 + k * 0.9;
        const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
        if (w.solidAt(x, y)) break;
        w.spawnFire(x, y, 0.65, 6, p.id);
      }
    } },
  { id: 'meteor', name: 'Meteoro', element: 'fire', slot: 'tech', chi: 30, cd: 2, botRange: 8,
    desc: 'Após um aviso, explode no ponto mirado.',
    cast: (w, p, a, ax, ay) => {
      const d = Math.min(9, Math.hypot(ax - p.x, ay - p.y));
      w.spawnEffect('meteor', p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 2.0, 0.75, p.id);
    } },
  { id: 'jet', name: 'Jato', element: 'fire', slot: 'dash', chi: 0, cd: 3, botRange: 0,
    desc: 'Impulso explosivo que deixa fogo no caminho.',
    cast: (w, p, a) => w.startDash(p, w.dashAngle(p, a), 5, 0.18, 'fire') },
  { id: 'inferno', name: 'Inferno', element: 'fire', slot: 'ult', chi: 100, cd: 6, botRange: 5,
    desc: 'Anel de fogo que se expande ao seu redor.',
    cast: (w, p) => { const e = w.spawnEffect('ring', p.x, p.y, 0, 0.6, p.id); e.data = 5; e.hit = new Set([p.id]); } },

  // ---------------- ÁGUA ----------------
  { id: 'water_bolt', name: 'Jato d\'Água', element: 'water', slot: 'basic', chi: 0, cd: 0.22, botRange: 8,
    charges: 4, recharge: 0.6, gain: 10,
    desc: 'Projétil que empurra e deixa poças. Apaga fogo. Acertar gera chi.',
    cast: (w, p, a) => w.spawnProjectile(p, 'water_bolt', 'water', a, 13, 0.22, 7, 3, 9) },
  { id: 'wave', name: 'Onda', element: 'water', slot: 'tech', chi: 25, cd: 1.2, botRange: 6,
    desc: 'Onda larga que atravessa inimigos e empurra forte.',
    cast: (w, p, a) => w.spawnProjectile(p, 'wave', 'water', a, 9, 0.85, 21, 7.5, 7, true) },
  { id: 'water_whip', name: 'Chicote d\'Água', element: 'water', slot: 'tech', chi: 25, cd: 1.2, botRange: 4.5,
    desc: 'Chicote instantâneo que puxa o alvo para você.',
    cast: (w, p, a) => w.lineHit(p, a, 4.8, 0.45, (t) => { w.damage(t, 24, p, 'water'); w.knock(t, -Math.cos(a), -Math.sin(a), 7); t.burn = 0; }) },
  { id: 'heal_mist', name: 'Névoa Curativa', element: 'water', slot: 'tech', chi: 35, cd: 8, botRange: 99,
    desc: 'Cura 30 de vida em 3 s. Custa mais de uma técnica de ataque: curar é abrir mão de bater.',
    cast: (w, p) => { p.healT = 3; p.burn = 0; w.spawnPuddle(p.x, p.y, 1.0, 6, p.id); } },
  { id: 'slide', name: 'Deslizar', element: 'water', slot: 'dash', chi: 0, cd: 2.5, botRange: 0,
    desc: 'Desliza. Sobre água ou poça, vai bem mais longe.',
    cast: (w, p, a) => {
      const wet = w.isWetGround(p.x, p.y);
      w.startDash(p, w.dashAngle(p, a), wet ? 6.5 : 4.2, 0.24, 'water');
    } },
  { id: 'tsunami', name: 'Tsunami', element: 'water', slot: 'ult', chi: 100, cd: 6, botRange: 7,
    desc: 'Onda gigante que arrasta tudo.',
    cast: (w, p, a) => w.spawnProjectile(p, 'tsunami', 'water', a, 8, 2.0, 70, 13, 12, true) },

  // ---------------- TERRA ----------------
  { id: 'rock', name: 'Pedra', element: 'earth', slot: 'basic', chi: 0, cd: 0.3, botRange: 7.5,
    charges: 3, recharge: 0.7, gain: 13,
    desc: 'Projétil lento e pesado. Quebra muralhas mais rápido. Acertar gera chi.',
    cast: (w, p, a) => w.spawnProjectile(p, 'rock', 'earth', a, 15, 0.28, 12, 3.5, 9) },
  { id: 'earth_wall', name: 'Muralha', element: 'earth', slot: 'tech', chi: 25, cd: 4, botRange: 7,
    desc: 'Ergue uma muralha que bloqueia passagem, visão e os projéteis dos outros: os seus atravessam. Quem estiver onde ela surge é ferido e empurrado.',
    cast: (w, p, a) => {
      const cx = p.x + Math.cos(a) * 2.4, cy = p.y + Math.sin(a) * 2.4;
      const px = -Math.sin(a), py = Math.cos(a);
      const hit = new Set<number>();
      for (let k = -2; k <= 2; k++) {
        const x = cx + px * k * 0.85, y = cy + py * k * 0.85;
        if (w.solidAt(x, y)) continue;
        w.areaHit(x, y, 0.75, p.id, (t) => {
          if (hit.has(t.id) || t.elev > 0.3) return;
          hit.add(t.id);
          w.damage(t, 18, p, 'earth');
          w.knock(t, Math.cos(a), Math.sin(a), 8);
        });
        const e = w.spawnEffect('wall', x, y, 0.45, 7, p.id);
        e.hp = 30; e.angle = a;
        w.pushOut(e.x, e.y, e.r, -1);
      }
    } },
  { id: 'pillar', name: 'Pilar', element: 'earth', slot: 'tech', chi: 20, cd: 4, botRange: 99,
    desc: 'Sobe num pilar: vê por cima de muros e árvores e seus tiros vão 30% mais longe. Mover-se desce.',
    cast: (w, p) => {
      if (p.pillarId) return;
      const e = w.spawnEffect('pillar', p.x, p.y, 0.45, 8, p.id);
      e.hp = 80;
      p.pillarId = e.id; p.elev = PILLAR_HEIGHT; p.dashT = 0; p.airT = 0;
      w.pushOut(e.x, e.y, e.r, p.id);
    } },
  { id: 'quake', name: 'Tremor', element: 'earth', slot: 'tech', chi: 30, cd: 1.5, botRange: 2.8,
    desc: 'Tremor ao redor: dano e lentidão. Poças viram lama.',
    cast: (w, p) => {
      w.areaHit(p.x, p.y, 3, p.id, (t) => { if (t.elev > 0.3) return; w.damage(t, 22, p, 'earth'); t.slow = Math.max(t.slow, 1.3); });
      for (const e of w.effectsIn(p.x, p.y, 3, 'puddle')) { e.dead = true; w.spawnEffect('mud', e.x, e.y, e.r + 0.2, 8, p.id); w.combo('mud', e.x, e.y); }
      w.spawnEffect('rubble', p.x, p.y, 2.6, 6, p.id);
    } },
  { id: 'surf', name: 'Onda de Pedra', element: 'earth', slot: 'dash', chi: 0, cd: 3, botRange: 0,
    desc: 'Surfa numa onda de pedra, empurrando quem estiver perto.',
    cast: (w, p, a) => w.startDash(p, w.dashAngle(p, a), 4.8, 0.24, 'earth') },
  { id: 'fissure', name: 'Fenda', element: 'earth', slot: 'ult', chi: 100, cd: 6, botRange: 9,
    desc: 'Abre uma fenda em linha: dano alto e atordoa.',
    cast: (w, p, a) => { const e = w.spawnEffect('fissure', p.x, p.y, 0, 1.2, p.id); e.angle = a; e.hit = new Set([p.id]); } },

  // ---------------- AR ----------------
  { id: 'air_blade', name: 'Lâmina de Vento', element: 'air', slot: 'basic', chi: 0, cd: 0.16, botRange: 8.5,
    charges: 5, recharge: 0.45, gain: 7,
    desc: 'Projétil muito rápido, dano baixo. Acertar gera chi.',
    cast: (w, p, a) => w.spawnProjectile(p, 'air_blade', 'air', a, 19, 0.2, 6, 1.5, 10) },
  { id: 'gust', name: 'Rajada', element: 'air', slot: 'tech', chi: 25, cd: 1.2, botRange: 4,
    desc: 'Empurra, rebate projéteis, espalha fogo, dispersa nuvens e congela poças. Congela quem estiver molhado.',
    cast: (w, p, a) => w.gust(p, a) },
  { id: 'tornado', name: 'Tornado', element: 'air', slot: 'tech', chi: 30, cd: 2.5, botRange: 7,
    desc: 'Tornado que avança e puxa. Sobre fogo, vira tornado de fogo.',
    cast: (w, p, a) => {
      const e = w.spawnEffect('tornado', p.x + Math.cos(a), p.y + Math.sin(a), 1.2, 3.2, p.id);
      e.vx = Math.cos(a) * 4.2; e.vy = Math.sin(a) * 4.2;
    } },
  { id: 'updraft', name: 'Corrente Ascendente', element: 'air', slot: 'tech', chi: 20, cd: 4, botRange: 99,
    desc: 'Salta alto: imune ao chão, mais rápido e vê por cima de obstáculos.',
    cast: (w, p) => { if (p.pillarId) w.leavePillar(p); p.airT = p.airDur = 1.6; } },
  { id: 'air_step', name: 'Passo do Vento', element: 'air', slot: 'dash', chi: 0, cd: 1.8, botRange: 0,
    desc: 'O deslocamento mais rápido e barato.',
    cast: (w, p, a) => w.startDash(p, w.dashAngle(p, a), 5.6, 0.16, 'air') },
  { id: 'cyclone', name: 'Ciclone', element: 'air', slot: 'ult', chi: 100, cd: 6, botRange: 2.6,
    desc: 'Ciclone ao seu redor por 3 s: suga quem está perto, fere a cada instante e destrói projéteis.',
    cast: (w, p) => { w.spawnEffect('cyclone', p.x, p.y, 3.4, 3, p.id); } },
];

export const ABILITIES: Record<string, AbilityDef> = Object.fromEntries(defs.map((d) => [d.id, d]));

/** Cargas atuais de um básico (cheio até o primeiro uso). */
export function ammoOf(p: Player, id: string): number {
  return p.ammo[id] ?? maxAmmo(p, id);
}

/** Cargas máximas do básico: a maestria 2 dá uma a mais. */
export function maxAmmo(p: Player, id: string): number {
  const c = ABILITIES[id]?.charges ?? 0;
  return c ? c + (p.level >= 2 ? 1 : 0) : 0;
}

export const KIT: Record<Element, { basic: string; techs: string[]; dash: string; ult: string }> = {
  fire: { basic: 'fireball', techs: ['flame_cone', 'fire_line', 'meteor'], dash: 'jet', ult: 'inferno' },
  water: { basic: 'water_bolt', techs: ['wave', 'water_whip', 'heal_mist'], dash: 'slide', ult: 'tsunami' },
  earth: { basic: 'rock', techs: ['earth_wall', 'pillar', 'quake'], dash: 'surf', ult: 'fissure' },
  air: { basic: 'air_blade', techs: ['gust', 'tornado', 'updraft'], dash: 'air_step', ult: 'cyclone' },
};

export const ELEMENT_NAME: Record<Element, string> = { fire: 'Fogo', water: 'Água', earth: 'Terra', air: 'Ar' };
export const ELEMENT_COLOR: Record<Element, number> = { fire: 0xff6a2b, water: 0x3aa8ff, earth: 0xb08a4e, air: 0xcfe9ff };
