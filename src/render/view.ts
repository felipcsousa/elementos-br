/**
 * Câmera. O padrão é a vista isométrica: inclinação de 38°, giro de 45°, enquadramento automático,
 * câmera adiantada na mira, rotação em passos de 90° e esmaecimento do que cobre jogadores.
 * A URL pode trocar cada valor (para testar):
 *
 * - `?pitch=G`  inclinação em graus acima do horizonte. 45 = chão sem achatar e 1 px de altura por voxel.
 *               Menos de 45 achata o chão no eixo Y (mais "3/4"); mais de 45 encolhe a altura (mais de cima).
 * - `?yaw=G`    giro base da câmera em graus (45 = losango). Os passos de rotação partem dele.
 * - `?frame=R`  raio, em tiles, que cabe na menor dimensão da tela.
 *               `?frame=auto` encaixa o raio de visão na largura e garante de 8 a 10 tiles na altura.
 * - `?look=T`   adianta a câmera até T tiles na direção da mira.
 * - `?rotmode=free|snap90|snap45|off`  rotação da câmera com Q/E.
 * - `?shake=K`  multiplica o tremor (0 desliga).
 * - `?xray=0|1` esmaece árvores e prédios que cobrem um jogador visível.
 * - `?aimplane=0|1` converte a mira no plano da altura do jogador.
 * - `?cam=classic` volta à vista antiga (45° sem giro, raio 12, rotação livre). `?cam=b|c|d` são variações de teste.
 */
export interface ViewParams {
  pitch: number; frame: number; look: number;
  rotmode: 'free' | 'snap90' | 'snap45' | 'off';
  shake: number; xray: boolean;
  /** Giro base em radianos, somado ao ângulo inicial. */
  yaw: number;
  /** Mira no plano da altura do jogador. */
  aimPlane: boolean;
  /** false só na vista antiga: tremor em pixels fixos e mira que ignora o tremor. */
  custom: boolean;
  /** Fator do chão no eixo Y da tela (1 = sem achatar). */
  gy: number;
  /** Fator da altura (pixels por voxel de altura, relativo ao zoom). */
  hz: number;
}

const ISO = { pitch: '38', yaw: '45', frame: 'auto', look: '2.5', rotmode: 'snap90', xray: '1', aimplane: '1' };
const PRESETS: Record<string, Partial<Record<string, string>>> = {
  iso: ISO,
  classic: { pitch: '45', yaw: '0', frame: '12', look: '0', rotmode: 'free', xray: '0', aimplane: '0' },
  // Variações de teste: sem giro (b), mais inclinada (c), mais de cima (d).
  b: { ...ISO, yaw: '0' },
  c: { ...ISO, pitch: '32', yaw: '0', frame: '10' },
  d: { ...ISO, pitch: '58', yaw: '0', frame: '11', xray: '0' },
};

function read(): ViewParams {
  const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  const cam = (q.get('cam') || '').toLowerCase();
  const preset = PRESETS[cam] ?? ISO;
  const get = (k: string) => { const v = q.get(k) || preset[k]; return v ? v : null; };
  const num = (k: string, d: number) => { const v = Number(get(k)); return get(k) !== null && Number.isFinite(v) ? v : d; };
  const pitch = Math.max(20, Math.min(80, num('pitch', 38)));
  const t = Math.tan((pitch * Math.PI) / 180);
  // Mantém o maior dos dois fatores em 1, para o zoom continuar comparável. 45° exato: 1 e 1.
  const gy = pitch === 45 ? 1 : pitch < 45 ? t : 1;
  const hz = pitch === 45 ? 1 : pitch < 45 ? 1 : 1 / t;
  const rm = get('rotmode');
  return {
    pitch, gy, hz,
    frame: get('frame') === 'auto' ? -1 : num('frame', 0),
    look: num('look', 0),
    rotmode: rm === 'snap90' || rm === 'snap45' || rm === 'off' ? rm : 'free',
    shake: num('shake', 1),
    yaw: (num('yaw', 0) * Math.PI) / 180,
    xray: get('xray') === '1',
    aimPlane: get('aimplane') === '1',
    custom: cam !== 'classic',
  };
}

export const VIEW: ViewParams = read();
