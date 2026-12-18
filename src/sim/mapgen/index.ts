import type { GameMap } from '../map';
import { finish } from './finish';
import { makeGen } from './gen';
import { landmarks, minor } from './landmarks';
import { roads, terrain, vegetation } from './terrain';

/**
 * Gera o mapa. A ideia é dar lugares com identidade em vez de um campo uniforme:
 * - nove regiões (grade 3x3 com sementes deslocadas), com o templo sempre no centro;
 * - um rio em arco em volta do centro, que passa pelo alagado e sai por duas bordas;
 * - um marco por região, com interiores de verdade: salões, cômodos, andares de cima, terraços e muralhas
 *   com caminho de ronda; no planalto, chapadas com topo andável e túnel por baixo; no alagado, palafitas;
 * - construções menores espalhadas (torres de vigia, casas, sobrados);
 * - estradas de terra ligando os marcos, com ponte de tábuas onde cruzam água.
 */
export function generateMap(seed: number): GameMap {
  const g = makeGen(seed);
  terrain(g);
  const lm = landmarks(g);
  minor(g);
  roads(g, lm);
  vegetation(g);
  finish(g, lm);
  return g.m;
}
