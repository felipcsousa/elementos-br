# Balanceamento: estado atual

Atualizado em 2026-11-16, depois de aplicar as oito etapas do plano e os traços de cada elemento. O diagnóstico que motivou tudo isso está na segunda parte deste documento, com os números de antes.

## Mapa com andares (medido depois)

O mapa foi refeito no mesmo dia: 128 tiles de lado (eram 96), construções com interior e até três níveis, chapadas com topo andável, palafitas e muralhas com caminho de ronda. Os raios da zona cresceram na mesma proporção (43, 28, 16, 6, 0) e os tempos ficaram iguais. As tabelas das seções seguintes são do mapa antigo; esta compara os dois, com 200 partidas de 16 bots no mapa novo (`npx tsx scripts/analise.ts 200`).

| Medida | Mapa antigo | Mapa com andares |
|---|---|---|
| Duração média | 145 s | 160 s |
| Vivos aos 30 s / 60 s | 10,5 / 6,0 | 13,2 / 9,8 |
| 1º abate | 9 s | 15 s |
| Partidas que acabam na fase 2 da zona ou depois | 56% | 82% |
| Distância ao vizinho mais próximo ao nascer | 21,7 tiles | 29,6 tiles |
| Dano do ataque básico | 47% | 44% |
| Chi cheio (% do tempo) | 37% | 39% |
| Técnicas extras por jogador | 1,46 | 1,54 |
| Tempo na campina | 42% | 33% |
| Tempo em andar de cima | - | 19% |
| Tempo dentro de marcos | - | 66% |

Vitórias no mapa novo (o esperado é 6,3%): fogo 7,8%, água 5,6%, terra 5,4%, ar 6,3%. Todos dentro da faixa de 4,5% a 8,5%. Uma leva de 200 partidas oscila perto de 2 pontos: em quatro levas seguidas, feitas durante o trabalho no mapa, a água deu 6,4%, 8,1%, 4,9% e 5,6%, e o fogo 7,4%, 5,0%, 7,6% e 7,8%. A terra ficou sempre entre 5,2% e 5,7%: é a mais baixa, de forma constante. Os duelos com kit inicial ficaram como eram (fogo 46%, água 41%, terra 52%, ar 60%, 200 por par); ar contra água deu 70 a 30 nessa leva, acima dos 63 a 37 de antes e do limite de 65 a 35, mas dentro do erro da amostra.

O que o mapa mudou no jogo:

- **Mais tempo de saque.** Os jogadores nascem mais longe uns dos outros e os itens melhores estão dentro das construções, nos andares de cima. O primeiro abate passou de 9 s para 15 s e aos 30 s ainda há 13 vivos.
- **Altura conta.** De um andar de cima se enxerga por cima do que é baixo e o tiro desce até o piso mirado. Quem está no chão acerta quem está na borda de uma sacada, mas não quem recuou dela: laje e parapeito tapam. Dá para pular de qualquer borda sem parapeito; subir, só por escada ou rampa.
- **Dentro de casa.** De fora não se vê o interior; a construção abre para quem entra ou pisa na soleira. Janela deixa ver e atirar. Tatame abafa o passo, assoalho denuncia quem anda no andar de cima.
- **Bots.** Andam por caminho com escadas e quedas (`src/sim/nav.ts`) e passam um quinto do tempo em andar de cima.

A duração subiu 15 s e continua longe dos 4 a 6 min: a zona fecha em 4 min 40 s e 82% das partidas já acabam na fase 2 ou depois, então o que encurta a partida agora parece ser o relógio da zona, e não mais o tamanho do mapa. Alongar a zona neste mapa ainda não foi testado.

## Régua

A meta não é todo elemento vencer igual. Cada um tem um estilo, um traço que só ele tem e um momento da partida em que manda. O que se mede:

- **Perfil:** abates por morte em cada trecho da partida (até 45 s, de 45 a 100 s, depois) e a que distância cada elemento derruba. Sai em `npx tsx scripts/analise.ts 300`.
- **Justiça, com folga:** nenhum elemento abaixo de 4,5% ou acima de 8,5% de vitórias em partidas de 16 (o esperado é 6,3%), e nenhum par pior que 65 a 35 nos duelos (`npx tsx scripts/duelos.ts 400`).

Tudo é bot contra bot. Leia como direção.

## Identidade dos elementos

| Elemento | Estilo | Traço | Momento forte | Ponto fraco |
|---|---|---|---|---|
| Fogo | O agressor: entra, queima e força a luta | Começa com 55 de chi (os outros, 30). A queimadura acumula a cada Bola de Fogo, até 3 s. Cada abate devolve 22 de vida e 25 de chi | Começo e meio | Luta longa: não tem como se sustentar sem derrubar alguém |
| Água | O fôlego: empurra, puxa, cura | Recupera 2,2 de vida por segundo sobre água e poças, inclusive as que deixa. Não fica molhada | Luta longa, perto de rio e poça | Pouca rajada, não finaliza quem foge |
| Terra | A fortaleza: segura posição | Pele de pedra: leva 5%, 9% e 13% a menos de dano conforme a maestria, e 40% a menos de empurrão | Fim, com maestria e kit completo | Campo aberto e perseguição |
| Ar | O andarilho: fere de longe, some e volta | A Lâmina de Vento causa até 45% a mais de dano de longe (de 4 a 8 tiles). Fora de combate há 3 s, corre 16% mais e recupera 3 de vida por segundo | Começo: saque, rotação, primeira troca | Encurralado: de perto perde o bônus |

Medido em 300 partidas e 400 duelos por par:

| | Vitória | Até 45 s | 45 a 100 s | Depois | Abates de perto | De longe | Duelo, kit inicial | Duelo, kit completo |
|---|---|---|---|---|---|---|---|---|
| Fogo | 6,4% | 1,13 | 0,93 | 0,96 | 33% | 13% | 44% | 49% |
| Água | 6,9% | 0,96 | 0,98 | 0,79 | 50% | 8% | 47% | 45% |
| Terra | 5,9% | 0,87 | 0,90 | 0,69 | 58% | 6% | 49% | 66% |
| Ar | 5,8% | 1,03 | 0,86 | 0,85 | 41% | 28% | 60% | 40% |

Leitura:

- Fogo e ar têm o começo mais forte, como desenhado. O ar vence 60% dos duelos com kit inicial e cai para 40% com kit completo.
- A terra aparece no fim pelo duelo (66% com kit completo e maestria 3) e pela sobrevivência (a que mais dura, 62 s em média). Em abates por morte na partida, ela continua a mais baixa.
- A água é a mais constante nos dois primeiros trechos.
- Fora do limite: terra contra ar com kit completo dá 73 a 27. É o encontro do momento forte de uma com o fraco do outro, mas passa dos 65 a 35.

Três versões do traço da terra foram testadas e descartadas. A defesa só com a terra parada derrubou-a para 4% de vitórias, porque alvo parado leva o dobro dos tiros. Com 18% desde o início, ela mandava já nos primeiros 45 s. Com 18% na maestria 3, vencia 75% dos duelos de kit completo.

## Antes e depois

| Medida | Antes | Agora | Meta do plano |
|---|---|---|---|
| Duração média | 122 s | 145 s | 4 a 6 min |
| Vivos aos 30 s / 60 s | 8,2 / 4,4 | 10,5 / 6,0 | 14 / 11 |
| 1º abate | 9 s | 9 s | 25 a 40 s |
| Partidas que acabam na fase 2 da zona ou depois | 19% | 56% | - |
| Dano do ataque básico | 65% | 47% | 40% a 45% |
| Dano das técnicas | 21% | 38% | 35% a 40% |
| Dano dos golpes supremos | 6% | 6% | perto de 10% |
| Chi cheio (% do tempo) | 84% | 37% | menos de 40% |
| Sem chi para técnica, em combate | 1% | 10% | 10% a 20% |
| Técnicas extras por jogador | 0,48 | 1,46 | 1,5 |
| Pergaminhos que sobram no chão | 19 | 6 | - |
| Orbes de chi coletados por partida | 2,2 | 16,8 | - |
| Combos por partida | 27 | 35 | - |
| Tempo na campina | 48% | 42% | menos de 35% |

## O que mudou

- **2º elemento desligado** (`SECOND_ELEMENT` em `config.ts`). Dobrava cargas e impulsos sem custo, vinha por sorte e trocava o boneco no meio da partida. O código ficou para quando a ideia for revista.
- **Ritmo.** Nascimentos espalhados (21,7 tiles ao vizinho mais próximo, eram 15,8), zona de 4 min 40 s com dano inicial de 3 por segundo, bots que não correm mais para o centro no primeiro segundo e não puxam briga feridos.
- **Chi de construir e gastar.** Começa em 30, a regeneração passiva só vai até 30, e o resto vem de acertar o básico, de apanhar (40% do dano) e de itens. Técnicas custam de 20 a 35 com recarga curta, impulsos não gastam chi e o golpe supremo gasta a barra cheia.
- **Habilidades.** Básicos mais fracos e técnicas mais fortes. A muralha não tapa o tiro de quem a ergueu, o Pilar aumenta o alcance em 30%, o Ciclone suga em vez de empurrar e o Meteoro cai mais rápido (0,75 s) num raio maior.
- **Reações.** "Molhado" passou a valer. Técnica em alvo molhado: ar congela, terra enlameia, fogo dá dano extra com vapor, água deixa lento. Ar em alvo em chamas atiça a queimadura.
- **Progressão.** Pergaminho ensina uma técnica do elemento de quem pega. Maestria 2 dá uma carga a mais no básico. Quem cai deixa erva e pergaminho.
- **Mapa.** A zona caminha para um marco sorteado e o HUD diz qual. Na região do próprio elemento, o básico rende 25% mais chi.
- **Controles.** Uma tecla por técnica: botão direito, Q e E. A câmera gira com Z e C.
- **Bots.** Gastam chi com intenção, guardam para o supremo quando faz sentido, desviam de meteoro e a água ferida procura água.

## Onde não chegou

- **Duração.** Com 16 jogadores no mapa antigo a partida ficava perto de 2 min 25 s (no mapa com andares, 2 min 40 s; ver o começo deste documento). Testei zona mais lenta, bots mais cautelosos e cura fora de combate, e nenhum dos três mudou isso. Apertar a zona mais cedo encurta ainda mais (zona de 205 s deu partida de 119 s). Para 4 a 6 min seria preciso mais jogadores ou um mapa maior.
- **1º abate aos 9 s.** Dois vizinhos indo ao mesmo item se encontram cedo. É o mínimo entre 16 jogadores, não o que o jogador médio vive.
- **Golpes supremos.** Cada um sai de 0,4 a 1,2 vez por partida, porque exige maestria 3 (26% dos jogadores) e barra cheia. O Ciclone continua o mais fraco (33 de dano por uso; os outros, de 38 a 53).
- **Reações diretas são raras:** congelar 0,9, vapor 0,8 e lama 0,5 por partida. Sem o 2º elemento, dependem de o alvo estar molhado pelo terreno ou por um terceiro.
- **Campina** ainda tem 42% do tempo.
- **Pouco medidos:** Rastro Ardente, Pilar e Corrente Ascendente quase não causam dano direto, então os números não dizem se estão bons.

## Valores atuais

| Básico | Dano | Cargas | Recarga | Velocidade | Alcance | Chi por acerto |
|---|---|---|---|---|---|---|
| Bola de Fogo | 7, mais queimadura que acumula | 4 | 0,60 s | 15 | 10 | 10 |
| Jato d'Água | 7 | 4 | 0,60 s | 13 | 9 | 10 |
| Pedra | 12 | 3 | 0,70 s | 15 | 9 | 13 |
| Lâmina de Vento | 6, até 8,7 de longe | 5 | 0,45 s | 19 | 10 | 7 |

| Técnica | Chi | Recarga | Efeito | Dano por uso (medido) |
|---|---|---|---|---|
| Sopro de Chamas | 25 | 1,2 s | 23 e 2 s de queimadura, cone de 3,8 | 16,4 |
| Rastro Ardente | 25 | 1,5 s | 7 focos de fogo por 6 s | - |
| Meteoro | 30 | 2 s | 36 e 2 s de queimadura, raio 2, aviso de 0,75 s | 16,1 |
| Inferno (supremo) | 100 | 6 s | 55 e 3 s de queimadura, anel de raio 5 | 44,0 |
| Onda | 25 | 1,2 s | 21, atravessa e empurra | 14,6 |
| Chicote d'Água | 25 | 1,2 s | 24 e puxa | 20,0 |
| Névoa Curativa | 35 | 8 s | cura 30 em 3 s | - |
| Tsunami (supremo) | 100 | 6 s | 70, atravessa e arrasta | 53,4 |
| Muralha | 25 | 4 s | 18 a quem estiver no lugar; dura 7 s | 11,5 |
| Pilar | 20 | 4 s | visão do alto e 30% a mais de alcance | - |
| Tremor | 30 | 1,5 s | 22 e 1,3 s de lentidão, raio 3 | 21,3 |
| Fenda (supremo) | 100 | 6 s | 55 e 1 s de atordoamento, em linha | 38,0 |
| Rajada | 25 | 1,2 s | 16, empurra e rebate projéteis | 14,9 |
| Tornado | 30 | 2,5 s | 11 a cada 0,5 s por 3,2 s, puxa | 16,5 |
| Corrente Ascendente | 20 | 4 s | salto de 1,6 s | - |
| Ciclone (supremo) | 100 | 6 s | 15 a cada 0,3 s por 3 s, suga | 32,8 |

Impulsos não gastam chi: Jato 3 s, Deslizar 2,5 s, Onda de Pedra 3 s, Passo do Vento 1,8 s.

# Diagnóstico inicial (antes das mudanças)

Os números desta parte são de antes de qualquer mudança. As metas de paridade entre elementos que aparecem aqui foram trocadas pela régua acima.

## Resumo

O jogo tem um núcleo forte (elementos que reagem entre si, visão por altura) preso numa partida que acaba antes de começar e num combate decidido quase só pelo ataque básico. Os oito achados, do mais grave para o menos:

1. **A partida dura 2 minutos e a zona tem 4 min 45 s.** Em 81% das partidas o jogo acaba na fase 0 ou 1 da zona, de 5. Aos 30 s só metade está viva.
2. **O básico é o combate.** 65% do dano. Uma técnica rende menos que uma rajada de básico, e um golpe supremo rende mais ou menos o mesmo que uma rajada.
3. **O chi não limita nada.** Cheio em 84% do tempo, falta em 1%. Orbe de chi é o item menos pego do jogo (2 de 20 por partida).
4. **Ar domina o 1 contra 1 com o kit inicial (68%) e terra perde com qualquer kit (41% e 39%).** Na partida de 16 isso se dilui, mas aparece.
5. **Sete coisas existem no código e não fazem diferença:** estado "molhado", maestria 2, orbe de chi, Pilar, dano da zona nas fases iniciais, queimadura da Bola de Fogo e o dano do Ciclone.
6. **A progressão depende de sorte e de sobreviver 36 s.** Pergaminho de técnica só serve se for do seu elemento (61% ficam no chão). O 2º elemento vem de pisar num pergaminho e dobra cargas e impulsos sem custo.
7. **A campina concentra o jogo:** 24% da área, 48% do tempo e 58% das mortes. Alagado tem 4% do tempo.
8. **Três técnicas dividem um botão.** Para usar a 2ª ou a 3ª é preciso selecionar antes (1, 2, 3 ou roda do mouse). No meio da luta, quase ninguém vai fazer isso.

A ordem de ataque está em [Plano em etapas](#plano-em-etapas). Cada etapa tem meta numérica e script para conferir.

## Como medi

- `npx tsx scripts/analise.ts 200`: 200 partidas de 16 bots no mapa atual. Mede ritmo, elementos, cada habilidade, estados, saque e mapa.
- `npx tsx scripts/duelos.ts 400`: 400 duelos por par de elementos, frente a frente a 8 tiles em terreno real, sem zona. Uma vez com o kit inicial e outra com as 3 técnicas e o golpe supremo.
- Variantes de chi e de vida foram testadas com 30 partidas cada (tabela em [Chi](#chi)).

**Limite dos dados:** tudo é bot contra bot. Os bots atiram bem, escolhem técnica por sorteio, não desviam de muro com caminho planejado e não exploram troca de elemento. Leia os números como direção. O que depende de decisão humana (item 8, valor do 2º elemento) está marcado como raciocínio, não como medição.

## Ritmo e estrutura da partida

| Medida | Hoje | Meta |
|---|---|---|
| Duração média | 122 s | 4 a 6 min |
| 1º golpe | 3 s | depois de 20 s |
| 1º abate | 9 s | 25 a 40 s |
| Vivos aos 30 s / 60 s / 120 s | 8,2 / 4,4 / 1,6 | 14 / 11 / 7 |
| Partidas que chegam à fase 3 da zona | 2% | mais de 60% |
| Mortes pela zona | 4% | 10% a 15% |

Causas, todas de configuração:

- **Nascimento colado.** A distância média ao inimigo mais próximo é 15,8 tiles, a mínima 11. O raio de visão é 12 e a velocidade 4,3 tiles/s: o vizinho está a menos de 4 s de caminhada e muitas vezes já à vista.
- **Todo mundo nasce pronto.** Vida cheia, chi cheio, básico, técnica e impulso. Não há motivo para saquear antes de brigar.
- **A zona é lenta e fraca.** O primeiro fechamento termina aos 80 s, quando sobram 3 vivos. O dano da fase 0 é 2 por segundo: 20 s fora da zona custam 40 de vida.
- **Mapa pequeno para a velocidade.** Cruza-se o mapa em 22 s.

Propostas:

- Nascimentos a pelo menos 20 tiles um do outro (cabem 16 no mapa) e fora da visão mútua.
- Zona refeita para 5 a 6 min, com dano inicial que importe. Ponto de partida: esperas de 60/40/35/30/25 s, fechamentos de 40/35/30/25/25 s, dano de 3/5/8/12/18 por segundo.
- Bots menos agressivos nos primeiros 30 s (o fator `early` já existe em `bot.ts`).
- Só depois de medir isso, decidir se o mapa precisa crescer ou a visão diminuir.

## Combate

### De onde vem o dano

| Fonte | Fatia do dano |
|---|---|
| Ataques básicos | 65% |
| Técnicas (dano direto e efeitos) | 21% |
| Golpes supremos | 6% |
| Queimadura e fogo no chão | 6% |
| Zona | 2% |

Uma rajada de básico tem potencial de 32 a 42 de dano em 0,6 a 0,9 s e recarrega sozinha. Com metade dos tiros acertando, rende de 16 a 21. As técnicas iniciais rendem de 8,6 a 15 por uso, custam de 16 a 20 de chi, têm recarga de 2,5 a 5 s e deixam o jogador lento por 0,3 s. Hoje, usar técnica é quase sempre pior do que continuar atirando.

O tempo do 1º golpe à morte é 5,3 s na partida (com terceiros entrando na luta) e 12,5 s no duelo limpo com kit inicial. Com kit completo o duelo cai para 8,6 s: quando existem, técnicas e supremo encurtam a luta em 30%. O problema é que quase ninguém chega a tê-los.

### Ataques básicos

| | Dano | Cargas | Recarga | Dano/s sustentado | Rajada | Velocidade | Alcance | Chi por acerto |
|---|---|---|---|---|---|---|---|---|
| Bola de Fogo | 8 | 4 | 0,60 s | 13,3 | 32 | 15 | 10 | 7 |
| Jato d'Água | 8 | 4 | 0,60 s | 13,3 | 32 | 13 | 9 | 7 |
| Pedra | 14 | 3 | 0,70 s | 20,0 | 42 | 13 | 8 | 9 |
| Lâmina de Vento | 7 | 5 | 0,42 s | 16,7 | 35 | 19 | 9 | 5 |

Medido por partida: Pedra e Lâmina causam cerca de 415 de dano cada, Bola de Fogo 280 e Jato d'Água 290. Fogo e água compensam com técnica inicial de dano (Sopro, Onda); terra e ar começam com técnica de utilidade (Muralha, Rajada).

### Chi

| Variante | Chi cheio | Sem chi para técnica | 1º golpe à morte | Dano do básico |
|---|---|---|---|---|
| Hoje (regenera 4/s, 10/s parado) | 84% | 1% | 5,4 s | 64% |
| Regenera 1/s, acerto dá o dobro | 80% | 1% | 5,3 s | 64% |
| Sem regeneração, acerto dá o dobro | 71% | 1% | 5,2 s | 65% |
| Vida 150 | 82% | 1% | 7,4 s | 65% |

A recarga é a trava de verdade; o chi é uma segunda trava que nunca fecha. Mudar só a fonte do chi não altera nada, e subir a vida só alonga a luta sem mudar proporções.

Proposta (o pacote "construir e gastar"):

1. Começar com 30 de chi. A regeneração passiva só vai até 30.
2. Acima de 30, chi vem de acertar básico (cerca de 10 por acerto) e de apanhar (cerca de 40% do dano recebido).
3. Recarga das técnicas cai para 1 a 1,5 s, só contra repetição. Exceções: cura e muralha.
4. Técnicas 30% mais fortes, básicos 15% a 20% mais fracos.
5. Golpe supremo gasta a barra cheia (100), e não mais 50.
6. Impulso sai do chi e ganha recarga própria.

Vida fica em 100 por enquanto. Baixar o básico já alonga a luta e, ao contrário de subir a vida, muda a proporção a favor das técnicas.

Metas: básico entre 40% e 45% do dano, técnicas entre 35% e 40%, supremos perto de 10%. Chi cheio em menos de 40% do tempo de combate e em falta entre 10% e 20%. Duelo limpo de 8 a 10 s.

### Cura

Erva dá 30 (1 por jogador por partida), abate dá 10, santuário dá 20, Névoa Curativa dá 30. Cada jogador leva em média 136 de dano. A cura hoje é pequena perto do dano e está bem assim para uma partida curta; revisar quando a partida tiver 5 min.

## Elementos

### Na partida de 16 (200 partidas)

| | Vitória | Top 3 | Abates por jogador | Dano causado | Dano recebido |
|---|---|---|---|---|---|
| Fogo | 6,5% | 18,7% | 0,98 | 124 | 137 |
| Água | 7,1% | 20,1% | 0,89 | 127 | 140 |
| Terra | 4,9% | 17,0% | 0,81 | 124 | 132 |
| Ar | 6,6% | 19,2% | 0,93 | 136 | 136 |

O esperado é 6,3% de vitória e 18,8% de top 3. Só terra foge, para baixo.

### No duelo (400 por par; a linha vence a coluna)

Kit inicial:

| | Fogo | Água | Terra | Ar | Média |
|---|---|---|---|---|---|
| Fogo | - | 45% | 61% | 35% | 47% |
| Água | 55% | - | 46% | 31% | 44% |
| Terra | 39% | 54% | - | 29% | 41% |
| Ar | 65% | 69% | 71% | - | **68%** |

Kit completo:

| | Fogo | Água | Terra | Ar | Média |
|---|---|---|---|---|---|
| Fogo | - | 60% | 61% | 52% | **58%** |
| Água | 40% | - | 63% | 49% | 51% |
| Terra | 39% | 37% | - | 42% | **39%** |
| Ar | 48% | 51% | 58% | - | 52% |

### Diagnóstico por elemento

- **Ar.** Tem o projétil mais rápido (19), 5 cargas, o impulso mais barato e de menor recarga (1,8 s), 5% a mais de velocidade e alcance 9. Fica fora do alcance da Pedra (8) e não é alcançado. Com kit inicial, ganha de todos. Com kit completo cai para 52% porque o Ciclone quase não causa dano (8 por uso).
- **Terra.** O básico é o mais forte no papel (20 de dano/s), mas é lento, tem o menor alcance e só 3 cargas. A técnica inicial é a Muralha, que não causa dano relevante e tapa o próprio tiro. Pilar deixa o jogador parado. Perde nos dois cenários.
- **Fogo.** Mediano com kit inicial, o melhor com kit completo: Meteoro, Inferno e queimadura somam. Vigiar depois do pacote de chi.
- **Água.** A Onda é a técnica mais usada e a que mais derruba (170 abates). É a referência de técnica que funciona. Perde feio para ar no kit inicial.

Propostas de partida (ajustar rodando `duelos.ts` até todo par ficar entre 45% e 55% nos dois kits):

- Ar: 4 cargas em vez de 5, recarga de 0,42 para 0,50 s, tirar o bônus de 5% de velocidade (o Passo do Vento já é a identidade de mobilidade).
- Terra: Pedra com velocidade 15 e alcance 9. A Muralha não bloqueia os projéteis de quem a ergueu. Tremor passa a ser a técnica inicial e a Muralha vira pergaminho, ou a Muralha ganha dano.
- Alcance dos quatro básicos entre 9 e 10, para que ninguém vença só por distância.

## Habilidades, uma a uma

Medido em 200 partidas. "Dano/chi" compara técnicas entre si; a Onda (0,75) e o Sopro (0,83) são as referências.

| Habilidade | Usos por partida | Dano por uso | Dano/chi | Abates | Leitura |
|---|---|---|---|---|---|
| **Fogo** | | | | | |
| Bola de Fogo | 77,6 | 3,6 | - | 384 | Certa. A queimadura de 0,4 s (1,6 de dano) é enfeite: ou sobe, ou sai. |
| Sopro de Chamas | 6,1 | 15,0 | 0,83 | 109 | Referência de técnica de perto. |
| Rastro Ardente | 1,6 | (fogo no chão) | - | - | Todo o fogo no chão do jogo soma 1,5% do dano. Como bloqueio, é fraco: atravessa-se levando 7. |
| Meteoro | 1,8 | 20,1 | 0,67 | 59 | Aviso de 0,9 s e recarga de 8 s pedem prêmio maior. |
| Jato | 6,0 | - | - | - | Certo. |
| Inferno | 1,4 | 22,6 | 0,45 | 45 | Supremo que rende menos que uma rajada de básico. |
| **Água** | | | | | |
| Jato d'Água | 74,5 | 3,9 | - | 421 | Certo. O empurrão (3) é a identidade. |
| Onda | 10,9 | 13,6 | 0,75 | 170 | Referência. |
| Chicote d'Água | 1,3 | 15,2 | 1,01 | 31 | A mais eficiente em chi. Puxar o alvo é ótimo para combo. |
| Névoa Curativa | 1,3 | - | - | - | 30 de vida por 30 de chi que hoje é grátis. Vira decisão de verdade com o pacote de chi. |
| Deslizar | 5,6 | - | - | - | Certo. O bônus na água quase não aparece (3% do tempo é na água). |
| Tsunami | 1,7 | 31,8 | 0,64 | 93 | O melhor supremo. |
| **Terra** | | | | | |
| Pedra | 59,1 | 7,0 | - | 535 | Forte por tiro, fraca em alcance e velocidade. |
| Muralha | 6,9 | 8,6 | 0,43 | 51 | A pior em dano/chi e ainda tapa o próprio tiro. |
| Pilar | 0,8 | - | - | - | Sem uso. Parado no alto, o jogador é alvo. |
| Tremor | 0,8 | 20,2 | 0,81 | 33 | Boa. Única fonte de lentidão do jogo. |
| Onda de Pedra | 5,9 | - | - | - | Certa. |
| Fenda | 1,8 | 24,3 | 0,49 | 67 | Único atordoamento do jogo (1 s). |
| **Ar** | | | | | |
| Lâmina de Vento | 116,4 | 3,6 | - | 578 | A que mais derruba. Forte demais em cadência e alcance. |
| Rajada | 7,6 | 9,4 | 0,58 | 77 | Rebate 7 projéteis por partida. Reativa e legível: manter. |
| Tornado | 1,9 | 12,9 | 0,46 | 28 | Fraco para 28 de chi e 8 s. |
| Corrente Ascendente | 1,4 | - | - | - | Fuga. Certa. |
| Passo do Vento | 6,5 | - | - | - | O melhor impulso do jogo por larga margem. |
| Ciclone | 1,1 | 8,0 | 0,16 | 37 | Supremo que empurra o alvo para fora do próprio dano. |

Leituras gerais:

- Supremos rendem de 8 a 32 de dano por uso. Deveriam decidir uma luta (algo como 45 a 60, ou controle forte).
- As técnicas de pergaminho têm amostra pequena, porque cada jogador pega em média 0,48 delas.
- Ciclone precisa puxar em vez de empurrar, ou causar dano de verdade.

## Estados e combos

| Estado | Fonte | % do tempo vivo | Leitura |
|---|---|---|---|
| Queimando | fogo | 2,9% | 4 de dano/s. Revela quem está em arbusto: esse é o valor real. |
| Lento | Tremor, zona de água | 0,8% | Só uma técnica aplica. |
| Atordoado | Fenda | 0,12% | Só um supremo aplica. |
| Molhado | água | - | **Gravado e nunca lido.** Não faz nada. |
| Lento por atacar | qualquer ataque | 8,8% | Funciona como custo de atacar. |

Combos por partida: vapor 7,9, rebatida 7,2, poeira 5,0, gelo 5,0, lama 1,0, fogo espalhado 0,6, tornado de fogo 0,3.

Os combos acontecem, mas quase todos por acaso e nenhum fere ou prende um jogador diretamente. Vapor e poeira tapam visão; gelo e lama mudam o chão.

Proposta: fazer do "molhado" o estado que liga os elementos.

- Molhado + ar: congela (preso por 1 s).
- Molhado + terra: enlameado (lento forte por 2 s).
- Molhado + fogo: explosão de vapor (dano em área e some o molhado).
- Queimando + ar: a queimadura dobra.

Com isso o 2º elemento e as duplas passam a ter combinações que se aprendem, e o HUD pode nomear o combo quando ele acontece.

## Progressão e saque

| Medida | Hoje |
|---|---|
| Chegam à maestria 2 | 57% (mediana aos 17 s) |
| Chegam à maestria 3 | 23% (mediana aos 36 s) |
| Técnicas extras do elemento primário | 0,48 por jogador |
| Com 2º elemento | 64% |
| Trocas de elemento por jogador | 0,67 |
| Santuários usados por partida | 6,8 |

Itens por partida: no chão ao começar há 31 pergaminhos de técnica, 20 orbes de chi, 19 ervas e 16 pergaminhos de elemento. São coletadas 16,9 ervas, 12 técnicas, 16,8 elementos e 2,2 orbes de chi. Ao acabar sobram 19 pergaminhos de técnica e 18 orbes.

Problemas:

- **Maestria 2 não dá nada perceptível** (20% a mais de regeneração de um chi que já está cheio).
- **A curva de experiência é curta demais:** quem sobrevive tem o supremo aos 36 s. Numa partida de 5 min isso precisa esticar.
- **Pergaminho de técnica é loteria:** só serve se for do seu elemento. 61% ficam no chão.
- **O 2º elemento é o item mais forte do jogo e vem por acaso.** Basta pisar. Ele traz um segundo básico com cargas próprias, um segundo impulso com recarga própria e mais técnicas. Esvaziar as cargas, trocar e esvaziar de novo dobra a rajada (raciocínio: os bots não exploram isso, um humano vai).
- **Orbe de chi não serve** enquanto o chi viver cheio. Com o pacote de chi passa a ser o item mais disputado.

Propostas:

- Pergaminho de técnica se adapta ao elemento de quem pega, ou oferece duas técnicas para escolher uma.
- Maestria 2 dá algo que se sente: uma carga a mais no básico, por exemplo.
- Experiência reescalada: maestria 2 entre 60 e 90 s, maestria 3 entre 150 e 210 s para quem está indo bem.
- 2º elemento vira escolha e ganha custo: só no templo e nos santuários, ou cargas e recarga de impulso compartilhadas entre os dois elementos, ou recarga de 3 a 4 s na troca.

## Mapa

| Região | Tempo | Mortes | Perigo | Abates/mortes: fogo | água | terra | ar |
|---|---|---|---|---|---|---|---|
| Campina | 48% | 58% | 1,20 | 1,11 | 0,95 | 0,86 | 0,99 |
| Mata Fechada | 19% | 14% | 0,71 | 0,90 | 0,89 | 0,89 | 0,84 |
| Bosque das Cerejeiras | 11% | 9% | 0,80 | 0,94 | 0,78 | 1,05 | 0,98 |
| Planalto de Pedra | 10% | 9% | 0,92 | 1,00 | 0,96 | 0,89 | 1,13 |
| Alagado | 4% | 3% | 0,79 | 1,00 | 1,60 | 0,66 | 0,81 |
| Terra Queimada | 8% | 7% | 0,94 | 1,08 | 1,13 | 0,59 | 1,28 |

Perigo é a fatia das mortes dividida pela fatia do tempo. Dentro dos marcos: 43% do tempo e 44% das mortes. Na água: 3% do tempo.

Leituras:

- **A campina concentra tudo** porque o centro é sempre campina e a primeira zona cai a no máximo 16 tiles do centro. As outras regiões são cenário de passagem.
- **Terreno aberto favorece quem atira de longe:** ar tem 1,28 na terra queimada e 1,13 no planalto. **Terreno fechado protege:** a mata tem o menor perigo (0,71).
- **A água já tem identidade:** 1,60 para água no alagado. Mas o alagado tem só 4% do tempo, porque andar na água é lento (0,72) e nada chama para lá.
- **Terra sofre nos extremos** (0,59 e 0,66): não tem alcance no aberto nem mobilidade na água.
- **Os marcos não são mais perigosos que o resto** (43% e 44%). O saque rico ainda não cria disputa, em parte porque a partida acaba antes.
- Sobram 68 dos 86 itens. O mapa tem saque para uma partida mais longa.

Propostas:

- A zona final pode cair em qualquer região, e o HUD anuncia o lugar ("a zona fecha rumo às Docas"). Isso distribui o jogo e dá uso aos nomes.
- Cada região ganha uma vantagem leve para um elemento, como a água já tem: terra no planalto (Pilar e Muralha mais fortes sobre rocha), fogo na terra queimada, ar no bosque ou no planalto. Leve, para ser tempero e não regra.
- Um motivo para ir ao alagado e ao rio: saque melhor nas docas, ou atalho real pelas pontes.
- Rever o tamanho das regiões depois da etapa de ritmo. Com nascimentos espalhados, a distribuição muda sozinha.

## Informação e controles

- **Uma técnica ativa por vez.** O botão direito lança a técnica selecionada; 1, 2 e 3 ou a roda escolhem. Na prática o jogador usa só a primeira. Proposta: cada técnica com tecla própria. Q e E hoje giram a câmera, então a câmera precisa ir para outras teclas (Z e C, por exemplo). Essa troca é decisão sua.
- **Visão:** raio fixo de 12, arbusto esconde além de 2 tiles, morro e pilar veem por cima. Funciona e é o melhor do jogo. Pouco usada pelos bots (3,6% do tempo em arbusto).
- **Som:** passos a até 10 tiles avisam de quem está escondido. O raio é menor que o da visão de propósito: o som só informa sobre quem você não vê.
- **Falta leitura do recurso:** quando o chi virar decisão, o HUD precisa mostrar quanto custa cada técnica contra o que você tem, e avisar quando o supremo está pronto.

## Bots

Os bots são o adversário e o instrumento de medida, e hoje limitam os dois:

- Escolhem técnica por sorteio, não por situação. Qualquer mudança de economia precisa de bots que gastem com intenção.
- Não planejam caminho. Contornam obstáculo por tentativa.
- Brigam desde o primeiro segundo.
- Não fogem para curar, não buscam pergaminho que não seja útil na hora, não combinam elementos.

Antes da etapa 2 os bots precisam aprender a gastar chi; antes de medir combos, a combinar. Sem isso, o número mede o bot e não o jogo.

## Plano em etapas

Cada etapa muda uma coisa, mede e só então passa para a próxima.

| Etapa | O que muda | Como conferir | Meta |
|---|---|---|---|
| 1. Ritmo | Nascimentos espalhados, zona refeita, bots calmos no início | `analise.ts`, seção Ritmo | 4 a 6 min, 1º abate entre 25 e 40 s, mais de 60% das partidas na fase 3 |
| 2. Núcleo do combate | Pacote de chi, básico mais fraco, técnica mais forte, bots que gastam chi | `analise.ts`, seção Habilidades | Básico de 40% a 45% do dano; chi em falta de 10% a 20% do combate |
| 3. Elementos | Ar, terra e alcances | `duelos.ts` | Todo par entre 45% e 55%, nos dois kits |
| 4. Habilidades | Muralha, Pilar, Ciclone, Rastro, Tornado, supremos | `analise.ts` e `duelos.ts` | Toda técnica entre 0,6 e 0,9 de dano/chi ou com utilidade clara |
| 5. Estados e combos | "Molhado" passa a valer, combos com efeito direto | `analise.ts`, combos | Combo intencional decide parte das lutas |
| 6. Progressão e saque | Pergaminho adaptável, maestria 2, curva de experiência, 2º elemento com custo | `analise.ts`, seção Progressão | 1,5 técnica extra por jogador aos 3 min; supremo para metade dos vivos aos 3 min |
| 7. Mapa | Zona final em qualquer região, vantagens leves por região | `analise.ts`, seção Mapa | Nenhuma região com mais de 35% do tempo |
| 8. Controles | Uma tecla por técnica | Jogando | Você usa as três técnicas numa luta |

As etapas 1 e 2 mudam tanto os números que as seguintes precisam ser medidas de novo depois delas. Por isso as propostas das etapas 3 a 7 são pontos de partida, não valores finais.
