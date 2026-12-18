import { Sprite, type Container } from 'pixi.js';
import { NL } from '../sim/config';
import { G_TATAMI, TREE_BAMBOO, TREE_CHERRY, TREE_DEAD, TREE_PINE, VOID } from '../sim/map';
import { DX, DY } from '../sim/nav';
import type { ObjKind, Player, Shrine, WorldObject } from '../sim/types';
import type { World } from '../sim/world';
import {
  barrelModel, cliffModel, columnModel, crateModel, floorModel, furnaceModel, parapetModel, roofPiece, screenModel, shelfModel, stairModel, STOREY, tableModel, wallModel,
} from './build';
import { bushModel, lanternModel, rockModel, shrineModel, treeModel } from './models';
import { project, TEX, type Cam, type Particles } from './particles';
import { PU, VPF, VPT } from './scale';
import { Stack } from './stack';
import { VIEW } from './view';

/** O que o cenário precisa do renderizador: câmera, camadas, névoa e a ordem de desenho. */
export interface SceneHost {
  world: World; cam: Cam; fx: Particles;
  /** Camada ordenada por profundidade (objetos, jogadores) e a de luzes pintadas no chão. */
  objs: Container; lights: Container;
  /** Tiles à vista de quem a câmera segue e a névoa atual de cada tile (0 = limpo). */
  vis: Uint8Array; fogCur: Float32Array;
  fogTint(x: number, y: number, soft?: boolean): number;
  farTint(dx: number, dy: number): number;
  sortKey(sy: number, elevVox: number): number;
  xray(v: Stack, sx: number, sy: number, elev: number, halfW: number): void;
}

type Cls = 'floor' | 'stair' | 'roof' | 'object';
/**
 * Tudo o que é fixo no mapa e tem altura: objetos (árvore, parede, móvel) e as peças de construção montadas
 * a partir dele (pisos de cima, degraus, telhados). O modelo só é assado quando a peça aparece pela primeira vez.
 */
interface Piece {
  cls: Cls; tx: number; ty: number; level: number;
  /** Altura da base e altura aproximada da peça, em voxels. */
  elev: number; tall: number;
  /** Grupo da construção (0 = nenhuma) e se a peça fica por dentro: some junto com o telhado. */
  grp: number; inner: boolean;
  /** Parte de construção: fica translúcida quando tapa quem a câmera segue, e desce a um toco quando ele está dentro. */
  arch: boolean; cuts: boolean;
  obj: WorldObject | null;
  /** Monta o modelo. `rise` é quanto a base sobe além de `elev` (o telhado só sabe isso depois de montado). */
  make: () => { view: Stack; rise: number } | null;
  view: Stack | null; dead: boolean; ghost: number;
}

/** Altura aproximada de cada objeto, em voxels (para saber quando sai da tela e quando tapa alguém). */
const OBJ_TALL: Record<ObjKind, number> = {
  tree: 64, bigrock: 34, rock: 18, bush: 16, shrine: 54, lantern: 34, wall: STOREY, window: STOREY, parapet: 11, column: STOREY, cliff: STOREY,
  crate: 18, barrel: 20, table: 11, shelf: 32, screen: 26, furnace: 36,
};
const ARCH = new Set<ObjKind>(['wall', 'window', 'cliff', 'column', 'parapet']);
/** O piso entra antes de tudo o que está em cima dele; o telhado, depois. */
const zBias = (cls: Cls, tileD: number) => (cls === 'floor' ? 0.25 - tileD : cls === 'roof' ? 0.5 : 0);
/** Chama de lanterna: tremula um pouco, cada uma no seu tempo. */
const flicker = (id: number, time: number) => 0.8 + Math.sin(time * 7 + id * 2.3) * 0.08 + Math.sin(time * 17 + id) * 0.05;
/** Toco de parede cortada, em voxels. */
const STUB = 7;

export class Scenery {
  private pieces: Piece[] = [];
  /** Quanto cada construção está aberta (0 fechada, 1 aberta) e até que nível se vê dentro dela. */
  private openA = new Map<number, number>();
  private openLv = new Map<number, number>();
  private shrineLights = new Map<number, Sprite>();
  private lanternLights = new Map<number, Sprite>();
  private shrineById = new Map<number, Shrine>();
  private tmp = { x: 0, y: 0 };

  constructor(private h: SceneHost) {
    this.buildPieces();
    this.buildLights();
  }

  private grpAt(i: number): number { const m = this.h.world.map, b = m.bld[i]; return b ? m.buildings[b - 1].group : 0; }

  private buildPieces() {
    const m = this.h.world.map, S = m.size;
    const add = (cls: Cls, tx: number, ty: number, level: number, elev: number, tall: number, grp: number, inner: boolean, make: Piece['make'], obj: WorldObject | null = null) => {
      const arch = obj ? ARCH.has(obj.kind) : true;
      this.pieces.push({ cls, tx, ty, level, elev, tall, grp, inner, arch, cuts: !!obj && arch && obj.kind !== 'parapet', obj, make, view: null, dead: false, ghost: 1 });
    };
    // Por dentro: coberto e sem nenhum vizinho a céu aberto.
    const enclosed = (tx: number, ty: number, L: number) => {
      if (!m.covered(tx, ty, L)) return false;
      for (let d = 0; d < 4; d++) if (!m.covered(tx + DX[d], ty + DY[d], L)) return false;
      return true;
    };
    for (let L = 1; L < NL; L++) for (let i = 0; i < S * S; i++) {
      const g = m.floor[L][i];
      if (g === VOID) continue;
      const tx = i % S, ty = (i / S) | 0;
      add('floor', tx, ty, L, L * STOREY - 2, 3, this.grpAt(i), m.covered(tx, ty, L), () => ({ view: new Stack(floorModel(g, (tx * 7 + ty * 13) & 3, g === G_TATAMI && ((tx >> 1) + ty) % 2 === 1), 0), rise: 0 }));
    }
    for (const st of m.stairs) for (let k = 0; k < st.len; k++) {
      const tx = st.x + DX[st.dir] * k, ty = st.y + DY[st.dir] * k;
      add('stair', tx, ty, st.level, st.level * STOREY, STOREY, this.grpAt(ty * S + tx), m.covered(tx, ty, st.level), () => ({ view: new Stack(stairModel(st.look, st.len, k), (st.dir * Math.PI) / 2), rise: 0 }));
    }
    for (const r of m.roofs) {
      const grp = m.buildings[r.bld - 1].group;
      for (let ty = r.y0; ty <= r.y1; ty++) for (let tx = r.x0; tx <= r.x1; tx++) {
        if (tx >= r.hx0 && tx <= r.hx1 && ty >= r.hy0 && ty <= r.hy1) continue;
        add('roof', tx, ty, r.level, r.level * STOREY - 3, 22, grp, false, () => {
          const made = roofPiece(r, tx, ty);
          return made && { view: new Stack(made.model, 0), rise: made.base };
        });
      }
    }
    for (const o of m.objects) {
      const grp = this.grpAt(o.ty * S + o.tx);
      add('object', o.tx, o.ty, o.level, o.level * STOREY, OBJ_TALL[o.kind], grp, grp > 0 && enclosed(o.tx, o.ty, o.level), () => ({ view: this.makeObj(o), rise: 0 }), o);
    }
  }

  /** Poças de luz no chão do térreo, em volta de santuários e lanternas. */
  private buildLights() {
    const m = this.h.world.map;
    const pool = (x: number, y: number, tint: number, size: number) => {
      const l = new Sprite(TEX.glow);
      l.anchor.set(0.5); l.tint = tint; l.blendMode = 'add';
      l.position.set(x * VPT, y * VPT);
      l.scale.set((VPT * size) / 64);
      this.h.lights.addChild(l);
      return l;
    };
    for (const sh of m.shrines) {
      this.shrineById.set(sh.id, sh);
      if (sh.z === 0) this.shrineLights.set(sh.id, pool(sh.x, sh.y, 0x7ff3ff, 4));
    }
    for (const o of m.objects) if (o.kind === 'lantern' && o.level === 0) this.lanternLights.set(o.id, pool(o.tx + 0.5, o.ty + 0.5, 0xff9838, 5.4));
  }

  /** As poças de luz não dependem de o objeto estar na tela nem de a casa estar aberta: estão pintadas no chão. */
  private updateLights(time: number) {
    for (const [id, pool] of this.lanternLights) pool.alpha = 0.5 * flicker(id, time);
    for (const [id, pool] of this.shrineLights) pool.alpha = (this.shrineById.get(id)?.cooldown ?? 1) <= 0 ? 0.22 + Math.sin(time * 3) * 0.06 : 0.04;
  }

  /** Solta as peças que estão fora da camada de desenho (as que estão nela vão embora com o renderizador). */
  destroy() {
    for (const p of this.pieces) if (p.view && !p.view.root.parent) p.view.root.destroy({ children: true });
    this.pieces.length = 0;
  }

  // ---------------- O que aparece ----------------
  /**
   * Transparência de uma peça pela regra de dentro e fora, ou -1 se não é desenhada. Construção fechada mostra só
   * a casca. Aberta, some o que está acima de quem olha e o que ficou por baixo do piso em que ele está.
   */
  private alphaOf(cls: Cls, level: number, grp: number, inner: boolean): number {
    const a = grp ? this.openA.get(grp) ?? 0 : 0;
    if (a <= 0.02) return inner ? -1 : 1;
    const cl = this.openLv.get(grp) ?? 0;
    if (level > cl) return 1 - a;
    if (inner && level < (cls === 'stair' ? cl - 1 : cl)) return -1;
    return 1;
  }

  /** Há laje ou telhado à mostra por cima deste ponto? (quem está embaixo não aparece) */
  hiddenUnder(x: number, y: number, z: number): boolean {
    const m = this.h.world.map, tx = Math.floor(x), ty = Math.floor(y);
    if (!m.inBounds(tx, ty)) return false;
    const L = m.levelOf(z), i = ty * m.size + tx;
    if (!m.covered(tx, ty, L)) return false;
    const g = this.grpAt(i);
    if ((this.openA.get(g) ?? 0) < 0.5) return true;
    const cl = this.openLv.get(g) ?? 0;
    for (let K = L + 1; K <= cl && K < NL; K++) if (m.floor[K][i] !== VOID) return true;
    return false;
  }

  /** O piso do nível L neste tile está sendo desenhado? (para mirar nele) */
  floorShown(tx: number, ty: number, L: number): boolean {
    const m = this.h.world.map, i = ty * m.size + tx;
    return m.floor[L][i] !== VOID && this.alphaOf('floor', L, this.grpAt(i), m.covered(tx, ty, L)) > 0.5;
  }

  /** Abre a construção que cobre quem a câmera segue, ou a da soleira em que ele pisa, e fecha as outras aos poucos. */
  private updateOpen(viewer: Player, dt: number) {
    const m = this.h.world.map;
    const tx = Math.floor(viewer.x), ty = Math.floor(viewer.y), i = ty * m.size + tx, L = m.levelOf(viewer.z);
    let cg = 0;
    if (viewer.alive && m.inBounds(tx, ty)) {
      if (m.bld[i] && m.covered(tx, ty, L)) cg = this.grpAt(i);
      else if (m.peek[i]) cg = m.buildings[m.peek[i] - 1].group;
    }
    if (cg) { this.openLv.set(cg, L); if (!this.openA.has(cg)) this.openA.set(cg, 0); }
    const k = Math.min(1, dt * 9);
    for (const [g, a] of this.openA) {
      const t = g === cg ? 1 : 0, n = Math.abs(t - a) < 0.02 ? t : a + (t - a) * k;
      if (n === 0) this.openA.delete(g); else this.openA.set(g, n);
    }
  }

  update(viewer: Player, dt: number, time: number) {
    const { cam: c, objs } = this.h, m = this.h.world.map;
    this.updateOpen(viewer, dt);
    this.updateLights(time);
    project(c, viewer.x, viewer.y, this.tmp);
    const vsx = this.tmp.x, vsy = this.tmp.y, u = c.zoom * c.hz, vEl = viewer.z * VPF, Lv = m.levelOf(viewer.z);
    const mg = 90 + c.ppt, tileD = VPT * c.zoom * c.gy, kg = Math.min(1, dt * 10);
    /** Tapa quem a câmera segue? Peça desenhada na frente dele, na mesma coluna da tela, do pé à cabeça. */
    const covers = (sx: number, sy: number, elev: number, tall: number) =>
      sy > vsy + 2 && Math.abs(sx - vsx) < c.ppt * 1.25 && sy - (elev + tall) * u < vsy - (vEl + 8) * u && sy - elev * u > vsy - (vEl + 34) * u;

    for (const p of this.pieces) {
      if (p.dead) continue;
      if (p.obj && !p.obj.alive) { p.view?.root.destroy({ children: true }); p.view = null; p.dead = true; continue; }
      project(c, p.tx + 0.5, p.ty + 0.5, this.tmp);
      const sx = this.tmp.x, sy = this.tmp.y;
      const onScreen = sx > -mg && sx < c.W + mg && sy - p.elev * u > -mg && sy - (p.elev + p.tall) * u < c.H + mg;
      let al = onScreen ? this.alphaOf(p.cls, p.level, p.grp, p.inner) : -1;
      if (al > 0.02 && p.arch) {
        p.ghost += ((covers(sx, sy, p.elev, p.tall) ? 0.22 : 1) - p.ghost) * kg;
        al *= p.ghost;
      }
      if (al <= 0.02) { if (p.view?.root.parent) objs.removeChild(p.view.root); continue; }
      if (!p.view) {
        const made = p.make();
        if (!made) { p.dead = true; continue; }
        p.view = made.view; p.elev += made.rise;
      }
      const v = p.view;
      if (!v.root.parent) objs.addChild(v.root);
      // Dentro de uma construção aberta, a parede que ficaria na frente de quem olha desce até um toco.
      if (p.cuts) v.setCut(p.grp && (this.openA.get(p.grp) ?? 0) > 0.5 && p.level === (this.openLv.get(p.grp) ?? 0) && sy > vsy - tileD * 0.3 ? STUB : -1);
      v.place(sx, sy, c.angle, c.zoom, p.elev, time);
      v.root.zIndex = this.h.sortKey(sy, p.level * STOREY) + zBias(p.cls, tileD);
      v.root.alpha = al;
      if (p.obj) {
        v.setTint(this.h.fogTint(p.tx + 0.5, p.ty + 0.5));
        if (VIEW.xray) this.h.xray(v, sx, sy, p.elev, 0.75);
        this.animate(p.obj, v, dt, time);
      } else {
        // O piso em que quem olha está segue a névoa de visão; telhado e piso visto de fora só escurecem com a distância.
        v.setTint(p.cls !== 'roof' && p.level === Lv ? this.h.fogTint(p.tx + 0.5, p.ty + 0.5, true) : this.h.farTint(p.tx + 0.5 - viewer.x, p.ty + 0.5 - viewer.y));
      }
    }
  }

  /** Vida de cada objeto: pétalas da cerejeira, chama da lanterna, brilho e coluna de luz do santuário, fumaça da fornalha. */
  private animate(o: WorldObject, v: Stack, dt: number, time: number) {
    const { cam: c, fx, vis, fogCur } = this.h;
    const idx = o.ty * this.h.world.map.size + o.tx, elev = o.level * STOREY;
    const lit = 1 - fogCur[idx], up = (c.zoom * c.hz) / c.gy;
    if (o.kind === 'tree') {
      if (o.variant === TREE_CHERRY && o.id % 2 === 0 && Math.random() < dt * 1.8 && vis[idx]) {
        fx.emit({ x: o.tx + 0.5 + (Math.random() - 0.5) * 1.2, y: o.ty + 0.5 + (Math.random() - 0.5) * 1.2, z: (elev + 40) / PU, vx: 0.5 + Math.random() * 0.4, vy: 0.2, vz: -7, life: 3.2, size: 1.7, color: Math.random() < 0.5 ? 0xffc8de : 0xff9fc4 });
      }
    } else if (o.kind === 'lantern') {
      // O brilho apaga junto com a névoa.
      const glow = v.root.getChildByLabel('glow') as Sprite | null;
      if (glow) {
        glow.alpha = 0.85 * flicker(o.id, time) * lit;
        glow.position.set(0, -(elev + 21) * up);
        glow.scale.set((c.zoom * 34) / 64);
      }
    } else if (o.kind === 'shrine') {
      const ready = (this.shrineById.get(o.id)?.cooldown ?? 1) <= 0;
      const glow = v.root.getChildByLabel('glow') as Sprite | null;
      if (glow) {
        // O brilho é aditivo e não recebe setTint: apaga junto com a névoa.
        glow.alpha = (ready ? 0.55 + Math.sin(time * 3) * 0.2 : 0.1) * lit;
        glow.position.set(0, -(elev + 29) * up);
        glow.scale.set((c.zoom * 44) / 64);
      }
      const beam = v.root.getChildByLabel('beam') as Sprite | null;
      if (beam) {
        // Coluna de luz enquanto o santuário está pronto: marco visível de longe.
        const k = ready ? 0.3 + Math.sin(time * 2.2 + o.id) * 0.08 : 0;
        beam.alpha += (k * lit - beam.alpha) * Math.min(1, dt * 4);
        beam.position.set(0, -(elev + 30) * up);
        beam.scale.set((c.zoom * 26) / 64, (c.zoom * 190 * c.hz) / c.gy / 256);
      }
    } else if (o.kind === 'furnace' && Math.random() < dt * 5 && vis[idx]) {
      fx.emit({ x: o.tx + 0.5, y: o.ty + 0.5, z: (elev + 36) / PU, vx: (Math.random() - 0.5) * 0.4, vz: 9 + Math.random() * 6, life: 1.4, size: 2.6, color: Math.random() < 0.3 ? 0xff9a3a : 0x5a5258, alpha: 0.6, add: Math.random() < 0.3 });
    }
  }

  // ---------------- Modelos ----------------
  /** Máscara de vizinhos (1 leste, 2 sul, 4 oeste, 8 norte) cujo objeto, no mesmo nível, é de um dos tipos. */
  private maskOf(o: WorldObject, kinds: readonly ObjKind[]): number {
    const m = this.h.world.map;
    let mask = 0;
    for (let d = 0; d < 4; d++) {
      const x = o.tx + DX[d], y = o.ty + DY[d];
      if (!m.inBounds(x, y)) continue;
      const id = m.objAt[o.level][y * m.size + x];
      if (id >= 0 && m.objects[id].alive && kinds.includes(m.objects[id].kind)) mask |= 1 << d;
    }
    return mask;
  }

  private makeObj(o: WorldObject): Stack {
    /** Brilho aditivo preso ao objeto (lanterna, santuário). */
    const glow = (s: Stack, tint: number) => {
      const g = new Sprite(TEX.glow);
      g.anchor.set(0.5); g.tint = tint; g.blendMode = 'add'; g.label = 'glow';
      s.root.addChild(g);
      return s;
    };
    switch (o.kind) {
      case 'tree': {
        const s = new Stack(treeModel(o.variant), o.rot);
        s.sway = o.variant === TREE_PINE ? 1.2 : o.variant === TREE_BAMBOO ? 2.6 : o.variant === TREE_DEAD ? 0.4 : 1.8;
        s.phase = o.tx * 0.7 + o.ty * 0.3;
        return s;
      }
      case 'bush': { const s = new Stack(bushModel(o.variant), o.rot); s.sway = o.variant === 3 ? 1.5 : 0.6; s.phase = o.tx + o.ty; return s; }
      case 'rock': return new Stack(rockModel(false, o.variant), o.rot);
      case 'bigrock': return new Stack(rockModel(true, o.variant), o.rot);
      case 'lantern': return glow(new Stack(lanternModel(), 0), 0xffa040);
      case 'shrine': {
        const s = new Stack(shrineModel(), 0);
        const beam = new Sprite(TEX.beam);
        beam.anchor.set(0.5, 1); beam.tint = 0x9ff6ff; beam.blendMode = 'add'; beam.label = 'beam'; beam.alpha = 0;
        s.root.addChild(beam);
        return glow(s, 0x7ff3ff);
      }
      case 'wall': return new Stack(wallModel(o.variant, this.maskOf(o, WALLS)), 0);
      case 'window': {
        const mask = this.maskOf(o, WALLS);
        return new Stack(wallModel(o.variant, mask, mask === 5 || mask === 10), 0);
      }
      case 'parapet': return new Stack(parapetModel(o.variant, this.maskOf(o, RAILS)), 0);
      case 'column': return new Stack(columnModel(o.variant), 0);
      case 'cliff': return new Stack(cliffModel(o.variant, ~this.maskOf(o, CLIFFS) & 15, o.tx * 31 + o.ty * 17), 0);
      case 'crate': return new Stack(crateModel(o.tx + o.ty), o.rot);
      case 'barrel': return new Stack(barrelModel(), 0);
      case 'table': return new Stack(tableModel(), o.rot);
      case 'shelf': {
        // De costas para a parede em que encosta.
        const mask = this.maskOf(o, WALLS);
        return new Stack(shelfModel(), mask & 8 ? Math.PI : mask & 2 ? 0 : mask & 1 ? -Math.PI / 2 : mask & 4 ? Math.PI / 2 : o.rot);
      }
      case 'screen': return new Stack(screenModel(), o.rot);
      case 'furnace': return new Stack(furnaceModel(), 0);
    }
  }
}

const WALLS: readonly ObjKind[] = ['wall', 'window'];
const RAILS: readonly ObjKind[] = ['parapet', 'wall', 'window'];
const CLIFFS: readonly ObjKind[] = ['cliff'];
