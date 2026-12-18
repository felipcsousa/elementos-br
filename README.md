# Elementos BR

Protótipo jogável de **battle royale isométrico em voxel** para navegador: quatro elementos (fogo, água, terra e ar), arena procedural de 128×128 tiles com três níveis de piso e bots que disputam a última zona.

![Vista isométrica do mapa](docs/camera/14-classic.png)

**Stack:** TypeScript, PixiJS, Vite, renderização voxel procedural (sem assets externos).

## Destaques

- **Quatro elementos com identidade própria:** fogo agride e queima, água empurra/cura e controla poças, terra constrói muralhas/pilares e segura posição, ar fere de longe e usa mobilidade.
- **Reações elementais:** alvos molhados congelam com ar, viram lama com terra e explodem em vapor com fogo; arbustos e água reagem ao combate.
- **Arena procedural:** nove regiões em grade 3×3 (campina, mata, cerejeiras, planalto, alagado, terra queimada), rio em arco, estradas, pontes e marcos como templo, fortaleza, pagode, forja e palafitas.
- **Construções navegáveis:** interiores com múltiplos andares, escadas, telhados e janelas; a visão é 3D em tiles e a construção abre quando o jogador entra.
- **Combate e progressão:** ataque básico com cargas, três técnicas, impulso, golpe supremo, pergaminhos, maestria e itens.
- **Bots e balanceamento orientado por dados:** bots com pathfinding A* entre andares; scripts de simulação em lote medem vitórias por elemento, duelos e duração de partida.

## Galeria

| Combate isométrico | Morros e construções | Água e esmaecimento |
| --- | --- | --- |
| ![Combate isométrico](docs/camera/10-iso-combate.png) | ![Morros e construções](docs/camera/11-iso-morros.png) | ![Água e esmaecimento](docs/camera/12-iso-agua-esmaecimento.png) |

| Vista clássica | Câmera no celular |
| --- | --- |
| ![Vista clássica](docs/camera/14-classic.png) | ![Câmera no celular](docs/camera/13-iso-celular.png) |

## Controles

| Ação | Tecla |
| --- | --- |
| Mover | `WASD` |
| Mirar / ataque básico | mouse / botão esquerdo |
| Técnicas (3 slots) | botão direito, `Q`, `E` |
| Impulso | `Espaço` |
| Golpe supremo | `R` |
| Girar câmera | `Z` / `C` |
| Ligar/desligar som | `M` |

## Rodando localmente

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + build de produção
npm run typecheck
```

Scripts de análise (via `npx tsx`):

```bash
npx tsx scripts/analise.ts 200    # partidas em lote e perfil dos elementos
npx tsx scripts/duelos.ts 400     # duelos entre elementos
npx tsx scripts/balance.ts        # relatório de balanceamento
npx tsx scripts/mapdump.ts        # inspeção textual do mapa gerado
```

## Estrutura

```text
src/sim/         regras puras: mundo, jogadores, habilidades, bots, mapa e pathfinding
src/sim/mapgen/  geração procedural de terreno, construções, marcos e acabamento
src/render/      câmera isométrica, voxels, personagens, cenário, partículas e paleta
src/ui/          HUD, minimapa, feed de abates e glifos
src/audio/       sons procedurais
src/debug/       galeria e ferramentas de inspeção
scripts/         simulações e verificações de balanceamento/mapa
docs/            direção de arte, balanceamento e relatório de câmera
```

## Exemplos

Uma habilidade é declarada em `src/sim/abilities.ts` e roda direto na simulação:

```ts
// Bola de Fogo (fogo, ataque básico)
{
  id: 'fireball', name: 'Bola de Fogo', element: 'fire', slot: 'basic',
  chi: 0, cd: 0.2, charges: 4, recharge: 0.6, gain: 10,
  desc: 'Projétil rápido. Chamusca o alvo e incendeia arbustos. Acertar gera chi.',
  cast: (w, p, a) => w.spawnProjectile(p, 'fireball', 'fire', a, 15, 0.22, 7, 1.5, 10),
}
```

Rodando uma bateria de balanceamento com 200 partidas:

```bash
npx tsx scripts/analise.ts 200
npx tsx scripts/duelos.ts 400
```

## Documentação

- [docs/ART_DIRECTION.md](docs/ART_DIRECTION.md) — direção de arte, câmera, voxels, mapa e som.
- [docs/BALANCEAMENTO.md](docs/BALANCEAMENTO.md) — métricas e ajustes por elemento.
- [docs/camera/RELATORIO.md](docs/camera/RELATORIO.md) — estudo de câmera.

## Status

Protótipo `0.1`: jogável no desktop, sem backend, com foco em game feel, geração procedural e balanceamento. O mapa e o balanceamento evoluem em ciclos documentados em `docs/`.
