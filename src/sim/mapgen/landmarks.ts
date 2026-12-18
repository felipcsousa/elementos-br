import {
  BUSH_COOL, B_ASH, B_FOREST, B_GROVE, B_HIGHLAND, B_MARSH, B_MEADOW, C_BASALT, C_ROCK, G_BURNT, G_COBBLE, G_PLANK, G_ROCK, G_STONE, G_TATAMI,
  G_WATER, G_WOOD, RC_CLAY, RC_COAL, RC_JADE, RC_SHINGLE, RC_SLATE, RC_THATCH, R_FLAT, R_GABLE, R_HIP, S_WOOD, TREE_CHERRY, TREE_PINE, W_BRICK,
  W_PAPER, W_PLASTER, W_RED, W_RUIN, W_STONE, W_WOOD, type Point,
} from '../map';
import { DX, DY } from '../nav';
import { building, type BOpt } from './building';
import { each, shrink, type Gen, type Rect } from './gen';
import { deckAt, mesa, rampart } from './structures';

/** O que as etapas seguintes precisam saber dos marcos: as pontas de estrada e onde fica o templo. */
export interface Landmarks { hub: Point[]; T: { cx: number; cy: number }; TR: Rect }

/**
 * Templo do Centro: muralha com caminho de ronda e quatro portões, pátio calçado, salão de dois andares
 * com galeria em volta do santuário e dois pavilhões.
 */
function temple(g: Gen) {
  const { m, sites, at, put, clear } = g;
  const T = { cx: sites[4].x, cy: sites[4].y };
  const TR: Rect = { x0: T.cx - 17, y0: T.cy - 15, x1: T.cx + 17, y1: T.cy + 15 };
  clear(T.cx + 0.5, T.cy + 0.5, 23);
  each(shrink(TR, 2), (x, y) => { m.ground[at(x, y)] = G_COBBLE; });
  rampart(g, TR, 'Muralha do Templo', [0, 1, 2, 3], [[3, 7], [1, 27], [2, 6], [0, 24]], []);
  building(g, T.cx - 8, T.cy - 6, 17, 13, {
    floors: 2, mat: W_RED, imat: W_PAPER, fl: [G_STONE, G_WOOD], roof: R_HIP, rc: RC_JADE, atrium: true, hall: true,
    doors: [0, 1, 2, 3], dw: 3, cd: true, loot: 8, furn: 0.05, stuff: ['shelf', 'screen', 'crate'], name: 'Salão do Templo', kind: 'hall', shrine: 0,
  });
  for (const [px, py, side] of [[T.cx + 10, T.cy - 12, 1], [T.cx - 14, T.cy + 8, 3]]) {
    building(g, px, py, 5, 5, { floors: 1, mat: W_PLASTER, fl: [G_TATAMI], roof: R_HIP, rc: RC_JADE, doors: [side], loot: 2, furn: 0.2, name: 'Pavilhão' });
  }
  for (const [dx, dy] of [[-13, -11], [13, 11]]) put('tree', T.cx + dx, T.cy + dy, 0, TREE_CHERRY);
  for (const [dx, dy] of [[-3, -9], [3, -9], [-3, 9], [3, 9], [-11, -3], [-11, 3], [11, -3], [11, 3]]) put('lantern', T.cx + dx, T.cy + dy, 0);
  m.places.push({ name: 'Templo do Centro', x: T.cx + 0.5, y: T.cy + 0.5, r: 19.5 });
  return { T, TR };
}

/** Dispõe construções em roda de um largo, com a porta virada para ele. Devolve a porta da primeira. */
function around(g: Gen, sx: number, sy: number, r0: number, list: { w: number; h: number; o: (front: number) => BOpt }[]) {
  const { rng, taken } = g;
  const a0 = rng.range(0, Math.PI * 2);
  let first: Point | null = null;
  list.forEach((it, k) => {
    const a = a0 + (k / list.length) * Math.PI * 2 + rng.range(-0.1, 0.1), ca = Math.cos(a), sa = Math.sin(a);
    const front = Math.abs(ca) > Math.abs(sa) ? (ca > 0 ? 2 : 0) : (sa > 0 ? 3 : 1);
    // A fachada (parede da porta) é o lado comprido.
    const lo = Math.min(it.w, it.h), hi = Math.max(it.w, it.h);
    const w = front % 2 === 0 ? lo : hi, h = front % 2 === 0 ? hi : lo;
    for (let tries = 0; tries < 5; tries++) {
      const rr = r0 + tries * 2 + (front % 2 === 0 ? w : h) / 2;
      const x0 = Math.round(sx + ca * rr - w / 2), y0 = Math.round(sy + sa * rr - h / 2);
      if (taken({ x0, y0, x1: x0 + w - 1, y1: y0 + h - 1 })) continue;
      const b = building(g, x0, y0, w, h, it.o(front));
      if (!first) first = b.hub;
      break;
    }
  });
  return first as Point | null;
}

/** Vila da campina. Devolve a ponta de estrada, se não for o centro da região. */
function village(g: Gen, sx: number, sy: number): Point | null {
  const { m, at, disc, put, clear } = g;
  // Vila: estalagem e sobrados de dois andares, casas e um celeiro em volta de uma praça calçada.
  clear(sx + 0.5, sy + 0.5, 16);
  disc(sx + 0.5, sy + 0.5, 4.6, (x, y) => { m.ground[at(x, y)] = G_COBBLE; });
  const house = (floors: number, mat: number, rc: number, loot: number) => (front: number): BOpt => ({
    floors, mat, imat: W_PAPER, fl: [G_WOOD, G_TATAMI], roof: R_GABLE, rc, rooms: 3, doors: [front, (front + 2) & 3], loot, furn: 0.16,
  });
  around(g, sx, sy, 6, [
    { w: 13, h: 9, o: (f) => ({ ...house(2, W_PLASTER, RC_CLAY, 6)(f), name: 'Estalagem', dw: 2, stuff: ['table', 'barrel', 'shelf', 'crate'] }) },
    { w: 8, h: 7, o: house(2, W_PLASTER, RC_CLAY, 3) },
    { w: 6, h: 6, o: house(1, W_WOOD, RC_THATCH, 2) },
    { w: 10, h: 7, o: (f) => ({ ...house(1, W_WOOD, RC_SHINGLE, 3)(f), rooms: 0, dw: 2, name: 'Celeiro', kind: 'hall', stuff: ['crate', 'barrel', 'crate'], furn: 0.22 }) },
    { w: 8, h: 7, o: house(2, W_PLASTER, RC_SLATE, 3) },
    { w: 6, h: 5, o: house(1, W_PLASTER, RC_THATCH, 2) },
  ]);
  for (const [dx, dy] of [[-3, -3], [3, 3], [3, -3], [-3, 3]]) put('lantern', sx + dx, sy + dy, 0);
  put('barrel', sx - 1, sy, 0); put('crate', sx + 1, sy + 1, 0); put('crate', sx, sy - 2, 0);
  m.places.push({ name: 'Vila da Campina', x: sx + 0.5, y: sy + 0.5, r: 17 });
  return null;
}

/** Mata fechada: fortaleza em ruínas, ou posto de caça na segunda vez. Devolve a ponta de estrada, se não for o centro da região. */
function forest(g: Gen, sx: number, sy: number, second: boolean): Point | null {
  const { m, rng, keepFree, at, put, free, clear, placeShrine, shrineNear } = g;
  let hub: Point | null = null;
  if (!second) {
    // Fortaleza tomada pela mata: muralha com trechos caídos e, no meio, a torre de menagem em ruínas.
    const R: Rect = { x0: sx - 12, y0: sy - 10, x1: sx + 12, y1: sy + 10 };
    clear(sx + 0.5, sy + 0.5, 16);
    // Lado dos portões: leste e oeste (0) ou sul e norte (1).
    const side = rng.int(0, 1);
    rampart(g, R, 'Muralha da Fortaleza', [side, side + 2], [[3, 5], [1, 19], [2, 15], [0, 5]], [[1 - side, rng.int(4, 8), 4], [3 - side, rng.int(12, 15), 3]]);
    const keepB = building(g, sx - 5, sy - 4, 11, 9, {
      floors: 2, mat: W_RUIN, fl: [G_STONE, G_STONE], roof: R_FLAT, rc: RC_SLATE, rooms: 3, doors: [side, side + 2, 1 - side], ruin: 0.16, openTop: true,
      loot: 6, furn: 0.08, name: 'Fortaleza da Mata', kind: 'hall',
    });
    shrineNear(sx, sy, 0);
    hub = keepB.hub;
    // Pátio tomado pelo mato.
    each(shrink(R, 2), (x, y) => {
      const i = at(x, y);
      if (m.bld[i] || m.peek[i] || m.stairAt[0][i] || keepFree[i] || !free(x, y, 0)) return;
      const q = rng.next();
      if (q < 0.05) put('tree', x, y, 0, TREE_PINE); else if (q < 0.16) put('bush', x, y, 0, BUSH_COOL); else if (q < 0.19) put('rock', x, y, 0);
    });
    m.places.push({ name: 'Fortaleza da Mata', x: sx + 0.5, y: sy + 0.5, r: 15 });
  } else {
    // Posto de caça: pavilhão de dois andares, torre de vigia e duas cabanas numa clareira.
    clear(sx + 0.5, sy + 0.5, 12);
    const lodge = building(g, sx - 6, sy - 4, 12, 8, { floors: 2, mat: W_WOOD, fl: [G_WOOD, G_WOOD], roof: R_GABLE, rc: RC_SHINGLE, rooms: 4, doors: [1, 3], loot: 5, furn: 0.14, name: 'Posto de Caça' });
    building(g, sx + 8, sy - 7, 5, 5, { floors: 3, mat: W_WOOD, fl: [G_WOOD, G_WOOD, G_PLANK], roof: R_FLAT, rc: RC_SHINGLE, doors: [1], deck: true, blind: true, loot: 2, furn: 0, name: 'Torre de Vigia', kind: 'tower' });
    building(g, sx - 11, sy + 6, 5, 5, { floors: 1, mat: W_WOOD, fl: [G_WOOD], roof: R_HIP, rc: RC_THATCH, doors: [0], loot: 1, furn: 0.2 });
    building(g, sx + 6, sy + 6, 6, 5, { floors: 1, mat: W_WOOD, fl: [G_WOOD], roof: R_HIP, rc: RC_THATCH, doors: [3], loot: 1, furn: 0.2 });
    placeShrine(sx, sy + 7, 0);
    put('lantern', sx - 2, sy + 5, 0); put('lantern', sx + 2, sy + 5, 0);
    hub = lodge.hub;
    m.places.push({ name: 'Posto de Caça', x: sx + 0.5, y: sy + 0.5, r: 13 });
  }
  return hub;
}

/** Bosque das cerejeiras: pagode, ou casa de chá na segunda vez. Devolve a ponta de estrada, se não for o centro da região. */
function grove(g: Gen, sx: number, sy: number, second: boolean): Point | null {
  const { m, at, disc, put, clear, placeShrine } = g;
  let hub: Point | null = null;
  clear(sx + 0.5, sy + 0.5, 13);
  if (!second) {
    // Pagode de três andares, cada um menor que o de baixo, com o santuário no alto.
    disc(sx + 0.5, sy + 0.5, 10.5, (x, y, d) => { if (Math.abs(d - 9.5) < 0.8) m.ground[at(x, y)] = G_STONE; });
    const pg = building(g, sx - 6, sy - 6, 13, 13, {
      floors: 3, mat: W_RED, imat: W_PAPER, fl: [G_WOOD, G_TATAMI, G_TATAMI], inset: 2, eave: true, roof: R_HIP, rc: RC_SLATE,
      rooms: 4, doors: [1, 3], dw: 2, cd: true, loot: 7, furn: 0.07, stuff: ['shelf', 'screen', 'crate'], name: 'Pagode das Cerejeiras', kind: 'tower', shrine: 2,
    });
    for (let q = 0; q < 12; q++) {
      if (q % 3 === 0) continue;
      const a = (q / 12) * Math.PI * 2 + 0.26;
      put('tree', Math.round(sx + Math.cos(a) * 11.6), Math.round(sy + Math.sin(a) * 11.6), 0, TREE_CHERRY);
    }
    for (const [dx, dy] of [[-2, 8], [3, 8], [-2, -8], [3, -8]]) put('lantern', sx + dx, sy + dy, 0);
    hub = pg.hub;
    m.places.push({ name: 'Pagode das Cerejeiras', x: sx + 0.5, y: sy + 0.5, r: 13 });
  } else {
    // Casa de chá com terraço no andar de cima, e o santuário no jardim.
    const th = building(g, sx - 6, sy - 7, 12, 9, {
      floors: 2, mat: W_WOOD, imat: W_PAPER, fl: [G_TATAMI, G_TATAMI], inset: 2, roof: R_HIP, rc: RC_SHINGLE, rooms: 3, doors: [1, 0], loot: 5, furn: 0.1,
      stuff: ['table', 'screen', 'shelf'], name: 'Casa de Chá',
    });
    disc(sx + 0.5, sy + 6.5, 3.6, (x, y, d) => { if (!m.bld[at(x, y)] && (Math.abs(d - 2.9) < 0.7 || d < 1.3)) m.ground[at(x, y)] = G_STONE; });
    placeShrine(sx, sy + 6, 0);
    for (let q = 0; q < 9; q++) { const a = (q / 9) * Math.PI * 2; const tx = Math.round(sx + Math.cos(a) * 11.4), ty = Math.round(sy + Math.sin(a) * 11.4); if (!m.bld[at(tx, ty)]) put('tree', tx, ty, 0, TREE_CHERRY); }
    for (const [dx, dy] of [[-3, 4], [3, 4], [-3, 9], [3, 9]]) put('lantern', sx + dx, sy + dy, 0);
    hub = th.hub;
    m.places.push({ name: 'Casa de Chá', x: sx + 0.5, y: sy + 0.5, r: 12.5 });
  }
  return hub;
}

/** Planalto de pedra: chapada, ou torre de vigia na segunda vez. Devolve a ponta de estrada, se não for o centro da região. */
function highland(g: Gen, sx: number, sy: number, second: boolean): Point | null {
  const { m, rng, clear, placeShrine, shrineNear, lootIn } = g;
  let hub: Point | null = null;
  if (!second) {
    // Chapada: topo andável com um segundo patamar e o santuário lá em cima; por baixo, um túnel com câmara.
    const ms = mesa(g, sx + 0.5, sy + 0.5, 11, { variant: C_ROCK, top: G_ROCK, tier: true, tunnel: true, name: 'Chapada de Pedra' });
    if (!shrineNear(ms.ox, ms.oy, ms.top)) shrineNear(ms.ox, ms.oy, 1);
    lootIn({ x0: sx - 8, y0: sy - 8, x1: sx + 8, y1: sy + 8 }, 1, 4, 2);
    lootIn({ x0: sx - 4, y0: sy - 4, x1: sx + 4, y1: sy + 4 }, ms.top, 2, 2);
    mesa(g, sx + rng.pick([-17, 17]) + 0.5, sy + rng.int(-6, 6) + 0.5, 5, { variant: C_ROCK, top: G_ROCK });
    if (ms.mouths.length) hub = ms.mouths[0];
    m.places.push({ name: 'Chapada de Pedra', x: sx + 0.5, y: sy + 0.5, r: 13 });
  } else {
    // Torre de vigia de pedra com mirante, ao pé de uma chapada pequena.
    clear(sx + 0.5, sy + 0.5, 8, G_ROCK);
    const tw = building(g, sx - 3, sy - 3, 7, 7, { floors: 3, mat: W_STONE, fl: [G_STONE, G_WOOD, G_STONE], roof: R_FLAT, rc: RC_SLATE, doors: [1, 3], deck: true, loot: 5, furn: 0.1, name: 'Torre do Planalto', kind: 'tower' });
    placeShrine(sx, sy + 6, 0);
    mesa(g, sx + rng.pick([-13, 13]) + 0.5, sy + rng.int(-5, 5) + 0.5, 6, { variant: C_ROCK, top: G_ROCK });
    hub = tw.hub;
    m.places.push({ name: 'Torre do Planalto', x: sx + 0.5, y: sy + 0.5, r: 10 });
  }
  return hub;
}

/** Alagado: palafitas. Devolve a ponta de estrada, se não for o centro da região. */
function marsh(g: Gen, sx: number, sy: number): Point | null {
  const { m, nPatch, reserved, at, ok, disc, put, newB, claim, addStair, placeShrine, lootIn } = g;
  let hub: Point | null = null;
  // Palafitas: lago com plataformas de tábua sobre estacas, casas em cima, passarelas entre elas e
  // escadas até a água. Por baixo das plataformas dá para andar, coberto.
  disc(sx + 0.5, sy + 0.5, 13, (x, y, d) => {
    const i = at(x, y);
    reserved[i] = 1;
    if (d < 11 + (nPatch(x * 0.3, y * 0.3) - 0.5) * 3) m.ground[i] = G_WATER;
  });
  const B = newB('Palafitas do Alagado', 'stilt');
  const P0: Rect = { x0: sx - 5, y0: sy - 4, x1: sx + 5, y1: sy + 4 };
  const P1: Rect = { x0: sx - 12, y0: sy - 10, x1: sx - 6, y1: sy - 5 };
  const P2: Rect = { x0: sx + 4, y0: sy + 6, x1: sx + 11, y1: sy + 11 };
  deckAt(g, P0, B); deckAt(g, P1, B); deckAt(g, P2, B);
  // Passarelas
  each({ x0: sx - 7, y0: sy - 5, x1: sx - 6, y1: sy - 2 }, (x, y) => { m.floor[1][at(x, y)] = G_PLANK; claim(B, x, y); });
  each({ x0: sx - 7, y0: sy - 3, x1: sx - 5, y1: sy - 2 }, (x, y) => { m.floor[1][at(x, y)] = G_PLANK; claim(B, x, y); });
  each({ x0: sx + 5, y0: sy + 4, x1: sx + 6, y1: sy + 6 }, (x, y) => { m.floor[1][at(x, y)] = G_PLANK; claim(B, x, y); });
  // Escadas: uma de cada lado, com passarela rasa até a margem.
  const stairTo = (bx: number, by: number, out: number) => {
    // Do pé (4 tiles para fora) até o lance, nada de rocha nem de outra construção no caminho.
    for (let q = 1; q <= 5; q++) { const tx = bx + DX[out] * q, ty = by + DY[out] * q; if (!ok(tx, ty) || m.bld[at(tx, ty)] || m.block[0][at(tx, ty)]) return; }
    addStair(bx + DX[out] * 3, by + DY[out] * 3, (out + 2) & 3, 3, 0, S_WOOD, B);
    for (let q = 4; q <= 13; q++) for (const w2 of [0, 1]) {
      const tx = bx + DX[out] * q + (out % 2 === 1 ? w2 : 0), ty = by + DY[out] * q + (out % 2 === 0 ? w2 : 0);
      if (ok(tx, ty) && m.ground[at(tx, ty)] === G_WATER) m.ground[at(tx, ty)] = G_PLANK;
    }
  };
  stairTo(P0.x1, sy, 0); stairTo(P1.x0, P1.y0 + 2, 2); stairTo(P2.x0 + 3, P2.y1, 1);
  building(g, sx - 3, sy - 3, 6, 5, { floors: 1, base: 1, mat: W_WOOD, fl: [G_WOOD], roof: R_HIP, rc: RC_THATCH, doors: [1, 0], loot: 3, furn: 0.18, group: B.group, kind: 'stilt' });
  building(g, P1.x0 + 1, P1.y0 + 1, 5, 4, { floors: 1, base: 1, mat: W_WOOD, fl: [G_WOOD], roof: R_HIP, rc: RC_THATCH, doors: [1], loot: 2, furn: 0.18, group: B.group, kind: 'stilt' });
  placeShrine(P2.x0 + 5, P2.y0 + 2, 1);
  put('lantern', P0.x0, P0.y1, 1); put('lantern', P0.x1, P0.y0, 1); put('lantern', P2.x0, P2.y0, 1); put('lantern', P1.x1, P1.y1, 1);
  lootIn(P2, 1, 3, 2); lootIn(P0, 1, 2, 1);
  lootIn({ x0: sx - 5, y0: sy - 4, x1: sx + 5, y1: sy + 4 }, 0, 0, 0);
  hub = { x: P0.x1 + 13.5, y: sy + 0.5 };
  m.places.push({ name: 'Palafitas do Alagado', x: sx + 0.5, y: sy + 0.5, r: 14 });
  return hub;
}

/** Terra queimada: forja, ou cratera na segunda vez. Devolve a ponta de estrada, se não for o centro da região. */
function ash(g: Gen, sx: number, sy: number, second: boolean): Point | null {
  const { m, rng, at, disc, put, clear, placeShrine, lootIn } = g;
  let hub: Point | null = null;
  if (!second) {
    // Forja: galpão de tijolo com fornalhas no térreo e passadiço em volta, no andar de cima.
    clear(sx + 0.5, sy + 0.5, 13, G_BURNT);
    const fg = building(g, sx - 8, sy - 6, 17, 12, {
      floors: 2, mat: W_BRICK, fl: [G_STONE, G_PLANK], roof: R_GABLE, rc: RC_COAL, atrium: true, hall: true, doors: [1, 3, 0], dw: 2,
      loot: 7, furn: 0.1, stuff: ['crate', 'barrel', 'shelf'], name: 'Forja', kind: 'hall',
    });
    if (fg.atr) {
      const fx = (fg.atr.x0 + fg.atr.x1) >> 1, fy = (fg.atr.y0 + fg.atr.y1) >> 1;
      put('furnace', fx - 2, fy, 0); put('furnace', fx + 2, fy, 0);
    }
    building(g, sx + 11, sy - 3, 6, 6, { floors: 1, mat: W_BRICK, fl: [G_STONE], roof: R_HIP, rc: RC_COAL, doors: [2], loot: 2, furn: 0.25, name: 'Depósito' });
    placeShrine(sx - 1, sy + 9, 0);
    mesa(g, sx - 15.5, sy + rng.int(-4, 4) + 0.5, 5, { variant: C_BASALT, top: G_ROCK });
    hub = fg.hub;
    m.places.push({ name: 'Forja da Terra Queimada', x: sx + 0.5, y: sy + 0.5, r: 14 });
  } else {
    // Cratera: chão queimado, borda de basalto com mirante e santuário no fundo.
    clear(sx + 0.5, sy + 0.5, 9.5, G_BURNT);
    disc(sx + 0.5, sy + 0.5, 3.2, (x, y) => { m.ground[at(x, y)] = G_ROCK; });
    placeShrine(sx, sy, 0);
    for (let q = 0; q < 16; q++) {
      if (q % 8 === 3 || !rng.chance(0.75)) continue; // vãos na borda
      const a = (q / 16) * Math.PI * 2;
      put(rng.chance(0.6) ? 'bigrock' : 'rock', Math.round(sx + Math.cos(a) * 8.2), Math.round(sy + Math.sin(a) * 8.2), 0, 3 + (q % 3));
    }
    lootIn({ x0: sx - 4, y0: sy - 4, x1: sx + 4, y1: sy + 4 }, 0, 3, 1);
    mesa(g, sx + rng.pick([-14, 14]) + 0.5, sy + rng.int(-4, 4) + 0.5, 6, { variant: C_BASALT, top: G_ROCK });
    m.places.push({ name: 'Cratera', x: sx + 0.5, y: sy + 0.5, r: 9.5 });
  }
  return hub;
}

/** Marco de cada tipo de região. O segundo argumento booleano diz se o tipo já saiu antes neste mapa. */
const LANDMARK: Record<number, (g: Gen, sx: number, sy: number, second: boolean) => Point | null> = {
  [B_MEADOW]: village, [B_FOREST]: forest, [B_GROVE]: grove, [B_HIGHLAND]: highland, [B_MARSH]: marsh, [B_ASH]: ash,
};

/** O templo no centro e um marco por região. */
export function landmarks(g: Gen): Landmarks {
  const { sites } = g;
  /** Pontas de estrada de cada região: o centro dela, até o marco dizer onde fica a porta. */
  const hub: Point[] = sites.map((s) => ({ x: s.x + 0.5, y: s.y + 0.5 }));
  const seen = new Set<number>();
  const { T, TR } = temple(g);
  sites.forEach((s, k) => {
    if (k === 4) return;
    const second = seen.has(s.biome);
    seen.add(s.biome);
    hub[k] = LANDMARK[s.biome](g, s.x, s.y, second) ?? hub[k];
  });
  return { hub, T, TR };
}

/** Construções menores espalhadas entre os marcos. */
export function minor(g: Gen) {
  const { m, rng, S, sites, at, disc, taken, lootIn } = g;
  // Torres de vigia, casas e chapadas pequenas espalhadas entre os marcos: sempre há um interior por perto.
  for (let n = 0, tries = 0; n < 12 && tries < 500; tries++) {
    const x = rng.int(10, S - 18), y = rng.int(10, S - 18), b = m.biome[at(x, y)];
    if (sites.some((s) => Math.hypot(s.x - x, s.y - y) < 21)) continue;
    const q = rng.next();
    if ((b === B_HIGHLAND || b === B_ASH) && q < 0.5) {
      const r = rng.int(4, 6);
      let clash = false;
      disc(x + 0.5, y + 0.5, r + 3, (tx, ty) => { if (m.bld[at(tx, ty)] || m.ground[at(tx, ty)] === G_WATER) clash = true; });
      if (clash) continue;
      mesa(g, x + 0.5, y + 0.5, r, { variant: b === B_ASH ? C_BASALT : C_ROCK, top: G_ROCK });
      lootIn({ x0: x - 2, y0: y - 2, x1: x + 2, y1: y + 2 }, 1, 1, 1);
      n++;
      continue;
    }
    const tower = q > 0.62;
    const w = tower ? 5 : rng.int(6, 8), h = tower ? 5 : rng.int(5, 7), R: Rect = { x0: x, y0: y, x1: x + w - 1, y1: y + h - 1 };
    if (taken(R, 3)) continue;
    let wet = 0;
    each(R, (tx, ty) => { if (m.ground[at(tx, ty)] === G_WATER) wet++; });
    if (wet > 2) continue;
    const mat = b === B_FOREST || b === B_MARSH ? W_WOOD : b === B_HIGHLAND ? W_STONE : b === B_ASH ? W_BRICK : W_PLASTER;
    const rc = b === B_FOREST ? RC_SHINGLE : b === B_MARSH ? RC_THATCH : b === B_ASH ? RC_COAL : b === B_GROVE ? RC_SLATE : RC_CLAY;
    const door = rng.int(0, 3);
    if (tower) building(g, x, y, w, h, { floors: 3, mat, fl: [G_STONE, G_WOOD, G_PLANK], roof: R_FLAT, rc, doors: [door], deck: true, blind: true, loot: 2, furn: 0, kind: 'tower' });
    else building(g, x, y, w, h, { floors: w >= 7 && rng.chance(0.6) ? 2 : 1, mat, imat: W_PAPER, fl: [G_WOOD, G_TATAMI], roof: rng.chance(0.5) ? R_GABLE : R_HIP, rc, rooms: 3, doors: [door, (door + 2) & 3], loot: 2, furn: 0.15 });
    n++;
  }
}
