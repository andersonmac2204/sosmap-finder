# SoSMap Finder – módulo ENEL CE (circuitos e alimentadores)

Leve, sem dependências no app. Lê KMZ/KML/GeoJSON e busca o que está perto do usuário em 1, 3 ou 5 km.

## Arquivos
- `src/kml-loader.js` – descompacta KMZ e converte KML → GeoJSON (nome, descrição, ExtendedData, SchemaData, tabela HTML da descrição, pasta). Serve também para a base ambiental.
- `src/enel-circuits.js` – índice espacial em grade (~1 km) + `scan(lat, lon, raioKm)`.
- `tools/kmz-to-geojson.mjs` – pré-processa KMZ grande em GeoJSON compacto (recomendado para o celular).
- `sample/` – base **sintética** em Fortaleza (3 subestações, 12 alimentadores, 36 chaves). Não são dados reais.
- `demo.html` – página de teste sem mapa.

## Uso no app
```js
import { createCircuitIndex, formatDistance } from './enel-circuits.js';
const enel = createCircuitIndex({ groupBy: 'ALIMENTADOR' }); // groupBy opcional: 1 resultado por alimentador
await enel.loadFile(file);            // File/Blob/ArrayBuffer .kmz | .kml | .geojson
const r = enel.scan(lat, lon, 3);     // { layer:'enel', center, radiusKm, total, items, ms }
// item: { name, folder, type, distanceM, inside, nearest:{lat,lon}, bearingDeg, properties, geometry }
formatDistance(item.distanceM, item.bearingDeg) // "1,2 km a NE"
```
`item.nearest` é o ponto mais próximo da rede (bom para marcar no mapa e abrir rota).

## Testes
`npm install && npm test` (Node 22). Busca em 5 km sobre 20 mil linhas: ~1 ms.

## Requisitos
KMZ precisa de `DecompressionStream` (Chrome/WebView Android 103+). Em aparelhos antigos, usar o GeoJSON pré-processado.
