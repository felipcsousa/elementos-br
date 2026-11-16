# Câmera: avaliação e protótipo (2026-11-15)

Protótipo atrás de parâmetros de URL (`src/render/view.ts`). Sem parâmetro, nada muda.
Cena de teste: `?auto=fire&bot=1&seed=7&warp=15&rot=0` + o parâmetro de cada linha.

| Vista | URL | Leitura |
|---|---|---|
| Atual | — | Oblíqua a 45°: chão sem achatar, 1 px por voxel de altura. Boneco com ~40 px de altura em 1440×900. Cerca de 37% da tela é névoa escura nas laterais. |
| A | `?cam=a` | Igual à atual, com zoom no raio 10, look-ahead, rotação em passos de 90° e esmaecimento. |
| **B** | `?cam=b` | 38°: chão a 0,78. Rosto e roupa legíveis, morros e pilares mais altos. Enquadramento automático. |
| C | `?cam=c` | 32°: personagens grandes, mas tapa mais e corta o alcance horizontal (cerca de 10,5 tiles). |
| D | `?cam=d` | 58°: mais de cima. Bonecos achatados e rosto ilegível. |

Imagens: `1-atual.png`, `2-B-38graus-auto.png`, `3-C-32graus.png`, `4-D-58graus.png`, `5-B-girado-45.png`, `6-celular-atual.png`, `7-celular-B.png`.

## Recomendação: B (38°) + enquadramento automático + look-ahead + rotação em passos de 90°

Prós:
- Personagem cerca de 1,6× maior no monitor e 1,9× no celular em paisagem.
- Rosto visível e altura legível (pilar, morro, salto).
- Mira correta em morros.

Contras:
- Mais oclusão atrás de árvores e muros (resolvida com o esmaecimento).
- Na vertical, a visão cai para 8 a 10 tiles. O look-ahead de 2,5 tiles compensa na direção da mira.
- As emendas no topo dos morros aparecem com zoom fracionado. Isso já acontece hoje (`8-emendas-morro-padrao-zoom1.9.png`).

## Para adotar

1. Em `view.ts`, trocar os padrões para os do preset B, ou fixar os valores e remover a leitura da URL.
2. Corrigir as emendas dos morros: sobrepor 1 px no topo pintado ou arredondar o `ppt`.
3. Achatar a onda e o tsunami com `gy`, porque o sprite ainda está em escala de tela.
4. No celular, mandar a direção do analógico direito para `renderer.lookHint` e criar um botão de girar 90°, opcional.
5. Fora de `src/render` (`src/ui`): HUD compacto em paisagem e seta na borda para inimigo visível fora do quadro.
6. Medir com `?perf&cam=b` num navegador real. No headless o log não saiu.

## Adotado em 2026-11-16: vista isométrica

O padrão passou a ser inclinação de 38° com giro de 45° (`10-iso-combate.png`, `11-iso-morros.png`, `12-iso-agua-esmaecimento.png`, `13-iso-celular.png`). `?cam=classic` volta à vista antiga (`14-classic.png`).

Feito junto:
- Emendas dos morros: o contorno de tinta de cada tile vazava para o vizinho. O contorno e as fatias agora respeitam os lados encostados, e o topo pintado e a névoa ganharam 2 voxels de margem nesses lados.
- Nitidez: texturas de voxel com 2×2 texels por voxel.
- Onda e tsunami deitam no chão inclinado.
- Minimapa gira com a câmera e o "N" orbita a moldura.
- Ambiente: sombras de nuvem, vaga-lumes, brilho na água, pétalas.
