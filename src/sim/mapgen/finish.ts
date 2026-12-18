import { FLOOR_H, NL, PLAYER_COUNT } from '../config';
import { VOID, type Point } from '../map';
import { DX, DY, flood } from '../nav';
import { type Gen } from './gen';
import type { Landmarks } from './landmarks';

/** Total de pontos de item no mapa (os dos marcos e construções contam; o resto vai para o campo). */
const LOOT_TOTAL = 118;

/** Arremate: tira o que ficou sem acesso, compacta os objetos e sorteia surgimentos e itens do campo. */
export function finish(g: Gen, lm: Landmarks) {
  const { m, rng, S, N, reserved, at, key, hasLoot } = g;
  const { T, TR } = lm;
  // Topo de chapada que ninguém alcança (lasca solta, chapada sem rampa possível) deixa de ter piso: fica a rocha.
  {
    const got = flood(m, at(T.cx, TR.y0 - 2));
    for (let L = 1; L < NL; L++) for (let i = 0; i < N; i++) {
      if (m.floor[L][i] === VOID || got(L * N + i) || m.buildings[m.bld[i] - 1]?.kind !== 'mesa') continue;
      // Tile com pedra, árvore ou o maciço do patamar de cima não é piso solto: só não se pisa nele.
      if (m.block[L][i]) continue;
      m.removeAt(i % S, (i / S) | 0, L);
      m.floor[L][i] = VOID;
    }
    // Santuário que ficou num patamar sem acesso: sai do mapa (o marco fica sem ele nesta semente).
    m.shrines = m.shrines.filter((sh) => {
      const L = Math.round(sh.z / FLOOR_H), x = Math.floor(sh.x), y = Math.floor(sh.y);
      if ([0, 1, 2, 3].some((d) => got(L * N + at(x + DX[d], y + DY[d])))) return true;
      m.removeAt(x, y, L);
      if (L > 0) m.floor[L][at(x, y)] = VOID;
      return false;
    });
    // Lance que ficou sem acesso (o piso de onde partia saiu): sai também, e os índices são refeitos.
    const kept = m.stairs.filter((st) => got(st.level * N + at(st.x, st.y)));
    if (kept.length < m.stairs.length) {
      for (const a of m.stairAt) a.fill(0);
      m.stairs = kept;
      kept.forEach((st, k) => { for (let q = 0; q < st.len; q++) m.stairAt[st.level][at(st.x + DX[st.dir] * q, st.y + DY[st.dir] * q)] = k + 1; });
    }
  }
  // A geração tira objetos do caminho; aqui a lista é compactada e os ids renumerados.
  {
    const old = m.objects, remap = new Int32Array(old.length).fill(-1);
    m.objects = [];
    for (const o of old) if (o.alive) { remap[o.id] = m.objects.length; o.id = m.objects.length; m.objects.push(o); }
    for (let L = 0; L < NL; L++) { const a = m.objAt[L]; for (let i = 0; i < N; i++) if (a[i] >= 0) a[i] = remap[a[i]]; }
    m.shrines = m.shrines.filter((s) => remap[s.id] >= 0);
    for (const s of m.shrines) s.id = remap[s.id];
  }
  // Tudo o que se alcança a pé a partir do portão do templo: ninguém nasce num bolsão fechado, e item fora de
  // alcance é descartado.
  const reach = flood(m, at(T.cx, TR.y0 - 2));
  m.loot = m.loot.filter((l) => reach(key(Math.round(l.z / FLOOR_H), Math.floor(l.x), Math.floor(l.y))));
  // Ninguém nasce dentro do templo nem dentro de casa: os interiores são disputados, não dados.
  // Cada ponto novo é o mais longe dos já escolhidos entre vários candidatos: os jogadores nascem bem
  // espalhados e fora da visão uns dos outros.
  for (let guard = 0; m.spawns.length < PLAYER_COUNT && guard < 400; guard++) {
    let best: Point | null = null, bd = -1;
    for (let k = 0; k < 90; k++) {
      const tx = rng.int(5, S - 6), ty = rng.int(5, S - 6), i = at(tx, ty);
      if (!m.isFreeLand(tx, ty) || m.bld[i] || m.peek[i] || !reach(i) || Math.hypot(tx - T.cx, ty - T.cy) < 24) continue;
      let d = 1e9;
      for (const s of m.spawns) d = Math.min(d, Math.hypot(s.x - tx - 0.5, s.y - ty - 0.5));
      if (d > bd) { bd = d; best = { x: tx + 0.5, y: ty + 0.5 }; }
    }
    if (best) m.spawns.push(best); // rodada sem candidato válido: tenta de novo
  }
  for (let tries = 0; tries < 4000 && m.loot.length < LOOT_TOTAL; tries++) {
    const tx = rng.int(3, S - 4), ty = rng.int(3, S - 4), i = at(tx, ty);
    if (!m.isFreeLand(tx, ty) || reserved[i] || m.bld[i] || !reach(i) || hasLoot(tx, ty, 0)) continue;
    m.loot.push({ x: tx + 0.5, y: ty + 0.5, z: 0 });
  }
}
