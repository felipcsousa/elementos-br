import type { Renderer } from './render/renderer';
import { emptyInput, type Player, type PlayerInput } from './sim/types';

/** Teclado + mouse. Converte direções da tela para o mundo usando a câmera. */
export class InputState {
  keys = new Set<string>();
  mouseX = 0; mouseY = 0;
  /** O mouse já se moveu sobre o jogo (antes disso a posição 0,0 não é mira de verdade). */
  private mouseIn = false;
  left = false; right = false;
  private swap = false; private interact = false; private select = -1; private cycle = 0;
  private off: (() => void)[] = [];

  constructor(target: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement, ev: K, fn: (e: WindowEventMap[K]) => void) => {
      t.addEventListener(ev, fn as EventListener);
      this.off.push(() => t.removeEventListener(ev, fn as EventListener));
    };
    on(window, 'keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'KeyX' || e.code === 'Tab') this.swap = true;
      if (e.code === 'KeyF') this.interact = true;
      if (e.code === 'Digit1') this.select = 0;
      if (e.code === 'Digit2') this.select = 1;
      if (e.code === 'Digit3') this.select = 2;
    });
    on(window, 'keyup', (e) => this.keys.delete(e.code));
    on(window, 'blur', () => { this.keys.clear(); this.left = this.right = false; });
    on(target, 'mousemove', (e) => { this.mouseX = e.clientX; this.mouseY = e.clientY; this.mouseIn = true; });
    on(target, 'mouseleave', () => { this.mouseIn = false; });
    on(target, 'mousedown', (e) => { if (e.button === 0) this.left = true; if (e.button === 2) this.right = true; });
    on(window, 'mouseup', (e) => { if (e.button === 0) this.left = false; if (e.button === 2) this.right = false; });
    on(target, 'contextmenu', (e) => e.preventDefault());
    on(target, 'wheel', (e) => { this.cycle += Math.sign(e.deltaY); });
  }

  dispose() { this.off.forEach((f) => f()); }

  cameraTurn(): number { return (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0); }

  build(r: Renderer, p: Player): PlayerInput {
    const inp = emptyInput();
    const k = this.keys;
    const sx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const sy = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    const l = Math.hypot(sx, sy) || 1;
    const mv = r.screenDirToWorld(sx / l, sy / l);
    inp.moveX = mv.x; inp.moveY = mv.y;
    // Mira no plano da altura do jogador (morro, pilar, salto): sem isso a mira desvia quando ele está no alto.
    const aim = r.screenToWorld(this.mouseX, this.mouseY, r.aimPlaneVox(p));
    const half = Math.min(r.cam.W, r.cam.H) / 2 || 1;
    if (this.mouseIn) r.lookHint = { x: (this.mouseX - r.cam.W / 2) / half, y: (this.mouseY - r.cam.H / 2) / half, t: r.now };
    inp.aimX = aim.x; inp.aimY = aim.y;
    if (Math.hypot(aim.x - p.x, aim.y - p.y) < 0.05) inp.aimX = p.x + Math.cos(p.facing);
    inp.basic = this.left;
    inp.tech = this.right;
    inp.dash = k.has('Space') || k.has('ShiftLeft');
    inp.ult = k.has('KeyR');
    inp.swapElement = this.swap;
    inp.interact = this.interact;
    inp.selectTech = this.select;
    inp.cycleTech = Math.max(-1, Math.min(1, this.cycle));
    return inp;
  }

  consumeEdges() { this.swap = false; this.interact = false; this.select = -1; this.cycle = 0; }
}
