# Direção de arte

Referências de estilo, não de conteúdo:
- **Hades:** contorno grosso de tinta, luz quente contra sombra fria, efeitos que brilham sobre um mundo escuro, interface em laca escura com filetes dourados.
- **Animação ocidental de inspiração leste-asiática:** traço limpo, cel shading em poucas faixas, arquitetura e roupas de inspiração leste-asiática.

Personagens, nomes, símbolos e emblemas são originais. Não use tatuagens, símbolos, roupas ou paletas reconhecíveis de obras existentes.

## Regras gerais

| Tema | Regra | Onde está |
|---|---|---|
| Câmera | Isométrica: inclinação de 38° (chão achatado a 0,78 no Y da tela) e giro base de 45°. Z e C giram em passos de 90°, então a vista está sempre numa diagonal. A câmera adianta até 2,5 tiles na direção da mira e o enquadramento encaixa o raio de visão na largura. Árvores, prédios e muralhas que cobrem um jogador visível esmaecem. `?cam=classic` mostra a vista antiga. | `view.ts`, `renderer.ts` |
| Nitidez | Texturas de voxel assadas com 2×2 texels por voxel (`TEX_RES`) e filtro linear: bordas nítidas em qualquer giro, sem serrilhar. | `voxel.ts` |
| Ambiente | Sombras de nuvem atravessando o chão, vaga-lumes, brilho na água e pétalas das cerejeiras. Só em volta da câmera e no que o jogador enxerga. | `renderer.ts` (`updateAmbient`) |
| Escala | 32 voxels por tile (`VPT`) e 16 por andar (`VPF`). Efeitos antigos usam unidades de 16 por tile, multiplicadas por `PU`. | `src/render/scale.ts` |
| Luz | Fixa na tela, vinda da esquerda e um pouco de baixo (`LIGHT_ANGLE`). O objeto gira e a luz não; cada objeto tem 8 ou 16 "baldes" de luz, assados sob demanda. | `stack.ts`, `voxel.ts` |
| Sombreamento | Três faixas: sombra, base e luz (`ramp`). A sombra puxa o matiz para azul-violeta (250°) e a luz para amarelo quente (50°). Cores claras perdem saturação na sombra. | `palette.ts` |
| Tinta | Contorno externo `INK #1a1220`, feito de silhuetas dilatadas atrás das fatias. Também há linhas internas entre materiais diferentes (`mat`). Material 0 não ganha linha. O bit `EMIT` marca voxels que brilham e ignoram a luz. | `voxel.ts` |
| Paleta | Use as cores de `PAL`. O fundo e a névoa usam `#0d0a1f` (violeta quase preto). | `palette.ts` |
| Chão | Pintado à mão em canvas: bordas orgânicas com ruído, linha escura na borda da camada de cima, espuma na margem da água, lajotas com chanfro, decorações e sombras de contato. | `ground.ts` |
| Construções | Peças por tile, sem contorno de tinta (elas se encostam): parede ligada aos vizinhos por máscara, janela, parapeito, coluna, maciço de rocha ou de muralha, piso de andar, degrau e telhado de quatro águas tirado de uma função de altura. Um andar tem 40 voxels (`STOREY`). | `build.ts` |
| Dentro e fora | A construção que cobre o jogador (ou a da soleira em que ele pisa) abre: some tudo o que está acima do nível dele e as paredes da frente descem até um toco com tampa escura. Fechada, só a casca aparece. Peça que tapa o jogador fica translúcida. | `scenery.ts`, `stack.ts` (`setCut`) |

## Personagens

Ficam em `src/render/character.ts`.

- Resolução: 2 voxels por unidade (`res: 2`), desenhados na metade da escala. O boneco tem o mesmo tamanho na tela e o dobro de detalhe. As medidas do modelo continuam em unidades (o voxel do cenário), por meio do pincel `Brush`.
- Cabeça grande, mais alta do que funda, com bochecha cheia: o rosto fica quase vertical e aparece na vista isométrica.
- Rosto pintado direto nos voxels finos: olho de 4×6 com cílio, íris na cor do elemento e brilho branco, sobrancelha (franzida no fogo, grossa na terra, arqueada no ar), bochecha corada e boca.
- Cabelo: casca com franja em pontas, mechas na frente das orelhas e mechas claras e escuras que correm do topo para baixo. Quatro penteados (coque, rabo de cavalo, espetado, longo) e quatro tons de pele (`SKINS`, `HAIRS`).
- Roupa: túnica com decote em V sobre a gola de dentro, gola que cruza até a faixa, faixa com cordão e laço atrás, manga larga com punho, mão à mostra, faixas na canela e sapato.
- Cada elemento tem cores (`ELEMENT_LOOK`), um desenho na barra da saia e uma marca própria:
  - fogo: barra em chamas, ombreiras laqueadas com ponta dourada;
  - água: barra em ondas, cachecol listrado ao vento;
  - terra: barra em ameias, manga curta com braçadeira, colar de contas e chapéu cônico de palha (ou faixa na testa);
  - ar: filete acima da barra, mantilha nos ombros, dois lenços ao vento e faixa na testa.
- Poses: parado, dois passos e golpe (um braço estende com a luz do elemento, o outro guarda, base aberta).
- Movimento, em `updatePlayers`: o corpo sobe e desce na passada, inclina para a frente ao correr e mais no impulso, recua ao levar golpe, respira parado e estica ao conjurar. O rosto gira até a mira em vez de pular.

## Sombreamento dos modelos

Vale para personagens e cenário (`voxel.ts`).

- A fatia de cima sobe 1 voxel na tela, mas o chão é achatado, então sobra à mostra uma lasca do voxel logo atrás da borda. Esse voxel herda a luz do vizinho da borda. Antes ele saía na cor base e riscava cada fatia.
- `smooth` tira a média das normais vizinhas (os personagens usam 2 passadas).
- `cavity` desce uma faixa de luz nas reentrâncias: pescoço, axila, sob a aba do chapéu.
- Depois do bake, o modelo guarda só os voxels de superfície e solta a grade.

## Mapa

O modelo do mapa fica em `src/sim/map.ts` e o gerador em `src/sim/mapgen/`: `terrain.ts` (regiões, água, rio, estradas, vegetação), `building.ts` (construções), `structures.ts` (muralha, chapada, palafita), `landmarks.ts` (um marco por região) e `finish.ts` (arremate, surgimentos, itens). São 128 tiles de lado e três níveis de piso (térreo, 1º e 2º andar; `NL` e `FLOOR_H` em `config.ts`).

- Nove regiões numa grade 3×3 de sementes deslocadas, com divisas tortas por ruído. O centro é sempre campina, com o templo.
- Seis tipos de região, cada um com grama, vegetação, marco e partículas próprios. Uma região pode sair duas vezes; a segunda ganha o outro marco:

| Região | Chão e vegetação | Marco |
|---|---|---|
| Campina (centro) | grama padrão, copas verdes, flores | Templo do Centro: muralha com caminho de ronda e quatro portões, pátio calçado, salão de dois andares com galeria em volta do santuário, dois pavilhões |
| Campina | idem | Vila: estalagem e sobrados de dois andares, casas e celeiro em volta de uma praça |
| Mata Fechada | grama azulada, pinheiros densos | Fortaleza: muralha com trechos caídos e torre de menagem em ruínas, sem telhado. Ou Posto de Caça: pavilhão de dois andares, torre de vigia e cabanas |
| Bosque das Cerejeiras | grama clara com pétalas, cerejeiras, bambu | Pagode de três andares com beirais e o santuário no alto. Ou Casa de Chá com terraço |
| Planalto de Pedra | grama seca, rocha natural, muita pedra | Chapada: topo andável, segundo patamar com o santuário, rampas escavadas e túnel com câmara por baixo. Ou Torre do Planalto, com mirante |
| Alagado | grama escura, poças, juncos (escondem como arbusto) | Palafitas: plataformas de tábua sobre estacas, casas em cima, passarelas e escadas até a água; por baixo se anda, coberto |
| Terra Queimada | cinza, fendas de brasa, basalto, árvores secas | Forja: galpão de tijolo com fornalhas e passadiço em volta, no andar de cima. Ou Cratera com santuário |

- Construções menores espalhadas entre os marcos: torres de vigia de três níveis, casas, sobrados e chapadas pequenas.
- A função `building` (em `mapgen/building.ts`) monta qualquer construção, em fases com nome: paredes com portas e janelas, cômodos por divisão com uma porta em cada divisória, escadas encostadas numa parede (trocando de parede a cada andar e longe das portas), terraço com parapeito ou beiral quando o andar de cima é menor, vão central com galeria, mobília e itens. No fim confere que todo piso se alcança a partir da porta e conserta o que não se alcança.
- Andares na simulação: o jogador tem altura (`Player.z`). Sobe degrau de até 0,9 (escada, rampa) e cai de qualquer borda sem parapeito. O projétil vai em linha reta até a altura do piso mirado e depois nivela; bate em parede, laje e chão, e passa por cima de parapeito e pelo vão da janela. A visão é em três dimensões: laje e telhado tapam. Golpes em área, fogo no chão e itens só valem no piso em que estão.
- Um rio em arco contorna o centro, passa pelo alagado e sai por duas bordas.
- Estradas de terra ligam o templo aos marcos, mais um anel externo incompleto. Onde cruzam água viram ponte de tábuas (`G_PLANK`).
- Pisos de dentro: assoalho (`G_WOOD`), tatame (`G_TATAMI`) e calçamento de pátio (`G_COBBLE`). No térreo são pintados no chão; nos andares de cima são peças de laje.
- Lanternas de pedra nos marcos e na beira das estradas, com poça de luz quente no chão.
- O minimapa mostra telhados na cor da telha, relevo de chapada e muralha com luz e sombra, e escadas a céu aberto. A placa mostra o marco ou a região e o andar em que o jogador está.
- Itens: os melhores (`rich`) ficam nos andares de cima. Ninguém nasce dentro de construção.
- Os bots andam por caminho (`src/sim/nav.ts`: grafo com escadas e quedas, A*) quando o destino está em outro andar ou atrás de parede.

## Som

Tudo sintetizado na hora em `src/audio/audio.ts` (Web Audio, sem arquivos).

- Áudio espacial: cada som com posição passa por um panner HRTF, na direção em que a fonte aparece na tela. A distância baixa o volume e tira os agudos. O que não tem linha reta até o ouvinte soa abafado.
- Andares: a fonte acima ou abaixo sobe ou desce no panner, e o que está do outro lado de uma laje chega só grave. Dá para ouvir alguém andando no andar de cima.
- Acústica por lugar: campo aberto, cômodo de madeira, salão (templo, forja, pagode) e caverna (túnel da chapada) têm reverberação própria, com resposta ao impulso sintetizada. Só a do lugar em que o ouvinte está fica aberta.
- Dentro de casa o vento vira um ronco grave, as folhas somem e os bichos quase não se ouvem. Entram os sons do lugar: madeira que range, goteira no túnel, ronco da fornalha na forja. No alto e a céu aberto (mirante, topo de chapada, muralha) o vento sopra mais.
- Passos de quem anda a até 10 tiles são ouvidos mesmo sem ver o jogador, com o som do chão pisado: grama, pedra, calçamento, tábua, assoalho oco (mais grave no andar de cima), água, farfalhar no arbusto e degrau que range. No tatame o passo quase não se ouve. Quem pula de uma borda faz um baque. Parado, ninguém faz barulho.
- Cada técnica tem som próprio: fogo é sopro de ruído, água é gota e chiado, terra é tambor e cascalho, ar é silvo.
- Só para quem joga: estalo de acerto (mais agudo com o dano), notas ao pegar item, arpejo ao subir de maestria, tambores quando a zona muda, batimento com vida baixa.
- Camadas contínuas: vento por região, folhas, água por perto, fogo por perto, ronco do cataclismo perto da borda e zumbido do santuário pronto. Bichos por região (pássaros, sapos, grilos, coruja).
- Frases soltas de koto ao fundo. Com a zona fechando, um tambor marca o tempo. Golpe supremo e meteoro abaixam o fundo por um instante.
- Reações entre elementos (congelar, enlamear, vapor, encharcar, atiçar) têm som e um anel no alvo; o HUD nomeia a reação para quem causou e para quem levou.
- `M` liga e desliga. O botão do menu faz o mesmo. A escolha fica salva.
- `window.__audio.probe()` devolve pico, RMS, vozes ativas e o tipo de lugar (`space`), para medir sem ouvir.

## Efeitos

- Fogo, água e brilhos usam mistura aditiva na camada de luzes.
- Faíscas se alinham com a velocidade.
- Os ícones dos elementos são emblemas SVG originais (`src/ui/glyphs.ts`).
- Luz da cena (`renderer.ts`, camada `post`): uma gradação em `multiply` (quente no alto à esquerda, fria embaixo à direita, `TEX.grade`), uma luz quente aditiva em volta de quem a câmera segue e a vinheta.
- Quem a câmera segue tem um anel sob os pés e uma seta na direção da mira, na cor do elemento (`placeSelfMarks`).
- Golpes: onda de choque no chão (`wave`, sob a névoa), o boneco cresce e avermelha por um instante (`hitT`) e o número de dano cresce com o valor. Dourado é dano que você causou; vermelho, dano que você levou.
- Projéteis de fogo e água iluminam o chão por onde passam. Santuário pronto ganha uma coluna de luz (`TEX.beam`). O pergaminho de elemento também, mas ele está desligado (`SECOND_ELEMENT` em `config.ts`).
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
  - embaixo, o emblema do elemento, vida, chi e maestria, e seis espaços: básico, três técnicas (botão direito, Q e E), impulso e golpe supremo. Técnica sem pergaminho aparece tracejada, já no lugar dela. Sem chi para o custo, o espaço fica apagado. A recarga é um leque escuro com os segundos no meio;
  - a borda da tela avermelha ao levar dano e pulsa com menos de 30 de vida.
- As trocas de cena passam por um véu de tinta (`#veil`), que cobre a trava de cerca de 0,6 s da pintura do chão.

## Ferramentas de revisão

- `?gallery=chars|walk|cast|env&zoom=N` mostra os modelos em vários ângulos. `&el=fire` mostra um elemento só e `&looks=4` as aparências 4 a 7.
- `?tp=x,y` começa a partida com o jogador nesse ponto do mapa. Um terceiro valor escolhe o andar: `?tp=58,59,1`.
- `npx tsx scripts/mapdump.ts [semente] [nível|todos|nada] [x0 y0 x1 y1]` desenha o mapa em texto, um nível por vez. `npx tsx scripts/mapdump.ts confere 150` gera 150 mapas e confere surgimentos, santuários, escadas e pisos sem acesso.
- `npx tsx scripts/andares.ts [semente]` sobe e desce cada escada do mapa, pula de uma muralha e testa o parapeito.
- `npx tsx scripts/impressao.ts` imprime uma impressão digital de 40 mapas e 6 partidas de bots. O jogo é determinístico: se os números não mudam depois de uma refatoração, o comportamento da simulação não mudou.
- `?zoom=N` aproxima a câmera no jogo.
- `?cam=classic|b|c|d`, `?pitch=`, `?yaw=`, `?frame=`, `?look=`, `?rotmode=`, `?shake=`, `?xray=` testam variações de câmera (ver `view.ts`).
- `?perf` registra no console o custo de render por quadro e os bakes de luz (também em `window.__perf`).
- Medição em 2026-11-16, em um Mac com Chrome headless, 1440×900, com o mapa de 128 tiles e andares:
  - de 0,8 a 1,3 ms de CPU por quadro, a 60 quadros por segundo;
  - pintura do chão de 1,0 a 1,2 s ao iniciar;
  - cerca de 95 MB de heap JS;
  - 30 ms para gerar um mapa.
