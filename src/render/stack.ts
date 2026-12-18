import { Container, Sprite, type Texture } from 'pixi.js';
import type { StackModel } from './voxel';
import { VIEW } from './view';

/** De onde vem a luz, na tela (esquerda, um pouco para baixo). Fixa: o objeto gira, a luz não. */
export const LIGHT_ANGLE = Math.atan2(0.35, -1);

/**
 * Objeto em sprite stacking: contornos (silhueta dilatada) atrás e fatias coloridas na frente.
 * Escolhe a textura de luz conforme a rotação na tela.
 */
export class Stack {
  readonly root = new Container();
  private color: Sprite[] = [];
  private colorZ: number[] = [];
  private outl: Sprite[] = [];
  private outlZ: number[] = [];
  private bucket = -1;
  private lr = NaN; private lz = NaN; private le = NaN; private ls = NaN;
  private llx = 0; private lly = 0; private lst = 1;
  private dirty = true;
  /**
   * Inclinação (personagens): deslocamento na tela por unidade de altura, em unidades do modelo.
   * `stretch` multiplica o passo vertical entre fatias (esticar e amassar).
   */
  leanX = 0; leanY = 0; stretch = 1;
  /** Balanço no topo (voxels), para árvores. */
  sway = 0;
  phase = 0;
  /** Altura em voxels do modelo (para rótulos/efeitos). */
  get height() { return this.model.h / this.model.res; }

  constructor(public model: StackModel, public rot = 0) {
    this.build();
  }

  private build() {
    const m = this.model;
    for (const o of m.outline) {
      const s = new Sprite(o.tex);
      s.anchor.set(0.5);
      this.outl.push(s); this.outlZ.push(o.z);
      this.root.addChild(s);
    }
    for (const z of m.slices) {
      const s = new Sprite();
      s.anchor.set(0.5);
      this.color.push(s); this.colorZ.push(z);
      this.root.addChild(s);
    }
  }

  private extra: Sprite[] = [];
  private extraZ: number[] = [];
  private extraK: number[] = [];

  /** Fatia extra por cima (sprite pintado à parte), na altura z em voxels. Não recebe setTint. */
  addSlice(tex: Texture, z: number, scaleMul = 1, ax = 0.5, ay = 0.5) {
    const s = new Sprite(tex);
    s.anchor.set(ax, ay);
    this.extra.push(s); this.extraZ.push(z); this.extraK.push(scaleMul);
    this.root.addChild(s);
    this.dirty = true;
  }

  /** Troca de modelo (pose). Reaproveita sprites quando as dimensões batem. */
  setModel(m: StackModel) {
    if (m === this.model) return;
    const same = m.slices.length === this.model.slices.length;
    this.model = m;
    if (same) {
      // Contornos só existem em fatias não vazias, então a contagem muda entre poses: ajusta sem reconstruir.
      while (this.outl.length > m.outline.length) { this.outl.pop()!.destroy(); this.outlZ.pop(); }
      while (this.outl.length < m.outline.length) {
        const s = new Sprite();
        s.anchor.set(0.5);
        if (this.tint >= 0) s.tint = this.tint;
        this.root.addChildAt(s, this.outl.length);
        this.outl.push(s); this.outlZ.push(0);
      }
      for (let k = 0; k < m.outline.length; k++) { this.outl[k].texture = m.outline[k].tex; this.outlZ[k] = m.outline[k].z; }
      for (let i = 0; i < m.slices.length; i++) this.colorZ[i] = m.slices[i];
    } else {
      this.root.removeChildren().forEach((c) => c.destroy());
      this.color = []; this.colorZ = []; this.outl = []; this.outlZ = [];
      this.extra = []; this.extraZ = []; this.extraK = [];
      this.build();
      if (this.tint >= 0) { const t = this.tint; this.tint = -1; this.setTint(t); }
    }
    this.bucket = -1;
    this.dirty = true;
  }

  /**
   * Corte: desenha o modelo só até esta altura (voxels) e fecha com uma tampa escura (a fatia do topo, descida).
   * Usado nas paredes que ficariam na frente de quem está dentro de uma construção. -1 = inteiro.
   */
  private cutZ = -1;
  setCut(z: number) {
    if (z === this.cutZ) return;
    this.cutZ = z;
    const zc = z * this.model.res, last = this.color.length - 1;
    for (let i = 0; i < this.color.length; i++) this.color[i].visible = z < 0 || this.colorZ[i] < zc || i === last;
    for (let k = 0; k < this.outl.length; k++) this.outl[k].visible = z < 0 || this.outlZ[k] < zc;
    this.applyTint();
    this.dirty = true;
  }
  private applyTint() {
    const t = this.tint < 0 ? 0xffffff : this.tint, last = this.color.length - 1;
    if (last < 0) return;
    // Tampa do corte: a mesma tinta, escurecida.
    this.color[last].tint = this.cutZ < 0 ? t : ((((t >> 16) & 255) * 0.5) << 16) | ((((t >> 8) & 255) * 0.47) << 8) | (((t & 255) * 0.56) | 0);
  }

  /** Tinta (névoa) só no modelo voxel; fatias extras ficam de fora. */
  private tint = -1;
  setTint(t: number) {
    if (t === this.tint) return;
    this.tint = t;
    for (const s of this.color) s.tint = t;
    for (const s of this.outl) s.tint = t;
    if (this.cutZ >= 0) this.applyTint();
  }

  place(sx: number, sy: number, camAngle: number, zoom: number, elevVox: number, time = 0) {
    this.root.position.set(sx, sy);
    const r = camAngle + this.rot;
    const m = this.model, N = m.buckets;
    let b = 0;
    if (N > 1) {
      b = Math.round((LIGHT_ANGLE - r) / ((Math.PI * 2) / N));
      b = ((b % N) + N) % N;
    }
    if (b !== this.bucket) {
      const tex = m.get(b);
      for (let i = 0; i < this.color.length; i++) this.color[i].texture = tex[i];
      this.bucket = b;
    }
    const sway = this.sway ? Math.round(Math.sin(time * 1.3 + this.phase) * this.sway * zoom * 6) / 6 : 0;
    const geomSame = !this.dirty && r === this.lr && zoom === this.lz && elevVox === this.le
      && this.leanX === this.llx && this.leanY === this.lly && this.stretch === this.lst;
    if (geomSame && sway === this.ls) return;
    const hInv = 1 / m.h;
    if (geomSame) {
      this.ls = sway;
      const lx = (this.leanX * zoom) / m.res;
      for (let i = 0; i < this.color.length; i++) {
        const z = this.colorZ[i] * hInv;
        this.color[i].x = sway * z * z + lx * this.colorZ[i];
      }
      for (let k = 0; k < this.outl.length; k++) {
        const z = this.outlZ[k] * hInv;
        this.outl[k].x = sway * z * z + lx * this.outlZ[k];
      }
      return;
    }
    this.dirty = false;
    this.lr = r; this.lz = zoom; this.le = elevVox; this.ls = sway;
    this.llx = this.leanX; this.lly = this.leanY; this.lst = this.stretch;
    // Inclinação: as fatias giram e depois o conjunto é achatado no Y da tela (gy).
    // O passo vertical entre fatias, já na tela, é hz * zoom; dentro do root achatado, divide por gy.
    this.root.scale.set(1, VIEW.gy);
    const kz = zoom * VIEW.hz / VIEW.gy;
    const rs = 1 / m.res;
    const sc = zoom / (m.K * m.res);
    // Inclinação: cada fatia desliza na tela conforme a altura. O root já achata o Y, então divide por gy.
    const lx = this.leanX * zoom, ly = (this.leanY * zoom) / VIEW.gy, st = this.stretch;
    const capAt = this.cutZ >= 0 ? this.color.length - 1 : -1;
    for (let i = 0; i < this.color.length; i++) {
      const s = this.color[i], zu = i === capAt ? Math.min(this.cutZ, this.colorZ[i] * rs) : this.colorZ[i] * rs;
      s.rotation = r;
      s.scale.set(sc);
      s.y = -(zu * st + elevVox) * kz + ly * zu;
      const z = this.colorZ[i] * hInv;
      s.x = (sway ? sway * z * z : 0) + lx * zu;
    }
    for (let k = 0; k < this.extra.length; k++) {
      const s = this.extra[k];
      s.rotation = r;
      s.scale.set(zoom * this.extraK[k]);
      s.y = -(this.extraZ[k] + elevVox) * kz;
    }
    for (let k = 0; k < this.outl.length; k++) {
      const s = this.outl[k], zu = this.outlZ[k] * rs;
      s.rotation = r;
      s.scale.set(sc);
      s.y = -(zu * st + elevVox) * kz + ly * zu;
      const z = this.outlZ[k] * hInv;
      s.x = (sway ? sway * z * z : 0) + lx * zu;
    }
  }
}
