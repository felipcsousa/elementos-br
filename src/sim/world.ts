import { ABILITIES, ammoOf, ELEMENT_NAME, KIT } from './abilities';
import { botInput, newBotState, type BotState } from './bot';
import {
  AIR_LIFT_HEIGHT, BODY_HEIGHT, BURN_DPS, BUSH_REVEAL_DIST, CAST_SLOW_BASIC, CAST_SLOW_MUL, CAST_SLOW_TECH, CHI_REGEN, CHI_REGEN_STILL, DT, EYE_HEIGHT, FIREBALL_BURN, KILL_HEAL,
  MASTERY_XP, MAX_CHI, MAX_HP, PLAYER_COUNT, PLAYER_RADIUS, PLAYER_SPEED, VIEW_RADIUS, ZONE_PHASES,
} from './config';
import { sightClear } from './los';
import { G_WATER, generateMap, type GameMap } from './map';
import { Rng } from './rng';
import {
  ELEMENTS, emptyInput, type Effect, type EffectKind, type Element, type GameEvent, type Pickup,
  type Player, type PlayerInput, type Projectile,
} from './types';

const BOT_NAMES = ['Brasa', 'Garoa', 'Cascalho', 'Lufada', 'Faísca', 'Correnteza', 'Granito', 'Vendaval', 'Labareda', 'Orvalho', 'Basalto', 'Zéfiro', 'Fagulha', 'Maré', 'Seixo', 'Brisa', 'Tição', 'Nascente', 'Xisto', 'Rajada', 'Cinza', 'Neblina', 'Argila'];
const MAX_EFFECTS = 450;

export interface Zone {
  phase: number; shrinking: boolean; timer: number; done: boolean;
  x: number; y: number; r: number;
  fx: number; fy: number; fr: number;
  tx: number; ty: number; tr: number;
  element: Element; dps: number;
}

export class World {
  readonly map: GameMap;
  readonly rng: Rng;
  tick = 0;
  time = 0;
  private nextId = 1;
  players: Player[] = [];
  projectiles: Projectile[] = [];
  effects: Effect[] = [];
  pickups: Pickup[] = [];
  events: GameEvent[] = [];
  zone: Zone;
  over = false;
  winnerId = -1;
  aliveCount = 0;
  readonly humanId = 0;
  private bots = new Map<number, BotState>();
  private solids: Effect[] = [];

  constructor(seed: number, humanElement: Element, humanName = 'Você', count = PLAYER_COUNT, humanIsBot = false) {
    this.rng = new Rng(seed * 7919 + 13);
    this.map = generateMap(seed);
    const spawns = [...this.map.spawns];
    for (let i = spawns.length - 1; i > 0; i--) { const j = this.rng.int(0, i); [spawns[i], spawns[j]] = [spawns[j], spawns[i]]; }
    const names = [...BOT_NAMES];
    for (let i = 0; i < count && i < spawns.length; i++) {
      const isBot = i !== 0 || humanIsBot;
      const el = i !== 0 ? this.rng.pick(ELEMENTS) : humanElement;
      const name = i !== 0 ? names.splice(this.rng.int(0, names.length - 1), 1)[0] : humanName;
      const p = this.makePlayer(i, name, isBot, el, spawns[i].x, spawns[i].y);
      this.players.push(p);
      if (isBot) this.bots.set(p.id, newBotState(this.rng));
    }
    this.aliveCount = this.players.length;
    for (const lp of this.map.loot) {
      // Dentro dos marcos sai mais pergaminho: vale o risco de ir até lá.
      const r = lp.rich ? 0.4 + this.rng.next() * 0.6 : this.rng.next();
      if (r < 0.28) this.addPickup('herb', null, null, lp.x, lp.y);
      else if (r < 0.52) this.addPickup('chi', null, null, lp.x, lp.y);
      else if (r < 0.84) { const el = this.rng.pick(ELEMENTS); this.addPickup('tech', el, this.rng.pick(KIT[el].techs.slice(1)), lp.x, lp.y); }
      else this.addPickup('element', this.rng.pick(ELEMENTS), null, lp.x, lp.y);
    }
    const S = this.map.size;
    this.zone = { phase: 0, shrinking: false, timer: ZONE_PHASES[0].wait, done: false, x: S / 2, y: S / 2, r: S * 0.75, fx: 0, fy: 0, fr: 0, tx: 0, ty: 0, tr: 0, element: this.rng.pick(ELEMENTS), dps: 1 };
    this.chooseZoneTarget();
  }

  private makePlayer(id: number, name: string, isBot: boolean, el: Element, x: number, y: number): Player {
    const techs = {} as Record<Element, string[]>;
    const sel = {} as Record<Element, number>;
    for (const e of ELEMENTS) { techs[e] = [KIT[e].techs[0]]; sel[e] = 0; }
    return {
      id, name, isBot, alive: true, x, y, px: x, py: y, vx: 0, vy: 0, facing: 0,
      hp: MAX_HP, chi: MAX_CHI, primary: el, secondary: null, active: el, techs, sel, cd: {}, ammo: {}, ammoT: {}, castSlowT: 0,
      xp: 0, level: 1, burn: 0, slow: 0, stun: 0, wet: 0,
      dashT: 0, dashVX: 0, dashVY: 0, dashTrail: '', kbX: 0, kbY: 0,
      elev: 0, pillarId: 0, airT: 0, airDur: 1, healT: 0,
      kills: 0, damage: 0, lastHitBy: -1, lastHitAt: -99, placement: 0, shrineT: 0, moving: false, idleT: 0,
    };
  }

  get human(): Player { return this.players[this.humanId]; }
  emit(e: GameEvent) { this.events.push(e); }
  newId() { return this.nextId++; }

  // ================= Passo de simulação =================
  step(inputs: Map<number, PlayerInput>) {
    this.tick++;
    this.time += DT;
    this.updateDyn();
    for (const p of this.players) { p.px = p.x; p.py = p.y; }
    for (const p of this.players) {
      if (!p.alive) continue;
      const inp = p.isBot ? botInput(this, p, this.bots.get(p.id)!) : (inputs.get(p.id) ?? emptyInput());
      this.updatePlayer(p, inp);
    }
    for (const pr of this.projectiles) { pr.px = pr.x; pr.py = pr.y; }
    this.updateProjectiles();
    this.updateEffects();
    for (const s of this.map.shrines) s.cooldown = Math.max(0, s.cooldown - DT);
    this.updateZone();
    this.projectiles = this.projectiles.filter((p) => !p.dead);
    this.effects = this.effects.filter((e) => !e.dead);
    this.pickups = this.pickups.filter((p) => !p.dead);
  }

  /** Recalcula alturas dinâmicas de visão e a lista de sólidos dinâmicos. */
  private updateDyn() {
    const m = this.map;
    m.dynH.fill(0);
    this.solids.length = 0;
    for (const e of this.effects) {
      if (e.dead) continue;
      if (e.kind === 'wall' || e.kind === 'pillar') {
        this.solids.push(e);
        const tx = Math.floor(e.x), ty = Math.floor(e.y);
        if (m.inBounds(tx, ty)) { const i = m.idx(tx, ty); m.dynH[i] = Math.max(m.dynH[i], 2); }
      } else if (e.kind === 'steam' || e.kind === 'dust') {
        const h = 3 * Math.min(1, e.life / 1.0);
        const r = e.r;
        for (let ty = Math.floor(e.y - r); ty <= Math.floor(e.y + r); ty++) for (let tx = Math.floor(e.x - r); tx <= Math.floor(e.x + r); tx++) {
          if (!m.inBounds(tx, ty)) continue;
          if (Math.hypot(tx + 0.5 - e.x, ty + 0.5 - e.y) > r) continue;
          const i = m.idx(tx, ty);
          m.dynH[i] = Math.max(m.dynH[i], h);
        }
      }
    }
  }

  // ================= Jogadores =================
  private updatePlayer(p: Player, inp: PlayerInput) {
    for (const k in p.cd) if (p.cd[k] > 0) p.cd[k] = Math.max(0, p.cd[k] - DT);
    for (const k in p.ammo) {
      const def = ABILITIES[k];
      if (p.ammo[k] >= def.charges!) continue;
      p.ammoT[k] -= DT;
      if (p.ammoT[k] <= 0) { p.ammo[k]++; p.ammoT[k] += def.recharge!; }
    }
    p.castSlowT = Math.max(0, p.castSlowT - DT);
    p.slow = Math.max(0, p.slow - DT);
    p.stun = Math.max(0, p.stun - DT);
    p.wet = Math.max(0, p.wet - DT);
    p.idleT += DT;

    if (inp.swapElement && p.secondary) p.active = p.active === p.primary ? p.secondary : p.primary;
    const known = p.techs[p.active];
    if (inp.selectTech >= 0 && inp.selectTech < known.length) p.sel[p.active] = inp.selectTech;
    if (inp.cycleTech) p.sel[p.active] = (p.sel[p.active] + inp.cycleTech + known.length) % known.length;
    p.facing = Math.atan2(inp.aimY - p.y, inp.aimX - p.x);

    if (p.stun <= 0) {
      const kit = KIT[p.active];
      if (inp.ult) this.tryCast(p, kit.ult, inp);
      if (inp.dash) this.tryCast(p, kit.dash, inp);
      if (inp.tech) this.tryCast(p, known[p.sel[p.active]], inp);
      if (inp.basic) this.tryCast(p, kit.basic, inp);
    }

    // Movimento
    let mx = inp.moveX, my = inp.moveY;
    const ml = Math.hypot(mx, my);
    if (ml > 1) { mx /= ml; my /= ml; }
    if (p.pillarId && ml > 0.2) this.leavePillar(p);
    if (p.stun > 0 || p.pillarId) { mx = 0; my = 0; }
    const airborne = p.elev > 0.3 && !p.pillarId;
    let speed = PLAYER_SPEED;
    let onIce = false;
    if (!airborne) {
      if (this.map.groundAt(p.x, p.y) === G_WATER) speed *= p.active === 'water' ? 1.15 : 0.72;
      for (const e of this.effects) {
        if (e.dead) continue;
        if (e.kind !== 'mud' && e.kind !== 'ice' && e.kind !== 'puddle') continue;
        if (Math.hypot(e.x - p.x, e.y - p.y) > e.r) continue;
        if (e.kind === 'mud') speed *= 0.55;
        else if (e.kind === 'ice') { speed *= 1.35; onIce = true; }
        else { p.wet = Math.max(p.wet, 0.5); p.burn = 0; if (p.active === 'water') speed *= 1.12; }
      }
    } else speed *= 1.25;
    if (p.slow > 0) speed *= 0.55;
    if (p.castSlowT > 0 && !airborne) speed *= CAST_SLOW_MUL;
    if (p.active === 'air') speed *= 1.05;
    const acc = onIce ? 0.07 : 0.45;
    p.vx += (mx * speed - p.vx) * acc;
    p.vy += (my * speed - p.vy) * acc;
    let dx = (p.vx + p.kbX) * DT, dy = (p.vy + p.kbY) * DT;
    if (p.dashT > 0) {
      dx = p.dashVX * DT; dy = p.dashVY * DT;
      p.dashT -= DT;
      this.dashTrail(p);
    }
    p.kbX *= 0.84; p.kbY *= 0.84;
    if (Math.abs(p.kbX) < 0.05) p.kbX = 0;
    if (Math.abs(p.kbY) < 0.05) p.kbY = 0;
    if (!p.pillarId) this.moveCircle(p, dx, dy);
    p.moving = ml > 0.1;
    if (p.moving) p.idleT = 0;

    if (p.airT > 0) {
      p.airT = Math.max(0, p.airT - DT);
      p.elev = AIR_LIFT_HEIGHT * Math.sin(Math.PI * (1 - p.airT / p.airDur));
      if (p.airT === 0) p.elev = 0;
    }

    // Estados
    if (p.burn > 0) {
      p.burn = Math.max(0, p.burn - DT);
      this.damage(p, BURN_DPS * DT, null, 'fire', true);
      if (!p.alive) return;
    }
    if (p.healT > 0) { p.healT = Math.max(0, p.healT - DT); p.hp = Math.min(MAX_HP, p.hp + 10 * DT); }
    let regen = p.idleT > 0.6 ? CHI_REGEN_STILL : CHI_REGEN;
    if (p.level >= 2) regen *= 1.2;
    p.chi = Math.min(MAX_CHI, p.chi + regen * DT);

    // Zona
    const z = this.zone;
    if (Math.hypot(p.x - z.x, p.y - z.y) > z.r) {
      let dps = z.dps;
      if (z.element === 'earth') dps *= 1.3;
      if (z.element === 'fire') p.burn = Math.max(p.burn, 0.5);
      if (z.element === 'water') p.slow = Math.max(p.slow, 0.3);
      if (z.element === 'air') p.chi = Math.max(0, p.chi - 15 * DT);
      this.damage(p, dps * DT, null, z.element, true);
      if (!p.alive) return;
    }

    this.updatePickupsFor(p, inp);
    this.updateShrineFor(p);
  }

  private tryCast(p: Player, id: string, inp: PlayerInput): boolean {
    const def = ABILITIES[id];
    if (!def) return false;
    if ((p.cd[id] ?? 0) > 0 || p.chi < def.chi) return false;
    if (def.slot === 'ult' && p.level < 3) return false;
    if (def.charges) {
      const n = ammoOf(p, id);
      if (n <= 0) return false;
      if (n >= def.charges) p.ammoT[id] = def.recharge!; // começa a recarregar ao sair do cheio
      p.ammo[id] = n - 1;
    }
    p.chi -= def.chi;
    p.cd[id] = def.cd;
    if (def.slot === 'basic') p.castSlowT = Math.max(p.castSlowT, CAST_SLOW_BASIC);
    else if (def.slot === 'tech') p.castSlowT = Math.max(p.castSlowT, CAST_SLOW_TECH);
    p.idleT = 0;
    const ang = Math.atan2(inp.aimY - p.y, inp.aimX - p.x);
    def.cast(this, p, ang, inp.aimX, inp.aimY);
    this.emit({ type: 'cast', who: p.id, ability: id, element: def.element, x: p.x, y: p.y, angle: ang });
    return true;
  }

  // ================= Colisão =================
  blockedAt(x: number, y: number, r: number, ignoreId: number): boolean {
    const m = this.map;
    for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++) for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
      if (!m.isBlocked(tx, ty)) continue;
      const cx = Math.max(tx, Math.min(x, tx + 1)), cy = Math.max(ty, Math.min(y, ty + 1));
      if ((cx - x) ** 2 + (cy - y) ** 2 < r * r) return true;
    }
    for (const e of this.solids) {
      if (e.dead || e.id === ignoreId) continue;
      if ((e.x - x) ** 2 + (e.y - y) ** 2 < (e.r + r) ** 2) return true;
    }
    return false;
  }

  private moveCircle(p: Player, dx: number, dy: number) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.15));
    const sx = dx / steps, sy = dy / steps;
    for (let i = 0; i < steps; i++) {
      if (!this.blockedAt(p.x + sx, p.y, PLAYER_RADIUS, p.pillarId)) p.x += sx;
      else { p.vx *= 0.3; p.kbX *= -0.3; }
      if (!this.blockedAt(p.x, p.y + sy, PLAYER_RADIUS, p.pillarId)) p.y += sy;
      else { p.vy *= 0.3; p.kbY *= -0.3; }
    }
    const S = this.map.size;
    p.x = Math.max(0.5, Math.min(S - 0.5, p.x));
    p.y = Math.max(0.5, Math.min(S - 0.5, p.y));
  }

  /** Empurra jogadores para fora de um círculo recém-criado (muralha, pilar). */
  pushOut(x: number, y: number, r: number, exceptId: number) {
    for (const p of this.players) {
      if (!p.alive || p.id === exceptId) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      const min = r + PLAYER_RADIUS + 0.02;
      if (d >= min) continue;
      const a = d > 0.001 ? Math.atan2(p.y - y, p.x - x) : this.rng.range(0, Math.PI * 2);
      const nx = x + Math.cos(a) * min, ny = y + Math.sin(a) * min;
      if (!this.blockedAt(nx, ny, PLAYER_RADIUS, -1)) { p.x = nx; p.y = ny; }
    }
  }

  // ================= Utilidades usadas pelas habilidades =================
  dashAngle(p: Player, aimAng: number): number {
    return Math.hypot(p.vx, p.vy) > 0.5 ? Math.atan2(p.vy, p.vx) : aimAng;
  }

  startDash(p: Player, ang: number, dist: number, dur: number, trail: string) {
    if (p.pillarId) this.leavePillar(p);
    p.dashT = dur;
    p.dashVX = Math.cos(ang) * dist / dur;
    p.dashVY = Math.sin(ang) * dist / dur;
    p.dashTrail = trail;
    p.burn = trail === 'water' ? 0 : p.burn;
  }

  private dashTrail(p: Player) {
    if (this.tick % 2 !== 0) return;
    if (p.dashTrail === 'fire') this.spawnFire(p.x, p.y, 0.45, 1.6, p.id);
    else if (p.dashTrail === 'water') this.spawnPuddle(p.x, p.y, 0.5, 5, p.id);
    else if (p.dashTrail === 'earth') {
      this.areaHit(p.x, p.y, 1.1, p.id, (t) => {
        const a = Math.atan2(t.y - p.y, t.x - p.x);
        this.knock(t, Math.cos(a), Math.sin(a), 6);
      });
      if (this.tick % 4 === 0) this.spawnEffect('rubble', p.x, p.y, 0.6, 3, p.id);
    }
  }

  leavePillar(p: Player) {
    const e = this.effects.find((x) => x.id === p.pillarId);
    if (e) { e.dead = true; this.spawnEffect('rubble', e.x, e.y, 0.8, 4, p.id); }
    p.pillarId = 0;
    p.elev = 0;
  }

  spawnProjectile(p: Player, kind: string, element: Element, ang: number, speed: number, r: number, dmg: number, knock: number, range: number, pierce = false) {
    const life = range / speed;
    const off = 0.35;
    this.projectiles.push({
      id: this.newId(), owner: p.id, element, kind,
      x: p.x + Math.cos(ang) * off, y: p.y + Math.sin(ang) * off, px: p.x, py: p.y,
      vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
      r, dmg, knock, life, maxLife: life, pierce, hit: new Set(), dead: false,
    });
  }

  spawnEffect(kind: EffectKind, x: number, y: number, r: number, life: number, owner: number): Effect {
    const e: Effect = { id: this.newId(), kind, x, y, r, life, maxLife: life, owner, hp: 0, vx: 0, vy: 0, angle: 0, t: 0, data: 0, hit: null, dead: false };
    this.effects.push(e);
    return e;
  }

  effectsIn(x: number, y: number, r: number, kind: EffectKind): Effect[] {
    return this.effects.filter((e) => !e.dead && e.kind === kind && Math.hypot(e.x - x, e.y - y) < r + e.r);
  }

  isWetGround(x: number, y: number): boolean {
    return this.map.groundAt(x, y) === G_WATER || this.effectsIn(x, y, 0, 'puddle').length > 0;
  }

  spawnFire(x: number, y: number, r: number, life: number, owner: number): Effect | null {
    if (this.map.groundAt(x, y) === G_WATER) { this.steam(x, y, 1.2, 3); return null; }
    const pud = this.effectsIn(x, y, r, 'puddle');
    if (pud.length) {
      for (const e of pud) e.dead = true;
      this.steam(x, y, 2.0, 5);
      return null;
    }
    this.fireTouch(x, y, owner);
    if (this.effects.length > MAX_EFFECTS) return null;
    const e = this.spawnEffect('fire', x, y, r, life, owner);
    e.t = 0.25;
    return e;
  }

  spawnPuddle(x: number, y: number, r: number, life: number, owner: number) {
    if (this.map.groundAt(x, y) === G_WATER) return;
    const fires = this.effectsIn(x, y, r, 'fire');
    if (fires.length) {
      for (const f of fires) f.dead = true;
      this.steam(x, y, 1.6, 4);
      return;
    }
    const near = this.effectsIn(x, y, r * 0.5, 'puddle');
    if (near.length) { near[0].life = Math.max(near[0].life, life); return; }
    if (this.effects.length > MAX_EFFECTS) return;
    this.spawnEffect('puddle', x, y, r, life, owner);
  }

  steam(x: number, y: number, r: number, life: number) {
    const ex = this.effectsIn(x, y, 0.5, 'steam');
    if (ex.length) { ex[0].life = Math.max(ex[0].life, life); ex[0].r = Math.max(ex[0].r, r); return; }
    this.spawnEffect('steam', x, y, r, life, -1);
    this.emit({ type: 'combo', kind: 'steam', x, y });
  }

  /** Fogo tocando um ponto: queima arbusto, evapora poça. */
  fireTouch(x: number, y: number, owner: number) {
    const tx = Math.floor(x), ty = Math.floor(y);
    const m = this.map;
    if (!m.inBounds(tx, ty)) return;
    const oid = m.objAt[m.idx(tx, ty)];
    if (oid >= 0 && m.objects[oid].kind === 'bush' && m.objects[oid].alive) {
      m.removeObject(oid);
      this.emit({ type: 'burnObj', objId: oid });
      if (this.effects.length < MAX_EFFECTS) { const e = this.spawnEffect('fire', tx + 0.5, ty + 0.5, 0.7, 3.5, owner); e.t = 0.25; }
    } else if (m.ground[m.idx(tx, ty)] === 0 && this.rng.chance(0.3)) {
      m.setGround(tx, ty, 5);
    }
  }

  coneHit(p: Player, ang: number, half: number, range: number, fn: (t: Player, d: number) => void) {
    for (const t of this.players) {
      if (!t.alive || t.id === p.id) continue;
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      if (d > range + PLAYER_RADIUS) continue;
      let da = Math.atan2(t.y - p.y, t.x - p.x) - ang;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      if (Math.abs(da) > half && d > 0.6) continue;
      if (!sightClear(this.map, p.x, p.y, 1, t.x, t.y, 1)) continue;
      fn(t, d);
    }
  }

  lineHit(p: Player, ang: number, range: number, width: number, fn: (t: Player) => void) {
    const ux = Math.cos(ang), uy = Math.sin(ang);
    for (const t of this.players) {
      if (!t.alive || t.id === p.id) continue;
      const rx = t.x - p.x, ry = t.y - p.y;
      const along = rx * ux + ry * uy;
      if (along < 0 || along > range) continue;
      const perp = Math.abs(rx * uy - ry * ux);
      if (perp > width + PLAYER_RADIUS) continue;
      if (!sightClear(this.map, p.x, p.y, 1, t.x, t.y, 1)) continue;
      fn(t);
    }
  }

  areaHit(x: number, y: number, r: number, exceptId: number, fn: (t: Player) => void) {
    for (const t of this.players) {
      if (!t.alive || t.id === exceptId) continue;
      if (Math.hypot(t.x - x, t.y - y) <= r + PLAYER_RADIUS) fn(t);
    }
  }

  knock(t: Player, dx: number, dy: number, force: number) {
    if (t.pillarId) { if (force > 5) this.leavePillar(t); else return; }
    const l = Math.hypot(dx, dy) || 1;
    t.kbX += (dx / l) * force;
    t.kbY += (dy / l) * force;
  }

  damage(t: Player, amount: number, src: Player | null, element: Element, silent = false) {
    if (!t.alive || amount <= 0) return;
    const amt = amount;
    t.hp -= amt;
    if (src && src.id !== t.id) {
      t.lastHitBy = src.id; t.lastHitAt = this.time;
      src.damage += amt;
      this.addXp(src, amt * 0.4);
    }
    if (!silent) this.emit({ type: 'hit', x: t.x, y: t.y, amount: Math.round(amt), element, target: t.id, source: src ? src.id : -1 });
    if (t.hp <= 0) this.kill(t, src, element);
  }

  private kill(t: Player, src: Player | null, element: Element | null) {
    t.alive = false;
    t.hp = 0;
    t.placement = this.aliveCount;
    this.aliveCount--;
    if (t.pillarId) this.leavePillar(t);
    let killer = src;
    if ((!killer || killer.id === t.id) && t.lastHitBy >= 0 && this.time - t.lastHitAt < 8) killer = this.players[t.lastHitBy];
    if (killer && killer.id !== t.id && killer.alive) {
      killer.kills++;
      this.addXp(killer, 45);
      killer.hp = Math.min(MAX_HP, killer.hp + KILL_HEAL);
    }
    this.addPickup('herb', null, null, t.x + 0.4, t.y);
    this.addPickup('element', t.primary, null, t.x - 0.4, t.y);
    this.emit({ type: 'kill', killer: killer && killer.id !== t.id ? killer.id : -1, victim: t.id, element });
    if (this.aliveCount <= 1 && !this.over) {
      this.over = true;
      const w = this.players.find((p) => p.alive);
      if (w) { this.winnerId = w.id; w.placement = 1; }
    }
  }

  addXp(p: Player, amt: number) {
    p.xp += amt;
    while (p.level < 3 && p.xp >= MASTERY_XP[p.level]) {
      p.level++;
      this.emit({ type: 'levelUp', who: p.id, level: p.level });
    }
  }

  gust(p: Player, a: number) {
    const range = 4.6, half = 0.6;
    const inCone = (x: number, y: number, extra = 0) => {
      const d = Math.hypot(x - p.x, y - p.y);
      if (d > range + extra) return false;
      let da = Math.atan2(y - p.y, x - p.x) - a;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      return Math.abs(da) <= half || d < 0.8;
    };
    this.coneHit(p, a, half, range, (t) => {
      this.damage(t, 10, p, 'air');
      const ang = Math.atan2(t.y - p.y, t.x - p.x);
      this.knock(t, Math.cos(ang), Math.sin(ang), 11);
    });
    for (const pr of this.projectiles) {
      if (pr.dead || pr.owner === p.id || !inCone(pr.x, pr.y, pr.r)) continue;
      const sp = Math.hypot(pr.vx, pr.vy);
      pr.vx = Math.cos(a) * sp; pr.vy = Math.sin(a) * sp;
      pr.owner = p.id; pr.hit.clear(); pr.life = pr.maxLife;
      this.emit({ type: 'combo', kind: 'deflect', x: pr.x, y: pr.y });
    }
    const spawnFires: [number, number][] = [];
    for (const e of this.effects) {
      if (e.dead || !inCone(e.x, e.y, e.r)) continue;
      if (e.kind === 'fire') spawnFires.push([e.x + Math.cos(a) * 1.6, e.y + Math.sin(a) * 1.6]);
      else if (e.kind === 'puddle') { e.kind = 'ice'; e.life = Math.max(e.life, 7); e.maxLife = e.life; this.emit({ type: 'combo', kind: 'ice', x: e.x, y: e.y }); }
      else if (e.kind === 'steam' || e.kind === 'dust') { e.life = Math.min(e.life, 0.3); }
      else if (e.kind === 'rubble') { e.dead = true; this.spawnEffect('dust', e.x + Math.cos(a), e.y + Math.sin(a), Math.max(2, e.r), 6, p.id); this.emit({ type: 'combo', kind: 'dust', x: e.x, y: e.y }); }
    }
    for (const [x, y] of spawnFires.slice(0, 6)) {
      if (this.map.isBlocked(Math.floor(x), Math.floor(y))) continue;
      this.spawnFire(x, y, 0.7, 3.5, p.id);
    }
    if (spawnFires.length) this.emit({ type: 'combo', kind: 'firespread', x: spawnFires[0][0], y: spawnFires[0][1] });
  }

  // ================= Projéteis =================
  private updateProjectiles() {
    const m = this.map;
    for (const pr of this.projectiles) {
      if (pr.dead) continue;
      const subs = 2;
      for (let s = 0; s < subs && !pr.dead; s++) {
        const ox = pr.x, oy = pr.y;
        pr.x += (pr.vx * DT) / subs;
        pr.y += (pr.vy * DT) / subs;
        const tx = Math.floor(pr.x), ty = Math.floor(pr.y);
        if (!m.inBounds(tx, ty)) { pr.dead = true; break; }
        if (m.isBlocked(tx, ty)) { this.impact(pr, ox, oy); break; }
        for (const e of this.solids) {
          if (e.dead || Math.hypot(e.x - pr.x, e.y - pr.y) > e.r + pr.r) continue;
          if (e.kind === 'pillar' && this.players.some((p) => p.pillarId === e.id && p.id === pr.owner)) continue;
          e.hp -= pr.dmg * (pr.element === 'earth' ? 2 : 1) * (pr.pierce ? 3 : 1);
          this.impact(pr, ox, oy);
          break;
        }
        if (pr.dead) break;
        for (const t of this.players) {
          if (!t.alive || t.id === pr.owner || pr.hit.has(t.id)) continue;
          if (segCircle(ox, oy, pr.x, pr.y, t.x, t.y, pr.r + PLAYER_RADIUS)) {
            pr.hit.add(t.id);
            const src = this.players[pr.owner] ?? null;
            this.damage(t, pr.dmg, src, pr.element);
            this.knock(t, pr.vx, pr.vy, pr.knock);
            const gain = ABILITIES[pr.kind]?.gain;
            if (gain && src && src.alive) src.chi = Math.min(MAX_CHI, src.chi + gain);
            if (pr.element === 'fire') t.burn = Math.max(t.burn, FIREBALL_BURN);
            if (pr.element === 'water') { t.burn = 0; t.wet = 1; }
            if (!pr.pierce) { this.impact(pr, pr.x, pr.y); break; }
          }
        }
      }
      if (pr.dead) continue;
      // Interações elementais em voo
      if (pr.element === 'fire') {
        const pud = this.effectsIn(pr.x, pr.y, pr.r, 'puddle');
        if (pud.length) { pud[0].dead = true; this.steam(pud[0].x, pud[0].y, 1.8, 4.5); pr.dead = true; continue; }
      } else if (pr.element === 'water') {
        for (const f of this.effectsIn(pr.x, pr.y, pr.r, 'fire')) { f.dead = true; this.steam(f.x, f.y, 1.2, 3); if (!pr.pierce) pr.dead = true; }
        if (pr.pierce && this.tick % 4 === 0) this.spawnPuddle(pr.x, pr.y, pr.r * 0.8, 6, pr.owner);
        if (pr.dead) continue;
      }
      pr.life -= DT;
      if (pr.life <= 0) this.impact(pr, pr.x, pr.y);
    }
  }

  private impact(pr: Projectile, x: number, y: number) {
    pr.dead = true;
    pr.x = x; pr.y = y;
    if (pr.kind === 'fireball') this.fireTouch(x, y, pr.owner);
    else if (pr.kind === 'water_bolt') this.spawnPuddle(x, y, 0.6, 7, pr.owner);
    else if (pr.kind === 'wave' || pr.kind === 'tsunami') this.spawnPuddle(x, y, pr.r, 7, pr.owner);
    else if (pr.kind === 'rock' && this.effects.length < MAX_EFFECTS) this.spawnEffect('rubble', x, y, 0.6, 4, pr.owner);
    this.emit({ type: 'impact', kind: pr.kind, element: pr.element, x, y });
  }

  // ================= Efeitos =================
  private updateEffects() {
    const m = this.map;
    const n = this.effects.length;
    for (let i = 0; i < n; i++) {
      const e = this.effects[i];
      if (e.dead) continue;
      e.life -= DT;
      const owner = this.players[e.owner] ?? null;
      switch (e.kind) {
        case 'fire': {
          e.t += DT;
          if (e.t >= 0.5) {
            e.t -= 0.5;
            this.areaHit(e.x, e.y, e.r, e.owner, (t) => {
              if (t.elev > 0.3) return;
              this.damage(t, 7, owner, 'fire');
              t.burn = Math.max(t.burn, 2);
            });
            if (this.rng.chance(0.25)) {
              const tx = Math.floor(e.x + this.rng.range(-1.5, 1.5)), ty = Math.floor(e.y + this.rng.range(-1.5, 1.5));
              if (m.bush[m.idx(Math.max(0, tx), Math.max(0, ty))]) this.fireTouch(tx + 0.5, ty + 0.5, e.owner);
            }
          }
          break;
        }
        case 'wall': case 'pillar':
          if (e.hp <= 0 || e.life <= 0) {
            e.dead = true;
            this.spawnEffect('rubble', e.x, e.y, 0.7, 4, e.owner);
            if (e.kind === 'pillar') { const p = this.players.find((q) => q.pillarId === e.id); if (p) { p.pillarId = 0; p.elev = 0; } }
          }
          break;
        case 'tornado': {
          e.x += e.vx * DT; e.y += e.vy * DT;
          if (m.isBlocked(Math.floor(e.x), Math.floor(e.y))) { e.vx *= -0.6; e.vy *= -0.6; e.x += e.vx * DT * 2; e.y += e.vy * DT * 2; }
          if (e.data === 0 && this.effectsIn(e.x, e.y, e.r * 0.6, 'fire').length) { e.data = 1; e.r = 1.4; this.emit({ type: 'combo', kind: 'firetornado', x: e.x, y: e.y }); }
          if (e.data === 1 && this.tick % 6 === 0) this.fireTouch(e.x, e.y, e.owner);
          for (const r of this.effectsIn(e.x, e.y, e.r * 0.5, 'rubble')) { r.dead = true; this.spawnEffect('dust', r.x, r.y, 2.2, 5, e.owner); }
          this.areaHit(e.x, e.y, e.r * 1.7, e.owner, (t) => {
            const d = Math.hypot(e.x - t.x, e.y - t.y) || 1;
            t.kbX += ((e.x - t.x) / d) * 0.9; t.kbY += ((e.y - t.y) / d) * 0.9;
          });
          e.t += DT;
          if (e.t >= 0.5) {
            e.t -= 0.5;
            this.areaHit(e.x, e.y, e.r, e.owner, (t) => {
              this.damage(t, e.data ? 12 : 7, owner, e.data ? 'fire' : 'air');
              if (e.data) t.burn = Math.max(t.burn, 2);
            });
          }
          break;
        }
        case 'cyclone': {
          if (!owner || !owner.alive) { e.dead = true; break; }
          e.x = owner.x; e.y = owner.y;
          for (const pr of this.projectiles) {
            if (!pr.dead && pr.owner !== e.owner && Math.hypot(pr.x - e.x, pr.y - e.y) < e.r) { pr.dead = true; this.emit({ type: 'combo', kind: 'deflect', x: pr.x, y: pr.y }); }
          }
          e.t += DT;
          if (e.t >= 0.4) {
            e.t -= 0.4;
            this.areaHit(e.x, e.y, e.r, e.owner, (t) => {
              this.damage(t, 9, owner, 'air');
              const a = Math.atan2(t.y - e.y, t.x - e.x);
              this.knock(t, Math.cos(a), Math.sin(a), 7);
            });
          }
          break;
        }
        case 'meteor':
          if (e.life <= 0) {
            e.dead = true;
            this.areaHit(e.x, e.y, e.r, -1, (t) => {
              if (t.elev > 0.3 && !t.pillarId) return;
              this.damage(t, 34, owner, 'fire');
              t.burn = Math.max(t.burn, 3);
              const a = Math.atan2(t.y - e.y, t.x - e.x);
              this.knock(t, Math.cos(a), Math.sin(a), 6);
            });
            for (const s of this.solids) if (Math.hypot(s.x - e.x, s.y - e.y) < e.r + s.r) s.hp -= 60;
            this.spawnFire(e.x, e.y, 1.1, 4, e.owner);
            for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; this.fireTouch(e.x + Math.cos(a) * 1.3, e.y + Math.sin(a) * 1.3, e.owner); }
            this.spawnEffect('rubble', e.x, e.y, 1.6, 6, e.owner);
            this.emit({ type: 'impact', kind: 'meteor', element: 'fire', x: e.x, y: e.y });
          }
          break;
        case 'ring': {
          e.t += DT;
          const k = Math.min(1, e.t / 0.6);
          e.r = e.data * k;
          this.areaHit(e.x, e.y, e.r, -1, (t) => {
            if (e.hit!.has(t.id)) return;
            e.hit!.add(t.id);
            this.damage(t, 30, owner, 'fire');
            t.burn = Math.max(t.burn, 3);
            const a = Math.atan2(t.y - e.y, t.x - e.x);
            this.knock(t, Math.cos(a), Math.sin(a), 6);
          });
          if (k >= 1) {
            e.dead = true;
            for (let j = 0; j < 12; j++) {
              const a = (j / 12) * Math.PI * 2;
              const x = e.x + Math.cos(a) * e.data, y = e.y + Math.sin(a) * e.data;
              if (!m.isBlocked(Math.floor(x), Math.floor(y))) this.spawnFire(x, y, 0.7, 4, e.owner);
            }
          }
          break;
        }
        case 'fissure': {
          e.t += DT;
          while (e.data < Math.min(11, e.t * 18)) {
            e.data += 0.7;
            const x = e.x + Math.cos(e.angle) * e.data, y = e.y + Math.sin(e.angle) * e.data;
            if (m.isBlocked(Math.floor(x), Math.floor(y))) { e.data = 99; break; }
            this.emit({ type: 'spike', x, y });
            this.areaHit(x, y, 0.95, -1, (t) => {
              if (e.hit!.has(t.id)) return;
              e.hit!.add(t.id);
              this.damage(t, 36, owner, 'earth');
              t.stun = Math.max(t.stun, 1);
            });
            for (const s of this.solids) if (Math.hypot(s.x - x, s.y - y) < s.r + 0.6) s.hp -= 80;
            if (Math.round(e.data / 0.7) % 2 === 0) this.spawnEffect('rubble', x, y, 0.8, 6, e.owner);
          }
          if (e.data >= 11) e.life = Math.min(e.life, 0.3);
          break;
        }
        default: break;
      }
      if (e.life <= 0) e.dead = true;
    }
  }

  // ================= Itens e santuários =================
  addPickup(kind: Pickup['kind'], element: Element | null, tech: string | null, x: number, y: number) {
    this.pickups.push({ id: this.newId(), kind, element, tech, x, y, dead: false });
  }

  private updatePickupsFor(p: Player, inp: PlayerInput) {
    if (p.elev > 0.3) return;
    for (const pk of this.pickups) {
      if (pk.dead || Math.hypot(pk.x - p.x, pk.y - p.y) > 0.75) continue;
      switch (pk.kind) {
        case 'herb':
          if (p.hp >= MAX_HP) break;
          p.hp = Math.min(MAX_HP, p.hp + 30); pk.dead = true;
          this.emit({ type: 'pickup', who: p.id, label: '+30 vida' });
          break;
        case 'chi':
          if (p.chi >= MAX_CHI - 1) break;
          p.chi = Math.min(MAX_CHI, p.chi + 45); pk.dead = true;
          this.emit({ type: 'pickup', who: p.id, label: '+45 chi' });
          break;
        case 'tech': {
          const el = pk.element!;
          if (el !== p.primary && el !== p.secondary) break;
          pk.dead = true;
          if (!p.techs[el].includes(pk.tech!)) {
            p.techs[el].push(pk.tech!);
            this.emit({ type: 'pickup', who: p.id, label: `Técnica: ${ABILITIES[pk.tech!].name}` });
          } else { this.addXp(p, 12); this.emit({ type: 'pickup', who: p.id, label: '+12 maestria' }); }
          break;
        }
        case 'element': {
          const el = pk.element!;
          if (el === p.primary || el === p.secondary) {
            pk.dead = true; this.addXp(p, 15);
            this.emit({ type: 'pickup', who: p.id, label: '+15 maestria' });
          } else if (!p.secondary) {
            pk.dead = true; p.secondary = el;
            this.emit({ type: 'pickup', who: p.id, label: `Novo elemento: ${ELEMENT_NAME[el]}` });
          } else if (inp.interact) {
            const old = p.secondary;
            p.secondary = el;
            if (p.active === old) p.active = el;
            pk.element = old;
            this.emit({ type: 'pickup', who: p.id, label: `Trocou ${ELEMENT_NAME[old]} por ${ELEMENT_NAME[el]}` });
          }
          break;
        }
      }
    }
  }

  private updateShrineFor(p: Player) {
    const s = this.map.shrines.find((s) => s.cooldown <= 0 && Math.hypot(s.x - p.x, s.y - p.y) < 1.8);
    if (!s || p.moving || p.elev > 0.3) { p.shrineT = 0; return; }
    p.shrineT += DT;
    if (p.shrineT >= 2.5) {
      p.shrineT = 0;
      s.cooldown = 75;
      this.addXp(p, 35);
      p.chi = MAX_CHI;
      p.hp = Math.min(MAX_HP, p.hp + 20);
      this.emit({ type: 'shrine', who: p.id, x: s.x, y: s.y });
    }
  }

  // ================= Zona =================
  private chooseZoneTarget() {
    const z = this.zone;
    const ph = ZONE_PHASES[Math.min(z.phase, ZONE_PHASES.length - 1)];
    const S = this.map.size;
    const maxOff = Math.max(0, Math.min(z.r, S * 0.5) - ph.r) * 0.9;
    const a = this.rng.range(0, Math.PI * 2), d = this.rng.range(0, maxOff);
    z.tr = ph.r;
    z.tx = Math.max(ph.r + 4, Math.min(S - ph.r - 4, z.x + Math.cos(a) * d));
    z.ty = Math.max(ph.r + 4, Math.min(S - ph.r - 4, z.y + Math.sin(a) * d));
  }

  private updateZone() {
    const z = this.zone;
    if (z.done) return;
    z.timer -= DT;
    const ph = ZONE_PHASES[z.phase];
    if (z.shrinking) {
      const k = 1 - Math.max(0, z.timer) / ph.shrink;
      z.x = z.fx + (z.tx - z.fx) * k;
      z.y = z.fy + (z.ty - z.fy) * k;
      z.r = z.fr + (z.tr - z.fr) * k;
      if (z.timer <= 0) {
        z.phase++;
        z.shrinking = false;
        if (z.phase >= ZONE_PHASES.length) { z.done = true; return; }
        z.timer = ZONE_PHASES[z.phase].wait;
        z.element = this.rng.pick(ELEMENTS.filter((e) => e !== z.element));
        this.chooseZoneTarget();
        this.emit({ type: 'zone', phase: z.phase, element: z.element });
      }
    } else if (z.timer <= 0) {
      z.shrinking = true;
      z.timer = ph.shrink;
      z.fx = z.x; z.fy = z.y; z.fr = z.r;
      z.dps = ph.dps;
      this.emit({ type: 'zone', phase: z.phase, element: z.element });
    }
  }

  // ================= Visão =================
  eyeHeight(p: Player) { return this.map.heightAt(p.x, p.y) + p.elev + EYE_HEIGHT; }

  /** Visão entre jogadores: usada pelos bots e pelo cliente (o servidor só enviaria o que é visível). */
  canSee(v: Player, t: Player): boolean {
    if (v.id === t.id) return true;
    const d = Math.hypot(t.x - v.x, t.y - v.y);
    if (d > VIEW_RADIUS) return false;
    if (t.burn > 0) return true;
    if (t.elev < 0.3 && this.map.bushAt(t.x, t.y) && d > BUSH_REVEAL_DIST) return false;
    const th = this.map.heightAt(t.x, t.y) + t.elev + BODY_HEIGHT;
    return sightClear(this.map, v.x, v.y, this.eyeHeight(v), t.x, t.y, th);
  }
}

function segCircle(x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, r: number): boolean {
  const dx = x1 - x0, dy = y1 - y0;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((cx - x0) * dx + (cy - y0) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const px = x0 + dx * t - cx, py = y0 + dy * t - cy;
  return px * px + py * py <= r * r;
}
