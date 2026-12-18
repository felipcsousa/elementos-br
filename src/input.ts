import type { Renderer } from './render/renderer';
import { emptyInput, type Player, type PlayerInput } from './sim/types';

/** Teclado + mouse. Converte direções da tela para o mundo usando a câmera. */
export class InputState {
  keys = new Set<string>();
  mouseX = 0; mouseY = 0;
  /** O mouse já se moveu sobre o jogo (antes disso a posição 0,0 não é mira de verdade). */
  private mouseIn = false;
  left = false; right = false;
  private swap = false; private interact = false;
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
    });
    on(window, 'keyup', (e) => this.keys.delete(e.code));
    on(window, 'blur', () => { this.keys.clear(); this.left = this.right = false; });
    on(target, 'mousemove', (e) => { this.mouseX = e.clientX; this.mouseY = e.clientY; this.mouseIn = true; });
    on(target, 'mouseleave', () => { this.mouseIn = false; });
    on(target, 'mousedown', (e) => { if (e.button === 0) this.left = true; if (e.button === 2) this.right = true; });
    on(window, 'mouseup', (e) => { if (e.button === 0) this.left = false; if (e.button === 2) this.right = false; });
    on(target, 'contextmenu', (e) => e.preventDefault());
  }

  dispose() { this.off.forEach((f) => f()); }

  /** A câmera gira com Z e C: Q e E ficaram para as técnicas. */
  cameraTurn(): number { return (this.keys.has('KeyC') ? 1 : 0) - (this.keys.has('KeyZ') ? 1 : 0); }

  build(r: Renderer, p: Player): PlayerInput {
    const inp = emptyInput();
    const k = this.keys;
    const sx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const sy = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    const l = Math.hypot(sx, sy) || 1;
    const mv = r.screenDirToWorld(sx / l, sy / l);
    inp.moveX = mv.x; inp.moveY = mv.y;
    // Mira no piso que está sob o cursor (sacada, topo de chapada, chão lá embaixo): o tiro vai para aquela altura.
    const aim = r.pickAim(this.mouseX, this.mouseY);
    const half = Math.min(r.cam.W, r.cam.H) / 2 || 1;
    if (this.mouseIn) r.lookHint = { x: (this.mouseX - r.cam.W / 2) / half, y: (this.mouseY - r.cam.H / 2) / half, t: r.now };
    inp.aimX = aim.x; inp.aimY = aim.y; inp.aimZ = aim.z;
    if (Math.hypot(aim.x - p.x, aim.y - p.y) < 0.05) inp.aimX = p.x + Math.cos(p.facing);
    inp.basic = this.left;
    // Cada técnica tem sua tecla: botão direito, Q e E (1, 2 e 3 também servem).
    const t = this.right || k.has('Digit1') ? 0 : k.has('KeyQ') || k.has('Digit2') ? 1 : k.has('KeyE') || k.has('Digit3') ? 2 : -1;
    inp.tech = t >= 0;
    inp.selectTech = t;
    inp.dash = k.has('Space') || k.has('ShiftLeft');
    inp.ult = k.has('KeyR');
    inp.swapElement = this.swap;
    inp.interact = this.interact;
    return inp;
  }

  consumeEdges() { this.swap = false; this.interact = false; }
}
