import { Container, Sprite, type Texture } from 'pixi.js';
import { PU } from './scale';
import { canvasTexture } from './voxel';

export interface Cam {
  x: number; y: number; angle: number; zoom: number; W: number; H: number;
  cos: number; sin: number; ppt: number; sx: number; sy: number;
  /** Achatamento do chão no eixo Y da tela (1 = sem achatar) e fator da altura. Ver view.ts. */
  gy: number; hz: number;
}

export function project(cam: Cam, wx: number, wy: number, out: { x: number; y: number }) {
  const dx = (wx - cam.x) * cam.ppt, dy = (wy - cam.y) * cam.ppt;
  out.x = cam.W / 2 + dx * cam.cos - dy * cam.sin + cam.sx;
  out.y = cam.H / 2 + (dx * cam.sin + dy * cam.cos) * cam.gy + cam.sy;
}

export const TEX = {
  px: null as unknown as Texture,
  glow: null as unknown as Texture,
  blob: null as unknown as Texture,
  ring: null as unknown as Texture,
  crescent: null as unknown as Texture,
  rubble: null as unknown as Texture,
  puff: null as unknown as Texture,
  puddle: null as unknown as Texture,
  arc: null as unknown as Texture,
  dot: null as unknown as Texture,
  flame: null as unknown as Texture,
  spark: null as unknown as Texture,
  swoosh: null as unknown as Texture,
  wave: null as unknown as Texture,
  vignette: null as unknown as Texture,
  shock: null as unknown as Texture,
  foot: null as unknown as Texture,
  chevron: null as unknown as Texture,
  beam: null as unknown as Texture,
  grade: null as unknown as Texture,
};
export type PTex = 'dot' | 'glow' | 'flame' | 'spark' | 'puff';

export function initTextures() {
  if (TEX.px) return;
  TEX.px = canvasTexture(4, 4, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 4, 4); });
  TEX.dot = canvasTexture(32, 32, (c) => { c.fillStyle = '#fff'; c.beginPath(); c.arc(16, 16, 14, 0, Math.PI * 2); c.fill(); });
  TEX.flame = canvasTexture(32, 48, (c) => {
    // Gota de fogo: núcleo branco, corpo claro, ponta afinando para cima
    const g = c.createRadialGradient(16, 32, 0, 16, 30, 16);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(255,255,255,0.85)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(16, 2); c.bezierCurveTo(24, 16, 30, 26, 28, 34); c.arc(16, 34, 12, 0, Math.PI); c.bezierCurveTo(2, 26, 8, 16, 16, 2); c.fill();
  });
  TEX.spark = canvasTexture(64, 16, (c) => {
    const g = c.createLinearGradient(0, 0, 64, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.7, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,1)');
    c.fillStyle = g; c.beginPath(); c.moveTo(0, 8); c.quadraticCurveTo(48, 2, 62, 8); c.quadraticCurveTo(48, 14, 0, 8); c.fill();
  });
  TEX.swoosh = canvasTexture(96, 96, (c) => {
    // Lâmina de vento: crescente afinando nas pontas, com linha interna
    c.fillStyle = '#fff';
    c.beginPath(); c.arc(30, 48, 40, -1.15, 1.15); c.arc(18, 48, 34, 1.0, -1.0, true); c.closePath(); c.fill();
    c.globalAlpha = 0.45;
    c.beginPath(); c.arc(16, 48, 30, -0.9, 0.9); c.arc(8, 48, 27, 0.8, -0.8, true); c.closePath(); c.fill();
  });
  TEX.wave = canvasTexture(128, 64, (c) => {
    // Onda vista de cima: corpo azul (tingido) com crista de espuma
    const g = c.createRadialGradient(64, 40, 4, 64, 40, 60);
    g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.8, 'rgba(255,255,255,0.85)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.beginPath(); c.ellipse(64, 38, 60, 24, 0, Math.PI, 0); c.ellipse(64, 38, 60, 14, 0, 0, Math.PI); c.fill();
  });
  TEX.vignette = canvasTexture(256, 256, (c) => {
    // Escurece os cantos e um pouco mais a base, onde fica o HUD.
    const g = c.createRadialGradient(128, 118, 56, 128, 128, 186);
    g.addColorStop(0, 'rgba(13,10,31,0)'); g.addColorStop(0.6, 'rgba(13,10,31,0.22)'); g.addColorStop(1, 'rgba(9,6,22,0.86)');
    c.fillStyle = g; c.fillRect(0, 0, 256, 256);
    const b = c.createLinearGradient(0, 170, 0, 256);
    b.addColorStop(0, 'rgba(9,6,22,0)'); b.addColorStop(1, 'rgba(9,6,22,0.38)');
    c.fillStyle = b; c.fillRect(0, 170, 256, 86);
  });
  TEX.grade = canvasTexture(64, 64, (c) => {
    // Gradação (multiplicar): luz quente do alto à esquerda, sombra fria embaixo à direita.
    const g = c.createLinearGradient(0, 0, 64, 64);
    g.addColorStop(0, '#fff3dc'); g.addColorStop(0.45, '#f6ecea'); g.addColorStop(1, '#c4c0ee');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  });
  TEX.shock = canvasTexture(128, 128, (c) => {
    // Onda de choque: anel fino com cauda suave para dentro.
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.55, 'rgba(255,255,255,0)'); g.addColorStop(0.84, 'rgba(255,255,255,0.35)');
    g.addColorStop(0.92, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  });
  TEX.foot = canvasTexture(128, 128, (c) => {
    // Anel sob os pés: traço nítido com um halo curto para dentro.
    const g = c.createRadialGradient(64, 64, 30, 64, 64, 60);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,0.28)');
    c.fillStyle = g; c.beginPath(); c.arc(64, 64, 58, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(26,18,32,0.9)'; c.lineWidth = 8; c.beginPath(); c.arc(64, 64, 56, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = '#fff'; c.lineWidth = 4; c.beginPath(); c.arc(64, 64, 56, 0, Math.PI * 2); c.stroke();
  });
  TEX.chevron = canvasTexture(64, 64, (c) => {
    // Ponta de seta (aponta para +x), com contorno em tinta.
    const path = () => { c.beginPath(); c.moveTo(58, 32); c.lineTo(16, 8); c.lineTo(26, 32); c.lineTo(16, 56); c.closePath(); };
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(26,18,32,0.95)'; c.lineWidth = 8; path(); c.stroke();
    c.fillStyle = '#fff'; path(); c.fill();
  });
  TEX.beam = canvasTexture(64, 256, (c) => {
    // Coluna de luz: forte na base, some no alto; suave nas laterais.
    const v = c.createLinearGradient(0, 256, 0, 0);
    v.addColorStop(0, 'rgba(255,255,255,0.9)'); v.addColorStop(0.35, 'rgba(255,255,255,0.4)'); v.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = v; c.fillRect(0, 0, 64, 256);
    c.globalCompositeOperation = 'destination-in';
    const h = c.createLinearGradient(0, 0, 64, 0);
    h.addColorStop(0, 'rgba(0,0,0,0)'); h.addColorStop(0.5, 'rgba(0,0,0,1)'); h.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = h; c.fillRect(0, 0, 64, 256);
  });
  TEX.glow = canvasTexture(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  }, false);
  TEX.blob = canvasTexture(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.75, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  }, false);
  TEX.puff = canvasTexture(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,0.75)'); g.addColorStop(0.5, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  }, false);
  TEX.puddle = canvasTexture(64, 64, (c) => {
    // Poça: manchas unidas, borda clara e reflexos
    const blobs = [[32, 32, 21], [20, 26, 13], [44, 36, 13], [30, 44, 11], [38, 20, 11]];
    const path = () => { c.beginPath(); for (const [x, y, r] of blobs) { c.moveTo(x + r, y); c.arc(x, y, r, 0, Math.PI * 2); } };
    c.fillStyle = 'rgba(255,255,255,0.75)'; path(); c.fill();
    c.globalCompositeOperation = 'source-atop';
    c.strokeStyle = 'rgba(255,255,255,1)'; c.lineWidth = 5; path(); c.stroke();
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = 'rgba(255,255,255,1)';
    for (const [x, y, w] of [[24, 24, 7], [40, 30, 9], [30, 40, 5]]) { c.beginPath(); c.ellipse(x, y, w, 1.6, -0.3, 0, Math.PI * 2); c.fill(); }
  });
  TEX.arc = canvasTexture(64, 64, (c) => {
    c.lineCap = 'round';
    c.strokeStyle = 'rgba(255,255,255,0.95)'; c.lineWidth = 4; c.beginPath(); c.arc(32, 32, 27, 0, Math.PI * 1.1); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 3; c.beginPath(); c.arc(32, 32, 27, Math.PI * 1.3, Math.PI * 1.7); c.stroke();
  }, false);
  TEX.ring = canvasTexture(64, 64, (c) => {
    c.strokeStyle = '#fff'; c.lineWidth = 5; c.beginPath(); c.arc(32, 32, 28, 0, Math.PI * 2); c.stroke();
  }, false);
  TEX.crescent = canvasTexture(32, 32, (c) => {
    c.strokeStyle = 'rgba(255,255,255,0.95)'; c.lineWidth = 3; c.beginPath(); c.arc(10, 16, 12, -1.1, 1.1); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.4)'; c.lineWidth = 2; c.beginPath(); c.arc(6, 16, 12, -0.9, 0.9); c.stroke();
  }, false);
  TEX.rubble = canvasTexture(64, 64, (c) => {
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 24;
      const x = 32 + Math.cos(a) * r, y = 32 + Math.sin(a) * r, s = 2 + Math.random() * 3.5;
      const v = 130 + Math.floor(Math.random() * 50);
      c.fillStyle = '#1a1220'; c.beginPath(); c.ellipse(x, y + 0.6, s + 1.2, s * 0.8 + 1.2, a, 0, Math.PI * 2); c.fill();
      c.fillStyle = `rgb(${v + 18},${v + 2},${v - 22})`; c.beginPath(); c.ellipse(x, y, s, s * 0.8, a, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,240,210,0.45)'; c.beginPath(); c.ellipse(x - s * 0.3, y - s * 0.3, s * 0.45, s * 0.3, a, 0, Math.PI * 2); c.fill();
    }
  });
}

interface P {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  life: number; max: number; size: number; grow: number; alpha: number;
  grav: number; drag: number; sprite: Sprite; tw: number; orient: boolean;
  /** Altura do piso em que a partícula quica. */
  fz: number;
}

export interface EmitOpts {
  x: number; y: number; z?: number; vx?: number; vy?: number; vz?: number;
  life: number; size: number; color: number; alpha?: number; add?: boolean;
  grav?: number; drag?: number; grow?: number; glow?: boolean;
  tex?: PTex;
}

/** Partículas no espaço do mundo (x, y em tiles; z em voxels). */
export class Particles {
  readonly layer = new Container();
  private live: P[] = [];
  private free: Sprite[] = [];
  private readonly max = 1800;
  private tmp = { x: 0, y: 0 };
  /** Altura do piso do que está emitindo agora (andar de cima): soma-se ao z de cada partícula. */
  baseZ = 0;

  emit(o: EmitOpts) {
    if (this.live.length >= this.max) {
      const old = this.live.shift()!;
      old.sprite.visible = false;
      this.free.push(old.sprite);
    }
    let s = this.free.pop();
    if (!s) { s = new Sprite(TEX.px); s.anchor.set(0.5); this.layer.addChild(s); }
    const tex = o.tex ?? (o.glow ? 'glow' : 'dot');
    s.texture = TEX[tex];
    s.rotation = 0;
    s.tint = o.color;
    s.blendMode = o.add ? 'add' : 'normal';
    s.visible = true;
    this.live.push({
      x: o.x, y: o.y, z: (o.z ?? 0) + this.baseZ, fz: this.baseZ, vx: o.vx ?? 0, vy: o.vy ?? 0, vz: o.vz ?? 0,
      life: o.life, max: o.life, size: o.size, grow: o.grow ?? 0, alpha: o.alpha ?? 1,
      grav: o.grav ?? 0, drag: o.drag ?? 0, sprite: s,
      tw: s.texture.width, orient: tex === 'spark',
    });
  }

  update(dt: number, cam: Cam) {
    const keep: P[] = [];
    for (const p of this.live) {
      p.life -= dt;
      if (p.life <= 0) { p.sprite.visible = false; this.free.push(p.sprite); continue; }
      const dk = Math.max(0, 1 - p.drag * dt);
      p.vx *= dk; p.vy *= dk;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vz -= p.grav * dt; p.z += p.vz * dt;
      if (p.z < p.fz) { p.z = p.fz; p.vz *= -0.3; p.vx *= 0.6; p.vy *= 0.6; }
      project(cam, p.x, p.y, this.tmp);
      const k = p.life / p.max;
      const u = cam.zoom * PU;
      p.sprite.position.set(this.tmp.x, this.tmp.y - p.z * u * cam.hz);
      const sz = Math.max(0, p.size + p.grow * (1 - k)) * u;
      p.sprite.scale.set(sz / p.tw);
      if (p.orient) {
        // Faísca alinhada à velocidade na tela
        const vx = p.vx * cam.cos - p.vy * cam.sin, vy = (p.vx * cam.sin + p.vy * cam.cos) * cam.gy - p.vz * 0.05 * cam.hz;
        p.sprite.rotation = Math.atan2(vy, vx);
        p.sprite.scale.set((sz * 2.5) / p.tw, sz / p.tw);
      }
      p.sprite.alpha = p.alpha * Math.min(1, k * 2.5);
      keep.push(p);
    }
    this.live = keep;
  }
}
