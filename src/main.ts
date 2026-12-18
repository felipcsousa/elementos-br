import { Application } from 'pixi.js';
import { AudioEngine } from './audio/audio';
import { InputState } from './input';
import { Renderer } from './render/renderer';
import { ABILITIES, ELEMENT_COLOR, ELEMENT_NAME, KIT } from './sim/abilities';
import { DT, FLOOR_H } from './sim/config';
import { ELEMENTS, type Element, type PlayerInput } from './sim/types';
import { World } from './sim/world';
import { glyph, icon } from './ui/glyphs';
import { Hud } from './ui/hud';

const $ = (id: string) => document.getElementById(id)!;
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

/** Estilo de jogo e momento forte de cada elemento. */
const ROLE: Record<Element, string> = {
  fire: 'O agressor: entra, queima e força a luta. Forte no começo e no meio.',
  water: 'O fôlego: empurra, puxa, cura e vence a luta longa.',
  earth: 'A fortaleza: segura posição e endurece a cada maestria. Cresce no fim.',
  air: 'O andarilho: fere de longe, some e volta inteiro. Escolhe as lutas.',
};
/** O traço: a vantagem que só aquele elemento tem. */
const TRAIT: Record<Element, string> = {
  fire: 'Começa com mais chi. A queimadura acumula a cada Bola de Fogo, e cada abate devolve vida e chi.',
  water: 'Recupera vida sobre água e poças, inclusive as que deixa. Não fica molhada.',
  earth: 'Pele de pedra: leva menos dano e menos empurrão, e mais ainda a cada nível de maestria.',
  air: 'A Lâmina de Vento fere mais de longe. Fora de combate, corre mais e recupera vida.',
};

/**
 * Partida em andamento. No menu roda uma partida de demonstração só de bots (`attract`), sem HUD nem entrada:
 * a câmera acompanha um deles ao fundo.
 */
interface Game {
  world: World; renderer: Renderer; hud: Hud | null; input: InputState | null;
  acc: number; endShown: boolean; deadT: number; attract: boolean; overT: number; liveT: number;
  /** Quem derrotou o jogador: id, -1 para o cataclismo, null enquanto não se sabe. */
  killedBy: number | null;
}

async function boot() {
  // Fontes da interface (também usadas pelos textos do Pixi). Não trava o jogo se falharem.
  try {
    await Promise.race([
      Promise.all([document.fonts.load('400 16px "Zen Antique Soft"'), document.fonts.load('700 16px "Zen Kaku Gothic New"')]),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  } catch { /* segue com a fonte reserva */ }
  const app = new Application();
  await app.init({ resizeTo: window, background: 0x0d0a1f, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true });
  $('app').appendChild(app.canvas);
  const qs = new URLSearchParams(location.search);
  if (qs.has('gallery')) {
    $('menu').classList.add('hidden');
    $('app').classList.add('ready');
    const { showGallery } = await import('./debug/gallery');
    showGallery(app, qs.get('gallery') || 'chars', Number(qs.get('zoom')) || 4);
    return;
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------- Som ----------------
  // O navegador só deixa o áudio começar depois de um gesto: o primeiro clique ou tecla liga o motor.
  const audio = new AudioEngine();
  (window as unknown as { __audio: AudioEngine }).__audio = audio;
  const soundBtn = $('sound');
  const showSound = () => { soundBtn.textContent = audio.muted ? 'Som: desligado' : 'Som: ligado'; soundBtn.setAttribute('aria-pressed', String(!audio.muted)); };
  showSound();
  const unlock = () => audio.unlock();
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', (e) => {
    unlock();
    const typing = (e.target as HTMLElement | null)?.tagName === 'INPUT';
    if (e.code === 'KeyM' && !typing && !e.repeat) { audio.toggleMute(); showSound(); }
  });
  soundBtn.addEventListener('click', () => { audio.unlock(); audio.toggleMute(); showSound(); });
  let chosen: Element = 'fire';
  let game: Game | null = null;

  // ---------------- Menu ----------------
  const cards = $('cards');
  cards.innerHTML = ELEMENTS.map((el) => {
    const c = hex(ELEMENT_COLOR[el]);
    return `<button type="button" class="card" role="radio" data-el="${el}" style="--c:${c}">
      <span class="emblem">${glyph(el, c, 38)}</span><span class="name">${ELEMENT_NAME[el]}</span>
    </button>`;
  }).join('');

  const move = (id: string, key: string, tag = '') => {
    const d = ABILITIES[id];
    return `<li class="${tag ? 'gated' : ''}"><kbd>${key}</kbd><div><b>${d.name}</b>${tag}<span>${d.desc}</span></div></li>`;
  };
  const renderDetail = () => {
    const k = KIT[chosen];
    const c = hex(ELEMENT_COLOR[chosen]);
    const scroll = `<em>${icon('scroll', 11)}pergaminho</em>`;
    const d = $('detail');
    d.style.setProperty('--c', c);
    d.innerHTML = `<header><div class="crest">${glyph(chosen, c, 46)}</div><div><h2>${ELEMENT_NAME[chosen]}</h2><p>${ROLE[chosen]}</p><p class="trait"><b>Traço</b> ${TRAIT[chosen]}</p></div></header>
      <ol class="moves">${move(k.basic, 'LMB')}${k.techs.map((t, i) => move(t, ['RMB', 'Q', 'E'][i], i === 0 ? '' : scroll)).join('')}${move(k.dash, 'Espaço')}${move(k.ult, 'R', `<em>${icon('lock', 11)}maestria 3</em>`)}</ol>`;
    // Reinicia a animação de entrada do painel a cada troca.
    d.classList.remove('swap'); void d.offsetWidth; d.classList.add('swap');
  };
  const select = (el: Element, focus = false) => {
    chosen = el;
    for (const c of Array.from(cards.querySelectorAll<HTMLElement>('.card'))) {
      const on = c.dataset.el === el;
      c.classList.toggle('sel', on);
      c.setAttribute('aria-checked', String(on));
      c.tabIndex = on ? 0 : -1;
      if (on && focus) c.focus();
    }
    $('menu').style.setProperty('--c', hex(ELEMENT_COLOR[el]));
    renderDetail();
    // Na demonstração, a câmera corta para alguém vivo desse elemento.
    const g = game;
    if (g?.attract) {
      const same = g.world.players.filter((p) => p.alive && p.active === el);
      if (same.length) { g.renderer.viewerId = same[Math.floor(Math.random() * same.length)].id; g.deadT = 0; g.liveT = 0; }
    }
  };
  cards.addEventListener('click', (e) => {
    const card = (e.target as HTMLElement).closest<HTMLElement>('.card');
    if (card) select(card.dataset.el as Element);
  });
  cards.addEventListener('keydown', (e) => {
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    select(ELEMENTS[(ELEMENTS.indexOf(chosen) + dir + ELEMENTS.length) % ELEMENTS.length], true);
  });
  select(chosen);

  const nameInput = $('name') as HTMLInputElement;
  try { nameInput.value = localStorage.getItem('eb-name') ?? ''; } catch { /* ignora */ }

  // ---------------- Partidas ----------------
  /** Deslocamento da cena no menu: em tela larga o painel ocupa a esquerda, então a ação vai para a direita. */
  const attractBias = () => (window.innerWidth >= 1040 ? 0.2 : 0);

  const stop = () => {
    if (!game) return;
    game.input?.dispose();
    game.renderer.destroy();
    game.hud?.destroy();
    game = null;
  };

  const start = () => {
    stop();
    const name = nameInput.value.trim() || 'Você';
    try { localStorage.setItem('eb-name', name); } catch { /* ignora */ }
    const seed = Number(qs.get('seed')) || Math.floor(Math.random() * 1e6);
    const world = new World(seed, chosen, name, undefined, qs.has('bot'));
    (window as unknown as { world: World }).world = world;
    // Debug: ?warp=N avança N segundos de simulação antes de começar.
    const warp = Number(qs.get('warp')) || 0;
    for (let i = 0; i < warp / DT && !world.over; i++) { world.step(new Map()); world.events.length = 0; }
    // Debug: ?tp=x,y[,andar] começa com o jogador nesse ponto do mapa (para revisar um lugar).
    const tp = (qs.get('tp') || '').split(',').map(Number);
    if (tp.length >= 2 && tp.every(Number.isFinite)) {
      const lim = (v: number) => Math.max(2.5, Math.min(world.map.size - 2.5, v));
      world.human.x = lim(tp[0]); world.human.y = lim(tp[1]);
      // Terceiro valor: o andar (0, 1 ou 2).
      world.human.z = Math.max(0, world.map.surfaceZ(world.human.x, world.human.y, (tp[2] || 0) * FLOOR_H));
    }
    for (const p of world.players) { p.px = p.x; p.py = p.y; }
    const renderer = new Renderer(app, world);
    renderer.cam.angle = Number(qs.get('rot')) || 0;
    renderer.zoomMul = Number(qs.get('zoom')) || 1;
    const hud = new Hud(world, renderer);
    const input = new InputState(app.canvas);
    game = { world, renderer, hud, input, acc: 0, endShown: false, deadT: 0, attract: false, overT: 0, liveT: 0, killedBy: null };
    $('menu').classList.add('hidden');
    $('endscreen').classList.add('hidden');
    $('app').classList.add('ready');
    hud.center(`Você é ${ELEMENT_NAME[chosen]}. Sobreviva ao cataclismo!`, chosen);
  };

  const startAttract = () => {
    stop();
    const world = new World(Math.floor(Math.random() * 1e6), chosen, 'Aurora', undefined, true);
    // Adianta um pouco para a câmera já encontrar movimento.
    for (let i = 0; i < 8 / DT && !world.over; i++) { world.step(new Map()); world.events.length = 0; }
    for (const p of world.players) { p.px = p.x; p.py = p.y; }
    const renderer = new Renderer(app, world);
    renderer.centerBias = attractBias();
    game = { world, renderer, hud: null, input: null, acc: 0, endShown: false, deadT: 0, attract: true, overT: 0, liveT: 0, killedBy: null };
    $('app').classList.add('ready');
  };

  /** Troca de cena atrás de um véu de tinta: escurece, monta a cena (trava ~0,6 s pintando o chão) e revela. */
  let busy = false;
  const transition = (fn: () => void) => {
    if (busy) return;
    busy = true;
    const veil = $('veil');
    veil.classList.add('on');
    setTimeout(() => {
      // Mesmo se a cena falhar ao montar, o véu sai e o menu continua usável.
      try { fn(); } finally {
        requestAnimationFrame(() => requestAnimationFrame(() => { veil.classList.remove('on'); busy = false; }));
      }
    }, reducedMotion ? 0 : 240);
  };

  $('play').addEventListener('click', () => transition(start));
  nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') transition(start); });
  $('again').addEventListener('click', () => transition(() => {
    $('endscreen').classList.add('hidden');
    $('menu').classList.remove('hidden');
    startAttract();
  }));
  $('watch').addEventListener('click', () => $('endscreen').classList.add('hidden'));

  const showEnd = (g: Game) => {
    g.endShown = true;
    const w = g.world, me = w.human;
    const won = w.winnerId === me.id;
    // Sem o evento da queda (ex.: ?warp), vale o último que acertou.
    const kid = g.killedBy ?? me.lastHitBy;
    const killer = kid >= 0 ? w.players[kid] : null;
    const end = $('endscreen');
    end.classList.toggle('win', won);
    end.style.setProperty('--c', hex(ELEMENT_COLOR[me.primary]));
    $('end-place').textContent = `${won ? 1 : me.placement}º`;
    $('end-of').textContent = `de ${w.players.length}`;
    $('end-title').textContent = won ? 'Vitória elemental!' : `Você ficou em #${me.placement}`;
    $('end-sub').textContent = won ? 'Você sobreviveu ao cataclismo.'
      : killer && killer.id !== me.id ? `Derrotado por ${killer.name}, dobra de ${ELEMENT_NAME[killer.active]}.` : 'Você caiu no cataclismo.';
    const stat = (label: string, value: string | number) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
    $('end-stats').innerHTML = stat(me.kills === 1 ? 'Abate' : 'Abates', me.kills) + stat('Dano', Math.round(me.damage)) + stat('Maestria', me.level);
    $('watch').classList.toggle('hidden', w.over);
    end.classList.remove('hidden');
  };

  const liveChip = (g: Game) => {
    const p = g.world.players[g.renderer.viewerId];
    const c = `color-mix(in srgb, ${hex(ELEMENT_COLOR[p.active])} 78%, #fff)`;
    const html = `<i></i><span>Partida de demonstração · acompanhando <b style="color:${c}">${p.name}</b>, dobra de ${ELEMENT_NAME[p.active]} · ${g.world.aliveCount} vivos</span>`;
    const el = $('live');
    if (el.dataset.v !== html) { el.dataset.v = html; el.innerHTML = html; }
    el.classList.remove('hidden');
  };

  app.ticker.add((t) => {
    const g = game;
    if (!g) return;
    const dt = Math.min(0.1, t.deltaMS / 1000);
    const w = g.world;
    if (g.input) g.renderer.rotate(g.input.cameraTurn(), dt);
    else { g.renderer.rotate(0, dt); g.renderer.centerBias = attractBias(); }
    // Com movimento reduzido, a demonstração fica parada no quadro inicial.
    if (!(g.attract && reducedMotion)) g.acc += dt;
    let first = true;
    while (g.acc >= DT) {
      const me = w.human;
      const inputs = new Map<number, PlayerInput>();
      if (g.input && me.alive && !me.isBot) inputs.set(me.id, g.input.build(g.renderer, me));
      w.step(inputs);
      if (first) { g.input?.consumeEdges(); first = false; }
      g.acc -= DT;
    }
    for (const e of w.events) if (e.type === 'kill' && e.victim === w.humanId) g.killedBy = e.killer;
    const listener = { world: w, viewerId: g.renderer.viewerId, angle: g.renderer.cam.angle, attract: g.attract };
    audio.handleEvents(w.events, listener);
    // Com a demonstração parada (movimento reduzido), o mundo não anda: nada de passos nem bichos.
    if (!(g.attract && reducedMotion)) audio.update(dt, listener);
    g.renderer.handleEvents(w.events);
    g.hud?.handleEvents(w.events);
    w.events.length = 0;

    if (g.attract) {
      // Demonstração: se quem a câmera segue cair, passa para quem o derrotou. Acabou a partida, começa outra.
      const cur = w.players[g.renderer.viewerId];
      if (!cur.alive) {
        g.deadT += dt;
        if (g.deadT > 1.4) {
          const killer = cur.lastHitBy >= 0 ? w.players[cur.lastHitBy] : null;
          const next = killer && killer.alive ? killer : w.players.find((p) => p.alive);
          if (next) { g.renderer.viewerId = next.id; g.deadT = 0; }
        }
      }
      g.liveT -= dt;
      if (g.liveT <= 0) { g.liveT = 0.5; liveChip(g); }
      // Fim da demonstração: o fundo escurece (o menu fica), a cena nova é montada e volta a aparecer.
      if (w.over && (g.overT += dt) > 6) {
        g.overT = -Infinity;
        $('app').classList.remove('ready');
        setTimeout(() => { if (game === g && !busy) startAttract(); }, reducedMotion ? 0 : 900);
      }
    } else {
      // Espectador: segue quem te derrotou (ou alguém vivo).
      const me = w.human;
      if (!me.alive) {
        g.deadT += dt;
        const cur = w.players[g.renderer.viewerId];
        if (!cur.alive || cur.id === me.id) {
          const killer = me.lastHitBy >= 0 ? w.players[me.lastHitBy] : null;
          const next = killer && killer.alive ? killer : w.players.find((p) => p.alive);
          if (next && g.deadT > 1.2) g.renderer.viewerId = next.id;
        }
        if (!g.endShown && g.deadT > 1.5) showEnd(g);
      } else if (w.over && !g.endShown) showEnd(g);
      if (w.over && g.endShown && !$('endscreen').classList.contains('hidden')) $('watch').classList.add('hidden');
    }

    g.renderer.frame(dt, g.acc / DT);
    g.hud?.update(dt);
  });

  // Atalho de debug: ?auto=fire inicia direto. Sem ele, o menu abre sobre a partida de demonstração.
  const auto = qs.get('auto') as Element | null;
  if (auto && ELEMENTS.includes(auto)) { select(auto); start(); }
  else setTimeout(startAttract, 60);
}

boot();
