import { ABILITIES, ammoOf, KIT } from './abilities';
import { DT, MAX_CHI, MAX_HP, PLAYER_RADIUS, VIEW_RADIUS } from './config';
import type { Rng } from './rng';
import { emptyInput, type Element, type Player, type PlayerInput } from './types';
import type { World } from './world';

export interface BotState {
  think: number;
  targetId: number;
  lastSeenX: number; lastSeenY: number; lastSeenT: number;
  goalX: number; goalY: number; goalT: number;
  strafe: number; strafeT: number;
  skill: number;
  aimErrX: number; aimErrY: number;
  stuckT: number; lastX: number; lastY: number;
  holdT: number;
  /** Disparando uma rajada (até esvaziar as cargas). */
  burst: boolean;
  aggro: number;
  moveAng: number;
  input: PlayerInput;
}

export function newBotState(rng: Rng): BotState {
  return {
    think: rng.range(0, 0.3), targetId: -1, lastSeenX: 0, lastSeenY: 0, lastSeenT: -99,
    goalX: -1, goalY: -1, goalT: 0, strafe: rng.chance(0.5) ? 1 : -1, strafeT: 1,
    skill: rng.range(0.35, 0.85), aimErrX: 0, aimErrY: 0, stuckT: 0, lastX: 0, lastY: 0, holdT: 0, burst: false, moveAng: 0, aggro: rng.range(0.15, 1),
    input: emptyInput(),
  };
}

const PREFERRED_RANGE: Record<Element, number> = { fire: 5, water: 6, earth: 5, air: 8 };

/** Há uma muralha do próprio bot na linha de tiro até o alvo? */
function ownWallInLine(w: World, p: Player, tx: number, ty: number): boolean {
  const dx = tx - p.x, dy = ty - p.y, L = Math.hypot(dx, dy) || 1;
  for (const e of w.effects) {
    if (e.dead || e.kind !== 'wall' || e.owner !== p.id) continue;
    const t = ((e.x - p.x) * dx + (e.y - p.y) * dy) / (L * L);
    if (t <= 0 || t >= 1) continue;
    if (Math.hypot(p.x + dx * t - e.x, p.y + dy * t - e.y) < e.r + 0.3) return true;
  }
  return false;
}

export function botInput(w: World, p: Player, s: BotState): PlayerInput {
  const inp = s.input;
  inp.selectTech = -1; inp.cycleTech = 0; inp.swapElement = false; inp.interact = false;
  inp.dash = false; inp.ult = false; inp.tech = false;
  s.think -= DT;
  if (s.think <= 0) { s.think = 0.1 + w.rng.next() * 0.1; think(w, p, s); }

  const t = s.targetId >= 0 ? w.players[s.targetId] : null;
  if (t && t.alive && w.time - s.lastSeenT < 0.3) {
    const d = Math.hypot(t.x - p.x, t.y - p.y);
    const lead = (d / 14) * s.skill;
    inp.aimX = t.x + t.vx * lead + s.aimErrX;
    inp.aimY = t.y + t.vy * lead + s.aimErrY;
  } else {
    inp.basic = false;
    const a = Math.hypot(inp.moveX, inp.moveY) > 0.1 ? Math.atan2(inp.moveY, inp.moveX) : p.facing;
    inp.aimX = p.x + Math.cos(a) * 3;
    inp.aimY = p.y + Math.sin(a) * 3;
  }
  return inp;
}

function think(w: World, p: Player, s: BotState) {
  const inp = s.input;
  const rng = w.rng;
  const z = w.zone;

  // Detecção de travamento
  s.stuckT += 0.15;
  if (s.stuckT > 1.2) {
    const moved = Math.hypot(p.x - s.lastX, p.y - s.lastY);
    if (moved < 0.4 && Math.hypot(inp.moveX, inp.moveY) > 0.1) { s.goalX = -1; s.moveAng += rng.range(1, 2.5) * (rng.chance(0.5) ? 1 : -1); }
    s.stuckT = 0; s.lastX = p.x; s.lastY = p.y;
  }

  // Alvo
  let best: Player | null = null, bd = Infinity;
  for (const o of w.players) {
    if (!o.alive || o.id === p.id) continue;
    const d = Math.hypot(o.x - p.x, o.y - p.y);
    if (d < VIEW_RADIUS && d < bd && w.canSee(p, o)) { best = o; bd = d; }
  }
  // Bots menos agressivos só brigam de perto, se foram atacados ou se já estavam em combate.
  if (best) {
    const provoked = p.lastHitBy === best.id && w.time - p.lastHitAt < 4;
    const engaged = s.targetId === best.id && w.time - s.lastSeenT < 1;
    const early = Math.min(1, 0.35 + w.time / 120); // começo da partida: foco em loot
    if (!provoked && !engaged && bd > (3 + s.aggro * 8) * early && w.aliveCount > 4) best = null;
  }
  if (best) {
    if (best.id !== s.targetId || rng.chance(0.2)) {
      const err = (1 - s.skill) * 1.6 * Math.min(1, bd / 6);
      s.aimErrX = rng.range(-err, err); s.aimErrY = rng.range(-err, err);
    }
    s.targetId = best.id; s.lastSeenX = best.x; s.lastSeenY = best.y; s.lastSeenT = w.time;
  } else if (s.targetId >= 0 && w.time - s.lastSeenT > 3) s.targetId = -1;

  // Zona
  const dz = Math.hypot(p.x - z.x, p.y - z.y);
  const dNext = Math.hypot(p.x - z.tx, p.y - z.ty);
  const zoneDanger = dz > z.r - 1.5 || (!z.done && dNext > z.tr - 1 && (z.shrinking || z.timer < 18));

  let gx = p.x, gy = p.y, wantMove = true;
  const kit = KIT[p.active];
  const known = p.techs[p.active];

  if (p.pillarId) {
    s.holdT += 0.15;
    if (s.holdT < 3.5 && !(best && bd < 3) && !zoneDanger) wantMove = false;
  } else s.holdT = 0;

  if (zoneDanger && (!best || dz > z.r)) {
    gx = z.shrinking || dz > z.r ? z.tx : z.tx; gy = z.ty;
    inp.basic = !!best && ammoOf(p, kit.basic) >= 2 && !ownWallInLine(w, p, best.x, best.y);
  } else if (best) {
    const d = bd;
    const a = Math.atan2(best.y - p.y, best.x - p.x);
    const pref = PREFERRED_RANGE[p.active];
    s.strafeT -= 0.15;
    if (s.strafeT <= 0) { s.strafe = rng.chance(0.5) ? 1 : -1; s.strafeT = rng.range(0.6, 1.8); }
    let mx = Math.cos(a + (Math.PI / 2) * s.strafe) * 0.8, my = Math.sin(a + (Math.PI / 2) * s.strafe) * 0.8;
    if (d > pref + 1) { mx += Math.cos(a) * 1.2; my += Math.sin(a) * 1.2; }
    else if (d < pref - 1.5) { mx -= Math.cos(a); my -= Math.sin(a); }
    if (p.hp < 30 && best.hp > p.hp + 20) { mx = -Math.cos(a) + mx * 0.4; my = -Math.sin(a) + my * 0.4; }
    gx = p.x + mx * 3; gy = p.y + my * 3;
    // Básico em rajadas: bots melhores esperam juntar cargas em vez de atirar a cada recarga.
    const ammo = ammoOf(p, kit.basic), maxAmmo = ABILITIES[kit.basic].charges ?? 1;
    if (ammo >= maxAmmo) s.burst = true;
    else if (ammo === 0) s.burst = false;
    const blocked = ownWallInLine(w, p, best.x, best.y);
    inp.basic = !blocked && d < ABILITIES[kit.basic].botRange && ammo > 0 && (s.burst || best.hp < 25 || !rng.chance(s.skill));
    // Atrás da própria muralha: contorna pelo lado em vez de atirar nela.
    if (blocked) { gx = p.x + Math.cos(a + (Math.PI / 2) * s.strafe) * 3; gy = p.y + Math.sin(a + (Math.PI / 2) * s.strafe) * 3; }

    // Técnica
    if (rng.chance(0.18 + 0.3 * s.skill)) {
      const order = known.map((_, i) => i).sort(() => rng.next() - 0.5);
      for (const idx of order) {
        const def = ABILITIES[known[idx]];
        if ((p.cd[def.id] ?? 0) > 0 || p.chi < def.chi + 4) continue;
        let ok = d <= def.botRange;
        if (def.id === 'heal_mist') ok = p.hp < 60;
        else if (def.id === 'pillar') ok = d > 5 && rng.chance(0.15);
        else if (def.id === 'updraft') ok = p.hp < 45 || rng.chance(0.08);
        else if (def.id === 'earth_wall') ok = d < 3.2 || (d < 7 && p.hp < 40 && best.hp > p.hp && rng.chance(0.5));
        if (!ok) continue;
        inp.selectTech = idx; inp.tech = true;
        break;
      }
    }
    if (p.hp < 35 && d < 5 && rng.chance(0.3)) {
      const away = a + Math.PI + rng.range(-0.6, 0.6);
      gx = p.x + Math.cos(away) * 4; gy = p.y + Math.sin(away) * 4;
      inp.dash = true;
    } else if (rng.chance(0.03)) inp.dash = true;
    if (p.level >= 3 && p.chi >= ABILITIES[kit.ult].chi && d <= ABILITIES[kit.ult].botRange) inp.ult = true;
    if (p.secondary && rng.chance(0.03)) inp.swapElement = true;
  } else if (s.targetId >= 0) {
    gx = s.lastSeenX; gy = s.lastSeenY;
    inp.basic = false;
  } else {
    inp.basic = false;
    if (p.hp < 60 && known.includes('heal_mist') && (p.cd['heal_mist'] ?? 0) <= 0 && p.chi > 35) {
      inp.selectTech = known.indexOf('heal_mist'); inp.tech = true;
    }
    // Santuário próximo e pronto
    const shrine = w.map.shrines.find((sh) => sh.cooldown <= 0 && Math.hypot(sh.x - p.x, sh.y - p.y) < 10);
    if (shrine) {
      const ds = Math.hypot(shrine.x - p.x, shrine.y - p.y);
      gx = shrine.x + 1.1; gy = shrine.y;
      if (ds < 1.6) wantMove = false;
    } else {
      // Item útil por perto
      let pk = null as null | { x: number; y: number }, pd = 9;
      for (const it of w.pickups) {
        if (it.dead) continue;
        const d = Math.hypot(it.x - p.x, it.y - p.y);
        if (d >= pd) continue;
        const useful =
          (it.kind === 'herb' && p.hp < MAX_HP - 10) || (it.kind === 'chi' && p.chi < MAX_CHI - 20) ||
          (it.kind === 'tech' && (it.element === p.primary || it.element === p.secondary) && !p.techs[it.element!].includes(it.tech!)) ||
          (it.kind === 'element' && !p.secondary && it.element !== p.primary);
        if (useful) { pk = it; pd = d; }
      }
      if (pk) { gx = pk.x; gy = pk.y; }
      else {
        s.goalT -= 0.15;
        if (s.goalX < 0 || s.goalT <= 0 || Math.hypot(s.goalX - p.x, s.goalY - p.y) < 1.5) {
          // Passeia perto de onde está, mas dentro da próxima zona.
          let gx2 = z.tx, gy2 = z.ty;
          for (let k = 0; k < 8; k++) {
            const a = rng.range(0, Math.PI * 2), r = rng.range(4, 11);
            const cx = p.x + Math.cos(a) * r, cy = p.y + Math.sin(a) * r;
            if (Math.hypot(cx - z.tx, cy - z.ty) < Math.max(2, z.tr - 1) && cx > 3 && cy > 3 && cx < w.map.size - 3 && cy < w.map.size - 3) { gx2 = cx; gy2 = cy; break; }
          }
          s.goalX = gx2; s.goalY = gy2; s.goalT = rng.range(5, 10);
        }
        gx = s.goalX; gy = s.goalY;
      }
    }
  }

  // Direção com desvio simples de obstáculos e fogo
  const dist = Math.hypot(gx - p.x, gy - p.y);
  if (!wantMove || dist < 0.3) { inp.moveX = 0; inp.moveY = 0; return; }
  const base = Math.atan2(gy - p.y, gx - p.x);
  const offs = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.2, -2.2, Math.PI];
  let chosen = base;
  for (const o of offs) {
    const a = base + o * (s.strafe || 1);
    const px = p.x + Math.cos(a) * 0.8, py = p.y + Math.sin(a) * 0.8;
    if (w.blockedAt(px, py, PLAYER_RADIUS, p.pillarId)) continue;
    if (w.effectsIn(px, py, 0.2, 'fire').length && o !== Math.PI) continue;
    chosen = a; break;
  }
  s.moveAng = chosen;
  inp.moveX = Math.cos(chosen);
  inp.moveY = Math.sin(chosen);
}
