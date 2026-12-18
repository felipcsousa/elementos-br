import { FLOOR_H, NL } from '../sim/config';
import { sightClear } from '../sim/los';
import { B_ASH, B_FOREST, B_GROVE, B_HIGHLAND, B_MARSH, G_COBBLE, G_PLANK, G_ROCK, G_STONE, G_TATAMI, G_WATER, G_WOOD, S_WOOD, type GameMap, type Stair } from '../sim/map';
import type { GameEvent, Player } from '../sim/types';
import type { World } from '../sim/world';

/**
 * Som do jogo, todo sintetizado na hora (Web Audio, sem arquivos).
 *
 * Áudio espacial: cada som com posição no mundo passa por um panner HRTF, na direção em que a fonte aparece
 * na tela (direita da tela = direita do ouvinte, alto da tela = à frente). A distância baixa o volume e tira
 * os agudos; o que está fora da visão do jogador (atrás de muro, na névoa) soa abafado. Passos de quem está
 * por perto são ouvidos mesmo sem ser visto: parar de andar é ficar em silêncio.
 *
 * Andares: a fonte acima ou abaixo do ouvinte sobe ou desce no panner (o HRTF dá a pista de altura), e o que
 * está do outro lado de uma laje chega grave e abafado: dá para ouvir alguém andando no andar de cima.
 *
 * Acústica: o lugar em que o ouvinte está escolhe a reverberação (campo aberto, cômodo de madeira, salão,
 * caverna) e muda o fundo: dentro de casa o vento e os bichos ficam lá fora, e entram os sons do lugar
 * (madeira que range, goteira no túnel, fornalha na forja). O chão muda o passo: assoalho oco, tatame surdo,
 * pedra seca, escada que range.
 */

/** O que o motor de som precisa saber de quem escuta. */
export interface Listener {
  world: World;
  viewerId: number;
  /** Ângulo da câmera (o mesmo de `Cam.angle`). */
  angle: number;
  /** Partida de demonstração do menu: tudo mais baixo, sem sons de interface. */
  attract: boolean;
}

interface Pos { x: number; y: number; z?: number }

type Space = 'open' | 'room' | 'hall' | 'cave';
/** Reverberação de cada lugar: duração (s), queda, corte dos agudos (Hz) e quanto entra na mistura. */
const SPACES: Record<Space, [number, number, number, number]> = { open: [0.7, 9, 2600, 0.05], room: [0.45, 11, 3800, 0.2], hall: [1.9, 3, 5200, 0.3], cave: [2.7, 2.1, 1900, 0.42] };

const MAX_VOICES = 40;
const STORE = 'eb-audio';
/** Escala "yo" (ré, mi, sol, lá, si): avisos e recompensas. */
const YO = [293.66, 329.63, 392.0, 440.0, 493.88, 587.33, 659.25, 783.99, 880.0];
/** Escala "in" (ré, mi bemol, sol, lá, si bemol): frases soltas de fundo. */
const IN = [146.83, 155.56, 196.0, 220.0, 233.08, 293.66, 311.13, 392.0, 440.0];

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private amb!: GainNode;
  private music!: GainNode;
  private analyser!: AnalyserNode;
  private noiseBuf!: AudioBuffer;
  private voices = 0;
  muted = false;
  private last: Record<string, number> = {};

  // Ouvinte
  private lx = 0; private ly = 0; private lz = 0; private cos = 1; private sin = 0;
  private map: GameMap | null = null;
  /** Mandada de reverberação: uma por tipo de lugar, só a do lugar atual fica aberta. */
  private rev = {} as Record<Space, { conv: ConvolverNode; wet: GainNode }>;
  private space: Space = 'open';
  /** Fornalhas do mapa atual (roncam de perto) e última altura de cada jogador (para o baque da queda). */
  private furnaces: Pos[] = [];
  private lastZ = new Map<number, number>();
  private roomT = 3;

  // Camadas contínuas: ganho e panorama de cada uma.
  private loops: Record<string, { gain: GainNode; pan: StereoPannerNode; filter: BiquadFilterNode }> = {};
  private drone: { gain: GainNode; pan: StereoPannerNode } | null = null;
  private tick = 0;
  private time = 0;
  private stepT = new Map<number, number>();
  private critterT = 2;
  private phraseT = 6;
  private heartT = 0;
  private crackleT = 0;
  private attract = false;

  constructor() {
    try { this.muted = localStorage.getItem(STORE) === 'off'; } catch { /* sem armazenamento: começa ligado */ }
  }

  /** Cria (ou retoma) o contexto de áudio. Precisa vir de um gesto do usuário. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    // Compressor de segurança: muitos golpes juntos não estouram.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.2;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.master.connect(comp).connect(this.analyser).connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.master);
    this.amb = ctx.createGain(); this.amb.gain.value = 0.8; this.amb.connect(this.master);
    this.music = ctx.createGain(); this.music.gain.value = 0.5; this.music.connect(this.master);
    // Reverberação: resposta ao impulso sintetizada (ruído que decai, com os agudos cortados e algumas primeiras reflexões).
    for (const k of Object.keys(SPACES) as Space[]) {
      const [dur, decay, lp] = SPACES[k];
      const n = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(2, n, ctx.sampleRate), a = Math.exp((-2 * Math.PI * lp) / ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        let prev = 0;
        for (let i = 0; i < n; i++) { prev = prev * a + (Math.random() * 2 - 1) * (1 - a); d[i] = prev * Math.exp((-i / ctx.sampleRate) * decay); }
        for (let r = 0; r < 6; r++) d[Math.floor((0.004 + Math.random() * 0.035) * ctx.sampleRate)] += (Math.random() < 0.5 ? -0.5 : 0.5) * (1 - r / 7);
      }
      const conv = ctx.createConvolver();
      conv.buffer = buf;
      const g = ctx.createGain(); g.gain.value = k === 'open' ? SPACES.open[3] : 0;
      conv.connect(g).connect(this.master);
      // Só a reverberação do lugar atual recebe sinal; as outras ficam paradas, sem custo.
      if (k === 'open') this.sfx.connect(conv);
      this.rev[k] = { conv, wet: g };
    }
    // Dois segundos de ruído branco servem de matéria-prima para vento, água, fogo e impactos.
    const n = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const loop = (name: string, type: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf; src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
      const gain = ctx.createGain(); gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      src.connect(filter).connect(gain).connect(pan).connect(this.amb);
      src.start(0, Math.random());
      this.loops[name] = { gain, pan, filter };
    };
    loop('wind', 'bandpass', 420, 0.5);
    loop('leaves', 'highpass', 3200, 0.3);
    loop('water', 'bandpass', 900, 0.7);
    loop('fire', 'lowpass', 520, 0.4);
    loop('zone', 'lowpass', 230, 0.6);
    // Santuário pronto: duas senoides em quinta, com um batimento lento.
    const dg = ctx.createGain(); dg.gain.value = 0;
    const dp = ctx.createStereoPanner();
    for (const f of [196, 294.4, 392.6]) { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(dg); o.start(); }
    dg.connect(dp).connect(this.amb);
    this.drone = { gain: dg, pan: dp };
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try { localStorage.setItem(STORE, this.muted ? 'off' : 'on'); } catch { /* ignora */ }
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.attract ? 0.4 : 0.85, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  /** Pico do sinal na saída (0..1) e vozes ativas: para medir sem ouvir (`window.__audio`). */
  probe() {
    if (!this.ctx) return { state: 'off', peak: 0, rms: 0, voices: 0, space: this.space };
    const buf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(buf);
    let peak = 0, sum = 0;
    for (const v of buf) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
    return { state: this.ctx.state, peak, rms: Math.sqrt(sum / buf.length), voices: this.voices, space: this.space };
  }

  // ================= Vozes =================
  /**
   * Saída de um som de `dur` segundos. Com posição, monta filtro de distância e panner HRTF; sem posição, o som
   * é "de dentro da cabeça" (interface, os próprios golpes). Devolve null se estiver longe demais ou sem voz livre.
   */
  private voice(pos: Pos | null, range: number, vol: number, dur: number, prio = 1): GainNode | null {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return null;
    if (this.voices >= MAX_VOICES && prio < 2) return null;
    const g = ctx.createGain();
    let tail: AudioNode = g;
    if (pos) {
      const dx = pos.x - this.lx, dy = pos.y - this.ly, dz = (pos.z ?? this.lz) - this.lz;
      const dh = Math.hypot(dx, dy), d = Math.hypot(dh, dz * 1.3);
      if (d > range) return null;
      const k = 1 - d / range;
      // Tapado: sem linha reta até a fonte. Do outro lado de uma laje (outro andar) chega só o grave.
      const occl = d > 1.5 && !!this.map && !sightClear(this.map, this.lx, this.ly, this.lz + 1.5, pos.x, pos.y, (pos.z ?? this.lz) + 1);
      const slab = occl && Math.abs(dz) > 1.2;
      g.gain.value = vol * k * k * (slab ? 0.55 : occl ? 0.6 : 1);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = slab ? 320 + 600 * k : occl ? 700 + 1800 * k : 1600 + 16000 * k * k;
      const pan = ctx.createPanner();
      pan.panningModel = 'HRTF'; pan.distanceModel = 'linear'; pan.rolloffFactor = 0;
      // Direção como na tela: direita = +x; alto da tela = à frente do ouvinte (-z). A altura da fonte vai no eixo Y.
      const rx = dx * this.cos - dy * this.sin, ry = dx * this.sin + dy * this.cos;
      const s = dh > 0.05 ? Math.max(dh, 1.5) / dh : 0;
      pan.positionX.value = rx * s; pan.positionY.value = dz * 1.4; pan.positionZ.value = s ? ry * s : -1.5;
      g.connect(lp).connect(pan).connect(this.sfx);
      tail = pan;
    } else {
      g.gain.value = vol;
      g.connect(this.sfx);
    }
    this.voices++;
    setTimeout(() => { this.voices--; try { tail.disconnect(); } catch { /* já solto */ } }, dur * 1000 + 250);
    return g;
  }

  /** Limita a repetição de um mesmo som (rajadas de eventos no mesmo tick). */
  private gate(key: string, gap: number): boolean {
    const t = this.ctx!.currentTime;
    if (t - (this.last[key] ?? -9) < gap) return false;
    this.last[key] = t;
    return true;
  }

  // ================= Primitivas de síntese =================
  private noise(out: AudioNode, at: number, dur: number, type: BiquadFilterType, f0: number, f1: number, q: number, gain: number, attack = 0.006) {
    const ctx = this.ctx!, t0 = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + Math.min(attack, dur * 0.5));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.03);
  }

  private tone(out: AudioNode, at: number, dur: number, type: OscillatorType, f0: number, f1: number, gain: number, attack = 0.004) {
    const ctx = this.ctx!, t0 = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + Math.min(attack, dur * 0.5));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(out);
    o.start(t0);
    o.stop(t0 + dur + 0.03);
  }

  /** Corda beliscada (koto): triângulo com um harmônico curto e o estalo da palheta. */
  private pluck(out: AudioNode, at: number, freq: number, gain: number, dur = 0.8) {
    this.tone(out, at, dur, 'triangle', freq, freq * 0.997, gain, 0.002);
    this.tone(out, at, dur * 0.35, 'sine', freq * 2.003, freq * 2, gain * 0.4, 0.002);
    this.noise(out, at, 0.02, 'highpass', 3000, 2000, 0.5, gain * 0.5, 0.001);
  }

  /** Sino: parciais desafinados, cada um com seu tempo de queda. */
  private bell(out: AudioNode, at: number, freq: number, gain: number, dur: number) {
    const parts: [number, number, number][] = [[1, 1, 1], [2.76, 0.5, 0.7], [5.4, 0.28, 0.45], [8.93, 0.14, 0.25]];
    for (const [m, a, d] of parts) this.tone(out, at, dur * d, 'sine', freq * m, freq * m, gain * a, 0.003);
  }

  /** Tambor: senoide que desce de tom e o estalo da pele. */
  private drum(out: AudioNode, at: number, freq: number, gain: number, dur: number) {
    this.tone(out, at, dur, 'sine', freq * 2.3, freq, gain, 0.003);
    this.noise(out, at, Math.min(0.09, dur), 'lowpass', 1400, 300, 0.6, gain * 0.5, 0.002);
  }

  // ================= Eventos da partida =================
  handleEvents(events: GameEvent[], L: Listener) {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const w = L.world, me = L.viewerId;
    this.sync(L);
    for (const e of events) {
      switch (e.type) {
        case 'cast': this.cast(e.ability, e.who === me ? null : e, e.who === me); break;
        case 'hit': {
          if (!this.gate('hit' + e.target, 0.05)) break;
          const mine = e.source === me, onMe = e.target === me;
          const v = this.voice(onMe ? null : e, 15, onMe ? 0.7 : 0.5, 0.2, onMe || mine ? 2 : 1);
          if (v) {
            const f = e.element === 'earth' ? 0.7 : e.element === 'air' ? 1.5 : e.element === 'water' ? 1.1 : 1;
            this.noise(v, 0, 0.09, 'bandpass', 1500 * f, 700 * f, 1.6, 0.8, 0.002);
            this.tone(v, 0, 0.11, 'sine', 210 * f, 90 * f, 0.6 + Math.min(0.4, e.amount / 60));
          }
          // Confirmação de acerto: um estalo seco só para quem acertou, mais agudo conforme o dano.
          if (mine && !L.attract) { const c = this.voice(null, 1, 0.22, 0.15, 2); if (c) this.pluck(c, 0, 880 + Math.min(600, e.amount * 18), 0.9, 0.12); }
          break;
        }
        case 'impact': {
          const big = e.kind === 'meteor';
          if (!big && !this.gate('imp' + e.kind, 0.04)) break;
          const v = this.voice(e, big ? 34 : 13, big ? 1 : 0.32, big ? 1.2 : 0.2, big ? 2 : 0);
          if (!v) break;
          if (big) { this.duck(0.45); this.drum(v, 0, 46, 1, 1.1); this.noise(v, 0, 0.9, 'lowpass', 2400, 90, 0.5, 0.9, 0.004); this.noise(v, 0.05, 0.5, 'bandpass', 900, 300, 0.8, 0.4); }
          else if (e.element === 'fire') this.noise(v, 0, 0.14, 'bandpass', 1300, 400, 1, 0.7);
          else if (e.element === 'water') { this.noise(v, 0, 0.16, 'bandpass', 2200, 700, 1.2, 0.6); this.tone(v, 0, 0.1, 'sine', 420, 200, 0.3); }
          else if (e.element === 'earth') { this.drum(v, 0, 85, 0.7, 0.14); this.noise(v, 0.02, 0.12, 'highpass', 2600, 1800, 0.5, 0.2); }
          else this.noise(v, 0, 0.08, 'highpass', 3000, 1600, 0.6, 0.4);
          break;
        }
        case 'combo': {
          if (!this.gate('combo' + e.kind, 0.12)) break;
          const v = this.voice(e, 16, 0.5, 0.8);
          if (!v) break;
          if (e.kind === 'steam' || e.kind === 'scald') this.noise(v, 0, 0.7, 'highpass', 2800, 6500, 0.4, 0.5, 0.03);
          else if (e.kind === 'soak') { this.tone(v, 0, 0.14, 'sine', 480, 220, 0.5); this.noise(v, 0, 0.2, 'bandpass', 1800, 700, 1, 0.4); }
          else if (e.kind === 'ice' || e.kind === 'freeze') { this.bell(v, 0, 1760, 0.35, 0.5); this.noise(v, 0, 0.2, 'highpass', 5000, 7000, 0.6, 0.25); }
          else if (e.kind === 'deflect') this.bell(v, 0, 990, 0.45, 0.35);
          else if (e.kind === 'mud' || e.kind === 'mired') { this.tone(v, 0, 0.18, 'sine', 160, 70, 0.6); this.noise(v, 0, 0.2, 'lowpass', 500, 200, 0.6, 0.4); }
          else if (e.kind === 'dust') this.noise(v, 0, 0.5, 'bandpass', 700, 300, 0.5, 0.4, 0.05);
          else this.noise(v, 0, 0.6, 'bandpass', 500, 2200, 0.7, 0.6, 0.08); // fogo que se espalha
          break;
        }
        case 'spike': {
          if (!this.gate('spike', 0.07)) break;
          const v = this.voice(e, 22, 0.55, 0.3);
          if (v) { this.drum(v, 0, 62, 0.8, 0.22); this.noise(v, 0, 0.12, 'bandpass', 2400, 900, 1.4, 0.4); }
          break;
        }
        case 'burnObj': {
          const o = w.map.objects[e.objId];
          const v = this.voice({ x: o.tx + 0.5, y: o.ty + 0.5 }, 13, 0.4, 0.6);
          if (v) { this.noise(v, 0, 0.5, 'bandpass', 600, 2400, 0.6, 0.6, 0.05); for (let k = 0; k < 5; k++) this.noise(v, Math.random() * 0.4, 0.015, 'highpass', 4000, 3000, 0.5, 0.5, 0.001); }
          break;
        }
        case 'kill': {
          const p = w.players[e.victim];
          const v = this.voice(e.victim === me ? null : p, 30, 0.6, 2, 2);
          if (v) { this.bell(v, 0, 147, 0.9, 1.9); this.drum(v, 0, 52, 0.7, 0.5); }
          if (L.attract) break;
          if (e.killer === me && e.victim !== me) { const u = this.voice(null, 1, 0.3, 1.6, 2); if (u) { this.pluck(u, 0.05, YO[5], 0.9); this.pluck(u, 0.17, YO[7], 0.9); this.pluck(u, 0.29, YO[8], 1, 1.1); } }
          if (e.victim === me) { this.duck(0.3); const u = this.voice(null, 1, 0.5, 2, 2); if (u) { this.tone(u, 0, 1.6, 'sawtooth', 147, 55, 0.25, 0.02); this.tone(u, 0, 1.8, 'sine', 110, 41, 0.7, 0.02); } }
          break;
        }
        case 'pickup': {
          if (e.who !== me || L.attract) break;
          const v = this.voice(null, 1, 0.3, 1, 2);
          if (!v) break;
          const big = e.label.startsWith('Novo') || e.label.startsWith('Técnica') || e.label.startsWith('Trocou');
          if (big) { this.pluck(v, 0, YO[3], 0.9); this.pluck(v, 0.09, YO[5], 0.9); this.pluck(v, 0.18, YO[7], 1, 1); }
          else { this.pluck(v, 0, YO[4], 0.8, 0.4); this.pluck(v, 0.08, YO[6], 0.8, 0.5); }
          break;
        }
        case 'levelUp': {
          const p = w.players[e.who];
          if (e.who === me && !L.attract) {
            const v = this.voice(null, 1, 0.38, 2, 2);
            if (v) { [2, 3, 5, 7, 8].forEach((n, k) => this.pluck(v, k * 0.085, YO[n], 0.9, 0.9)); this.bell(v, 0.42, 587.33, 0.5, 1.4); }
          } else { const v = this.voice(p, 14, 0.3, 1); if (v) this.bell(v, 0, 587.33, 0.5, 0.9); }
          break;
        }
        case 'shrine': {
          const v = this.voice(e.who === me ? null : { x: e.x, y: e.y, z: w.players[e.who]?.z }, 18, 0.5, 2.4, 2);
          if (v) { this.bell(v, 0, 392, 0.7, 2.2); this.bell(v, 0.12, 587.33, 0.45, 1.8); }
          break;
        }
        case 'zone': {
          if (L.attract) break;
          const v = this.voice(null, 1, 0.5, 2.2, 2);
          if (v) { this.drum(v, 0, 58, 1, 0.7); this.drum(v, 0.38, 58, 0.8, 0.7); this.tone(v, 0.1, 1.9, 'sawtooth', 98, 92, 0.16, 0.25); this.tone(v, 0.1, 1.9, 'sine', 147, 147, 0.22, 0.3); }
          break;
        }
        default: break;
      }
    }
  }

  /** Som de cada técnica. Os próprios golpes saem do centro; os dos outros, de onde foram lançados. */
  private cast(id: string, pos: Pos | null, mine: boolean) {
    if (!mine && !this.gate('cast' + id, 0.03)) return;
    if (id === 'inferno' || id === 'tsunami' || id === 'fissure' || id === 'cyclone') this.duck(0.5);
    const V = (range: number, vol: number, dur: number, prio = mine ? 2 : 1) => this.voice(pos, range, vol * (mine ? 0.8 : 1), dur, prio);
    let v: GainNode | null;
    switch (id) {
      // ---- Fogo: sopro de ruído que desce, com um corpo grave.
      case 'fireball': if ((v = V(14, 0.42, 0.25))) { this.noise(v, 0, 0.2, 'bandpass', 1100, 320, 1.1, 0.8); this.tone(v, 0, 0.16, 'sawtooth', 230, 80, 0.2); } break;
      case 'flame_cone': if ((v = V(16, 0.6, 0.6))) { this.noise(v, 0, 0.55, 'bandpass', 500, 1500, 0.6, 0.9, 0.05); this.noise(v, 0.05, 0.45, 'lowpass', 700, 200, 0.5, 0.5); } break;
      case 'fire_line': if ((v = V(16, 0.5, 0.6))) this.noise(v, 0, 0.55, 'bandpass', 350, 2200, 0.7, 0.9, 0.08); break;
      case 'meteor': if ((v = V(30, 0.5, 1))) { this.tone(v, 0, 0.9, 'sine', 1500, 240, 0.28, 0.1); this.noise(v, 0, 0.9, 'bandpass', 2600, 500, 1.5, 0.3, 0.2); } break;
      case 'jet': if ((v = V(15, 0.55, 0.3))) { this.noise(v, 0, 0.26, 'bandpass', 420, 2400, 0.8, 0.9, 0.02); this.drum(v, 0, 80, 0.5, 0.15); } break;
      case 'inferno': if ((v = V(30, 0.9, 1.1, 2))) { this.drum(v, 0, 50, 1, 0.8); this.noise(v, 0, 1, 'lowpass', 250, 3200, 0.5, 0.9, 0.1); } break;
      // ---- Água: gota (senoide que desce) e chiado.
      case 'water_bolt': if ((v = V(14, 0.4, 0.2))) { this.tone(v, 0, 0.13, 'sine', 560, 250, 0.7); this.noise(v, 0, 0.13, 'bandpass', 2000, 800, 1, 0.35); } break;
      case 'wave': if ((v = V(18, 0.6, 0.8))) { this.noise(v, 0, 0.75, 'lowpass', 500, 1700, 0.5, 0.9, 0.15); this.noise(v, 0.3, 0.45, 'highpass', 3500, 2500, 0.4, 0.2, 0.1); } break;
      case 'water_whip': if ((v = V(15, 0.5, 0.2))) { this.tone(v, 0, 0.1, 'sine', 300, 1500, 0.5); this.noise(v, 0.08, 0.05, 'highpass', 4000, 2500, 0.6, 0.9, 0.001); } break;
      case 'heal_mist': if ((v = V(12, 0.4, 1.2))) { [3, 5, 6].forEach((n, k) => this.pluck(v!, k * 0.11, YO[n], 0.5, 0.9)); this.noise(v, 0, 1, 'highpass', 4500, 6500, 0.3, 0.18, 0.2); } break;
      case 'slide': if ((v = V(13, 0.45, 0.35))) this.noise(v, 0, 0.32, 'bandpass', 1500, 450, 0.8, 0.9, 0.02); break;
      case 'tsunami': if ((v = V(34, 1, 1.6, 2))) { this.noise(v, 0, 1.5, 'lowpass', 160, 1500, 0.5, 1, 0.3); this.drum(v, 0, 44, 0.9, 1.1); this.noise(v, 0.6, 0.8, 'highpass', 3000, 2000, 0.4, 0.25, 0.2); } break;
      // ---- Terra: tambor e cascalho.
      case 'rock': if ((v = V(14, 0.5, 0.2))) { this.drum(v, 0, 95, 0.9, 0.13); this.noise(v, 0, 0.07, 'lowpass', 800, 300, 0.6, 0.4); } break;
      case 'earth_wall': if ((v = V(20, 0.75, 0.7))) { this.drum(v, 0, 60, 1, 0.5); this.noise(v, 0, 0.6, 'lowpass', 420, 120, 0.6, 0.8, 0.03); this.noise(v, 0.1, 0.2, 'bandpass', 2200, 900, 1.5, 0.3); } break;
      case 'pillar': if ((v = V(18, 0.6, 0.6))) { this.noise(v, 0, 0.5, 'lowpass', 130, 480, 0.6, 0.9, 0.1); this.drum(v, 0.25, 70, 0.8, 0.3); } break;
      case 'quake': if ((v = V(26, 0.9, 0.9, 2))) { this.drum(v, 0, 44, 1, 0.8); this.noise(v, 0, 0.7, 'lowpass', 320, 80, 0.7, 0.9, 0.02); } break;
      case 'surf': if ((v = V(15, 0.5, 0.4))) { this.noise(v, 0, 0.36, 'lowpass', 380, 140, 0.6, 0.9, 0.03); this.drum(v, 0, 75, 0.5, 0.2); } break;
      case 'fissure': if ((v = V(32, 1, 1.2, 2))) { this.drum(v, 0, 40, 1, 1); this.noise(v, 0, 1, 'lowpass', 600, 90, 0.6, 0.9, 0.02); } break;
      // ---- Ar: silvos agudos e curtos.
      case 'air_blade': if ((v = V(14, 0.34, 0.14))) this.noise(v, 0, 0.1, 'bandpass', 3400, 1500, 1.4, 0.9, 0.003); break;
      case 'gust': if ((v = V(17, 0.6, 0.45))) this.noise(v, 0, 0.4, 'bandpass', 600, 2800, 0.6, 0.9, 0.05); break;
      case 'tornado': if ((v = V(22, 0.6, 1.3))) { this.noise(v, 0, 1.2, 'bandpass', 500, 1300, 1.8, 0.8, 0.2); this.noise(v, 0, 1.2, 'bandpass', 1400, 700, 2.2, 0.4, 0.3); } break;
      case 'updraft': if ((v = V(15, 0.5, 0.6))) this.noise(v, 0, 0.55, 'bandpass', 380, 3200, 0.8, 0.9, 0.08); break;
      case 'air_step': if ((v = V(13, 0.4, 0.2))) this.noise(v, 0, 0.16, 'bandpass', 1200, 3600, 1, 0.9, 0.01); break;
      case 'cyclone': if ((v = V(28, 0.9, 2, 2))) { this.noise(v, 0, 1.9, 'bandpass', 420, 1500, 1.6, 0.9, 0.3); this.noise(v, 0.2, 1.6, 'bandpass', 2400, 900, 2, 0.4, 0.4); } break;
      default: break;
    }
  }

  // ================= Ambiente (todo quadro) =================
  private sync(L: Listener) {
    const p = L.world.players[L.viewerId];
    this.lx = p.x; this.ly = p.y; this.lz = p.z;
    if (this.map !== L.world.map) {
      this.map = L.world.map;
      this.furnaces = this.map.objects.filter((o) => o.kind === 'furnace').map((o) => ({ x: o.tx + 0.5, y: o.ty + 0.5, z: o.level * FLOOR_H }));
      this.lastZ.clear();
    }
    this.cos = Math.cos(L.angle); this.sin = Math.sin(L.angle);
  }

  update(dt: number, L: Listener) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.sync(L);
    this.time += dt;
    if (L.attract !== this.attract) { this.attract = L.attract; if (!this.muted) this.master.gain.setTargetAtTime(L.attract ? 0.4 : 0.85, ctx.currentTime, 0.4); }
    if (this.muted) return;
    const w = L.world, me = w.players[L.viewerId];
    this.steps(dt, w, me);
    this.tick -= dt;
    if (this.tick > 0) return;
    this.tick = 0.1;
    const now = ctx.currentTime, t = this.time, m = w.map;
    const b = m.biomeAt(me.x, me.y);
    const set = (name: string, gain: number, pan = 0, freq = 0) => {
      const l = this.loops[name];
      l.gain.gain.setTargetAtTime(Math.max(0, gain), now, 0.25);
      l.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.2);
      if (freq) l.filter.frequency.setTargetAtTime(freq, now, 0.4);
    };
    /** Panorama de um ponto do mundo, pela posição na tela. */
    const panOf = (x: number, y: number) => ((x - me.x) * this.cos - (y - me.y) * this.sin) / 7;

    // Onde o ouvinte está: debaixo de teto, a acústica e o fundo mudam.
    const { space, stilt } = this.placeOf(m, me);
    this.enter(space, now);
    const inside = space !== 'open' && !stilt;
    /** No alto e a céu aberto (mirante, topo de chapada, muralha) o vento sopra mais. */
    const high = space === 'open' && me.z >= FLOOR_H - 0.1 ? Math.min(NL - 1, me.z / FLOOR_H) : 0;

    // Vento: mais forte e mais agudo no planalto, grave e baixo na terra queimada; rajadas lentas.
    const gust = 0.65 + 0.25 * Math.sin(t * 0.43) + 0.18 * Math.sin(t * 1.1 + 1.3);
    const windLv = ([0.05, 0.03, 0.045, 0.13, 0.03, 0.07][b] ?? 0.05) * (inside ? (space === 'cave' ? 0.5 : 0.3) : 1 + high * 0.7);
    // De dentro, o vento vira um ronco grave nas frestas.
    set('wind', windLv * gust, Math.sin(t * 0.21) * 0.4, inside ? (space === 'cave' ? 150 : 210) : (b === B_HIGHLAND ? 620 + gust * 260 : b === B_ASH ? 240 : 380 + gust * 120) + high * 150);
    set('leaves', inside ? 0 : ([0.008, 0.03, 0.028, 0, 0.012, 0][b] ?? 0) * (0.5 + gust * 0.6), Math.sin(t * 0.33 + 2) * 0.5);

    // Água: a mais próxima em volta, pelo lado em que está.
    let wd = 99, wx = 0, wy = 0;
    for (let r = 0; r <= 9 && wd > 90; r += 1.5) for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + r, x = me.x + Math.cos(a) * r, y = me.y + Math.sin(a) * r;
      if (m.ground[m.idx(Math.max(0, Math.min(m.size - 1, Math.floor(x))), Math.max(0, Math.min(m.size - 1, Math.floor(y))))] === G_WATER) { wd = r; wx = x; wy = y; break; }
    }
    const wk = wd > 90 ? 0 : (1 - wd / 10) ** 2;
    // Do andar de cima ou de dentro de casa a água chega mais baixa e mais grave; debaixo das palafitas, mais perto.
    const wm = inside ? 0.35 : stilt ? 1.3 : m.levelOf(me.z) > 0 ? 0.6 : 1;
    set('water', wk * 0.085 * wm * (0.8 + 0.2 * Math.sin(t * 2.3) * Math.sin(t * 0.7)), wd < 1 ? 0 : panOf(wx, wy), (inside ? 420 : 750) + 350 * Math.sin(t * 0.9));

    // Fogo por perto: ronco contínuo, e estalos soltos vindos de cada chama.
    let fk = 0, fx = 0, fy = 0, fd = 99;
    for (const e of w.effects) {
      if (e.dead || e.kind !== 'fire') continue;
      const d = Math.hypot(e.x - me.x, e.y - me.y) + Math.abs(e.z - me.z) * 2;
      if (d > 11) continue;
      fk += (1 - d / 11) ** 2;
      if (d < fd) { fd = d; fx = e.x; fy = e.y; }
    }
    // Fornalha acesa: o mesmo ronco, mais cheio.
    for (const f of this.furnaces) {
      const d = Math.hypot(f.x - me.x, f.y - me.y) + Math.abs((f.z ?? 0) - me.z) * 2;
      if (d > 11) continue;
      fk += 1.6 * (1 - d / 11) ** 2;
      if (d < fd) { fd = d; fx = f.x; fy = f.y; }
    }
    set('fire', Math.min(0.16, fk * 0.05), fd < 90 ? panOf(fx, fy) : 0);
    this.crackleT -= 0.1;
    if (fd < 90 && this.crackleT <= 0) {
      this.crackleT = 0.06 + Math.random() * 0.25;
      const v = this.voice({ x: fx + (Math.random() - 0.5) * 2, y: fy + (Math.random() - 0.5) * 2 }, 11, 0.5, 0.05, 0);
      if (v) this.noise(v, 0, 0.012 + Math.random() * 0.02, 'highpass', 2500 + Math.random() * 3000, 2000, 0.5, 0.9, 0.001);
    }

    // Cataclismo: ronco que cresce perto da borda e fica alto do lado de fora.
    const z = w.zone;
    const zx = me.x - z.x, zy = me.y - z.y, zd = Math.hypot(zx, zy);
    const edge = z.r - zd; // > 0 dentro
    const zk = edge < 0 ? 1 : Math.max(0, 1 - edge / 7);
    set('zone', zk * zk * (edge < 0 ? 0.3 : 0.16) * (0.85 + 0.15 * Math.sin(t * 5)), zd > 0.5 && edge > 0 ? panOf(me.x + (zx / zd) * 6, me.y + (zy / zd) * 6) : 0, 200 + (edge < 0 ? 160 : 0));

    // Santuário pronto por perto: zumbido que guia até ele.
    let sd = 99, sx = 0, sy = 0;
    for (const s of m.shrines) { if (s.cooldown > 0) continue; const d = Math.hypot(s.x - me.x, s.y - me.y) + Math.abs(s.z - me.z) * 1.5; if (d < sd) { sd = d; sx = s.x; sy = s.y; } }
    if (this.drone) {
      const k = sd < 10 ? (1 - sd / 10) ** 2 : 0;
      this.drone.gain.gain.setTargetAtTime(k * 0.03 * (0.8 + 0.2 * Math.sin(t * 2.6)), now, 0.3);
      this.drone.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, sd < 90 ? panOf(sx, sy) : 0)), now, 0.2);
    }

    // Bichos de cada região, espalhados em volta do ouvinte. São do lado de fora: de dentro, quase não se ouvem.
    this.critterT -= 0.1;
    if (this.critterT <= 0) {
      this.critterT = (1.2 + Math.random() * 4.5) * (inside ? 2.5 : 1);
      const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 7;
      this.critter(b, { x: me.x + Math.cos(a) * r, y: me.y + Math.sin(a) * r, z: 0 });
    }

    this.roomTone(space, me);

    // Vida baixa: batimento. Só para quem joga, não para quem o espectador acompanha.
    if (me.alive && me.hp < 30 && !L.attract && L.viewerId === w.humanId) {
      this.heartT -= 0.1;
      if (this.heartT <= 0) {
        this.heartT = 0.62 + me.hp / 100;
        const v = this.voice(null, 1, 0.5, 0.5, 2);
        if (v) { this.tone(v, 0, 0.16, 'sine', 70, 42, 0.9, 0.01); this.tone(v, 0.17, 0.2, 'sine', 62, 38, 0.7, 0.01); }
      }
    }

    // Frases soltas de koto ao fundo; com a zona fechando, um tambor marca o tempo.
    this.phraseT -= 0.1;
    if (this.phraseT <= 0) {
      const tense = z.shrinking && !z.done;
      this.phraseT = tense ? 4 + Math.random() * 3 : 9 + Math.random() * 11;
      this.phrase(tense);
    }
  }

  /** Tipo de lugar em que o ouvinte está, pela construção que o cobre. `stilt`: debaixo das palafitas, com a água por perto. */
  private placeOf(m: GameMap, me: Player): { space: Space; stilt: boolean } {
    const tx = Math.floor(me.x), ty = Math.floor(me.y), lv = m.levelOf(me.z);
    if (!m.inBounds(tx, ty) || !m.covered(tx, ty, lv)) return { space: 'open', stilt: false };
    const bd = m.buildings[m.bld[ty * m.size + tx] - 1];
    if (!bd) return { space: 'room', stilt: false };
    return { space: bd.kind === 'mesa' ? 'cave' : bd.kind === 'hall' || bd.kind === 'tower' ? 'hall' : 'room', stilt: bd.kind === 'stilt' && lv === 0 };
  }

  /** Abre a reverberação do lugar e fecha as outras. Ao trocar, a cauda do lugar anterior termina sozinha. */
  private enter(space: Space, now: number) {
    if (space !== this.space) {
      try { this.sfx.disconnect(this.rev[this.space].conv); } catch { /* já solta */ }
      this.sfx.connect(this.rev[space].conv);
      this.space = space; this.roomT = 1.5 + Math.random() * 2;
    }
    for (const k of Object.keys(SPACES) as Space[]) this.rev[k].wet.gain.setTargetAtTime(k === space ? SPACES[k][3] : 0, now, 0.3);
  }

  /** Sons do lugar, de vez em quando e de algum ponto em volta: goteira na caverna, madeira que range nas casas e salões. */
  private roomTone(space: Space, me: Player) {
    this.roomT -= 0.1;
    if (space === 'open' || this.roomT > 0) return;
    const a = Math.random() * Math.PI * 2, r = 1.5 + Math.random() * 4.5, pos = { x: me.x + Math.cos(a) * r, y: me.y + Math.sin(a) * r, z: me.z };
    if (space === 'cave') {
      this.roomT = 1.2 + Math.random() * 3.6;
      const v = this.voice(pos, 12, 0.5, 0.4, 0), f = 1500 + Math.random() * 900;
      if (v) { this.tone(v, 0, 0.05, 'sine', f, f * 0.55, 0.8, 0.001); this.tone(v, 0.07, 0.09, 'sine', f * 1.5, f * 1.9, 0.25, 0.002); }
    } else {
      this.roomT = (space === 'hall' ? 7 : 5) + Math.random() * 9;
      const v = this.voice(pos, 12, 0.32, 0.7, 0), f = 240 + Math.random() * 160;
      if (v) { this.noise(v, 0, 0.3 + Math.random() * 0.25, 'bandpass', f, f * 1.7, 11, 0.9, 0.06); this.tone(v, 0, 0.22, 'sawtooth', f * 0.31, f * 0.36, 0.1, 0.05); }
    }
  }

  /** Abaixa o fundo por um instante para um som grande passar (golpe supremo, meteoro). */
  private duck(to: number) {
    const now = this.ctx!.currentTime;
    for (const [g, base] of [[this.amb, 0.8], [this.music, 0.5]] as [GainNode, number][]) {
      g.gain.cancelScheduledValues(now);
      g.gain.setTargetAtTime(base * to, now, 0.03);
      g.gain.setTargetAtTime(base, now + 0.35, 0.6);
    }
  }

  /** Passos: cada um que anda por perto marca o chão em que pisa. Quem cai de um andar faz um baque. */
  private steps(dt: number, w: World, me: Player) {
    const m = w.map;
    for (const p of w.players) {
      const self = p.id === me.id;
      const d = self ? 0 : Math.hypot(p.x - me.x, p.y - me.y);
      const pz = this.lastZ.get(p.id) ?? p.z;
      this.lastZ.set(p.id, p.z);
      if (!p.alive || d > 13) { this.stepT.delete(p.id); continue; }
      if (pz - p.z > 1.2) {
        // Pulou de uma borda: baque no chão de baixo.
        const v = this.voice(self ? null : p, 14, self ? 0.3 : 0.5, 0.3, 1);
        if (v) { this.drum(v, 0, 62, 0.9, 0.2); this.noise(v, 0, 0.1, 'lowpass', 700, 200, 0.7, 0.6, 0.002); }
      }
      if (!p.moving || p.elev > 0.3 || p.dashT > 0 || d > 10) { this.stepT.delete(p.id); continue; }
      const tt = (this.stepT.get(p.id) ?? 0.12) - dt;
      if (tt > 0) { this.stepT.set(p.id, tt); continue; }
      this.stepT.set(p.id, 0.31 + (p.id % 5) * 0.008);
      const g = m.groundAt(p.x, p.y, p.z);
      const stair = m.stairUnder(p.x, p.y, p.z);
      // Tatame abafa o passo: quem anda nele quase não é ouvido.
      const quiet = !stair && g === G_TATAMI;
      const v = this.voice(self ? null : p, 10, (self ? 0.1 : 0.34) * (quiet ? 0.45 : 1), 0.2, 0);
      if (!v) continue;
      this.footfall(v, g, stair, p.z > 1, m.bushAt(p.x, p.y, p.z));
    }
  }

  /** O som de um passo no piso `g`: degrau, água, tábua, assoalho (oco, mais grave no andar de cima), tatame, pedra, mato. */
  private footfall(v: GainNode, g: number, stair: Stair | null, upstairs: boolean, bush: boolean) {
    const j = 0.9 + Math.random() * 0.2;
    if (stair) {
      if (stair.look === S_WOOD) { this.tone(v, 0, 0.08, 'sine', 210 * j, 120, 0.9, 0.002); this.noise(v, 0, 0.05, 'bandpass', 900, 600, 3, 0.4, 0.002); if (Math.random() < 0.35) this.noise(v, 0.03, 0.16, 'bandpass', 380 * j, 620 * j, 12, 0.5, 0.04); }
      else this.noise(v, 0, 0.05, 'bandpass', 1700 * j, 1000, 2, 0.9, 0.001);
    } else if (g === G_WATER) { this.noise(v, 0, 0.13, 'bandpass', 2200 * j, 800, 1, 0.9, 0.004); this.tone(v, 0, 0.07, 'sine', 380 * j, 180, 0.3); }
    else if (g === G_PLANK) { this.tone(v, 0, 0.07, 'sine', 260 * j, 140, 0.9, 0.002); this.noise(v, 0, 0.03, 'bandpass', 1500, 900, 2, 0.5, 0.001); }
    else if (g === G_WOOD) {
      const up = upstairs ? 0.72 : 1;
      this.tone(v, 0, 0.09, 'sine', 190 * j * up, 105 * up, 0.9, 0.002); this.tone(v, 0, 0.05, 'triangle', 420 * j * up, 300 * up, 0.3, 0.002);
      this.noise(v, 0, 0.025, 'bandpass', 1900, 1200, 2, 0.35, 0.001);
      if (upstairs && Math.random() < 0.18) this.noise(v, 0.02, 0.18, 'bandpass', 330 * j, 520 * j, 12, 0.4, 0.05);
    } else if (g === G_TATAMI) this.noise(v, 0, 0.07, 'lowpass', 420 * j, 180, 0.6, 0.9, 0.006);
    else if (g === G_COBBLE) { this.noise(v, 0, 0.035, 'bandpass', 2600 * j, 1500, 2.4, 0.9, 0.001); this.noise(v, 0.02, 0.05, 'highpass', 4200, 3000, 0.5, 0.18, 0.004); }
    else if (g === G_STONE || g === G_ROCK) this.noise(v, 0, 0.04, 'bandpass', 2100 * j, 1300, 2.2, 0.9, 0.001);
    else if (bush) this.noise(v, 0, 0.14, 'highpass', 3600 * j, 2400, 0.5, 0.8, 0.02);
    else this.noise(v, 0, 0.06, 'lowpass', 900 * j, 350, 0.7, 0.9, 0.003);
  }

  private critter(biome: number, pos: Pos) {
    const v = this.voice(pos, 14, 0.5, 1.2, 0);
    if (!v) return;
    const r = Math.random();
    if (biome === B_MARSH) {
      if (r < 0.55) { // sapo
        const f = 150 + Math.random() * 90;
        for (let k = 0; k < 2 + ((Math.random() * 3) | 0); k++) this.tone(v, k * 0.16, 0.09, 'square', f, f * 0.8, 0.22, 0.01);
      } else for (let k = 0; k < 6; k++) this.tone(v, k * 0.055, 0.03, 'sine', 4300, 4300, 0.16, 0.004); // grilo
    } else if (biome === B_ASH) {
      this.noise(v, 0, 0.9, 'lowpass', 140, 60, 0.7, 0.8, 0.3); // ronco da terra
    } else if (biome === B_HIGHLAND) {
      this.noise(v, 0, 1.1, 'bandpass', 500, 1500, 1.2, 0.6, 0.5); // rajada
    } else if (biome === B_FOREST && r < 0.4) {
      this.tone(v, 0, 0.28, 'sine', 392, 370, 0.4, 0.05); this.tone(v, 0.42, 0.4, 'sine', 330, 311, 0.4, 0.05); // coruja
    } else {
      // Passarinho: duas a quatro notas curtas que sobem ou descem.
      const base = (biome === B_GROVE ? 3200 : 2500) + Math.random() * 1200, up = Math.random() < 0.5;
      for (let k = 0; k < 2 + ((Math.random() * 3) | 0); k++) this.tone(v, k * 0.11, 0.07, 'sine', base * (up ? 1 : 1.25), base * (up ? 1.25 : 1), 0.3, 0.01);
    }
  }

  private phrase(tense: boolean) {
    const ctx = this.ctx!;
    if (this.voices >= MAX_VOICES) return;
    const g = ctx.createGain();
    g.gain.value = tense ? 0.2 : 0.13;
    g.connect(this.music);
    this.voices++;
    setTimeout(() => { this.voices--; g.disconnect(); }, 7000);
    if (tense) { for (let k = 0; k < 4; k++) this.drum(g, k * 0.5, k % 2 ? 73 : 55, k % 2 ? 0.5 : 0.9, 0.4); }
    let n = 3 + ((Math.random() * 4) | 0), at = tense ? 0.25 : 0;
    const len = 3 + ((Math.random() * 3) | 0);
    for (let k = 0; k < len; k++) {
      n = Math.max(0, Math.min(IN.length - 1, n + ((Math.random() * 5) | 0) - 2));
      this.pluck(g, at, IN[n], 0.8, 1.6);
      at += [0.28, 0.42, 0.56, 0.84][(Math.random() * 4) | 0];
    }
  }
}
