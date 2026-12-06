# Terra Aestas

Um mundo construído do zero no modo **Evolution** do [World Orogen](https://orogen.studio): primeiro 1200 milhões de anos de
placas, depois o relevo, o clima, os rios, as rochas e o que a terra pode alimentar. Nada vem do mundo anterior (0r063N).

| | |
|---|---|
| Semente | **9001** |
| Terra no início | 13 % da superfície (continentes que crescem ao longo da história) |
| História | 1200 Ma, cena "ciclo" (ciclo de Wilson), final **disperso** |
| Placas | 40 mil células (malha 12345, como a página) |
| Presente em detalhe | 2,5 milhões de células (~15 km), imagem de 4096 px |
| Terra no presente | ~24 % da superfície, sem mexer no nível do mar |
| Gerador | World Orogen v3.0.1 (`ed466f9`), sem alterações |

## Abrir o mundo

`terra-aestas.orogen` é o arquivo de planeta: a história inteira e o presente em detalhe. Com 158 MB, ele passa do limite
de 100 MB do git, então fica no release [v1.0-9001](https://github.com/oWilsonBarbosa/terra-aestas/releases/tag/v1.0-9001)
([baixar direto](https://github.com/oWilsonBarbosa/terra-aestas/releases/download/v1.0-9001/terra-aestas.orogen)). Baixe e abra
[evolution.html](https://orogen.studio/evolution) → **Load planet…** e escolha o arquivo. Dali dá para ver cada momento da
história, todas as camadas (relevo, satélite, clima, Köppen, rios, rochas, depósitos, agricultura) e exportar qualquer mapa
em qualquer projeção pelo painel Export.

> A página só oferece de 20 a 40 % de terra inicial. Ao abrir o arquivo, o controle mostra 20 %, mas a história é a do
> arquivo (13 %). Não use **Build this world**: ele refaria o mundo com 20 % e daria outro planeta. Para refazer este,
> use `tools/make-planet.mjs`.

## Mapas (`mapas/`)

Equirretangulares, 4096 × 2048, desenhados pelo mesmo código do painel Export. Ficam centrados em **9°W**, então as bordas
caem em 171°E, o meridiano que corta menos terra: só pequenas ilhas e o gelo do polo sul, que nenhum corte evita porque
C1 cobre o polo. Na página, o Export usa o centro da vista de mapa: arraste o mapa plano até 9°W antes de exportar. Para outro centro:
`CENTER=<graus> node --max-old-space-size=12000 tools/export-maps.mjs <orogen> terra-aestas.orogen <saída>`.

| Arquivo | O quê | Escala |
|---|---|---|
| `relevo-cor.png` | relevo nas cores "relief", sombreado | |
| `satelite.png` | vista de satélite, média do ano | |
| `koppen.png` | zonas de Köppen-Geiger nas cores do Orogen | |
| `koppen-indice.png` | índice da classe de Köppen (8 bits) | `tools/avaliacao/koppen_classes.json`, na ordem |
| `altura-16bit.png` | altura com fundo do mar (16 bits) | preto −11 km, branco +9 km, nível do mar a 55 % |
| `terra-altura-16bit.png` | só a terra (16 bits) | mar preto, terra de 0 a +9 km |
| `mascara-terra.png` | terra branca (lagos contam como terra), mar preto | |
| `idade-do-oceano-hoje.png` | idade do fundo do mar hoje (vermelho novo, azul velho, violeta escuro acima de 200 Ma), pontos quentes e seus rastros; legenda em `idade-do-oceano-legenda.png` (Log 19) | 0 a 200 Ma |

## O mundo

**A história.** Começa num supercontinente que se dispersa em 90 Ma. Os continentes se juntam de novo em 990 Ma (210 Ma
atrás) e esse segundo supercontinente se rompe a partir de 1130 Ma (70 Ma atrás). O oceano mais jovem, entre C2 e C3,
ainda tem costas que se encaixam. Paleomapas a cada 100 Ma estão em `historia/9001-paleomapas.png`, o gráfico do ciclo em
`historia/9001-historia.png` e o registro de eventos em `historia/events.json`.

**Os continentes** (medidos na avaliação de 640 mil células; o detalhe de 2,5 M muda os números pouco):

| | Área | Latitudes | Pico | Clima dominante |
|---|---|---|---|---|
| C1 | 44 Mkm² | 20°S ao polo | 6,6 km | polar (46 %) e boreal; faixa temperada no norte |
| C2 | 33 Mkm² | 16°S a 71°N | 8,2 km | seco (38 %), uma colisão do tipo Himalaia ativa |
| C3 | 26 Mkm² | 11°S a 56°N | 5,0 km | faixas zonais: floresta, savana, estepe, deserto |
| C4 | 13 Mkm² | 30°S a 22°N | 9,3 km | seco (52 %), muito montanhoso |

**Clima da terra:** tropical 18 %, seco 28 %, temperado 19 %, continental 13 %, polar 22 % (perto da Terra).
**Rios:** a maior bacia tem ~4,6 Mkm² (porte do Congo), em C3.

## Como foi escolhido

Rodamos 24 sementes para cada terra inicial (13, 17, 20 e 25 %) e pontuamos o mundo final contra as regras do Worldbuilder's
Log e do Worldbuilding Pasta: fração de terra, relevo acima de 2 km, número de massas, dispersão, cinturões antigos com
mais de 600 Ma, ao menos um Himalaia e um Laramide na história, fossas nas costas de avanço, arcos em mar aberto, placas e
supercontinentes (`tools/avaliacao/rank.py`). As finalistas (1915, 4096, 9001) foram avaliadas em detalhe com
`tools/avaliacao/deep.mjs`; a 9001 ganhou pelo equilíbrio do clima, pelos rios e pela abertura oceânica jovem.

## Reproduzir

```sh
git clone https://github.com/raguilar011095/planet_heightmap_generation   # ou um fork, no commit ed466f9 (v3.0.1)
cd planet_heightmap_generation && git checkout ed466f9 && npm install --no-save delaunator && cd ..
node --max-old-space-size=12000 terra-aestas/tools/make-planet.mjs planet_heightmap_generation saida/
```

Leva uns 5 minutos e 6 GB de memória. O resultado é o mesmo em qualquer máquina: a história é determinística a partir da
semente.

Os desvios do gerador em relação ao Worldbuilder's Log estão em [CANONE-DESVIOS.md](CANONE-DESVIOS.md).

Os scripts de avaliação (`tools/avaliacao/`) procuram o Orogen em `../planet_heightmap_generation` ou na variável `OROGEN`.
`deep.mjs` com `SEA` diferente de 0 precisa de `orogen-mar-mais-alto.patch` (uma linha em `synthesize.js` que sobe o mar
antes de os rios escavarem); a 9001 não usa isso.
