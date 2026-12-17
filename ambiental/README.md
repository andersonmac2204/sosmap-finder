# SoSMap Finder: módulo ambiental

Verifica se a posição do colaborador está **dentro** de APA, APP, Reserva Legal, UC, etc., e lista as áreas que **tocam o raio** escolhido (1, 3 ou 5 km), com distância até a borda, direção e os atributos do KML.

- `ambiental.js`: o módulo. Não tem dependências, pesa cerca de 15 KB e roda no Chrome Android 103 ou mais novo.
- `demo.html`: página de teste com Leaflet. Toque no mapa ou use o GPS. Para o GPS funcionar, a página precisa estar em https ou em localhost.
- `dados/ambiental-ce-rev40.geojson.gz`: **base real** "Áreas Protegidas do Estado do Ceará – Rev. 40", convertida e simplificada (3,7 MB; o KMZ original tem 14 MB e 44 MB de KML).
- `tools/kmz-para-geojson.js`: gera esse arquivo a partir de uma nova revisão do KMZ (`node tools/kmz-para-geojson.js base.kmz dados/ambiental-ce-revNN.geojson.gz 2`).
- `exemplos/`: bases **fictícias** em Fortaleza (APA circular, APP com buraco e Reserva Legal em KMZ).
- `test/`: testes em Node (`npm i @xmldom/xmldom` e depois `node test/ambiental.test.js`).

## API (compatível com `scan(lat, lon, radiusKm)` do app)

```js
const amb = SoSAmbiental.create();
await amb.loadFile(file);            // .kml / .kmz / .geojson (input type=file)
await amb.loadUrl('dados/car.kmz');  // ou por URL
amb.loadGeoJSON(fc, 'car_ce');       // GeoJSON pronto (ex.: saída do enel/src/kml-loader.js)
const r = amb.scan(lat, lon, 3);
r.restrito      // true se o ponto está dentro de alguma área
r.dentro[]      // { nome, categoria, categoriaNome, cor, atributos, pasta, arquivo }
r.noRaio[]      // idem + distanciaM (até a borda) e direcao (N, NE, L…), ordenado por distância
r.porCategoria  // { APP: 2, RL: 1, … }
r.resumo        // frase pronta para a tela
amb.toGeoJSON(r) // para desenhar no mapa (properties.cor e properties.dentro)
```

## CAR/SICAR do Ceará: Reserva Legal e APP declaradas
Fonte: consulta.car.gov.br > Downloads > Nordeste > Ceará (GPKG estadual, dados de 16/12/2026).
- `dados/car/RL/`: 305.512 Reservas Legais em 1.311 blocos (26 MB no total).
- `dados/car/APP/`: 378.993 APPs (rios, açudes, nascentes, topo de morro, manguezal…) em 1.282 blocos (43 MB).
- `dados/car/index.json`: índice dos blocos (grade de 0,1° ≈ 11 km).

O celular **não baixa tudo**: só os blocos que cobrem o raio da varredura (uma varredura de 5 km usa uns 9 blocos, menos de 1 MB). Os blocos ficam em cache e servem offline.

```js
await amb.usarCAR('dados/car');           // ou usarCAR('dados/car', ['RL']) só Reserva Legal
const r = await amb.scanAsync(lat, lon, 3); // baixa os blocos que faltam e varre
// ou: await amb.prepararArea(lat, lon, 3); amb.scan(lat, lon, 3);
```
Os atributos do CAR vêm em `item.atributos`: cod_imovel, municipio, nom_tema, des_condic (situação da análise), ind_status (AT, PE, SU) e num_area (ha).
Para atualizar a base: baixe os GPKG de novo e rode `python3 tools/car-gpkg-para-tiles.py CE_RESERVA_LEGAL.gpkg RL dados/car` (e `CE_APP.gpkg APP`). Também funciona com Uso Restrito (`AUR`) e Vegetação Nativa (`VN`).

## Base real (Rev. 40): como cada tema é tratado
| Tema (pasta do KMZ) | categoria | nível |
|---|---|---|
| UC Proteção Integral (PE, PARNA, MONA, REVIS, ESEC) e RPPN | `UC` (+ `sigla`, `esfera`) | alto |
| APA / ARIE e demais UCs de uso sustentável | `APA` / `UC` | médio |
| Zonas de amortecimento | `ZA` | médio |
| Terras Indígenas (os 2 pontos "em estudo" entram por distância) / Quilombolas | `TI` / `QUI` | alto |
| Corredor Ecológico do Pacoti (zona intangível = alto) | `CORREDOR` | alto/médio |
| Assentamentos INCRA / Sítios IPHAN | `ASSENT` / `IPHAN` | médio |
| Macrozoneamento de Fortaleza: ZPA / ZRA, ZIA / Orla | `ZPA` / `ZRA`,`ZIA` / `ORLA` | alto / médio / info |
| Açudes COGERH (dentro do espelho d'água) | `ACUDE` | médio |
| Rios e açudes: a até 30 m do rio ou 100 m do açude | `APP` com `estimada: true` | alto |
| Adutoras/canais, perímetros DNOCS | `HIDRO`, `DNOCS` | info |
| Limites municipais | não entram na lista; vão em `r.municipio` | — |

As faixas de APP estimada podem ser ajustadas em `create({ appRioM: 30, appAcudeM: 100 })`.

**Categoria** é detectada pelo nome da pasta, do arquivo, do Placemark ou por campos como `tipo`/`categoria`/`nom_tema`: APP, RL, APA, UC, TI, QUI, AUR, VN e OUTRA. Se as bases reais usarem outros nomes, basta ajustar `CATEGORIAS` no topo do arquivo.

## Desempenho medido (Node, no PC)
- Base real Rev. 40: `.geojson.gz` carrega em cerca de 0,2 s (KMZ bruto: 1,3 s). Varredura de 5 km em Fortaleza leva cerca de 1,5 ms. Em 300 pontos sorteados no CE, o arquivo simplificado deu resultado idêntico ao KMZ original.
- 20.000 polígonos: carga em cerca de 0,6 s e varredura em cerca de 1 ms (filtro por bbox antes do cálculo exato).
- Para bases muito grandes (CAR do estado inteiro), o melhor é converter para GeoJSON e **recortar por região** antes de colocar no celular. Isso também prepara o modo offline.

## Limitações atuais
- Fora dos imóveis cadastrados no CAR, a APP de rio/açude é **estimada** por distância. Quando o ponto cai numa APP declarada no CAR, a estimada é omitida.
- O CAR é **autodeclarado** pelo proprietário. A maioria das RL está como "Proposta" e muitas ainda estão em análise (`des_condic`).
- As distâncias usam uma projeção local, com erro abaixo de 0,5% em 5 km.
- O resultado é indicativo, não substitui consulta oficial.
