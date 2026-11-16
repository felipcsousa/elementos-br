import type { Element } from '../sim/types';

/**
 * Emblemas dos elementos (originais), em SVG: preenchimento na cor do elemento e traço em tinta.
 * viewBox 32×32, centrados num selo redondo.
 */
const PATHS: Record<Element, string> = {
  // Três línguas de chama subindo de uma base curva.
  fire:
    '<path d="M16 3c1.6 4.2 6.8 6.6 6.8 13.4 0 2.4-.8 4.3-2 5.7.3-2.5-.6-4.6-2.4-6.1.4 3.1-1 5.4-2.4 6.4-1.4-1-2.8-3.3-2.4-6.4-1.8 1.5-2.7 3.6-2.4 6.1-1.2-1.4-2-3.3-2-5.7C9.2 9.6 14.4 7.2 16 3z"/>' +
    '<path d="M8.5 22.5c2.1 3.4 4.8 5 7.5 5s5.4-1.6 7.5-5c-2.2 1.3-4.7 1.9-7.5 1.9s-5.3-.6-7.5-1.9z"/>',
  // Onda que se enrola sobre si mesma, com duas gotas.
  water:
    '<path d="M4 21c3.2 0 4.6-2.2 6-5 1.8-3.6 4.4-7 9.2-7 4.4 0 7.8 3 7.8 7 0 3-2.2 5.2-5 5.2-2.4 0-4-1.6-4-3.6 0-1.6 1.2-2.8 2.6-2.8-.4 1.8 1.6 2.6 2.6 1.4 1-1.4-.2-4.4-3.8-4.4-4.2 0-5.8 3.4-7.2 6.4C10.6 21.6 8.6 24 4 24z"/>' +
    '<path d="M6 28.2c3-1.6 6.2-1.6 10 0s7 1.6 10 0v-2.2c-3 1.6-6.2 1.6-10 0s-7-1.6-10 0z"/>',
  // Montanha em degraus com uma linha de estrato.
  earth:
    '<path d="M3.5 26 12 9.5l3.6 6.2L19.5 7 28.5 26z"/>' +
    '<path d="M7.6 20.2h6.2l2.2-2.4 2.4 2.4h6.2" fill="none" stroke-width="1.6"/>',
  // Três correntes de vento, cada uma terminando num caracol.
  air:
    '<path d="M3 11.5h15.5c2.2 0 3.6-1.3 3.6-3s-1.3-2.9-2.8-2.9c-1.6 0-2.6 1.1-2.6 2.4h-2.2c0-2.6 2.2-4.6 4.8-4.6 2.9 0 5 2.2 5 5.1 0 3-2.4 5.2-5.6 5.2H3z"/>' +
    '<path d="M6 16.6h20c2.4 0 4 1.6 4 3.6 0 2.1-1.6 3.6-3.6 3.6-1.8 0-3-1.2-3-2.8h2.2c0 .5.4.9.9.9.8 0 1.4-.8 1.4-1.7 0-1-.8-1.8-2-1.8H6z"/>' +
    '<path d="M2.5 22.6h11c2 0 3.2 1.2 3.2 2.8s-1.2 2.8-2.6 2.8c-1.3 0-2.2-.8-2.2-2h2c0 .1.1.2.2.2.4 0 .7-.4.7-1s-.5-1-1.3-1H2.5z"/>',
};

export function glyph(el: Element, color: string, size = 28): string {
  return `<svg class="glyph" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">` +
    `<g fill="${color}" stroke="#1a1220" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round">${PATHS[el]}</g></svg>`;
}

/** Ícones de linha da interface: traço único de 1.6, na cor do texto (`currentColor`). viewBox 16×16. */
const ICONS = {
  // Pergaminho enrolado nas duas pontas.
  scroll: '<path d="M4.2 3.2h8.2a1.6 1.6 0 0 1 0 3.2H4.2a1.6 1.6 0 0 1 0-3.2zM4.6 6.4v5.2M11.9 6.4v5.2M4.2 11.6h8.2a1.6 1.6 0 0 1 0 3.2H4.2a1.6 1.6 0 0 1 0-3.2z" transform="translate(-.3 -1)"/>',
  // Cadeado.
  lock: '<path d="M4 7.4h8v6H4zM5.8 7.4V5.3a2.2 2.2 0 0 1 4.4 0v2.1"/>',
  // Olho.
  eye: '<path d="M1.6 8c1.7-2.7 3.9-4 6.4-4s4.7 1.3 6.4 4c-1.7 2.7-3.9 4-6.4 4s-4.7-1.3-6.4-4z"/><circle cx="8" cy="8" r="1.9"/>',
  // Losango do chi.
  chi: '<path d="M8 2.2 12.6 8 8 13.8 3.4 8z"/>',
} as const;
export type IconName = keyof typeof ICONS;

export function icon(name: IconName, size = 12): string {
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${ICONS[name]}</svg>`;
}
