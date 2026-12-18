import { Container, Graphics, type Application } from 'pixi.js';
import {
  bushModel, earthWallModel, herbModel, lanternModel, pillarModel, playerModel, rockModel, scrollModel, shrineModel, treeModel,
} from '../render/models';
import { barrelModel, cliffModel, columnModel, crateModel, furnaceModel, parapetModel, screenModel, shelfModel, stairModel, tableModel, wallModel } from '../render/build';
import { initTextures } from '../render/particles';
import { Stack } from '../render/stack';
import type { StackModel } from '../render/voxel';
import { ELEMENTS } from '../sim/types';

/** Debug: ?gallery=chars|env mostra os modelos em vários ângulos para revisar a arte. */
export function showGallery(app: Application, which: string, zoom: number) {
  initTextures();
  const root = new Container();
  const bg = new Graphics().rect(0, 0, app.screen.width, app.screen.height).fill(0x4f8a3a);
  root.addChild(bg);
  app.stage.addChild(root);
  const rows: StackModel[][] = [];
  if (which === 'env') {
    rows.push([treeModel(0), treeModel(1), treeModel(2), treeModel(3), bushModel(0), bushModel(2)]);
    rows.push([treeModel(4), treeModel(5), lanternModel(), bushModel(3), bushModel(4)]);
    rows.push([rockModel(true, 0), rockModel(false, 1), shrineModel(), cliffModel(0, 15, 0), cliffModel(1, 15, 1), cliffModel(2, 15, 0)]);
    rows.push([wallModel(0, 5), wallModel(1, 5, true), wallModel(2, 5), wallModel(3, 3), wallModel(4, 5), wallModel(5, 5, true), wallModel(6, 5)]);
    rows.push([parapetModel(0, 5), columnModel(3), stairModel(0, 3, 1), stairModel(2, 3, 2), crateModel(0), barrelModel(), tableModel(), shelfModel(), screenModel(), furnaceModel()]);
    rows.push([earthWallModel(0), pillarModel(), scrollModel('fire', true), herbModel()]);
  } else {
    const pose = which === 'cast' ? 3 : which === 'walk' ? 1 : 0;
    // ?el=fire mostra só um elemento; ?looks=4 começa nas aparências 4 a 7.
    const q = new URLSearchParams(location.search);
    const l0 = Number(q.get('looks')) || 0;
    for (const el of ELEMENTS) if (!q.get('el') || q.get('el') === el) rows.push([0, 1, 2, 3].map((k) => playerModel(el, l0 + k, pose)));
  }
  const angles = which === 'env' ? [Math.PI / 2] : [Math.PI / 2, Math.PI / 4, 0, Math.PI];
  const cellW = which === 'env' ? 70 : 34, cellH = which === 'env' ? 90 : 62;
  rows.forEach((row, r) => row.forEach((m, k) => angles.forEach((a, j) => {
    const s = new Stack(m, a);
    const col = which === 'env' ? k : k * angles.length + j;
    s.place(40 * zoom + col * cellW * zoom, (r + 1) * cellH * zoom, 0, zoom, 0);
    root.addChild(s.root);
  })));
}
