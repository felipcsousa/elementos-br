import { AlphaFilter, CanvasSource, Container, Matrix, Graphics, Rectangle, Sprite, Text, Texture, type Application } from 'pixi.js';
import { ELEMENT_COLOR } from '../sim/abilities';
import { VIEW_RADIUS } from '../sim/config';
import { VIEW } from './view';
import { computeVisibility } from '../sim/los';
import { B_ASH, B_FOREST, B_GROVE, B_HIGHLAND, B_MARSH, G_WATER, TREE_BAMBOO, TREE_CHERRY, TREE_DEAD, TREE_PINE } from '../sim/map';
import type { Effect, Element, GameEvent, Pickup, Player, Projectile, WorldObject } from '../sim/types';
import type { World } from '../sim/world';
import { GroundPainter } from './ground';
import {
  bushModel, earthWallModel, herbModel, hillModel, lanternModel, pillarModel, playerModel, POSE_CAST, POSE_IDLE, POSE_WALK_A, POSE_WALK_B,
  rockBallModel, rockModel, scrollModel, shrineModel, treeModel, wallModel, wallPostModel,
} from './models';
import { mix, PAL } from './palette';
import { initTextures, Particles, project, TEX, type Cam } from './particles';
import { PU, VPF, VPT } from './scale';
import { Stack } from './stack';
import { bakeStats } from './voxel';

const FOG_HIDDEN = 0.52;
const FOG_FAR = 0.78;
const FOG_RGB = [(PAL.fog >> 16) & 255, (PAL.fog >> 8) & 255, PAL.fog & 255];
/** Personagens um pouco maiores que a escala do cenário, para leitura. */
const PLAYER_SCALE = 1.25;
const WALK_SEQ = [POSE_WALK_A, POSE_IDLE, POSE_WALK_B, POSE_IDLE];
export const UI_FONT = '"Zen Antique Soft", "Hiragino Mincho ProN", Georgia, serif';

interface PView {
  stack: Stack; el: Element; label: Text; shadow: Sprite; alpha: number; elevS: number; castT: number; pose: number; hpS: number; hitT: number;
  /** Rosto suavizado, inclinação atual (mundo, por unidade de altura) e direção do último golpe levado. */
  rot: number; leanX: number; leanY: number; hitX: number; hitY: number;
}
interface EView { kind: string; decal?: Sprite; stack?: Stack; puffs?: Sprite[]; rings?: Container[]; root?: Container; glow?: Sprite }
interface ProjView { sprite?: Sprite; stack?: Stack; glow?: Sprite; core?: Sprite; pool?: Sprite }
interface PickView { stack?: Stack; glow: Sprite; beam?: Sprite }
interface Num { t: Text; x: number; y: number; z: number; life: number; s: number; vx: number }
interface Wave { s: Sprite; life: number; max: number; r0: number; r1: number; a: number }

export class Renderer {
  readonly root = new Container();
  private ground = new Container();
  private decals = new Container();
  private lights = new Container();
  private objs = new Container();
  private fx = new Particles();
  private clouds = new Container();
  private zoneLayer = new Container();
  private post = new Container();
  private ui = new Container();
  private zoneFillG = new Graphics();
  private zonePulseG = new Graphics();
  private zoneRimG = new Graphics();
  private zoneDashG = new Graphics();
  private zoneKey = '';
  private zoneDashKey = '';
  private bars = new Graphics();
  private vignette: Sprite;
  private grade: Sprite;
  private lantern: Sprite;
  private selfRing: Sprite;
  private selfAim: Sprite;
  private waves: Wave[] = [];
  /** Desloca o centro da vista (fração da largura). O menu usa para tirar a cena de baixo do painel. */
  centerBias = 0;

  private painter: GroundPainter;
  private fogCtx!: CanvasRenderingContext2D;
  private fogImg!: ImageData;
  private fogSrc!: CanvasSource;
  private fogCur: Float32Array;
  readonly vis: Uint8Array;

  readonly cam: Cam = { x: 0, y: 0, angle: 0, zoom: 2, W: 800, H: 600, cos: 1, sin: 0, ppt: 32, sx: 0, sy: 0, gy: VIEW.gy, hz: VIEW.hz };
  /** Containers que achatam chão e zona no Y da tela depois da rotação (inclinação). */
  private tiltG = new Container();
  private tiltZ = new Container();
  /** Look-ahead: deslocamento atual da câmera (tiles, mundo) e dica de mira vinda do input (tela, -1..1). */
  private look = { x: 0, y: 0 };
  lookHint: { x: number; y: number; t: number } | null = null;
  /** Rotação em passos: ângulo-alvo e direção do quadro anterior (para detectar o toque). */
  private rotTarget = NaN;
  private rotPrev = 0;
  private shake = 0;
  private objViews = new Map<number, Stack>();
  private hillViews = new Map<number, Stack>();
  private hillTiles: number[] = [];
  private shrineLights = new Map<number, Sprite>();
  private lanternLights = new Map<number, Sprite>();
  private shrineById = new Map<number, World['map']['shrines'][number]>();
  private playerViews = new Map<number, PView>();
  private effectViews = new Map<number, EView>();
  private projViews = new Map<number, ProjView>();
  private pickViews = new Map<number, PickView>();
  private seenIds = new Set<number>();
  private nums: Num[] = [];
  private time = 0;
  private tmp = { x: 0, y: 0 };
  viewerId: number;
  /** Debug: aproxima a câmera (?zoom=2). */
  zoomMul = 1;

  constructor(private app: Application, private world: World) {
    initTextures();
    const S = world.map.size;
    this.vis = new Uint8Array(S * S);
    this.fogCur = new Float32Array(S * S).fill(FOG_FAR);
    this.viewerId = world.humanId;
    this.objs.sortableChildren = true;
    const t0 = performance.now();
    this.painter = new GroundPainter(world.map);
    if (new URLSearchParams(location.search).has('perf')) console.info(`[perf] chão: ${(performance.now() - t0).toFixed(0)} ms`);
    this.ground.addChild(new Sprite(this.painter.texture), this.decals, this.lights);
    this.buildCloudShadows();
    this.buildFog();
    this.zoneLayer.addChild(this.zoneFillG, this.zonePulseG, this.zoneRimG, this.zoneDashG);
    this.ui.addChild(this.bars);
    this.vignette = new Sprite(TEX.vignette);
    // Luz quente em volta de quem a câmera segue, gradação quente/fria e cantos escuros.
    this.lantern = new Sprite(TEX.glow);
    this.lantern.anchor.set(0.5); this.lantern.tint = 0xffc27a; this.lantern.blendMode = 'add'; this.lantern.alpha = 0;
    this.grade = new Sprite(TEX.grade);
    this.grade.blendMode = 'multiply';
    this.post.addChild(this.lantern, this.grade, this.vignette);
    this.selfRing = new Sprite(TEX.foot); this.selfRing.anchor.set(0.5); this.selfRing.visible = false;
    this.selfAim = new Sprite(TEX.chevron); this.selfAim.anchor.set(0.5); this.selfAim.visible = false;
    this.objs.addChild(this.selfRing, this.selfAim);
    this.tiltG.addChild(this.ground); this.tiltZ.addChild(this.zoneLayer);
    this.root.addChild(this.tiltG, this.objs, this.fx.layer, this.clouds, this.tiltZ, this.post, this.ui);
    app.stage.addChild(this.root);
    for (let i = 0; i < S * S; i++) if (world.map.gh[i]) this.hillTiles.push(i);
    // Poças de luz no chão em volta dos santuários
    for (const sh of world.map.shrines) {
      const l = new Sprite(TEX.glow);
      l.anchor.set(0.5); l.tint = 0x7ff3ff; l.blendMode = 'add';
      l.position.set(sh.x * VPT, sh.y * VPT);
      l.scale.set((VPT * 4) / 64);
      this.lights.addChild(l);
      this.shrineLights.set(sh.id, l);
      this.shrineById.set(sh.id, sh);
    }
    // Poça de luz quente em volta de cada lanterna.
    for (const o of world.map.objects) {
      if (o.kind !== 'lantern') continue;
      const l = new Sprite(TEX.glow);
      l.anchor.set(0.5); l.tint = 0xff9838; l.blendMode = 'add';
      l.position.set((o.tx + 0.5) * VPT, (o.ty + 0.5) * VPT);
      l.scale.set((VPT * 5.4) / 64);
      this.lights.addChild(l);
      this.lanternLights.set(o.id, l);
    }
    const h = world.players[this.viewerId];
    this.cam.x = h.x; this.cam.y = h.y;
  }

  destroy() {
    this.app.stage.removeChild(this.root);
    this.root.destroy({ children: true });
    this.painter.destroy();
    this.fogSrc.destroy();
    this.fogCtx.canvas.width = 0;
  }

  /** Repinta o chão no canvas na hora, mas só reenvia a textura (3072², grande) a cada 0,25 s. */
  private groundUploadT = 0;
  private groundPending = false;
  private flushDirtyGround(dt: number) {
    const m = this.world.map;
    this.groundUploadT -= dt;
    if (m.dirtyTiles.length) {
      for (const i of m.dirtyTiles) this.painter.repaint(i % m.size, Math.floor(i / m.size));
      m.dirtyTiles.length = 0;
      this.groundPending = true;
    }
    if (!this.groundPending || this.groundUploadT > 0) return;
    this.groundPending = false;
    this.groundUploadT = 0.25;
    this.painter.update();
  }

  // ---------------- Ambiente ----------------
  /** Sombras de nuvem: manchas largas e suaves que atravessam o chão devagar (ficam sob a névoa). */
  private cloudSh: { s: Sprite; x: number; y: number; r: number }[] = [];
  private buildCloudShadows() {
    for (let i = 0; i < 6; i++) {
      const s = new Sprite(TEX.glow);
      s.anchor.set(0.5); s.tint = 0x0a0c2a; s.alpha = 0.2;
      const r = 5 + (i % 3) * 2;
      s.scale.set((r * 2 * VPT) / 64, (r * 1.4 * VPT) / 64);
      s.rotation = i * 1.1;
      this.ground.addChild(s);
      this.cloudSh.push({ s, x: (i * 37) % 44 - 22, y: (i * 23) % 44 - 22, r });
    }
  }

  /** Vida no cenário, só em volta da câmera e onde o jogador enxerga: nuvens, vaga-lumes, brilho na água, pétalas. */
  private updateAmbient(dt: number) {
    const c = this.cam, m = this.world.map;
    const SPAN = 44;
    for (const cl of this.cloudSh) {
      cl.x += dt * 0.55; cl.y += dt * 0.22;
      // Posição relativa à câmera, dando a volta: as mesmas nuvens servem ao mapa inteiro.
      const wrap = (v: number, o: number) => ((((v - o) % SPAN) + SPAN * 1.5) % SPAN) - SPAN / 2 + o;
      cl.s.position.set(wrap(cl.x, c.x) * VPT, wrap(cl.y, c.y) * VPT);
    }
    for (let k = 0; k < 3; k++) {
      const x = c.x + (Math.random() - 0.5) * 22, y = c.y + (Math.random() - 0.5) * 22;
      if (!this.isTileVisible(x, y)) continue;
      const water = m.ground[m.idx(Math.floor(x), Math.floor(y))] === G_WATER;
      const b = m.biomeAt(x, y);
      if (water) {
        if (Math.random() < dt * 30) this.fx.emit({ x, y, z: 0.3, life: 0.5 + Math.random() * 0.4, size: 1.6, color: 0xdff6ff, alpha: 0.8, add: true, tex: 'spark', vx: 0.25 });
      } else if (b === B_ASH) {
        // Terra queimada: brasas sobem do chão e cinza cai devagar.
        if (Math.random() < dt * 14) this.fx.emit({ x, y, z: 1, vx: 0.4 + Math.random() * 0.5, vy: (Math.random() - 0.5) * 0.4, vz: 7 + Math.random() * 8, life: 1.6 + Math.random() * 1.2, size: 1.8, color: Math.random() < 0.4 ? 0xffd070 : 0xff6a2a, alpha: 0.9, add: true, tex: 'spark' });
        if (Math.random() < dt * 5) this.fx.emit({ x, y, z: 30 + Math.random() * 12, vx: 0.5, vy: 0.2, vz: -5, life: 4, size: 1.6, color: 0x9a929a, alpha: 0.5 });
      } else if (b === B_HIGHLAND) {
        // Planalto: riscos de vento rente ao chão.
        if (Math.random() < dt * 5) this.fx.emit({ x, y, z: 3 + Math.random() * 12, vx: 7 + Math.random() * 4, vy: 2.2, life: 0.7, size: 2.4, color: 0xf0eadc, alpha: 0.28, tex: 'spark' });
      } else if (b === B_GROVE) {
        // Bosque: pétalas soltas no vento.
        if (Math.random() < dt * 6) this.fx.emit({ x, y, z: 26 + Math.random() * 14, vx: 0.9 + Math.random() * 0.6, vy: 0.3, vz: -6, life: 4, size: 1.7, color: Math.random() < 0.5 ? 0xffc8de : 0xff9fc4 });
      } else if (Math.random() < dt * (b === B_MARSH ? 10 : b === B_FOREST ? 6 : 3)) {
        // Vaga-lume: sobe devagar e some.
        this.fx.emit({ x, y, z: 4 + Math.random() * 10, vx: (Math.random() - 0.5) * 0.5, vy: (Math.random() - 0.5) * 0.5, vz: 2.5, life: 2 + Math.random() * 1.5, size: 2.2, color: 0xe4ff9c, alpha: 0.7, add: true, glow: true });
      }
    }
  }

  // ---------------- Fog ----------------
  private fogU32!: Uint32Array;
  private fogBase32 = ((FOG_RGB[2] & 255) << 16) | ((FOG_RGB[1] & 255) << 8) | (FOG_RGB[0] & 255);
  private fogLastVx = -999;
  private fogLastVy = -999;
  private fogLastEh = -999;
  private fogDirtyDyn = true;

  private buildFog() {
    const S = this.world.map.size;
    const canvas = document.createElement('canvas');
    canvas.width = S; canvas.height = S;
    this.fogCtx = canvas.getContext('2d')!;
    this.fogImg = this.fogCtx.createImageData(S, S);
    this.fogU32 = new Uint32Array(this.fogImg.data.buffer);
    this.fogSrc = new CanvasSource({ resource: canvas, scaleMode: 'linear' });
    const sp = new Sprite(new Texture({ source: this.fogSrc }));
    sp.scale.set(VPT);
    this.ground.addChild(sp);
  }

  private updateFog(viewer: Player, dt: number) {
    const w = this.world, m = w.map, S = m.size;
    const eh = w.eyeHeight(viewer);
    const hasLosFx = w.effects.some((e) => !e.dead && (e.kind === 'wall' || e.kind === 'pillar' || e.kind === 'steam' || e.kind === 'dust'));
    if (hasLosFx || this.fogDirtyDyn || Math.abs(viewer.x - this.fogLastVx) > 0.04 || Math.abs(viewer.y - this.fogLastVy) > 0.04 || eh !== this.fogLastEh) {
      computeVisibility(m, viewer.x, viewer.y, eh, VIEW_RADIUS, this.vis);
      this.fogLastVx = viewer.x; this.fogLastVy = viewer.y; this.fogLastEh = eh;
      this.fogDirtyDyn = hasLosFx;
    }
    const k = Math.min(1, dt * 9);
    const u32 = this.fogU32, base = this.fogBase32, vis = this.vis, cur = this.fogCur;
    const r2 = VIEW_RADIUS * VIEW_RADIUS;
    const vx = viewer.x, vy = viewer.y;
    let changed = false;
    for (let ty = 0; ty < S; ty++) {
      const dy = ty + 0.5 - vy, dy2 = dy * dy, row = ty * S;
      for (let tx = 0; tx < S; tx++) {
        const i = row + tx;
        let target = 0;
        if (!vis[i]) {
          const dx = tx + 0.5 - vx;
          target = dx * dx + dy2 > r2 ? FOG_FAR : FOG_HIDDEN;
        }
        const c = cur[i], diff = target - c;
        if (Math.abs(diff) > 0.0015) {
          const v = c + diff * k;
          cur[i] = v;
          u32[i] = (((v * 255 + 0.5) | 0) << 24) | base;
          changed = true;
        } else if (c !== target) {
          cur[i] = target;
          u32[i] = (((target * 255 + 0.5) | 0) << 24) | base;
          changed = true;
        }
      }
    }
    if (changed) {
      this.fogCtx.putImageData(this.fogImg, 0, 0);
      this.fogSrc.update();
    }
  }

  /** Tinta multiplicativa equivalente à camada de névoa sobre o chão. */
  private fogTint(x: number, y: number): number {
    const m = this.world.map;
    const tx = x | 0, ty = y | 0;
    if (tx < 0 || ty < 0 || tx >= m.size || ty >= m.size) return 0x303048;
    const f = this.fogCur[ty * m.size + tx];
    if (f <= 0.002) return 0xffffff;
    const ch = (c: number) => (255 * (1 - f * (1 - c / 255)) + 0.5) | 0;
    return (ch(FOG_RGB[0]) << 16) | (ch(FOG_RGB[1]) << 8) | ch(FOG_RGB[2] * 2.2);
  }

  isTileVisible(x: number, y: number) {
    const m = this.world.map;
    const tx = Math.floor(x), ty = Math.floor(y);
    return m.inBounds(tx, ty) && this.vis[ty * m.size + tx] === 1;
  }

  // ---------------- Câmera ----------------
  /** Giro base (yaw): somado uma vez ao ângulo inicial que main.ts define (?rot), antes de qualquer rotação. */
  private applyYaw() { if (!this.yawDone) { this.cam.angle += VIEW.yaw; this.yawDone = true; } }

  rotate(dir: number, dt: number) {
    this.applyYaw();
    const c = this.cam, mode = VIEW.rotmode;
    if (mode === 'free') { c.angle += dir * dt * 1.8; return; }
    if (mode === 'off') return;
    const step = mode === 'snap45' ? Math.PI / 4 : Math.PI / 2;
    if (Number.isNaN(this.rotTarget)) this.rotTarget = VIEW.yaw + Math.round((c.angle - VIEW.yaw) / step) * step;
    // Um toque em Q/E gira um passo; segurar repete a cada 0,35 s.
    if (dir !== 0 && (dir !== this.rotPrev || this.rotHold > 0.35)) { this.rotTarget += dir * step; this.rotHold = 0; }
    else this.rotHold = dir !== 0 ? this.rotHold + dt : 0;
    this.rotPrev = dir;
    const d = this.rotTarget - c.angle;
    c.angle = Math.abs(d) < 0.002 ? this.rotTarget : c.angle + d * Math.min(1, dt * 12);
  }
  private rotHold = 0;
  private mtx = new Matrix();
  private yawDone = false;

  /** Tela → mundo no plano de altura `elevVox` (voxels; 0 = chão base). Mirar no plano do jogador evita erro em morros. */
  screenToWorld(sx: number, sy: number, elevVox = 0): { x: number; y: number } {
    const c = this.cam;
    const ox = VIEW.custom ? c.sx : 0, oy = VIEW.custom ? c.sy : 0; // o padrão ignora o tremor na mira
    const dx = (sx - c.W / 2 - ox) / c.ppt, dy = (sy - c.H / 2 - oy + elevVox * c.zoom * c.hz) / (c.ppt * c.gy);
    return { x: c.x + dx * c.cos + dy * c.sin, y: c.y - dx * c.sin + dy * c.cos };
  }

  /** Converte um vetor de tela (ex.: WASD) para o mundo. */
  screenDirToWorld(dx: number, dy: number): { x: number; y: number } {
    const c = this.cam;
    // Direção no plano do chão: com o chão achatado, WASD continua ortogonal no mundo.
    return { x: dx * c.cos + dy * c.sin, y: -dx * c.sin + dy * c.cos };
  }

  /** Altura em voxels do plano de mira do jogador (chão sob ele + salto/pilar). */
  aimPlaneVox(p: Player) { return VIEW.aimPlane ? (this.world.map.heightAt(p.x, p.y) + p.elev) * VPF : 0; }
  get now() { return this.time; }

  addShake(v: number) { this.shake = Math.min(12, this.shake + v * VIEW.shake); }

  // ---------------- Quadro ----------------
  private perf = new URLSearchParams(location.search).has('perf');
  private perfAcc = { t: 0, n: 0, cpu: 0 };

  frame(dt: number, alpha: number) {
    const f0 = this.perf ? performance.now() : 0;
    this.frameInner(dt, alpha);
    if (this.perf) {
      const a = this.perfAcc;
      a.cpu += performance.now() - f0; a.n++; a.t += dt;
      if (a.t >= 2) {
        (window as unknown as { __perf: string }).__perf = `[perf] cpu render ${(a.cpu / a.n).toFixed(2)} ms/quadro • fps ${(a.n / a.t).toFixed(0)} • bakes ${bakeStats.n} (${bakeStats.ms.toFixed(0)} ms) • objs ${this.objs.children.length}`;
        console.info(`[perf] cpu render ${(a.cpu / a.n).toFixed(2)} ms/quadro • bakes ${bakeStats.n} (${bakeStats.ms.toFixed(0)} ms) • objs ${this.objs.children.length}`);
        a.t = 0; a.n = 0; a.cpu = 0;
      }
    }
  }

  private frameInner(dt: number, alpha: number) {
    this.time += dt;
    this.dt = dt;
    this.applyYaw();
    const w = this.world;
    const c = this.cam;
    c.W = this.app.screen.width; c.H = this.app.screen.height;
    c.gy = VIEW.gy; c.hz = VIEW.hz;
    // Enquadramento: o raio R cabe na menor dimensão da tela, já contando o achatamento do chão.
    if (VIEW.frame < 0) {
      // Automático: o raio de visão inteiro cabe na largura, mas a altura nunca mostra menos de 8 tiles de raio.
      const byW = c.W / (VIEW_RADIUS * 2 + 1), hMin = c.H / c.gy / (8 * 2 + 1);
      c.ppt = Math.min(byW, hMin) * this.zoomMul;
    } else {
      const R = VIEW.frame || VIEW_RADIUS;
      c.ppt = (Math.min(c.W, c.H / c.gy) / (R * 2 + 1)) * this.zoomMul;
    }
    c.zoom = c.ppt / VPT;
    c.cos = Math.cos(c.angle); c.sin = Math.sin(c.angle);
    this.shake *= Math.max(0, 1 - dt * 8);
    // Tremor proporcional ao tamanho do tile (36 px/tile = referência de 1440x900).
    const sk = VIEW.custom ? this.shake * (c.ppt / 36) : this.shake;
    c.sx = (Math.random() - 0.5) * sk + c.W * this.centerBias; c.sy = (Math.random() - 0.5) * sk;

    const viewer = w.players[this.viewerId];
    const vx = viewer.px + (viewer.x - viewer.px) * alpha, vy = viewer.py + (viewer.y - viewer.py) * alpha;
    if (VIEW.look > 0) {
      // Alvo do look-ahead: a mira do mouse (se veio do input neste instante) ou a direção em que o jogador olha.
      let tx: number, ty: number;
      const h = this.lookHint;
      if (h && this.time - h.t < 0.25 && viewer.id === w.humanId) {
        const l = Math.min(1, Math.hypot(h.x, h.y));
        const d = this.screenDirToWorld(h.x, h.y / c.gy), dl = Math.hypot(d.x, d.y) || 1;
        tx = (d.x / dl) * l * VIEW.look; ty = (d.y / dl) * l * VIEW.look;
      } else { tx = Math.cos(viewer.facing) * VIEW.look * 0.6; ty = Math.sin(viewer.facing) * VIEW.look * 0.6; }
      const k = Math.min(1, dt * 3);
      this.look.x += (tx - this.look.x) * k; this.look.y += (ty - this.look.y) * k;
    }
    c.x = vx + this.look.x; c.y = vy + this.look.y;
    this.camSortBase = c.H / 2 + c.sy - (c.x * c.sin + c.y * c.cos) * c.ppt * c.gy;

    for (const T of [this.tiltG, this.tiltZ]) { T.position.set(c.W / 2 + c.sx, c.H / 2 + c.sy); T.scale.set(1, c.gy); }
    for (const L of [this.ground, this.zoneLayer]) {
      L.position.set(0, 0);
      L.rotation = c.angle;
      L.scale.set(c.zoom);
      L.pivot.set(c.x * VPT, c.y * VPT);
    }
    this.vignette.width = c.W; this.vignette.height = c.H;
    this.grade.width = c.W; this.grade.height = c.H;

    this.flushDirtyGround(dt);
    this.updateFog(viewer, dt);
    this.updateAmbient(dt);
    this.updateObjects();
    this.updatePlayers(alpha, dt);
    this.updateEffects(dt);
    this.updateProjectiles(alpha);
    this.updatePickups();
    this.updateZone(dt);
    this.updateWaves(dt);
    this.fx.update(dt, c);
    this.updateNums(dt);
  }

  private camSortBase = 0;
  private sortKey(sy: number, elevVox: number) {
    return Math.round((sy - this.camSortBase + elevVox * this.cam.zoom * 2 * this.cam.gy) * 8) / 8;
  }

  private onScreen(x: number, y: number, up: number) {
    const c = this.cam;
    const mg = 90 + c.ppt; // a base pode estar fora da tela enquanto o topo/lado ainda aparece
    return x > -mg && x < c.W + mg && y > -mg && y < c.H + up;
  }

  private xrayList: { x: number; z: number; chest: number }[] = [];

  private updateObjects() {
    const w = this.world, m = w.map, c = this.cam;
    if (VIEW.xray) {
      this.xrayList.length = 0;
      const u = c.zoom * c.hz;
      for (const pv of this.playerViews.values()) {
        const r = pv.stack.root;
        if (!r.visible || pv.alpha < 0.3) continue;
        this.xrayList.push({ x: r.x, z: r.zIndex, chest: r.y - (pv.elevS + 18 * PLAYER_SCALE) * u });
      }
    }
    const mg = 90 + c.ppt, wMax = c.W + mg, hMax = c.H + 110 * c.zoom * PU;
    const handle = (views: Map<number, Stack>, key: number, tx: number, ty: number, make: () => Stack, elev: number, bias: number, alive: boolean) => {
      project(c, tx + 0.5, ty + 0.5, this.tmp);
      const sx = this.tmp.x, sy = this.tmp.y;
      const vis = alive && sx > -mg && sx < wMax && sy > -mg && sy < hMax;
      let v = views.get(key);
      if (!vis) {
        if (v) {
          if (v.root.parent) this.objs.removeChild(v.root);
          if (!alive) { v.root.destroy({ children: true }); views.delete(key); this.xrayF.delete(v); }
        }
        return v;
      }
      if (!v) { v = make(); views.set(key, v); }
      if (!v.root.parent) this.objs.addChild(v.root);
      v.place(sx, sy, c.angle, c.zoom, elev, this.time);
      v.root.zIndex = this.sortKey(sy, elev) + bias;
      v.setTint(this.fogTint(tx + 0.5, ty + 0.5));
      if (VIEW.xray && views === this.objViews) this.xray(v, sx, sy, elev, 0.75);
      return v;
    };
    const hillBias = Math.round(-VPT * c.zoom * 0.5 * c.gy * 8) / 8;
    for (const i of this.hillTiles) {
      const tx = i % m.size, ty = (i / m.size) | 0;
      handle(this.hillViews, i, tx, ty, () => {
        const open = this.hillOpen(tx, ty);
        const s = new Stack(hillModel(open), 0);
        // Margem de 2 voxels nos lados que encostam em outro morro: topo e névoa cobrem a emenda.
        // Como o topo é opaco e vem antes da névoa do mesmo tile, a névoa nunca soma em dobro.
        const S = m.size, P = 2;
        const l = open & 1 || tx === 0 ? 0 : P, r = open & 2 || tx === S - 1 ? 0 : P;
        const t = open & 4 || ty === 0 ? 0 : P, b = open & 8 || ty === S - 1 ? 0 : P;
        const ax = (l + VPT / 2) / (VPT + l + r), ay = (t + VPT / 2) / (VPT + t + b);
        const top = this.painter.hillTop(tx, ty, l, r, t, b);
        if (top) s.addSlice(top, VPF, 1, ax, ay);
        // Névoa contínua sobre o topo: mesmo texel por tile da camada do chão, com filtro linear entre vizinhos.
        const fog = new Texture({ source: this.fogSrc, frame: new Rectangle(tx - l / VPT, ty - t / VPT, 1 + (l + r) / VPT, 1 + (t + b) / VPT) });
        s.addSlice(fog, VPF, VPT, ax, ay);
        return s;
      }, 0, hillBias, true);
    }
    for (const o of m.objects) {
      const idx = o.ty * m.size + o.tx;
      const elev = m.gh[idx] * VPF;
      const v = handle(this.objViews, o.id, o.tx, o.ty, () => this.makeObj(o), elev, 0, o.alive);
      // Cerejeira: pétalas caindo de vez em quando.
      if (o.kind === 'tree' && o.variant === TREE_CHERRY && o.id % 2 === 0 && v?.root.parent && Math.random() < this.dt * 1.8 && this.vis[idx]) {
        this.fx.emit({ x: o.tx + 0.5 + (Math.random() - 0.5) * 1.2, y: o.ty + 0.5 + (Math.random() - 0.5) * 1.2, z: (elev + 40) / PU, vx: 0.5 + Math.random() * 0.4, vy: 0.2, vz: -7, life: 3.2, size: 1.7, color: Math.random() < 0.5 ? 0xffc8de : 0xff9fc4 });
      }
      if (o.kind === 'lantern') {
        // Chama: tremula um pouco, cada lanterna no seu tempo. O brilho apaga junto com a névoa.
        const fl = 0.8 + Math.sin(this.time * 7 + o.id * 2.3) * 0.08 + Math.sin(this.time * 17 + o.id) * 0.05;
        const pool = this.lanternLights.get(o.id);
        if (pool) pool.alpha = 0.5 * fl;
        if (v && v.root.parent) {
          const glow = v.root.getChildByLabel('glow') as Sprite | null;
          if (glow) {
            glow.alpha = 0.85 * fl * (1 - this.fogCur[idx]);
            glow.position.set(0, -(elev + 21) * c.zoom * c.hz / c.gy);
            glow.scale.set((c.zoom * 34) / 64);
          }
        }
      }
      if (o.kind === 'shrine') {
        const sh = this.shrineById.get(o.id);
        const ready = sh ? sh.cooldown <= 0 : false;
        const pulse = 0.55 + Math.sin(this.time * 3) * 0.2;
        const pool = this.shrineLights.get(o.id);
        if (pool) pool.alpha = ready ? 0.22 + Math.sin(this.time * 3) * 0.06 : 0.04;
        if (v && v.root.parent) {
          const glow = v.root.getChildByLabel('glow') as Sprite | null;
          if (glow) {
            // O brilho é aditivo e não recebe setTint: apaga junto com a névoa.
            glow.alpha = (ready ? pulse : 0.1) * (1 - this.fogCur[idx]);
            glow.position.set(0, -29 * c.zoom * c.hz / c.gy);
            glow.scale.set((c.zoom * 44) / 64);
          }
          const beam = v.root.getChildByLabel('beam') as Sprite | null;
          if (beam) {
            // Coluna de luz enquanto o santuário está pronto: marco visível de longe.
            const k = ready ? 0.3 + Math.sin(this.time * 2.2 + o.id) * 0.08 : 0;
            beam.alpha += (k * (1 - this.fogCur[idx]) - beam.alpha) * Math.min(1, this.dt * 4);
            beam.position.set(0, -30 * c.zoom * c.hz / c.gy);
            beam.scale.set((c.zoom * 26) / 64, (c.zoom * 190 * c.hz) / c.gy / 256);
          }
        }
      }
    }
  }

  /** Protótipo (?xray=1): esmaece o objeto que está na frente de um jogador visível (posições do quadro anterior). */
  private xray(v: Stack, sx: number, sy: number, elev: number, halfW: number) {
    const list = this.xrayList;
    let cover = false;
    if (list.length > 0) {
      const c = this.cam, u = c.zoom * c.hz;
      const hw = c.ppt * halfW, top = sy - (elev + v.height) * u, base = sy - elev * u, vz = v.root.zIndex;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p.z < vz && Math.abs(p.x - sx) < hw && p.chest > top && p.chest < base) { cover = true; break; }
      }
    }
    let f = this.xrayF.get(v);
    if (!cover && !f) return;
    // Alpha no container passaria para cada fatia e as fatias sobrepostas somariam quase opacas:
    // o AlphaFilter compõe o objeto inteiro antes de aplicar a transparência (só enquanto esmaecido).
    const target = cover ? 0.35 : 1;
    const cur = f ? f.alpha : 1;
    const next = Math.abs(target - cur) < 0.02 ? target : cur + (target - cur) * Math.min(1, this.dt * 10);
    if (next >= 1) { if (f) { v.root.filters = null; this.xrayF.delete(v); } return; }
    if (!f) { f = new AlphaFilter({ alpha: 1 }); this.xrayF.set(v, f); v.root.filters = [f]; }
    f.alpha = next;
  }
  private xrayF = new Map<Stack, AlphaFilter>();
  private dt = 0;

  private hillOpen(tx: number, ty: number) {
    const m = this.world.map;
    const hill = (x: number, y: number) => m.inBounds(x, y) && m.gh[m.idx(x, y)] > 0;
    return (hill(tx - 1, ty) ? 0 : 1) | (hill(tx + 1, ty) ? 0 : 2) | (hill(tx, ty - 1) ? 0 : 4) | (hill(tx, ty + 1) ? 0 : 8);
  }

  private isWall(tx: number, ty: number) {
    const m = this.world.map;
    if (!m.inBounds(tx, ty)) return false;
    const id = m.objAt[m.idx(tx, ty)];
    return id >= 0 && m.objects[id].kind === 'wall';
  }

  private makeObj(o: WorldObject): Stack {
    switch (o.kind) {
      case 'tree': {
        const s = new Stack(treeModel(o.variant), o.rot);
        s.sway = o.variant === TREE_PINE ? 1.2 : o.variant === TREE_BAMBOO ? 2.6 : o.variant === TREE_DEAD ? 0.4 : 1.8;
        s.phase = o.tx * 0.7 + o.ty * 0.3;
        return s;
      }
      case 'lantern': {
        const s = new Stack(lanternModel(), 0);
        const g = new Sprite(TEX.glow);
        g.anchor.set(0.5); g.tint = 0xffa040; g.blendMode = 'add'; g.label = 'glow';
        s.root.addChild(g);
        return s;
      }
      case 'bush': { const s = new Stack(bushModel(o.variant), o.rot); s.sway = o.variant === 3 ? 1.5 : 0.6; s.phase = o.tx + o.ty; return s; }
      case 'rock': return new Stack(rockModel(false, o.variant), o.rot);
      case 'bigrock': return new Stack(rockModel(true, o.variant), o.rot);
      case 'wall': {
        // Orienta o trecho pelo vizinho: corre ao longo da linha do muro; cantos viram pilar.
        const h = this.isWall(o.tx - 1, o.ty) || this.isWall(o.tx + 1, o.ty);
        const vt = this.isWall(o.tx, o.ty - 1) || this.isWall(o.tx, o.ty + 1);
        if (h === vt) return new Stack(wallPostModel(), 0);
        return new Stack(wallModel(o.variant), h ? 0 : Math.PI / 2);
      }
      case 'shrine': {
        const s = new Stack(shrineModel(), 0);
        const g = new Sprite(TEX.glow);
        g.anchor.set(0.5); g.tint = 0x7ff3ff; g.blendMode = 'add'; g.label = 'glow';
        const beam = new Sprite(TEX.beam);
        beam.anchor.set(0.5, 1); beam.tint = 0x9ff6ff; beam.blendMode = 'add'; beam.label = 'beam'; beam.alpha = 0;
        s.root.addChild(beam, g);
        return s;
      }
      default: return new Stack(hillModel(0), 0);
    }
  }

  private updatePlayers(alpha: number, dt: number) {
    const w = this.world, c = this.cam, m = w.map;
    const viewer = w.players[this.viewerId];
    const u = c.zoom * PU;
    for (const p of w.players) {
      let v = this.playerViews.get(p.id);
      const visible = p.alive && (p.id === viewer.id || w.canSee(viewer, p));
      if (!v) {
        if (!visible) continue;
        v = this.makePlayerView(p);
        this.playerViews.set(p.id, v);
      }
      v.castT -= dt;
      v.hitT = Math.max(0, v.hitT - dt);
      // Barra fantasma: desce devagar depois do dano; cura acompanha na hora.
      v.hpS = p.hp >= v.hpS ? p.hp : Math.max(p.hp, v.hpS - dt * 38);
      const cyc = this.time * 9 + p.id;
      const pose = v.castT > 0 ? POSE_CAST : p.moving ? WALK_SEQ[Math.floor(cyc) % 4] : POSE_IDLE;
      if (v.el !== p.active || v.pose !== pose) {
        v.stack.setModel(playerModel(p.active, p.id % 8, pose));
        v.el = p.active; v.pose = pose;
      }
      v.alpha += ((visible ? 1 : 0) - v.alpha) * Math.min(1, dt * 12);
      const show = v.alpha > 0.02 && p.alive;
      v.stack.root.visible = show; v.label.visible = show && p.id !== viewer.id; v.shadow.visible = show;
      if (!show) continue;
      const x = p.px + (p.x - p.px) * alpha, y = p.py + (p.y - p.py) * alpha;
      const gh = m.heightAt(x, y);
      const targetElev = (gh + p.elev) * VPF;
      v.elevS += (targetElev - v.elevS) * Math.min(1, dt * 14);
      // Passada: o corpo sobe na troca de perna e desce no apoio, em curva contínua.
      const bob = p.moving && v.castT <= 0 ? 0.9 * (0.5 - 0.5 * Math.cos(Math.PI * (cyc - 0.5))) : 0;
      project(c, x, y, this.tmp);
      // O rosto gira até a mira em vez de pular (bots trocam de alvo de um tick para o outro).
      const dr = Math.atan2(Math.sin(p.facing - v.rot), Math.cos(p.facing - v.rot));
      v.rot += dr * Math.min(1, dt * (p.id === viewer.id ? 30 : 16));
      v.stack.rot = v.rot;
      // Inclinação: para a frente ao correr, bem mais no impulso, e para trás por um instante ao levar um golpe.
      const hk = Math.min(1, v.hitT / 0.16);
      let lx = 0, ly = 0;
      if (p.dashT > 0) { const l = Math.hypot(p.dashVX, p.dashVY) || 1; lx = (p.dashVX / l) * 0.3; ly = (p.dashVY / l) * 0.3; }
      else if (p.moving) { const l = Math.hypot(p.vx, p.vy); if (l > 0.5) { lx = (p.vx / l) * 0.08; ly = (p.vy / l) * 0.08; } }
      const lk = Math.min(1, dt * 12);
      v.leanX += (lx - v.leanX) * lk; v.leanY += (ly - v.leanY) * lk;
      const wx = v.leanX + v.hitX * hk * 0.2, wy = v.leanY + v.hitY * hk * 0.2;
      // Em passos de 1/256: parado ou em velocidade constante, o boneco não refaz o empilhamento todo quadro.
      const q = (n: number) => Math.round(n * 256) / 256;
      v.stack.leanX = q(wx * c.cos - wy * c.sin);
      v.stack.leanY = q((wx * c.sin + wy * c.cos) * c.gy);
      // Respiração parado, esticada ao conjurar e amassada ao levar golpe.
      v.stack.stretch = q(1 + (p.moving ? 0 : Math.sin(this.time * 2.4 + p.id * 1.7) * 0.012) + Math.max(0, v.castT / 0.28) * 0.05 - hk * 0.06);
      // Golpe: o boneco "salta" de tamanho por um instante.
      const punch = 1 + hk * 0.14;
      v.stack.place(this.tmp.x, this.tmp.y, c.angle, c.zoom * PLAYER_SCALE * punch, (v.elevS + bob) / PLAYER_SCALE / punch);
      v.stack.root.zIndex = this.sortKey(this.tmp.y, v.elevS) + 1;
      v.stack.root.alpha = v.alpha;
      let tint = this.fogTint(x, y);
      if (p.id === viewer.id) tint = 0xffffff;
      if (p.stun > 0) tint = mix(tint, 0xd8d0ff, 0.6);
      else if (p.slow > 0) tint = mix(tint, 0xa8c8ff, 0.5);
      if (p.hp < 25 && Math.sin(this.time * 12) > 0) tint = mix(tint, 0xff6060, 0.4);
      if (v.hitT > 0) tint = mix(tint, 0xff4a3a, Math.min(1, v.hitT / 0.16) * 0.65);
      v.stack.root.tint = tint;
      v.shadow.position.set(x * VPT, y * VPT);
      const sz = (22 + Math.max(0, p.elev) * 4) * PU / 2;
      v.shadow.scale.set(sz / 64, (sz * 0.8) / 64);
      v.shadow.alpha = 0.45 * v.alpha;
      v.label.position.set(this.tmp.x, this.tmp.y - (v.elevS + 46 * PLAYER_SCALE) * c.zoom * c.hz);
      v.label.alpha = v.alpha;
      if (p.id === viewer.id) this.placeSelfMarks(p, x, y, v);
      // Partículas de estado
      if (p.burn > 0 && Math.random() < 0.6) this.fx.emit({ x: x + (Math.random() - 0.5) * 0.4, y: y + (Math.random() - 0.5) * 0.4, z: v.elevS / PU + 4 + Math.random() * 8, vz: 18, life: 0.5, size: 4, color: Math.random() < 0.5 ? 0xff8a2a : 0xffd04a, add: true, tex: 'flame' });
      if (p.stun > 0 && Math.random() < 0.3) this.fx.emit({ x: x + Math.cos(this.time * 8) * 0.35, y: y + Math.sin(this.time * 8) * 0.35, z: v.elevS / PU + 22, life: 0.3, size: 2.5, color: 0xfff27a, add: true });
      if (p.healT > 0 && Math.random() < 0.5) this.fx.emit({ x: x + (Math.random() - 0.5) * 0.6, y: y + (Math.random() - 0.5) * 0.6, z: v.elevS / PU + 2, vz: 14, life: 0.8, size: 2.5, color: 0x7dffa8, add: true });
      if (p.elev > 0.3 && !p.pillarId && Math.random() < 0.5) this.fx.emit({ x: x + (Math.random() - 0.5) * 0.8, y: y + (Math.random() - 0.5) * 0.8, z: v.elevS / PU * 0.5, vz: -10, life: 0.4, size: 2, color: 0xffffff, alpha: 0.6 });
      if (p.shrineT > 0 && Math.random() < 0.7) this.fx.emit({ x: x + (Math.random() - 0.5), y: y + (Math.random() - 0.5), z: 0, vz: 30, life: 0.7, size: 2.5, color: 0x7ff3ff, add: true, tex: 'spark' });
    }
    if (!viewer.alive) { this.selfRing.visible = false; this.selfAim.visible = false; this.lantern.alpha *= Math.max(0, 1 - dt * 3); }
    // Barras de vida: placa de tinta, rastro claro do dano recente, marcas a cada 25.
    const g = this.bars;
    g.clear();
    for (const p of w.players) {
      const v = this.playerViews.get(p.id);
      if (!v || !v.stack.root.visible) continue;
      const self = p.id === viewer.id, a = v.alpha;
      const bx = v.stack.root.x, by = v.label.y + (self ? -2 : 3) * u;
      const bw = Math.round(20 * u), bh = Math.max(4, Math.round(2.2 * u));
      const x0 = Math.round(bx - bw / 2), y0 = Math.round(by);
      const hp = Math.max(0, p.hp) / 100, ghost = Math.max(0, v.hpS) / 100;
      g.roundRect(x0 - 3, y0 - 3, bw + 6, bh + 6, 3).fill({ color: 0x120c18, alpha: 0.9 * a });
      g.rect(x0 - 1, y0 - 1, bw + 2, bh + 2).fill({ color: self ? 0x3a2f1c : 0x2a1418, alpha: a });
      if (ghost > hp) g.rect(x0 + bw * hp, y0, bw * (ghost - hp), bh).fill({ color: 0xfff2d0, alpha: 0.9 * a });
      if (hp > 0) {
        g.rect(x0, y0, bw * hp, bh).fill({ color: self ? 0x6fd98a : 0xe8503c, alpha: a });
        g.rect(x0, y0, bw * hp, Math.max(1, Math.round(bh * 0.38))).fill({ color: 0xffffff, alpha: 0.3 * a });
      }
      for (let k = 1; k < 4; k++) g.rect(x0 + Math.round((bw * k) / 4), y0, 1, bh).fill({ color: 0x120c18, alpha: 0.55 * a });
      if (p.shrineT > 0) g.rect(x0, y0 + bh + 4, (bw * p.shrineT) / 2.5, 2).fill({ color: 0x7ff3ff, alpha: a });
    }
    for (const [id, v] of this.playerViews) {
      if (!w.players[id].alive && v.stack.root.parent) {
        v.stack.root.visible = false; v.label.visible = false; v.shadow.visible = false;
      }
    }
  }

  private makePlayerView(p: Player): PView {
    const stack = new Stack(playerModel(p.active, p.id % 8, POSE_IDLE));
    this.objs.addChild(stack.root);
    const label = new Text({ text: p.name, style: { fontFamily: UI_FONT, fontSize: 13, fill: 0xf4ead2, stroke: { color: 0x120c18, width: 4 }, fontWeight: '700' } });
    label.anchor.set(0.5, 1);
    this.ui.addChild(label);
    const shadow = new Sprite(TEX.blob);
    shadow.anchor.set(0.5); shadow.tint = 0x100c24;
    this.decals.addChild(shadow);
    return { stack, el: p.active, label, shadow, alpha: 0, elevS: 0, castT: 0, pose: POSE_IDLE, hpS: p.hp, hitT: 0, rot: p.facing, leanX: 0, leanY: 0, hitX: 0, hitY: 0 };
  }

  /** Anel sob os pés de quem a câmera segue, seta da mira e a luz quente em volta. Ficam no plano do chão, já na tela. */
  private placeSelfMarks(p: Player, x: number, y: number, v: PView) {
    const c = this.cam;
    const col = mix(ELEMENT_COLOR[p.active], 0xffffff, 0.3);
    const lift = v.elevS * c.zoom * c.hz;
    const z = v.stack.root.zIndex;
    project(c, x, y, this.tmp);
    const sx = this.tmp.x, sy = this.tmp.y - lift;
    const rs = (c.ppt * 1.12) / 128;
    this.selfRing.visible = true;
    this.selfRing.position.set(sx, sy);
    this.selfRing.scale.set(rs, rs * c.gy);
    this.selfRing.tint = col; this.selfRing.alpha = 0.8 * v.alpha;
    this.selfRing.zIndex = z - 0.6;
    // A seta gira no plano do chão e só depois é achatada, como a onda.
    const d = 0.86, as = (c.ppt * 0.36) / 64;
    project(c, x + Math.cos(p.facing) * d, y + Math.sin(p.facing) * d, this.tmp);
    this.mtx.identity().scale(as, as).rotate(p.facing + c.angle).scale(1, c.gy).translate(this.tmp.x, this.tmp.y - lift);
    this.selfAim.visible = true;
    this.selfAim.setFromMatrix(this.mtx);
    this.selfAim.tint = col; this.selfAim.alpha = 0.95 * v.alpha;
    this.selfAim.zIndex = z - 0.5;
    const ls = (c.ppt * 13) / 64;
    this.lantern.position.set(sx, sy - 14 * c.zoom * c.hz);
    this.lantern.scale.set(ls, ls * 0.8);
    this.lantern.alpha += (0.13 * v.alpha - this.lantern.alpha) * Math.min(1, this.dt * 4);
  }

  // ---------------- Ondas de choque ----------------
  /** Anel de luz que se abre no chão (raios em tiles). Fica sob a névoa. */
  private wave(x: number, y: number, r0: number, r1: number, life: number, color: number, alpha = 0.8) {
    let wv = this.waves.find((q) => q.life <= 0);
    if (!wv) {
      if (this.waves.length >= 28) return;
      const sp = new Sprite(TEX.shock);
      sp.anchor.set(0.5); sp.blendMode = 'add';
      this.lights.addChild(sp);
      wv = { s: sp, life: 0, max: 1, r0: 0, r1: 1, a: 1 };
      this.waves.push(wv);
    }
    wv.s.position.set(x * VPT, y * VPT);
    wv.s.tint = color; wv.s.visible = true;
    wv.life = wv.max = life; wv.r0 = r0; wv.r1 = r1; wv.a = alpha;
  }

  private updateWaves(dt: number) {
    for (const wv of this.waves) {
      if (wv.life <= 0) { wv.s.visible = false; continue; }
      wv.life -= dt;
      const k = 1 - Math.max(0, wv.life) / wv.max;
      const e = 1 - (1 - k) * (1 - k) * (1 - k);
      wv.s.scale.set(((wv.r0 + (wv.r1 - wv.r0) * e) * VPT * 2) / 128);
      wv.s.alpha = wv.a * (1 - k) * (1 - k);
    }
  }

  // ---------------- Efeitos ----------------
  private updateEffects(dt: number) {
    const w = this.world, c = this.cam;
    const seen = this.seenIds;
    seen.clear();
    for (const e of w.effects) {
      seen.add(e.id);
      let v = this.effectViews.get(e.id);
      if (!v || v.kind !== e.kind) {
        if (v) this.disposeEffect(v);
        v = this.makeEffectView(e);
        this.effectViews.set(e.id, v);
      }
      const vis = this.isTileVisible(e.x, e.y);
      const fade = Math.min(1, e.life / 0.6, (e.maxLife - e.life + 0.05) / 0.25);
      if (v.decal) {
        v.decal.position.set(e.x * VPT, e.y * VPT);
        const s = (Math.max(0.05, e.r) * VPT * 2) / v.decal.texture.width;
        v.decal.scale.set(s);
        if (e.kind === 'fire') { v.decal.scale.set(s * (1 + Math.sin(this.time * 17 + e.id) * 0.08)); v.decal.alpha = 0.6 * fade; }
        else if (e.kind === 'meteor') { v.decal.alpha = 0.5 + Math.sin(this.time * 20) * 0.3; v.decal.scale.set(s * (1.1 - e.life / e.maxLife * 0.3)); }
        else if (e.kind === 'ring') { v.decal.alpha = 1; }
        else v.decal.alpha = (v.decal.label === 'a' ? 0.75 : 0.85) * fade;
      }
      if (v.glow) {
        v.glow.position.set(e.x * VPT, e.y * VPT);
        v.glow.scale.set((e.r * VPT * 3.2) / 64);
        v.glow.alpha = (0.32 + Math.sin(this.time * 11 + e.id) * 0.05) * fade;
      }
      if (v.stack) {
        project(c, e.x, e.y, this.tmp);
        if (!this.onScreen(this.tmp.x, this.tmp.y, 140 * c.zoom * PU)) {
          if (v.stack.root.parent) this.objs.removeChild(v.stack.root);
        } else {
          if (!v.stack.root.parent) this.objs.addChild(v.stack.root);
          const elev = w.map.heightAt(e.x, e.y) * VPF;
          if (e.kind === 'meteor') {
            const fall = (e.life / e.maxLife) * 90 * PU;
            v.stack.place(this.tmp.x, this.tmp.y, c.angle, c.zoom * 2, (elev + fall) / 2, 0);
            v.stack.rot += dt * 5;
            v.stack.root.zIndex = this.sortKey(this.tmp.y, 400);
          } else {
            const rise = Math.min(1, (e.maxLife - e.life) / 0.15);
            v.stack.place(this.tmp.x, this.tmp.y, c.angle, c.zoom, elev - (1 - rise) * v.stack.height);
            v.stack.root.zIndex = this.sortKey(this.tmp.y, elev);
            v.stack.root.tint = this.fogTint(e.x, e.y);
            if (VIEW.xray && e.kind === 'wall') this.xray(v.stack, this.tmp.x, this.tmp.y, elev, 0.9);
          }
        }
      }
      if (v.rings && v.root) {
        project(c, e.x, e.y, this.tmp);
        if (!vis || !this.onScreen(this.tmp.x, this.tmp.y, 120 * c.zoom * PU)) {
          v.root.visible = false;
        } else {
          v.root.visible = true;
          const fire = e.kind === 'tornado' && e.data === 1;
          const n = v.rings.length;
          for (let i = 0; i < n; i++) {
            const ring = v.rings[i];
            const arc = ring.children[0] as Sprite;
            const k = i / n;
            const rad = e.r * VPT * (0.25 + k * 0.85) * c.zoom;
            ring.position.set(this.tmp.x + Math.cos(this.time * 7 + i * 0.5) * k * 4 * c.zoom * PU, this.tmp.y - i * 2.4 * c.zoom * PU * c.hz);
            ring.scale.set(1, 0.42 * c.gy);
            arc.scale.set((rad * 2) / 64);
            arc.rotation = -this.time * 9 - i * 0.7;
            arc.tint = fire ? (i % 2 ? 0xff7a2a : 0xffd04a) : i % 3 === 0 ? 0xffffff : 0xcfe9ff;
            arc.alpha = (fire ? 0.8 : 0.45 + k * 0.3) * fade;
          }
          if (Math.random() < 0.6) this.fx.emit({ x: e.x + (Math.random() - 0.5) * e.r * 2, y: e.y + (Math.random() - 0.5) * e.r * 2, z: Math.random() * 30, vx: (Math.random() - 0.5) * 3, vy: (Math.random() - 0.5) * 3, vz: 20, life: 0.5, size: fire ? 4 : 2.5, color: fire ? 0xffa040 : 0xffffff, alpha: 0.75, add: fire, tex: fire ? 'flame' : 'spark' });
          v.root.zIndex = this.sortKey(this.tmp.y, 10);
        }
      }
      if (v.puffs) {
        project(c, e.x, e.y, this.tmp);
        const onScr = this.onScreen(this.tmp.x, this.tmp.y, 120 * c.zoom * PU);
        const n = v.puffs.length;
        for (let i = 0; i < n; i++) {
          const s = v.puffs[i];
          s.visible = onScr;
          if (!onScr) continue;
          const a = (i / n) * Math.PI * 2 + this.time * 0.3;
          const rr = e.r * 0.55 * (i === 0 ? 0 : 1);
          project(c, e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr, this.tmp);
          s.position.set(this.tmp.x, this.tmp.y - (10 + (i % 3) * 8 + Math.sin(this.time + i) * 3) * c.zoom * PU * c.hz);
          s.scale.set((e.r * VPT * (1.3 + (i % 3) * 0.25) * c.zoom) / 64);
          s.alpha = 0.6 * fade;
        }
      }
      // Partículas
      if (!vis) continue;
      if (e.kind === 'fire' && Math.random() < 0.8) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * e.r;
        const hot = Math.random() < 0.3;
        this.fx.emit({ x: e.x + Math.cos(a) * r, y: e.y + Math.sin(a) * r, z: 1, vz: 22 + Math.random() * 25, vx: (Math.random() - 0.5), life: 0.45 + Math.random() * 0.4, size: hot ? 3 : 5 + Math.random() * 3, color: hot ? 0xfff0b0 : Math.random() < 0.5 ? 0xffa030 : 0xff4a1a, add: true, tex: 'flame', grow: -3 });
        if (Math.random() < 0.08) this.fx.emit({ x: e.x + Math.cos(a) * r, y: e.y + Math.sin(a) * r, z: 10, vz: 30, life: 1.2, size: 5, grow: 6, color: 0x2a2030, alpha: 0.35, drag: 1 });
      } else if (e.kind === 'ice' && Math.random() < 0.05) {
        this.fx.emit({ x: e.x + (Math.random() - 0.5) * e.r, y: e.y + (Math.random() - 0.5) * e.r, z: 1, life: 0.4, size: 2.5, color: 0xffffff, add: true, tex: 'spark' });
      } else if (e.kind === 'ring') {
        for (let k = 0; k < 6; k++) {
          const a = Math.random() * Math.PI * 2;
          this.fx.emit({ x: e.x + Math.cos(a) * e.r, y: e.y + Math.sin(a) * e.r, z: 2, vz: 30, life: 0.5, size: 6, color: Math.random() < 0.3 ? 0xffe0a0 : 0xff6a1a, add: true, tex: 'flame' });
        }
      }
    }
    for (const [id, v] of this.effectViews) if (!seen.has(id)) { this.disposeEffect(v); this.effectViews.delete(id); }
  }

  private decal(tint: number, add: boolean, tex = TEX.blob, label = '', layer: Container = this.decals): Sprite {
    const s = new Sprite(tex);
    s.anchor.set(0.5); s.tint = tint; s.blendMode = add ? 'add' : 'normal'; s.label = label;
    layer.addChild(s);
    return s;
  }

  private makeEffectView(e: Effect): EView {
    const v: EView = { kind: e.kind };
    switch (e.kind) {
      case 'fire':
        v.decal = this.decal(0x2a1418, false, TEX.blob);
        v.glow = this.decal(0xff6a1a, true, TEX.glow, '', this.lights);
        break;
      case 'puddle': v.decal = this.decal(0x3f9ae0, false, TEX.puddle, 'a'); break;
      case 'ice': v.decal = this.decal(0xd8f4ff, false, TEX.puddle); break;
      case 'mud': v.decal = this.decal(0x5a3e26, false, TEX.puddle); break;
      case 'rubble': v.decal = this.decal(0xffffff, false, TEX.rubble); break;
      case 'meteor': {
        v.decal = this.decal(0xff3a2a, true, TEX.ring, '', this.lights);
        v.stack = new Stack(rockBallModel(), 0);
        this.objs.addChild(v.stack.root);
        break;
      }
      case 'ring': v.decal = this.decal(0xff7a2a, true, TEX.ring, '', this.lights); break;
      case 'wall': v.stack = new Stack(earthWallModel(e.id % 3), e.angle); this.objs.addChild(v.stack.root); break;
      case 'pillar': v.stack = new Stack(pillarModel(), 0); this.objs.addChild(v.stack.root); break;
      case 'steam': case 'dust': {
        v.puffs = [];
        for (let i = 0; i < 9; i++) {
          const s = new Sprite(TEX.puff);
          s.anchor.set(0.5);
          s.tint = e.kind === 'steam' ? 0xf0f4f8 : 0xc8a878;
          this.clouds.addChild(s);
          v.puffs.push(s);
        }
        break;
      }
      case 'tornado': case 'cyclone': {
        const root = new Container();
        v.rings = [];
        for (let i = 0; i < 14; i++) {
          const ring = new Container();
          const arc = new Sprite(TEX.arc);
          arc.anchor.set(0.5);
          arc.blendMode = 'add';
          ring.addChild(arc);
          root.addChild(ring);
          v.rings.push(ring);
        }
        v.root = root;
        this.objs.addChild(root);
        break;
      }
      default: break;
    }
    return v;
  }

  private disposeEffect(v: EView) {
    v.decal?.destroy();
    v.glow?.destroy();
    v.stack?.root.destroy({ children: true });
    v.puffs?.forEach((p) => p.destroy());
    v.root?.destroy({ children: true });
  }

  // ---------------- Projéteis ----------------
  private updateProjectiles(alpha: number) {
    const w = this.world, c = this.cam;
    const seen = this.seenIds;
    seen.clear();
    for (const pr of w.projectiles) {
      seen.add(pr.id);
      const x = pr.px + (pr.x - pr.px) * alpha, y = pr.py + (pr.y - pr.py) * alpha;
      const vis = pr.owner === this.viewerId || this.isTileVisible(x, y);
      let v = this.projViews.get(pr.id);
      if (!vis) {
        if (v) {
          if (v.glow) v.glow.visible = false;
          if (v.pool) v.pool.visible = false;
          if (v.core) v.core.visible = false;
          if (v.sprite) v.sprite.visible = false;
          if (v.stack) v.stack.root.visible = false;
        }
        continue;
      }
      if (!v) { v = this.makeProjView(pr); this.projViews.set(pr.id, v); }
      project(c, x, y, this.tmp);
      const elev = w.map.heightAt(x, y) * VPF + 7 * PU;
      const ang = c.gy === 1 ? Math.atan2(pr.vy, pr.vx) + c.angle
        : Math.atan2((pr.vx * c.sin + pr.vy * c.cos) * c.gy, pr.vx * c.cos - pr.vy * c.sin);
      const sy = this.tmp.y - elev * c.zoom * c.hz;
      const z = this.sortKey(this.tmp.y, elev);
      if (v.glow) {
        v.glow.visible = true;
        v.glow.position.set(this.tmp.x, sy);
        v.glow.zIndex = z;
        v.glow.scale.set((c.ppt * (pr.element === 'fire' ? 1.5 : 1.1)) / 64 * (1 + Math.sin(this.time * 30 + pr.id) * 0.08));
      }
      if (v.pool) {
        v.pool.visible = true;
        v.pool.position.set(x * VPT, y * VPT);
        v.pool.alpha = 0.3 + Math.sin(this.time * 24 + pr.id) * 0.05;
      }
      if (v.core) {
        v.core.visible = true;
        v.core.position.set(this.tmp.x, sy);
        v.core.zIndex = z + 0.5;
        v.core.scale.set((c.ppt * 0.36) / 32);
      }
      if (v.sprite) {
        v.sprite.visible = true;
        v.sprite.position.set(this.tmp.x, sy);
        v.sprite.rotation = ang;
        v.sprite.zIndex = z + 1;
        if (pr.kind === 'wave' || pr.kind === 'tsunami') {
          // A onda deita no chão: gira no plano do mundo e depois achata no Y da tela, como o chão.
          const s = (pr.r * 2 * VPT * c.zoom) / 128;
          this.mtx.identity().scale(s, s * 1.1).rotate(Math.atan2(pr.vy, pr.vx) + c.angle + Math.PI / 2).scale(1, c.gy)
            .translate(this.tmp.x, this.tmp.y - 3 * PU * c.zoom * c.hz);
          v.sprite.setFromMatrix(this.mtx);
        } else if (pr.kind === 'air_blade') v.sprite.scale.set((c.ppt * 0.95) / 96);
        else v.sprite.scale.set((c.ppt * 0.55) / 32);
      }
      if (v.stack) {
        v.stack.root.visible = true;
        v.stack.rot += 0.3;
        v.stack.place(this.tmp.x, this.tmp.y, c.angle, c.zoom, elev - 7);
        v.stack.root.zIndex = z;
      }
      // Rastro
      const col = ELEMENT_COLOR[pr.element];
      if (pr.element === 'fire') {
        this.fx.emit({ x, y, z: elev / PU, vz: 6, vx: (Math.random() - 0.5), vy: (Math.random() - 0.5), life: 0.35, size: 6, color: Math.random() < 0.5 ? 0xffb030 : 0xff4a1a, add: true, tex: 'flame', grow: -4 });
        if (Math.random() < 0.3) this.fx.emit({ x, y, z: elev / PU, vx: -pr.vx * 0.15 + (Math.random() - 0.5) * 2, vy: -pr.vy * 0.15 + (Math.random() - 0.5) * 2, vz: 10, life: 0.4, size: 2, color: 0xffe0a0, add: true, tex: 'spark' });
      } else if (pr.element === 'water') {
        const n = pr.kind === 'water_bolt' ? 1 : 4;
        for (let k = 0; k < n; k++) this.fx.emit({ x: x + (Math.random() - 0.5) * pr.r * 2, y: y + (Math.random() - 0.5) * pr.r * 2, z: elev / PU * 0.6, vz: 15 + Math.random() * 20, vx: (Math.random() - 0.5) * 2, vy: (Math.random() - 0.5) * 2, grav: 90, life: 0.5, size: 2.5, color: Math.random() < 0.5 ? 0xe8f8ff : col });
      } else if (pr.element === 'earth') { if (Math.random() < 0.4) this.fx.emit({ x, y, z: elev / PU - 3, vz: -5, life: 0.4, size: 2.5, color: 0x8a6a42, grav: 40 }); }
      else this.fx.emit({ x, y, z: elev / PU, vx: -pr.vx * 0.1, vy: -pr.vy * 0.1, life: 0.2, size: 3, color: 0xffffff, alpha: 0.7, tex: 'spark' });
    }
    for (const [id, v] of this.projViews) if (!seen.has(id)) {
      v.glow?.destroy(); v.core?.destroy(); v.pool?.destroy(); v.sprite?.destroy(); v.stack?.root.destroy({ children: true });
      this.projViews.delete(id);
    }
  }

  private makeProjView(pr: Projectile): ProjView {
    const v: ProjView = {};
    const col = ELEMENT_COLOR[pr.element];
    if (pr.kind === 'rock') { v.stack = new Stack(rockBallModel(), 0); this.objs.addChild(v.stack.root); return v; }
    if (pr.kind === 'air_blade') {
      v.sprite = new Sprite(TEX.swoosh); v.sprite.anchor.set(0.5); v.sprite.alpha = 0.95;
      this.objs.addChild(v.sprite);
      return v;
    }
    if (pr.kind === 'wave' || pr.kind === 'tsunami') {
      v.sprite = new Sprite(TEX.wave); v.sprite.anchor.set(0.5); v.sprite.tint = 0x4ab0f0; v.sprite.alpha = 0.92;
      this.objs.addChild(v.sprite);
      return v;
    }
    v.glow = new Sprite(TEX.glow); v.glow.anchor.set(0.5); v.glow.tint = col; v.glow.blendMode = 'add';
    this.objs.addChild(v.glow);
    // O projétil ilumina o chão por onde passa.
    v.pool = new Sprite(TEX.glow); v.pool.anchor.set(0.5); v.pool.tint = col; v.pool.blendMode = 'add';
    v.pool.scale.set((VPT * (pr.element === 'fire' ? 3.4 : 2.6)) / 64);
    this.lights.addChild(v.pool);
    v.core = new Sprite(TEX.dot); v.core.anchor.set(0.5); v.core.tint = pr.element === 'water' ? 0xe8fbff : 0xfff6d8;
    if (pr.element !== 'water') v.core.blendMode = 'add';
    this.objs.addChild(v.core);
    return v;
  }

  // ---------------- Itens ----------------
  private updatePickups() {
    const w = this.world, c = this.cam;
    const seen = this.seenIds;
    seen.clear();
    for (const pk of w.pickups) {
      seen.add(pk.id);
      const vis = this.isTileVisible(pk.x, pk.y);
      let v = this.pickViews.get(pk.id);
      if (!vis) {
        if (v) {
          if (v.glow.parent) this.objs.removeChild(v.glow);
          if (v.beam?.parent) this.objs.removeChild(v.beam);
          if (v.stack?.root.parent) this.objs.removeChild(v.stack.root);
        }
        continue;
      }
      project(c, pk.x, pk.y, this.tmp);
      if (!this.onScreen(this.tmp.x, this.tmp.y, 130 * c.zoom * PU)) {
        if (v) {
          if (v.glow.parent) this.objs.removeChild(v.glow);
          if (v.beam?.parent) this.objs.removeChild(v.beam);
          if (v.stack?.root.parent) this.objs.removeChild(v.stack.root);
        }
        continue;
      }
      if (!v) { v = this.makePickView(pk); this.pickViews.set(pk.id, v); }
      if (!v.glow.parent) this.objs.addChild(v.glow);
      if (v.beam && !v.beam.parent) this.objs.addChild(v.beam);
      if (v.stack && !v.stack.root.parent) this.objs.addChild(v.stack.root);
      const elev = w.map.heightAt(pk.x, pk.y) * VPF + (3 + Math.sin(this.time * 3 + pk.id) * 1.5) * PU;
      const z = this.sortKey(this.tmp.y, elev);
      if (v.stack) {
        v.stack.rot = this.time * 0.8 + pk.id;
        v.stack.place(this.tmp.x, this.tmp.y, c.angle, c.zoom, elev);
        v.stack.root.zIndex = z;
      }
      if (v.beam) {
        v.beam.position.set(this.tmp.x, this.tmp.y - elev * c.zoom * c.hz);
        v.beam.scale.set((c.zoom * 18) / 64, (c.zoom * 120 * c.hz) / 256);
        v.beam.alpha = 0.34 + Math.sin(this.time * 2.6 + pk.id) * 0.1;
        v.beam.zIndex = z - 2;
      }
      v.glow.position.set(this.tmp.x, this.tmp.y - (elev + 4) * c.zoom * c.hz);
      v.glow.zIndex = z - 1;
      const base = pk.kind === 'chi' ? 0.35 : pk.kind === 'element' ? 0.5 : 0.25;
      v.glow.scale.set(base * c.zoom * PU * (1 + Math.sin(this.time * 4 + pk.id) * 0.12));
      if (Math.random() < 0.06) this.fx.emit({ x: pk.x + (Math.random() - 0.5) * 0.4, y: pk.y + (Math.random() - 0.5) * 0.4, z: 2, vz: 12, life: 0.8, size: 2, color: v.glow.tint as number, add: true, tex: 'spark' });
    }
    for (const [id, v] of this.pickViews) if (!seen.has(id)) {
      v.glow.destroy(); v.beam?.destroy(); v.stack?.root.destroy({ children: true });
      this.pickViews.delete(id);
    }
  }

  private makePickView(pk: Pickup): PickView {
    const glow = new Sprite(TEX.glow);
    glow.anchor.set(0.5); glow.blendMode = 'add';
    glow.tint = pk.kind === 'chi' ? 0x7ff3ff : pk.kind === 'herb' ? 0x7dffa8 : pk.element ? ELEMENT_COLOR[pk.element] : 0xffffff;
    let stack: Stack | undefined;
    if (pk.kind === 'herb') stack = new Stack(herbModel());
    else if (pk.kind === 'tech') stack = new Stack(scrollModel(pk.element, false));
    else if (pk.kind === 'element') stack = new Stack(scrollModel(pk.element, true));
    let beam: Sprite | undefined;
    if (pk.kind === 'element') {
      // Pergaminho de elemento é raro: ganha uma coluna de luz.
      beam = new Sprite(TEX.beam);
      beam.anchor.set(0.5, 1); beam.blendMode = 'add'; beam.tint = glow.tint;
    }
    return { stack, glow, beam };
  }

  // ---------------- Zona ----------------
  private updateZone(dt: number) {
    const z = this.world.zone, S = this.world.map.size, c = this.cam;
    const col = ELEMENT_COLOR[z.element];
    const cx = z.x * VPT, cy = z.y * VPT, R = z.r * VPT;
    const zKey = `${cx.toFixed(1)}|${cy.toFixed(1)}|${R.toFixed(1)}|${z.element}`;
    if (zKey !== this.zoneKey) {
      this.zoneKey = zKey;
      const dark = mix(col, PAL.fog, 0.62);
      const gf = this.zoneFillG;
      gf.clear();
      gf.rect(-40 * VPT, -40 * VPT, (S + 80) * VPT, (S + 80) * VPT).fill({ color: dark, alpha: 0.44 });
      gf.circle(cx, cy, R).cut();
      const gp = this.zonePulseG;
      gp.clear();
      for (let i = 0; i < 3; i++) {
        const wd = (5 + i * 9) * PU;
        gp.circle(cx, cy, R + wd / 2).stroke({ width: wd, color: col, alpha: 0.2 - i * 0.05 });
      }
      const gr = this.zoneRimG;
      gr.clear();
      gr.circle(cx, cy, R + 2.6 * PU).stroke({ width: 1.4 * PU, color: 0x120c18, alpha: 0.55 });
      gr.circle(cx, cy, R).stroke({ width: 2.6 * PU, color: mix(col, 0xffffff, 0.6), alpha: 0.96 });
    }
    this.zonePulseG.alpha = 0.78 + Math.sin(this.time * 3.2) * 0.22;
    const gd = this.zoneDashG;
    if (z.done) {
      gd.visible = false;
    } else {
      gd.visible = true;
      const tr = z.tr * VPT;
      const dKey = z.tr.toFixed(2);
      if (dKey !== this.zoneDashKey) {
        this.zoneDashKey = dKey;
        gd.clear();
        const n = Math.max(16, Math.min(220, Math.round((z.tr * Math.PI * 2) / 1.05)));
        const step = (Math.PI * 2) / n;
        for (let i = 0; i < n; i++) {
          const a0 = i * step, a1 = a0 + step * 0.5;
          gd.moveTo(Math.cos(a0) * tr, Math.sin(a0) * tr).arc(0, 0, tr, a0, a1);
        }
        gd.stroke({ width: 1.1 * PU, color: 0xf4ead2, alpha: 0.5, cap: 'round' });
      }
      gd.position.set(z.tx * VPT, z.ty * VPT);
      gd.rotation = (this.time * 0.35) / Math.max(4, z.tr);
    }
    // Partículas do cataclismo no trecho da borda perto da câmera.
    const dcx = c.x - z.x, dcy = c.y - z.y, dc = Math.hypot(dcx, dcy);
    if (z.r > 0.5 && Math.abs(dc - z.r) < 17) {
      const a0 = Math.atan2(dcy, dcx), span = Math.min(Math.PI, 15 / z.r);
      let n = dt * 46;
      while (n > 0 && (n >= 1 || Math.random() < n)) {
        n--;
        const a = a0 + (Math.random() * 2 - 1) * span;
        const rr = z.r + Math.random() * 1.6;
        const x = z.x + Math.cos(a) * rr, y = z.y + Math.sin(a) * rr;
        if (z.element === 'fire') this.fx.emit({ x, y, z: 1, vz: 22 + Math.random() * 26, vx: (Math.random() - 0.5), life: 0.6 + Math.random() * 0.5, size: 4 + Math.random() * 3, color: Math.random() < 0.3 ? 0xffe0a0 : Math.random() < 0.5 ? 0xffa030 : 0xff4a1a, add: true, tex: 'flame', grow: -3 });
        else if (z.element === 'water') this.fx.emit({ x, y, z: 0, vz: 34 + Math.random() * 26, vx: (Math.random() - 0.5) * 1.5, vy: (Math.random() - 0.5) * 1.5, grav: 90, life: 0.8, size: 2.6, color: Math.random() < 0.4 ? 0xe8f8ff : col });
        else if (z.element === 'earth') this.fx.emit({ x, y, z: 0, vz: 16 + Math.random() * 20, vx: (Math.random() - 0.5), vy: (Math.random() - 0.5), grav: 30, life: 1 + Math.random() * 0.5, size: 3 + Math.random() * 2, color: Math.random() < 0.5 ? 0xb08a4e : 0x7a5c36, alpha: 0.85, drag: 1 });
        else this.fx.emit({ x, y, z: 4 + Math.random() * 18, vx: -Math.sin(a) * 7, vy: Math.cos(a) * 7, vz: 6, life: 0.55, size: 3, color: 0xffffff, alpha: 0.75, tex: 'spark', drag: 1 });
      }
    }
  }

  // ---------------- Eventos ----------------
  handleEvents(events: GameEvent[]) {
    const w = this.world;
    for (const e of events) {
      switch (e.type) {
        case 'hit': {
          const vis = e.target === this.viewerId || e.source === this.viewerId || this.isTileVisible(e.x, e.y);
          if (!vis) break;
          const col = ELEMENT_COLOR[e.element];
          for (let i = 0; i < 8; i++) this.fx.emit({ x: e.x, y: e.y, z: 8, vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.5) * 6, vz: 20 + Math.random() * 30, grav: 80, life: 0.45, size: 3, color: col, add: e.element === 'fire' });
          for (let i = 0; i < 5; i++) { const a = Math.random() * Math.PI * 2; this.fx.emit({ x: e.x, y: e.y, z: 9, vx: Math.cos(a) * 7, vy: Math.sin(a) * 7, vz: (Math.random() - 0.3) * 30, drag: 4, life: 0.22, size: 3.5, color: 0xffffff, add: true, tex: 'spark' }); }
          this.fx.emit({ x: e.x, y: e.y, z: 9, life: 0.14, size: 14, grow: 10, color: mix(col, 0xffffff, 0.5), add: true, tex: 'glow' });
          this.wave(e.x, e.y, 0.15, 0.55 + Math.min(1.1, e.amount * 0.035), 0.3, mix(col, 0xffffff, 0.35), 0.7);
          this.addNum(e.x, e.y, e.amount, e.target === this.viewerId ? 0xff6a5a : e.source === this.viewerId ? 0xffe08a : 0xfff2d0);
          const tv = this.playerViews.get(e.target);
          if (tv) {
            tv.hitT = 0.16;
            const src = e.source >= 0 ? w.players[e.source] : null;
            const hl = src ? Math.hypot(e.x - src.x, e.y - src.y) : 0;
            tv.hitX = hl > 0.01 ? (e.x - src!.x) / hl : 0; tv.hitY = hl > 0.01 ? (e.y - src!.y) / hl : 0;
          }
          if (e.target === this.viewerId) this.addShake(Math.min(8, 2 + e.amount * 0.25));
          break;
        }
        case 'impact': {
          if (!this.isTileVisible(e.x, e.y)) break;
          const big = e.kind === 'meteor';
          const col = ELEMENT_COLOR[e.element];
          const n = big ? 40 : 7;
          const fire = e.element === 'fire';
          for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, s = (big ? 6 : 2.5) * Math.random();
            this.fx.emit({ x: e.x, y: e.y, z: big ? 2 : 7, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 15 + Math.random() * (big ? 60 : 25), grav: 90, life: 0.5 + Math.random() * 0.3, size: big ? 6 : 3, color: fire ? (Math.random() < 0.5 ? 0xffb030 : 0xff4a1a) : col, add: fire, tex: fire ? 'flame' : 'dot' });
          }
          this.wave(e.x, e.y, 0.1, big ? 4.2 : 0.8, big ? 0.6 : 0.28, mix(col, 0xffffff, 0.3), big ? 1 : 0.55);
          if (big) {
            this.wave(e.x, e.y, 0.1, 2.4, 0.4, 0xfff0c0, 0.9);
            this.fx.emit({ x: e.x, y: e.y, z: 6, life: 0.3, size: 40, grow: 40, color: 0xffd080, add: true, tex: 'glow' });
            this.addShake(Math.max(0, 10 - Math.hypot(e.x - this.cam.x, e.y - this.cam.y)));
          }
          break;
        }
        case 'cast': {
          const v = this.playerViews.get(e.who);
          if (v) v.castT = 0.28;
          this.castFx(e);
          break;
        }
        case 'combo': {
          if (!this.isTileVisible(e.x, e.y)) break;
          const col = e.kind === 'steam' ? 0xffffff : e.kind === 'ice' ? 0xcff0ff : e.kind === 'dust' ? 0xc8a878 : e.kind === 'mud' ? 0x6a4c2e : e.kind === 'deflect' ? 0xffffff : 0xff8a2a;
          for (let i = 0; i < 14; i++) {
            const a = Math.random() * Math.PI * 2;
            this.fx.emit({ x: e.x, y: e.y, z: 4, vx: Math.cos(a) * 3, vy: Math.sin(a) * 3, vz: 20 + Math.random() * 30, life: 0.6, size: 3.5, color: col, alpha: 0.85, drag: 2, glow: e.kind === 'steam' || e.kind === 'deflect', add: e.kind === 'deflect' });
          }
          break;
        }
        case 'spike': {
          if (!this.isTileVisible(e.x, e.y)) break;
          for (let i = 0; i < 8; i++) this.fx.emit({ x: e.x + (Math.random() - 0.5) * 0.6, y: e.y + (Math.random() - 0.5) * 0.6, z: 0, vz: 50 + Math.random() * 40, vx: (Math.random() - 0.5) * 2, vy: (Math.random() - 0.5) * 2, grav: 160, life: 0.6, size: 4.5, color: Math.random() < 0.5 ? 0x8a6a42 : 0x6a4c2e });
          this.wave(e.x, e.y, 0.1, 0.9, 0.3, 0xd8b078, 0.5);
          this.addShake(Math.max(0, 4 - Math.hypot(e.x - this.cam.x, e.y - this.cam.y) * 0.5));
          break;
        }
        case 'burnObj': {
          const o = w.map.objects[e.objId];
          for (let i = 0; i < 16; i++) this.fx.emit({ x: o.tx + Math.random(), y: o.ty + Math.random(), z: 3, vz: 30 + Math.random() * 30, life: 0.8, size: 4, color: Math.random() < 0.5 ? 0x2a2228 : 0xff7a2a, add: false, drag: 1, grow: 3 });
          break;
        }
        case 'levelUp': case 'shrine': {
          const p = w.players[e.who];
          if (e.who !== this.viewerId && !this.isTileVisible(p.x, p.y)) break;
          for (let i = 0; i < 30; i++) {
            const a = Math.random() * Math.PI * 2;
            this.fx.emit({ x: p.x + Math.cos(a) * 0.6, y: p.y + Math.sin(a) * 0.6, z: 2, vz: 30 + Math.random() * 40, life: 1, size: 3.5, color: e.type === 'shrine' ? 0x7ff3ff : 0xffd24a, add: true, tex: 'spark' });
          }
          this.wave(p.x, p.y, 0.3, 2.6, 0.7, e.type === 'shrine' ? 0x7ff3ff : 0xffd24a, 0.9);
          this.wave(p.x, p.y, 0.2, 1.5, 0.5, 0xffffff, 0.6);
          break;
        }
        case 'kill': {
          const v = w.players[e.victim];
          if (e.victim !== this.viewerId && !this.isTileVisible(v.x, v.y)) break;
          for (let i = 0; i < 30; i++) {
            const a = Math.random() * Math.PI * 2, s = Math.random() * 3;
            this.fx.emit({ x: v.x, y: v.y, z: 6, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 20 + Math.random() * 40, grav: 80, life: 0.9, size: 3.5, color: ELEMENT_COLOR[v.primary], drag: 1 });
          }
          this.fx.emit({ x: v.x, y: v.y, z: 10, life: 0.4, size: 30, grow: 30, color: 0xffffff, add: true, tex: 'glow', alpha: 0.7 });
          // Queda: anel largo e fagulhas que sobem devagar na cor do elemento.
          this.wave(v.x, v.y, 0.2, 3.2, 0.75, mix(ELEMENT_COLOR[v.primary], 0xffffff, 0.4), 1);
          for (let i = 0; i < 12; i++) {
            const a = Math.random() * Math.PI * 2, r = Math.random() * 0.5;
            this.fx.emit({ x: v.x + Math.cos(a) * r, y: v.y + Math.sin(a) * r, z: 6 + Math.random() * 10, vx: (Math.random() - 0.5) * 0.6, vy: (Math.random() - 0.5) * 0.6, vz: 16 + Math.random() * 18, life: 1.3 + Math.random() * 0.7, size: 3, color: mix(ELEMENT_COLOR[v.primary], 0xffffff, 0.5), alpha: 0.85, add: true, glow: true });
          }
          if (e.victim === this.viewerId) this.addShake(9);
          break;
        }
        default: break;
      }
    }
  }

  private castFx(e: Extract<GameEvent, { type: 'cast' }>) {
    if (e.who !== this.viewerId && !this.isTileVisible(e.x, e.y)) return;
    const a = e.angle;
    const cone = (n: number, range: number, spread: number, col: () => number, opts: { add?: boolean; tex?: 'dot' | 'flame' | 'spark' | 'glow'; size?: number } = {}) => {
      for (let i = 0; i < n; i++) {
        const aa = a + (Math.random() - 0.5) * spread * 2, sp = range * (0.5 + Math.random() * 0.8);
        this.fx.emit({ x: e.x, y: e.y, z: 9, vx: Math.cos(aa) * sp * 2.2, vy: Math.sin(aa) * sp * 2.2, vz: Math.random() * 10, drag: 2.2, life: 0.45, size: opts.size ?? 3, color: col(), add: opts.add, tex: opts.tex, grow: 3 });
      }
    };
    switch (e.ability) {
      case 'flame_cone': cone(55, 3.6, 0.55, () => (Math.random() < 0.3 ? 0xfff0b0 : Math.random() < 0.5 ? 0xffa030 : 0xff4a1a), { add: true, tex: 'flame', size: 7 }); break;
      case 'gust': cone(40, 4.6, 0.6, () => 0xffffff, { size: 3.5, tex: 'spark' }); break;
      case 'water_whip':
        for (let i = 0; i < 30; i++) { const d = (i / 30) * 4.8; this.fx.emit({ x: e.x + Math.cos(a) * d, y: e.y + Math.sin(a) * d, z: 8 + Math.sin(i * 0.8) * 3, life: 0.3, size: 4 - i * 0.07, color: i % 3 === 0 ? 0xe8f8ff : 0x3aa8ff }); }
        break;
      case 'quake': case 'surf':
        for (let i = 0; i < 40; i++) { const aa = Math.random() * Math.PI * 2, r = e.ability === 'quake' ? 3 : 1; this.fx.emit({ x: e.x + Math.cos(aa) * r * Math.random(), y: e.y + Math.sin(aa) * r * Math.random(), z: 0, vz: 20 + Math.random() * 30, grav: 100, life: 0.6, size: 4, color: Math.random() < 0.5 ? 0x8a6a42 : 0xa08060 }); }
        if (e.ability === 'quake') { this.addShake(e.who === this.viewerId ? 6 : 3); this.wave(e.x, e.y, 0.3, 3.3, 0.5, 0xe0b878, 0.85); }
        break;
      case 'updraft': case 'air_step': case 'cyclone':
        for (let i = 0; i < 20; i++) { const aa = Math.random() * Math.PI * 2; this.fx.emit({ x: e.x + Math.cos(aa) * 0.6, y: e.y + Math.sin(aa) * 0.6, z: 0, vx: Math.cos(aa) * 2, vy: Math.sin(aa) * 2, vz: 15, life: 0.5, size: 3, color: 0xffffff, alpha: 0.75, tex: 'spark' }); }
        break;
      case 'jet': cone(25, 2, 0.4, () => (Math.random() < 0.4 ? 0xffe0a0 : 0xff7a2a), { add: true, tex: 'flame', size: 6 }); break;
      case 'heal_mist':
        for (let i = 0; i < 25; i++) { const aa = Math.random() * Math.PI * 2; this.fx.emit({ x: e.x + Math.cos(aa), y: e.y + Math.sin(aa), z: 2, vz: 12, life: 1, size: 6, color: 0xbff0ff, alpha: 0.5, glow: true }); }
        break;
      default: break;
    }
  }

  private addNum(x: number, y: number, amount: number, color: number) {
    let n = this.nums.find((q) => q.life <= 0);
    if (!n) {
      if (this.nums.length > 30) return;
      const t = new Text({ text: '', style: { fontFamily: UI_FONT, fontSize: 22, fontWeight: '800', fill: 0xffffff, stroke: { color: 0x120c18, width: 5, join: 'round' } } });
      t.anchor.set(0.5);
      this.ui.addChild(t);
      n = { t, x: 0, y: 0, z: 0, life: 0, s: 1, vx: 0 };
      this.nums.push(n);
    }
    n.t.text = String(amount); n.t.tint = color; n.t.visible = true;
    n.x = x + (Math.random() - 0.5) * 0.4; n.y = y; n.z = 22; n.life = 0.85;
    // Golpes fortes ganham número maior.
    n.s = 0.68 + Math.min(1, amount / 32) * 0.6;
    n.vx = (Math.random() - 0.5) * 26;
  }

  private updateNums(dt: number) {
    for (const n of this.nums) {
      if (n.life <= 0) { n.t.visible = false; continue; }
      n.life -= dt;
      const age = 0.85 - n.life;
      // Sobe rápido e freia; estoura no começo e assenta.
      n.z += dt * 46 * Math.max(0.15, 1 - age * 1.4);
      project(this.cam, n.x, n.y, this.tmp);
      n.t.position.set(this.tmp.x + n.vx * age, this.tmp.y - n.z * this.cam.zoom * PU * this.cam.hz);
      n.t.alpha = Math.min(1, n.life * 3.2);
      n.t.scale.set(n.s * (1 + Math.max(0, 0.14 - age) * 5));
    }
  }
}
