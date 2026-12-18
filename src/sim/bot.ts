import { ABILITIES, ammoOf, KIT, maxAmmo } from './abilities';
import { DT, MAX_CHI, MAX_HP, PLAYER_RADIUS, VIEW_RADIUS } from './config';
import { G_WATER } from './map';
import { nodeAt, route, waypoint, type Waypoint } from './nav';
import type { Rng } from './rng';
import { emptyInput, type Element, type Player, type PlayerInput } from './types';
import type { World } from './world';

export interface BotState {
  think: number;
  targetId: number;
  lastSeenX: number; lastSeenY: number; lastSeenZ: number; lastSeenT: number;
  /** Caminho em curso (nós do grafo), para onde ele leva, e quando foi calculado ou falhou. */
  path: Waypoint[] | null; pathI: number; pathTo: Waypoint | null; pathT: number; pathFailT: number;
  goalX: number; goalY: number; goalT: number;
  strafe: number; strafeT: number;
  skill: number;
  aimErrX: number; aimErrY: number;
  stuckT: number; lastX: number; lastY: number;
  holdT: number;
  /** Último meteoro avistado e se o bot reagiu a ele (decide uma vez por meteoro). */
  meteorId: number; meteorDodge: boolean;
  /** Disparando uma rajada (até esvaziar as cargas). */
  burst: boolean;
  aggro: number;
  moveAng: number;
  input: PlayerInput;
}

export function newBotState(rng: Rng): BotState {
  return {
    think: rng.range(0, 0.3), targetId: -1, lastSeenX: 0, lastSeenY: 0, lastSeenZ: 0, lastSeenT: -99,
    path: null, pathI: 0, pathTo: null, pathT: -99, pathFailT: -99,
    goalX: -1, goalY: -1, goalT: 0, strafe: rng.chance(0.5) ? 1 : -1, strafeT: 1,
    skill: rng.range(0.35, 0.85), aimErrX: 0, aimErrY: 0, stuckT: 0, lastX: 0, lastY: 0, holdT: 0, meteorId: 0, meteorDodge: false, burst: false, moveAng: 0, aggro: rng.range(0.15, 1),
    input: emptyInput(),
  };
}

const PREFERRED_RANGE: Record<Element, number> = { fire: 5, water: 6, earth: 5, air: 8 };

export function botInput(w: World, p: Player, s: BotState): PlayerInput {
  const inp = s.input;
  inp.selectTech = -1; inp.swapElement = false; inp.interact = false;
  inp.dash = false; inp.ult = false; inp.tech = false;
  s.think -= DT;
  if (s.think <= 0) { s.think = 0.1 + w.rng.next() * 0.1; think(w, p, s); }

  const t = s.targetId >= 0 ? w.players[s.targetId] : null;
  if (t && t.alive && w.time - s.lastSeenT < 0.3) {
    const d = Math.hypot(t.x - p.x, t.y - p.y);
    const lead = (d / 14) * s.skill;
    inp.aimX = t.x + t.vx * lead + s.aimErrX;
    inp.aimY = t.y + t.vy * lead + s.aimErrY;
    inp.aimZ = t.z;
  } else {
    inp.basic = false;
    const a = Math.hypot(inp.moveX, inp.moveY) > 0.1 ? Math.atan2(inp.moveY, inp.moveX) : p.facing;
    inp.aimX = p.x + Math.cos(a) * 3;
    inp.aimY = p.y + Math.sin(a) * 3;
    inp.aimZ = p.z;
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
    if (moved < 0.4 && Math.hypot(inp.moveX, inp.moveY) > 0.1) { s.goalX = -1; s.path = null; s.pathTo = null; s.moveAng += rng.range(1, 2.5) * (rng.chance(0.5) ? 1 : -1); }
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
    const early = Math.min(1, 0.3 + w.time / 150); // começo da partida: foco em saque
    if (!provoked && !engaged && bd > (3 + s.aggro * 8) * early && w.aliveCount > 4) best = null;
    // Ferido, não puxa briga nova: vai se curar primeiro.
    else if (!provoked && !engaged && p.hp < 50 && bd > 3 && w.aliveCount > 3) best = null;
  }
  if (best) {
    if (best.id !== s.targetId || rng.chance(0.2)) {
      const err = (1 - s.skill) * 1.6 * Math.min(1, bd / 6);
      s.aimErrX = rng.range(-err, err); s.aimErrY = rng.range(-err, err);
    }
    s.targetId = best.id; s.lastSeenX = best.x; s.lastSeenY = best.y; s.lastSeenZ = best.z; s.lastSeenT = w.time;
  } else if (s.targetId >= 0 && w.time - s.lastSeenT > 3) s.targetId = -1;

  // Zona
  const dz = Math.hypot(p.x - z.x, p.y - z.y);
  const dNext = Math.hypot(p.x - z.tx, p.y - z.ty);
  const zoneDanger = dz > z.r - 1.5 || (!z.done && dNext > z.tr - 1 && (z.shrinking || z.timer < 18));

  let gx = p.x, gy = p.y, gz = p.z, wantMove = true;
  /** Movimento de combate (em volta do alvo): direto, sem caminho. */
  let local = false;
  const kit = KIT[p.active];
  const known = p.techs[p.active];

  if (p.pillarId) {
    s.holdT += 0.15;
    if (s.holdT < 3.5 && !(best && bd < 3) && !zoneDanger) wantMove = false;
  } else s.holdT = 0;

  if (zoneDanger && (!best || dz > z.r)) {
    gx = z.shrinking || dz > z.r ? z.tx : z.tx; gy = z.ty;
    inp.basic = !!best && ammoOf(p, kit.basic) >= 2;
  } else if (best) {
    const d = bd;
    const a = Math.atan2(best.y - p.y, best.x - p.x);
    // Com o golpe supremo pronto, chega na distância de usá-lo (o do ar e o do fogo são de perto).
    const ultDef = ABILITIES[kit.ult];
    const ultReady = p.level >= 3 && p.chi >= ultDef.chi && (p.cd[kit.ult] ?? 0) <= 0;
    const pref = ultReady ? Math.min(PREFERRED_RANGE[p.active], ultDef.botRange * 0.8) : PREFERRED_RANGE[p.active];
    s.strafeT -= 0.15;
    if (s.strafeT <= 0) { s.strafe = rng.chance(0.5) ? 1 : -1; s.strafeT = rng.range(0.6, 1.8); }
    let mx = Math.cos(a + (Math.PI / 2) * s.strafe) * 0.8, my = Math.sin(a + (Math.PI / 2) * s.strafe) * 0.8;
    if (d > pref + 1) { mx += Math.cos(a) * 1.2; my += Math.sin(a) * 1.2; }
    else if (d < pref - 1.5) { mx -= Math.cos(a); my -= Math.sin(a); }
    // Perdendo a troca: recua atirando. Os mais agressivos ficam até o fim.
    const losing = p.hp < 28 + (1 - s.aggro) * 22 && best.hp > p.hp + 15 && w.aliveCount > 2;
    if (losing) { mx = -Math.cos(a) * 1.3 + mx * 0.4; my = -Math.sin(a) * 1.3 + my * 0.4; }
    gx = p.x + mx * 3; gy = p.y + my * 3; local = true;
    // Básico em rajadas: bots melhores esperam juntar cargas em vez de atirar a cada recarga.
    const ammo = ammoOf(p, kit.basic);
    if (ammo >= maxAmmo(p, kit.basic)) s.burst = true;
    else if (ammo === 0) s.burst = false;
    inp.basic = d < ABILITIES[kit.basic].botRange && ammo > 0 && (s.burst || best.hp < 25 || !rng.chance(s.skill));

    // Técnica: o chi é o que limita, então quem tem gasta. Com maestria 3, parte dos bots segura a barra
    // para o golpe supremo, a não ser que o alvo esteja para cair.
    const saving = p.level >= 3 && p.chi >= 55 && best.hp > 30 && s.aggro < 0.65 && d <= ultDef.botRange + 4;
    if (!saving && rng.chance(0.3 + 0.4 * s.skill)) {
      const order = known.map((_, i) => i).sort(() => rng.next() - 0.5);
      for (const idx of order) {
        const def = ABILITIES[known[idx]];
        if ((p.cd[def.id] ?? 0) > 0 || p.chi < def.chi) continue;
        let ok = d <= def.botRange;
        if (def.id === 'heal_mist') ok = p.hp < 60;
        else if (def.id === 'pillar') ok = d > 5 && rng.chance(0.15);
        else if (def.id === 'updraft') ok = p.hp < 45 && d < 5; // só para escapar
        else if (def.id === 'earth_wall') ok = d < 3.2 || (d < 7 && p.hp < 40 && best.hp > p.hp && rng.chance(0.5));
        if (!ok) continue;
        inp.selectTech = kit.techs.indexOf(known[idx]); inp.tech = true;
        break;
      }
    }
    if ((losing && d < 7 && rng.chance(0.5)) || (p.hp < 35 && d < 5 && rng.chance(0.3))) {
      const away = a + Math.PI + rng.range(-0.6, 0.6);
      gx = p.x + Math.cos(away) * 4; gy = p.y + Math.sin(away) * 4;
      inp.dash = true;
    } else if (rng.chance(0.03)) inp.dash = true;
    if (p.level >= 3 && p.chi >= ABILITIES[kit.ult].chi && d <= ABILITIES[kit.ult].botRange) inp.ult = true;
    if (p.secondary && rng.chance(0.03)) inp.swapElement = true;
  } else if (s.targetId >= 0) {
    gx = s.lastSeenX; gy = s.lastSeenY; gz = s.lastSeenZ;
    inp.basic = false;
  } else {
    inp.basic = false;
    if (p.hp < 60 && known.includes('heal_mist') && (p.cd['heal_mist'] ?? 0) <= 0 && p.chi >= ABILITIES.heal_mist.chi) {
      inp.selectTech = kit.techs.indexOf('heal_mist'); inp.tech = true;
    }
    // Água ferida procura água ou poça para se recuperar (o traço dela).
    let pool: { x: number; y: number } | null = null;
    // Só dentro da zona, e só se não houver erva por perto (a erva cura mais e mais rápido).
    const herbNear = w.pickups.some((it) => !it.dead && it.kind === 'herb' && Math.abs(it.z - p.z) < 1 && Math.hypot(it.x - p.x, it.y - p.y) < 12);
    if (p.active === 'water' && p.hp < 75 && !herbNear) {
      for (const e of w.effects) if (!e.dead && e.kind === 'puddle' && Math.abs(e.z - p.z) < 1 && Math.hypot(e.x - p.x, e.y - p.y) < 9 && Math.hypot(e.x - z.x, e.y - z.y) < z.r - 2) { pool = e; break; }
      for (let r = 1.5; r <= 9 && !pool; r += 1.5) for (let k = 0; k < 8; k++) {
        const an = (k / 8) * Math.PI * 2 + r, x = p.x + Math.cos(an) * r, y = p.y + Math.sin(an) * r;
        if (p.z < 1 && w.map.groundAt(x, y) === G_WATER && Math.hypot(x - z.x, y - z.y) < z.r - 2) { pool = { x, y }; break; }
      }
    }
    // Santuário próximo e pronto
    const shrine = w.map.shrines.find((sh) => sh.cooldown <= 0 && Math.hypot(sh.x - p.x, sh.y - p.y) + Math.abs(sh.z - p.z) * 2 < 10);
    if (pool) {
      gx = pool.x; gy = pool.y;
      if (Math.hypot(pool.x - p.x, pool.y - p.y) < 0.6) wantMove = false;
    } else if (shrine) {
      const ds = Math.hypot(shrine.x - p.x, shrine.y - p.y);
      // Para ao lado do santuário, do lado por onde chegou.
      const sa = ds > 0.01 ? Math.atan2(p.y - shrine.y, p.x - shrine.x) : 0;
      gx = shrine.x + Math.cos(sa) * 1.1; gy = shrine.y + Math.sin(sa) * 1.1; gz = shrine.z;
      if (ds < 1.6 && Math.abs(shrine.z - p.z) < 1) wantMove = false;
    } else {
      // Item útil por perto
      // No começo vale andar mais para pegar item; depois, só o que está perto.
      let pk = null as null | { x: number; y: number; z: number }, pkd = 1e9;
      const pd = w.time < 60 ? 14 : 9;
      for (const it of w.pickups) {
        if (it.dead) continue;
        // Item em outro andar conta como mais longe: tem escada no caminho.
        const d = Math.hypot(it.x - p.x, it.y - p.y) + Math.abs(it.z - p.z) * 2;
        // Erva vale andar mais quando a vida está baixa.
        if (d >= (it.kind === 'herb' && p.hp < 60 ? 18 : pd)) continue;
        const useful =
          (it.kind === 'herb' && p.hp < MAX_HP - 10) || (it.kind === 'chi' && p.chi < MAX_CHI - 20) ||
          (it.kind === 'tech' && (p.techs[p.primary].length < 3 || p.level < 3)) ||
          (it.kind === 'element' && !p.secondary && it.element !== p.primary);
        if (useful && d < pkd) { pk = it; pkd = d; }
      }
      if (pk) { gx = pk.x; gy = pk.y; gz = pk.z; }
      else {
        s.goalT -= 0.15;
        if (s.goalX < 0 || s.goalT <= 0 || Math.hypot(s.goalX - p.x, s.goalY - p.y) < 1.5) {
          // Passeia perto de onde está. Só puxa para dentro da próxima zona quando ela está para fechar:
          // antes disso, ir já para lá juntava todo mundo no centro nos primeiros segundos.
          const rotate = z.shrinking || z.timer < 30 || Math.hypot(p.x - z.x, p.y - z.y) > z.r - 3;
          let gx2 = rotate ? z.tx : p.x, gy2 = rotate ? z.ty : p.y;
          for (let k = 0; k < 8; k++) {
            const a = rng.range(0, Math.PI * 2), r = rng.range(4, 11);
            const cx = p.x + Math.cos(a) * r, cy = p.y + Math.sin(a) * r;
            if (cx < 4 || cy < 4 || cx > w.map.size - 4 || cy > w.map.size - 4) continue;
            if (Math.hypot(cx - z.x, cy - z.y) > z.r - 3) continue;
            if (rotate && Math.hypot(cx - z.tx, cy - z.ty) > Math.max(2, z.tr - 1)) continue;
            if (!w.map.stand(0, w.map.idx(Math.floor(cx), Math.floor(cy)))) continue;
            gx2 = cx; gy2 = cy; break;
          }
          s.goalX = gx2; s.goalY = gy2; s.goalT = rng.range(5, 10);
        }
        gx = s.goalX; gy = s.goalY;
      }
    }
  }

  // Meteoro caindo em cima: sai do círculo (o aviso existe para isso), com impulso se der tempo.
  for (const e of w.effects) {
    if (e.dead || e.kind !== 'meteor' || e.owner === p.id) continue;
    const dm = Math.hypot(p.x - e.x, p.y - e.y);
    if (dm > e.r + 0.6 || Math.abs(e.z - p.z) > 1.5) continue;
    // Percebe ou não percebe: decide uma vez por meteoro, e só reage depois de um instante.
    if (s.meteorId !== e.id) { s.meteorId = e.id; s.meteorDodge = rng.chance(0.2 + s.skill * 0.5); }
    if (!s.meteorDodge || e.life > e.maxLife - 0.15) continue;
    const away = dm > 0.1 ? Math.atan2(p.y - e.y, p.x - e.x) : rng.range(0, Math.PI * 2);
    gx = p.x + Math.cos(away) * 4; gy = p.y + Math.sin(away) * 4; wantMove = true; local = true;
    if (e.life < 0.4) inp.dash = true;
    break;
  }

  // Caminho: destino em outro andar ou atrás de parede segue o grafo do mapa (portas, escadas, quedas).
  const m = w.map;
  let drop = false;
  if (wantMove && !local) {
    const step = follow(w, p, s, gx, gy, gz);
    if (step) { gx = step.x; gy = step.y; drop = step.level < m.levelOf(p.z); }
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
    const sz = m.surfaceZ(px, py, p.z);
    // Não sai da borda de um andar sem querer: só quando o caminho manda descer por ali.
    if (sz < 0 || (sz < p.z - 1 && !drop)) continue;
    if (w.blockedAt(px, py, PLAYER_RADIUS, p.pillarId, sz)) continue;
    if (w.effectsIn(px, py, 0.2, 'fire', p.z).length && o !== Math.PI) continue;
    chosen = a; break;
  }
  s.moveAng = chosen;
  inp.moveX = Math.cos(chosen);
  inp.moveY = Math.sin(chosen);
}

/**
 * Próximo ponto do caminho até (gx, gy, gz), ou null quando dá para ir direto (mesmo piso, linha reta livre) ou
 * não há caminho. Recalcula quando o destino muda de lugar, no máximo a cada 0,6 s; depois de uma falha, espera 2,5 s.
 */
function follow(w: World, p: Player, s: BotState, gx: number, gy: number, gz: number): Waypoint | null {
  const m = w.map;
  if (Math.abs(gz - p.z) < 0.5 && (Math.hypot(gx - p.x, gy - p.y) < 1.2 || walkable(w, p, gx, gy))) { s.path = null; s.pathTo = null; return null; }
  const node = nodeAt(m, gx, gy, gz), to = node < 0 ? null : waypoint(m, node);
  const moved = !s.pathTo || !to ? 99 : Math.abs(to.x - s.pathTo.x) + Math.abs(to.y - s.pathTo.y) + (to.level !== s.pathTo.level ? 9 : 0);
  if (to && (!s.path || moved > 3) && w.time - s.pathT > 0.6 && w.time - s.pathFailT > 2.5) {
    s.pathT = w.time;
    s.path = route(m, nodeAt(m, p.x, p.y, p.z), node);
    s.pathI = 0; s.pathTo = to;
    if (!s.path) { s.pathFailT = w.time; s.goalX = -1; }
  }
  const path = s.path;
  if (!path || s.pathI >= path.length) return null;
  // Avança os pontos já alcançados.
  while (s.pathI < path.length - 1 && Math.hypot(path[s.pathI].x - p.x, path[s.pathI].y - p.y) < 0.45) s.pathI++;
  const here = m.levelOf(p.z), flat = (k: number) => path[k].level === here && !path[k].stair;
  // Corta caminho em linha reta até o ponto mais à frente que dá para alcançar andando no mesmo piso.
  if (!m.stairUnder(p.x, p.y, p.z) && flat(s.pathI)) {
    for (let q = Math.min(path.length - 1, s.pathI + 5); q > s.pathI; q--) {
      let all = true;
      for (let r = s.pathI; r <= q && all; r++) all = flat(r);
      if (all && walkable(w, p, path[q].x, path[q].y)) { s.pathI = q; break; }
    }
  }
  const next = path[s.pathI];
  if (s.pathI === path.length - 1 && Math.hypot(next.x - p.x, next.y - p.y) < 0.4) { s.path = null; s.pathTo = null; }
  return next;
}

/** Dá para ir em linha reta, no mesmo piso, de onde o bot está até (x, y)? */
function walkable(w: World, p: Player, x: number, y: number): boolean {
  const d = Math.hypot(x - p.x, y - p.y);
  if (d > 14) return false;
  const n = Math.ceil(d / 0.45);
  for (let k = 1; k <= n; k++) {
    const qx = p.x + ((x - p.x) * k) / n, qy = p.y + ((y - p.y) * k) / n;
    if (w.map.surfaceZ(qx, qy, p.z) !== p.z || w.blockedAt(qx, qy, PLAYER_RADIUS, p.pillarId, p.z)) return false;
  }
  return true;
}
