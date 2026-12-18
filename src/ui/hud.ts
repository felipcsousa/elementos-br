import { ABILITIES, ammoOf, ELEMENT_COLOR, ELEMENT_NAME, KIT, maxAmmo } from '../sim/abilities';
import { CHI_SHRINE, FLOOR_H, MASTERY_XP, MAX_CHI, MAX_HP, NL, SECOND_ELEMENT, ZONE_PHASES } from '../sim/config';
import { B_ASH, G_BURNT, G_COBBLE, G_DIRT, G_PLANK, G_ROCK, G_SAND, G_STONE, G_TATAMI, G_WATER, G_WOOD, HOME_BIOME } from '../sim/map';
import { DX, DY } from '../sim/nav';
import type { Element, GameEvent } from '../sim/types';
import type { World } from '../sim/world';
import type { Renderer } from '../render/renderer';
import { glyph, icon } from './glyphs';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
/** Cor do elemento clareada para texto sobre laca escura (terra pura fica apagada). */
const ink = (el: Element) => `color-mix(in srgb, ${hex(ELEMENT_COLOR[el])} 78%, #fff)`;
const TECH_KEYS = ['RMB', 'Q', 'E'];
/** Reações entre elementos: o que lê quem causou e quem levou. */
const COMBO: Record<string, [string, string]> = {
  freeze: ['Congelado!', 'Você foi congelado'], mired: ['Enlameado!', 'Você foi enlameado'], scald: ['Vapor!', 'Vapor: dano extra'],
  soak: ['Encharcado!', 'Você foi encharcado'], fanned: ['Chamas atiçadas!', 'Suas chamas foram atiçadas'],
};

/** Minimapa: grama de cada região e copa de cada árvore, para as regiões se lerem de relance. */
const MINI_GRASS = [0x4c8038, 0x2c5c44, 0x6ea257, 0x8f8c50, 0x47663c, 0x5c5646];
/** Cor de telhado no minimapa, por RC_*: barro, ardósia, palha, madeira, jade, carvão. */
const MINI_ROOF = [0xb5562f, 0x52687c, 0xc2a55a, 0x6b4a32, 0x2f6b6b, 0x3c363a];
const MINI_TREE = ['#1f5a40', '#17463a', '#e79ab3', '#3f7a34', '#7cb44a', '#2e2628'];
const mixRgb = (a: number, b: number, t: number) =>
  (Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t) << 16) | (Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t) << 8) | Math.round((a & 255) * (1 - t) + (b & 255) * t);
const rgb = (c: number, k = 1) => `rgb(${Math.round(((c >> 16) & 255) * k)},${Math.round(((c >> 8) & 255) * k)},${Math.round((c & 255) * k)})`;

function fmtTime(s: number) {
  s = Math.max(0, Math.ceil(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Escreve só quando muda: o HUD roda todo quadro e não deve sujar o layout à toa. */
function put(el: HTMLElement, text: string) { if (el.textContent !== text) el.textContent = text; }
function putHtml(el: HTMLElement, html: string, cache: { v: string }) { if (cache.v !== html) { cache.v = html; el.innerHTML = html; } }

export class Hud {
  private mini: CanvasRenderingContext2D;
  private miniBase: HTMLCanvasElement;
  private miniAngle = NaN;
  private miniCone: CanvasGradient | null = null;
  private slotKey = '';
  private slotEls: { el: HTMLElement; cd: HTMLElement; num: HTMLElement; pips: HTMLElement[]; id: string; f: number; n: string; ammo: number; nochi: boolean }[] = [];
  private acc = 0;
  private time = 0;
  private feed: { el: HTMLElement; t: number }[] = [];
  private hpGhost = MAX_HP;
  private hurt = 0;
  private hurtShown = -1;
  private widths: Record<string, string> = {};
  private ring = '';
  private cache = { elements: { v: '' }, zone: { v: '' }, spect: { v: '' }, warn: { v: '' } };

  constructor(private world: World, private renderer: Renderer) {
    const hud = $('hud');
    hud.classList.remove('hidden', 'intro');
    void hud.offsetWidth;
    hud.classList.add('intro');
    $('feed').innerHTML = '';
    $('toasts').innerHTML = '';
    $('slots').innerHTML = '';
    $('elements').innerHTML = '';
    // Sobras da partida anterior: os caches abaixo começam vazios e não reescreveriam estes.
    $('spectating').innerHTML = '';
    $('zonewarn').innerHTML = '';
    $('zoneinfo').innerHTML = '';
    const mc = $<HTMLCanvasElement>('minimap');
    mc.width = mc.height = world.map.size * 4;
    this.mini = mc.getContext('2d')!;
    this.miniBase = this.buildMiniBase();
    this.hpGhost = world.players[renderer.viewerId].hp;
  }

  /** Mapa base em 4 px por tile: terreno, construções (telhado, terraço, chapada), margem da água e objetos. */
  private buildMiniBase(): HTMLCanvasElement {
    const m = this.world.map, S = m.size, K = 4;
    const c = document.createElement('canvas');
    c.width = c.height = S * K;
    const ctx = c.getContext('2d')!;
    const at = (x: number, y: number) => (m.inBounds(x, y) ? y * S + x : -1);
    const isWater = (x: number, y: number) => { const i = at(x, y); return i >= 0 && m.ground[i] === G_WATER; };
    // Altura do que se vê de cima em cada tile: 0 no chão, 1 ou 2 num piso de cima, mais um com telhado.
    const roofCol = new Int32Array(S * S).fill(-1);
    for (const r of m.roofs) for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) if (!(x >= r.hx0 && x <= r.hx1 && y >= r.hy0 && y <= r.hy1)) roofCol[y * S + x] = MINI_ROOF[r.color] ?? 0x8a5a3a;
    const topOf = (i: number) => { if (i < 0) return 0; return roofCol[i] >= 0 ? m.roof[i] + 1 : m.floorLevel(i, NL - 1); };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x, h = topOf(i), g = h > 0 && roofCol[i] < 0 ? m.floor[Math.min(NL - 1, h)][i] : m.ground[i];
      // Variação leve por tile, para o terreno não ficar chapado.
      const n = 0.94 + (((x * 73856093) ^ (y * 19349663)) >>> 0) % 13 / 100;
      let col = MINI_GRASS[m.biome[i]] ?? 0x4c8038;
      if (roofCol[i] >= 0) col = roofCol[i];
      else if (g === G_WATER) col = isWater(x - 1, y) && isWater(x + 1, y) && isWater(x, y - 1) && isWater(x, y + 1) ? 0x1d5686 : 0x2f86ad;
      else if (g === G_SAND) col = 0xd6bb80;
      else if (g === G_DIRT) col = 0x94693f;
      else if (g === G_STONE) col = 0x8d867a;
      else if (g === G_COBBLE) col = 0xa09886;
      else if (g === G_ROCK) col = m.biome[i] === B_ASH ? 0x4e4850 : 0x7b756c;
      else if (g === G_PLANK) col = 0xa87a44;
      else if (g === G_WOOD) col = 0xa87e4c;
      else if (g === G_TATAMI) col = 0xb4b07a;
      else if (g === G_BURNT) col = 0x4a3f3a;
      if (h > 0 && roofCol[i] < 0) col = mixRgb(col, 0xf0e8d0, 0.12 + h * 0.08);
      ctx.fillStyle = rgb(col, n);
      ctx.fillRect(x * K, y * K, K, K);
      if (h > 0) {
        // Relevo: luz no alto à esquerda, sombra embaixo à direita, onde o vizinho é mais baixo.
        ctx.fillStyle = 'rgba(255,244,210,0.5)';
        if (topOf(at(x, y - 1)) < h) ctx.fillRect(x * K, y * K, K, 1);
        if (topOf(at(x - 1, y)) < h) ctx.fillRect(x * K, y * K, 1, K);
        ctx.fillStyle = 'rgba(16,12,30,0.75)';
        if (topOf(at(x, y + 1)) < h) ctx.fillRect(x * K, y * K + K - 1, K, 1);
        if (topOf(at(x + 1, y)) < h) ctx.fillRect(x * K + K - 1, y * K, 1, K);
      }
    }
    // Escadas e rampas: por onde se sobe.
    ctx.fillStyle = '#fff2c8';
    for (const st of m.stairs) if (!m.covered(st.x, st.y, st.level)) for (let k = 0; k < st.len; k++) ctx.fillRect((st.x + DX[st.dir] * k) * K + 1, (st.y + DY[st.dir] * k) * K + 1, K - 2, K - 2);
    for (const o of m.objects) {
      if (!o.alive || m.covered(o.tx, o.ty, o.level)) continue;
      const cx = o.tx * K + K / 2, cy = o.ty * K + K / 2;
      if (o.kind === 'wall' || o.kind === 'window') { ctx.fillStyle = '#3a3038'; ctx.fillRect(o.tx * K, o.ty * K, K, K); continue; }
      if (o.kind === 'parapet') { ctx.fillStyle = 'rgba(30,24,36,0.55)'; ctx.fillRect(o.tx * K + 1, o.ty * K + 1, K - 2, K - 2); continue; }
      if (o.kind === 'shrine' || o.kind === 'cliff' || o.kind === 'column') continue;
      if (o.kind === 'lantern') { ctx.fillStyle = '#ffc45a'; ctx.fillRect(cx - 1, cy - 1, 2, 2); continue; }
      ctx.fillStyle = o.kind === 'tree' ? MINI_TREE[o.variant] ?? '#1f5a40' : o.kind === 'bush' ? (o.variant === 4 ? '#8a7a44' : '#3a7f45') : o.kind === 'rock' || o.kind === 'bigrock' ? '#77726a' : '#8a6238';
      ctx.beginPath(); ctx.arc(cx, cy, o.kind === 'tree' || o.kind === 'bigrock' ? 2.1 : 1.5, 0, Math.PI * 2); ctx.fill();
    }
    // Um véu da cor da névoa aproxima o mapa do tom da interface.
    ctx.fillStyle = 'rgba(13,10,31,0.16)';
    ctx.fillRect(0, 0, S * K, S * K);
    return c;
  }

  destroy() {
    $('hud').classList.add('hidden');
    $('hud').classList.remove('intro');
  }

  handleEvents(events: GameEvent[]) {
    const w = this.world, me = this.renderer.viewerId;
    for (const e of events) {
      if (e.type === 'kill') {
        const v = w.players[e.victim];
        const k = e.killer >= 0 ? w.players[e.killer] : null;
        const el = document.createElement('div');
        el.className = 'feed-item' + (e.victim === w.humanId || e.killer === w.humanId ? ' me' : '');
        el.innerHTML = k
          ? `${glyph(k.active, hex(ELEMENT_COLOR[k.active]), 15)}<b style="color:${ink(k.active)}">${k.name}</b><i>derrotou</i><b style="color:${ink(v.primary)}">${v.name}</b>`
          : `${glyph(w.zone.element, hex(ELEMENT_COLOR[w.zone.element]), 15)}<b style="color:${ink(v.primary)}">${v.name}</b><i>caiu no cataclismo</i>`;
        $('feed').prepend(el);
        this.feed.push({ el, t: 6 });
        if (e.killer === w.humanId && e.victim !== w.humanId) this.toast(`Você derrotou ${v.name}`, 'gold');
      } else if (e.type === 'hit' && e.target === me) this.hurt = Math.min(1, this.hurt + 0.25 + e.amount / 40);
      else if (e.type === 'pickup' && e.who === me) this.toast(e.label);
      else if (e.type === 'levelUp' && e.who === me) this.toast(e.level === 3 ? 'Maestria 3: golpe supremo liberado [R]' : `Maestria ${e.level}`, 'gold');
      else if (e.type === 'shrine' && e.who === me) this.toast(`Santuário: +maestria, +${CHI_SHRINE} chi, +20 vida`, 'cyan');
      else if (e.type === 'zone') {
        const z = w.zone;
        this.center(z.shrinking ? `A zona está fechando! Cataclismo de ${ELEMENT_NAME[z.element]}` : `Nova zona marcada, rumo a ${z.destName}. Cataclismo de ${ELEMENT_NAME[e.element]}`, z.shrinking ? z.element : e.element);
      } else if (e.type === 'combo' && COMBO[e.kind] && (e.source === me || e.target === me)) {
        // Reações entre elementos: quem causou vê o nome; quem levou é avisado.
        this.toast(e.source === me ? COMBO[e.kind][0] : COMBO[e.kind][1], e.source === me ? 'gold' : '');
      }
    }
  }

  private toast(text: string, cls = '') {
    const box = $('toasts');
    while (box.children.length >= 4) box.firstElementChild!.remove();
    const el = document.createElement('div');
    el.className = 'toast ' + cls;
    el.textContent = text;
    box.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  center(text: string, element?: Element) {
    const el = $('center-msg');
    el.innerHTML = `${element ? glyph(element, hex(ELEMENT_COLOR[element]), 26) : ''}<span></span>`;
    el.lastElementChild!.textContent = text;
    el.style.setProperty('--c', element ? hex(ELEMENT_COLOR[element]) : 'var(--gold)');
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  private width(id: string, frac: number) {
    const v = `${(Math.max(0, Math.min(1, frac)) * 100).toFixed(1)}%`;
    if (this.widths[id] === v) return;
    this.widths[id] = v;
    $(id).style.width = v;
  }

  update(dt: number) {
    const w = this.world;
    const p = w.players[this.renderer.viewerId];
    const human = w.human;
    this.time += dt;
    // Barras (todo quadro). O rastro claro mostra o dano recente e desce devagar.
    const hp = Math.max(0, p.hp);
    this.hpGhost = hp >= this.hpGhost ? hp : Math.max(hp, this.hpGhost - dt * 34);
    this.width('hpfill', hp / MAX_HP);
    this.width('hpghost', this.hpGhost / MAX_HP);
    this.width('chifill', p.chi / MAX_CHI);
    const lo = MASTERY_XP[p.level - 1] ?? 0, hi = MASTERY_XP[p.level] ?? MASTERY_XP[2];
    this.width('xpfill', p.level >= 3 ? 1 : (p.xp - lo) / (hi - lo));
    // Borda vermelha: pisca ao levar dano e pulsa com a vida baixa.
    this.hurt = Math.max(0, this.hurt - dt * 1.7);
    const low = p.alive && hp < 30 ? 0.3 + Math.sin(this.time * 5.5) * 0.14 : 0;
    const hv = Math.round(Math.min(1, Math.max(this.hurt, low)) * 50) / 50;
    if (hv !== this.hurtShown) { this.hurtShown = hv; $('hurt').style.opacity = String(hv); }

    for (const f of this.feed) { f.t -= dt; if (f.t <= 0) f.el.remove(); else if (f.t < 0.5) f.el.classList.add('out'); }
    this.feed = this.feed.filter((f) => f.t > 0);

    this.acc += dt;
    if (this.acc < 0.1) { this.updateSlots(); return; }
    this.acc = 0;
    put($('hptext'), `${Math.ceil(hp)}`);
    put($('chitext'), `${Math.floor(p.chi)}`);
    put($('xptext'), `Maestria ${p.level}`);
    $('hpbar').classList.toggle('low', p.alive && hp < 30);
    const pips = $('mpips').children;
    for (let i = 0; i < pips.length; i++) pips[i].classList.toggle('on', i < p.level);
    put($('alive'), `${w.aliveCount}`);
    put($('kills'), `${human.kills}`);
    put($('kills-label'), human.kills === 1 ? 'abate' : 'abates');

    const z = w.zone;
    const zc = hex(ELEMENT_COLOR[z.element]);
    const ph = ZONE_PHASES[Math.min(z.phase, ZONE_PHASES.length - 1)];
    const timer = z.done ? 'Zona final' : `${z.shrinking ? 'Fechando' : 'Fecha em'} <b>${fmtTime(z.timer)}</b>`;
    putHtml($('zoneinfo'), `<div class="zt${z.shrinking && !z.done ? ' closing' : ''}">${timer}</div>` +
      `<div class="zc">${glyph(z.element, zc, 15)}<span>Cataclismo: <b style="color:${ink(z.element)}">${ELEMENT_NAME[z.element]}</b></span></div>` +
      `<div class="zp">${w.map.placeName(p.x, p.y)}${Math.round(p.z / FLOOR_H) > 0 ? ` · ${Math.round(p.z / FLOOR_H)}º andar` : ''}${w.map.biomeAt(p.x, p.y) === HOME_BIOME[p.active] ? '<i title="Na região do seu elemento o básico rende mais chi">terreno favorável</i>' : ''}</div>` +
      (z.destName && !z.done ? `<div class="zd">Zona final: ${z.destName}</div>` : ''), this.cache.zone);
    const prog = $('zoneprog');
    const frac = z.done ? 0 : Math.max(0, Math.min(1, z.timer / (z.shrinking ? ph.shrink : ph.wait)));
    const closing = z.shrinking && !z.done;
    const ring = `${(frac * 100).toFixed(1)}|${closing ? zc : ''}`;
    if (ring !== this.ring) {
      this.ring = ring;
      prog.style.strokeDasharray = `${(frac * 100).toFixed(1)} 100`;
      prog.style.stroke = closing ? zc : '';
      $('match').classList.toggle('closing', closing);
      $('zonewarn').style.setProperty('--c', zc);
    }

    const spect = this.renderer.viewerId !== w.humanId;
    putHtml($('spectating'), spect ? `${icon('eye', 14)}<span>Assistindo <b style="color:${ink(p.active)}">${p.name}</b></span>` : '', this.cache.spect);
    const outside = !spect && p.alive && Math.hypot(p.x - z.x, p.y - z.y) > z.r;
    putHtml($('zonewarn'), outside ? `${glyph(z.element, zc, 18)}<span>Você está no cataclismo. Volte para a zona!</span>` : '', this.cache.warn);

    this.updateElements();
    this.updateSlots();
    this.drawMini();
  }

  private updateElements() {
    const p = this.world.players[this.renderer.viewerId];
    const second = p.active === p.primary ? p.secondary : p.primary;
    const c = hex(ELEMENT_COLOR[p.active]);
    const html = `<div class="medal" style="--c:${c}">${glyph(p.active, c, 40)}</div>` +
      `<div class="medal-name" style="color:${ink(p.active)}">${ELEMENT_NAME[p.active]}</div>` +
      (!SECOND_ELEMENT ? '' : second
        ? `<div class="medal second" style="--c:${hex(ELEMENT_COLOR[second])}" title="${ELEMENT_NAME[second]}">${glyph(second, hex(ELEMENT_COLOR[second]), 22)}</div><kbd class="swapkey">X</kbd>`
        : `<div class="medal second empty" title="Sem 2º elemento: procure um pergaminho de elemento">${icon('scroll', 16)}</div>`);
    putHtml($('elements'), html, this.cache.elements);
  }

  private updateSlots() {
    const p = this.world.players[this.renderer.viewerId];
    const kit = KIT[p.active];
    const known = p.techs[p.active];
    const key = `${p.id}|${p.active}|${known.join(',')}|${p.level}`;
    const box = $('slots');
    if (key !== this.slotKey) {
      this.slotKey = key;
      const col = hex(ELEMENT_COLOR[p.active]);
      const slot = (id: string, k: string, extra = '') => {
        const d = ABILITIES[id];
        // Básico: cargas em vez de custo, e o chi que um acerto devolve.
        const cost = d.charges ? `<span class="cost gain" title="Chi ganho ao acertar">+${d.gain}</span>` : d.chi ? `<span class="cost" title="Custo em chi">${icon('chi', 9)}${d.chi}</span>` : '';
        const foot = d.charges ? `<div class="pips">${'<i></i>'.repeat(maxAmmo(p, id))}</div>`
          : extra === 'locked' ? `<div class="lockline">${icon('lock', 10)}Maestria 3</div>` : '';
        return `<div class="slot ${extra}" data-id="${id}" title="${d.desc}"><div class="mark">${glyph(p.active, col, 54)}</div><div class="cd"></div>` +
          `<div class="top"><kbd>${k}</kbd>${cost}</div><div class="n">${d.name}</div>${foot}<div class="cdnum"></div></div>`;
      };
      // Uma tecla por técnica. A que ainda não veio de pergaminho aparece vazia, já no lugar dela.
      const techs = kit.techs.map((t, i) => (known.includes(t)
        ? slot(t, TECH_KEYS[i])
        : `<div class="slot empty" title="${ABILITIES[t].name}: pegue um pergaminho para aprender"><div class="top"><kbd>${TECH_KEYS[i]}</kbd></div><div class="n">${icon('scroll', 13)}pergaminho</div></div>`)).join('');
      box.innerHTML =
        slot(kit.basic, 'LMB') + techs +
        slot(kit.dash, 'Espaço') +
        slot(kit.ult, 'R', p.level < 3 ? 'locked' : 'ult');
      box.style.setProperty('--c', col);
      this.slotEls = Array.from(box.querySelectorAll<HTMLElement>('.slot[data-id]')).map((el) => ({
        el, id: el.dataset.id!, f: -1, n: '', ammo: -1, nochi: false,
        cd: el.querySelector<HTMLElement>('.cd')!, num: el.querySelector<HTMLElement>('.cdnum')!,
        pips: Array.from(el.querySelectorAll<HTMLElement>('.pips i')),
      }));
    }
    for (const s of this.slotEls) {
      const d = ABILITIES[s.id];
      const cd = p.cd[s.id] ?? 0;
      let frac = cd / d.cd, left = cd;
      if (d.charges) {
        const n = ammoOf(p, s.id);
        // Sem cargas: a sombra mostra quanto falta para a próxima.
        if (n <= 0) { left = Math.max(0, p.ammoT[s.id] ?? 0); frac = left / d.recharge!; }
        if (n !== s.ammo) {
          s.ammo = n;
          s.pips.forEach((el, k) => el.classList.toggle('on', k < n));
        }
      }
      frac = Math.round(Math.max(0, Math.min(1, frac)) * 100) / 100;
      if (frac !== s.f) {
        // Recarga terminou: um brilho rápido avisa que a técnica voltou.
        if (s.f > 0.05 && frac === 0) { s.el.classList.remove('ready'); void s.el.offsetWidth; s.el.classList.add('ready'); }
        s.f = frac;
        s.cd.style.setProperty('--f', String(frac));
        s.el.classList.toggle('cooling', frac > 0);
      }
      const num = frac > 0 && left >= 1 ? String(Math.ceil(left)) : '';
      if (num !== s.n) { s.n = num; s.num.textContent = num; }
      const nochi = p.chi < d.chi;
      if (nochi !== s.nochi) { s.nochi = nochi; s.el.classList.toggle('nochi', nochi); }
    }
  }

  private drawMini() {
    const ctx = this.mini, w = this.world, S = w.map.size;
    const W = ctx.canvas.width, k = W / S, u = W / 176;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.miniBase, 0, 0, W, W);
    const z = w.zone, zc = hex(ELEMENT_COLOR[z.element]);
    const zr = Math.max(0, z.r * k);
    ctx.save();
    // Fora da zona: escurece e tinge com a cor do cataclismo.
    ctx.beginPath();
    ctx.rect(0, 0, W, W);
    ctx.arc(z.x * k, z.y * k, zr, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(13,10,31,0.5)'; ctx.fill();
    ctx.fillStyle = zc + '44'; ctx.fill();
    ctx.strokeStyle = '#120c18'; ctx.lineWidth = 4 * u;
    ctx.beginPath(); ctx.arc(z.x * k, z.y * k, zr, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = zc; ctx.lineWidth = 2 * u;
    ctx.beginPath(); ctx.arc(z.x * k, z.y * k, zr, 0, Math.PI * 2); ctx.stroke();
    if (!z.done) {
      ctx.strokeStyle = 'rgba(244,234,210,0.85)'; ctx.lineWidth = 1.2 * u;
      ctx.setLineDash([4 * u, 3 * u]);
      ctx.beginPath(); ctx.arc(z.tx * k, z.ty * k, z.tr * k, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    // Santuários prontos: losango ciano.
    for (const s of w.map.shrines) if (s.cooldown <= 0) {
      const x = s.x * k, y = s.y * k, r = 3.4 * u;
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
      ctx.fillStyle = '#7ff3ff'; ctx.fill();
      ctx.strokeStyle = '#120c18'; ctx.lineWidth = u; ctx.stroke();
    }
    const p = w.players[this.renderer.viewerId];
    const cam = this.renderer.cam;
    if (cam.angle !== this.miniAngle) {
      this.miniAngle = cam.angle;
      // O minimapa gira junto com a câmera: o que está para cima na tela fica para cima no mapa.
      ctx.canvas.style.transform = `rotate(${cam.angle}rad)`;
      ctx.canvas.parentElement?.style.setProperty('--mrot', `${cam.angle}rad`);
    }
    ctx.translate(p.x * k, p.y * k);
    // Cone indicando para onde a câmera "olha" (cima da tela).
    const up = -Math.PI / 2 - cam.angle;
    if (!this.miniCone) {
      const cone = ctx.createRadialGradient(0, 0, 0, 0, 0, 30 * u);
      cone.addColorStop(0, 'rgba(255,240,200,0.42)'); cone.addColorStop(1, 'rgba(255,240,200,0)');
      this.miniCone = cone;
    }
    ctx.fillStyle = this.miniCone;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 30 * u, up - 0.62, up + 0.62); ctx.closePath(); ctx.fill();
    ctx.rotate(p.facing);
    ctx.scale(u, u);
    ctx.fillStyle = '#f0d68a'; ctx.strokeStyle = '#120c18'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(7.5, 0); ctx.lineTo(-5, -5); ctx.lineTo(-2.4, 0); ctx.lineTo(-5, 5); ctx.closePath(); ctx.stroke(); ctx.fill();
    ctx.restore();
  }
}
