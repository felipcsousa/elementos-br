# Direção de arte

Referências de estilo, não de conteúdo:
- **Hades:** contorno grosso de tinta, luz quente contra sombra fria, efeitos que brilham sobre um mundo escuro, interface em laca escura com filetes dourados.
- **Animação ocidental de inspiração leste-asiática:** traço limpo, cel shading em poucas faixas, arquitetura e roupas de inspiração leste-asiática.

Personagens, nomes, símbolos e emblemas são originais. Não use tatuagens, símbolos, roupas ou paletas reconhecíveis de obras existentes.

## Regras gerais

| Tema | Regra | Onde está |
|---|---|---|
| Câmera | Isométrica: inclinação de 38° (chão achatado a 0,78 no Y da tela) e giro base de 45°. Q/E giram em passos de 90°, então a vista está sempre numa diagonal. A câmera adianta até 2,5 tiles na direção da mira e o enquadramento encaixa o raio de visão na largura. Árvores, prédios e muralhas que cobrem um jogador visível esmaecem. `?cam=classic` mostra a vista antiga. | `view.ts`, `renderer.ts` |
| Nitidez | Texturas de voxel assadas com 2×2 texels por voxel (`TEX_RES`) e filtro linear: bordas nítidas em qualquer giro, sem serrilhar. | `voxel.ts` |
| Ambiente | Sombras de nuvem atravessando o chão, vaga-lumes, brilho na água e pétalas das cerejeiras. Só em volta da câmera e no que o jogador enxerga. | `renderer.ts` (`updateAmbient`) |
| Escala | 32 voxels por tile (`VPT`) e 16 por andar (`VPF`). Efeitos antigos usam unidades de 16 por tile, multiplicadas por `PU`. | `src/render/scale.ts` |
| Luz | Fixa na tela, vinda da esquerda e um pouco de baixo (`LIGHT_ANGLE`). O objeto gira e a luz não; cada objeto tem 8 ou 16 "baldes" de luz, assados sob demanda. | `stack.ts`, `voxel.ts` |
| Sombreamento | Três faixas: sombra, base e luz (`ramp`). A sombra puxa o matiz para azul-violeta (250°) e a luz para amarelo quente (50°). Cores claras perdem saturação na sombra. | `palette.ts` |
| Tinta | Contorno externo `INK #1a1220`, feito de silhuetas dilatadas atrás das fatias. Também há linhas internas entre materiais diferentes (`mat`). Material 0 não ganha linha. O bit `EMIT` marca voxels que brilham e ignoram a luz. | `voxel.ts` |
| Paleta | Use as cores de `PAL`. O fundo e a névoa usam `#0d0a1f` (violeta quase preto). | `palette.ts` |
| Chão | Pintado à mão em canvas: bordas orgânicas com ruído, linha escura na borda da camada de cima, espuma na margem da água, lajotas com chanfro, decorações e sombras de contato. | `ground.ts` |
| Morros | O penhasco é modelo voxel, com lados abertos ou fechados por máscara e cantos arredondados. O topo é um sprite pintado, com borda escura e uma faixa de luz. A névoa sobre o topo usa o mesmo texel da camada do chão, sem grade. | `models.ts`, `ground.ts`, `renderer.ts` |

## Personagens

- A cabeça é grande e mais alta do que funda, para o rosto aparecer na vista de cima. Olhos de 2×4 voxels com brilho branco.
- As roupas são cruzadas na frente (gola em diagonal) e têm faixa na cintura e mangas largas.
- Cada elemento tem cores de roupa (`ELEMENT_LOOK`) e uma marca própria:
  - fogo: ombreiras;
  - água: cachecol;
  - terra: chapéu cônico de palha ou faixa na cabeça;
  - ar: dois lenços ao vento.
- São quatro penteados e quatro tons de pele (`SKINS`, `HAIRS`).

## Efeitos

- Fogo, água e brilhos usam mistura aditiva na camada de luzes.
- Faíscas se alinham com a velocidade.
- Os ícones dos elementos são emblemas SVG originais (`src/ui/glyphs.ts`).
- Luz da cena (`renderer.ts`, camada `post`): uma gradação em `multiply` (quente no alto à esquerda, fria embaixo à direita, `TEX.grade`), uma luz quente aditiva em volta de quem a câmera segue e a vinheta.
- Quem a câmera segue tem um anel sob os pés e uma seta na direção da mira, na cor do elemento (`placeSelfMarks`).
- Golpes: onda de choque no chão (`wave`, sob a névoa), o boneco cresce e avermelha por um instante (`hitT`) e o número de dano cresce com o valor. Dourado é dano que você causou; vermelho, dano que você levou.
- Projéteis de fogo e água iluminam o chão por onde passam. Santuário pronto e pergaminho de elemento ganham uma coluna de luz (`TEX.beam`).
- Barras de vida sobre os bonecos: placa de tinta, rastro claro do dano recente e marcas a cada 25.
- Zona: o lado de fora escurece na cor do cataclismo, a borda tem brilho em faixas e solta partículas do elemento (chamas, gotas, poeira ou vento). A próxima zona é um tracejado que gira devagar.

## Interface

- Os painéis são de laca escura (gradiente `#261b2c` → `#110c17`), com filete dourado duplo (`#c9a24a`) e sombra seca embaixo. As variáveis `--filet` e `--drop` em `style.css` guardam essa assinatura.
- Fontes:
  - "Zen Antique Soft" para títulos e números grandes;
  - "Zen Kaku Gothic New" para texto corrido;
  - as duas vêm do Google Fonts e são carregadas antes do jogo começar.
- O botão principal é laca vermelha (`#b0362c`) com borda dourada. O selo "BR" do título e o selo de colocação do fim de partida usam a mesma laca, carimbados tortos.
- Cores das barras: vida em vermelho, chi em ciano e maestria em dourado.
- Teclas aparecem como `<kbd>`. Ícones de linha (pergaminho, cadeado, olho, chi) ficam em `icon()` de `glyphs.ts`, com traço de 1,6.
- Menu: coluna à esquerda sobre uma partida de demonstração só de bots (`attract` em `main.ts`). Clicar num elemento leva a câmera a um bot desse elemento. Com `prefers-reduced-motion`, a demonstração fica parada.
- HUD:
  - no alto à direita, o minimapa com o relógio da zona em anel e a placa com tempo, cataclismo, vivos e abates;
  - no alto à esquerda, os abates;
  - embaixo, o emblema do elemento, vida, chi e maestria, e as quatro técnicas. A recarga é um leque escuro com os segundos no meio;
  - a borda da tela avermelha ao levar dano e pulsa com menos de 30 de vida.
- As trocas de cena passam por um véu de tinta (`#veil`), que cobre a trava de cerca de 0,6 s da pintura do chão.

## Ferramentas de revisão

- `?gallery=chars|walk|cast|env&zoom=N` mostra os modelos em vários ângulos.
- `?zoom=N` aproxima a câmera no jogo.
- `?cam=classic|b|c|d`, `?pitch=`, `?yaw=`, `?frame=`, `?look=`, `?rotmode=`, `?shake=`, `?xray=` testam variações de câmera (ver `view.ts`).
- `?perf` registra no console o custo de render por quadro e os bakes de luz (também em `window.__perf`).
- Medição em 2026-11-15, em um Mac com Chrome headless:
  - cerca de 1,5 ms de CPU por quadro;
  - pintura do chão de cerca de 0,6 s ao iniciar;
  - cerca de 150 MB de heap JS.
