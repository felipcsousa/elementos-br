/** Voxels por tile (lado) e por andar (altura). */
export const VPT = 32;
export const VPF = 16;
/**
 * Unidade antiga de efeitos (partículas, alturas de VFX) em voxels de 16/tile.
 * Multiplica por zoom * PU para virar pixels de tela.
 */
export const PU = VPT / 16;
