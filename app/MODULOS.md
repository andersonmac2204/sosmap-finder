# SoSMap Finder: como escrever um módulo de varredura

O app é só a "casca": mapa, GPS, raio (1/3/5 km), lista de resultados e gestão das bases.
Cada tema (rede ENEL, ambiental, e o que vier depois) é um **módulo** em `js/modules/<nome>.js`,
incluído no `index.html` **antes** de `js/app.js`.

## Registro

```js
SoSMap.registerModule({
  id: 'enel-rede',                 // obrigatório, único
  name: 'Rede ENEL (circuitos)',   // obrigatório, aparece na lista
  shortName: 'Rede ENEL',          // opcional, nome curto da aba
  order: 1,                        // opcional, ordem das abas/resumo
  color: '#e4007c',                // cor no mapa e na lista
  accepts: '.kmz,.kml',            // tipos aceitos no botão "Carregar" (se tiver loadFile)

  // opcional: roda 1x ao abrir o app
  async init(ctx) { /* ctx.store, ctx.geo */ },

  // opcional: recebe um arquivo KMZ/KML. O app salva o arquivo no aparelho (IndexedDB)
  // e chama loadFile de novo, com o arquivo salvo, toda vez que o app abre.
  async loadFile(file) { /* ler, indexar em memória; lançar Error se inválido */ },

  // opcional: texto curto de status mostrado em "Bases de dados"
  status() { return '1.234 trechos carregados'; },

  // obrigatório: a varredura
  async scan({ lat, lon, radiusKm, signal }) {
    return {
      summary: 'Texto curto opcional no topo da aba',
      // opcional: linha do RESUMO no topo do painel. level: 'danger' | 'warning' | 'ok' | 'info'.
      // item: ScanItem que o toque no resumo mostra no mapa.
      headline: { text: 'MGY01Y7 a 8 m a SE', level: 'info', item: items[0] },
      items: [ /* ScanItem[] */ ],
    };
  },
});
```

## ScanItem (cada resultado)

| campo | tipo | obrigatório | uso |
|---|---|---|---|
| `title` | string | sim | linha principal na lista e título do popup |
| `lat`, `lon` | number | sim | **ponto mais próximo** do usuário nessa feição (é onde o marcador fica e para onde "Como chegar" leva) |
| `distanceKm` | number | não | se omitido, o app calcula até `lat/lon`. Use `0` quando o usuário está **dentro** de um polígono |
| `subtitle` | string | não | segunda linha |
| `badge` | string | não | etiqueta curta (ex.: `APP`, `Alimentador`, `Religador`) |
| `level` | `'info' \| 'warning' \| 'danger'` | não | cor de alerta. Grupos com `warning/danger` sobem para o topo |
| `color` | string | não | cor própria do item no mapa (quando `level` é `info`) |
| `geometry` | GeoJSON geometry | não | linha/polígono desenhado no mapa (`[lon, lat]`) |
| `details` | `{ rótulo: valor }` | não | tabela do popup. Coloque aqui os atributos do KML (ExtendedData/description) |
| `id` | string | não | identificador |

O app ordena os itens por distância, desenha no mapa e trata erros: se `scan` lançar exceção,
só aquele grupo mostra "erro" e os outros módulos seguem normalmente.

## Utilitários prontos: `SoSMap.geo`

- `haversineKm(lat1, lon1, lat2, lon2)` → km
- `bboxAround(lat, lon, radiusKm)` → `[minLon, minLat, maxLon, maxLat]` (pré-filtro rápido)
- `geometryBbox(geom)` → bbox da geometria (calcule 1x no `loadFile`)
- `bboxIntersects(a, b)` → boolean
- `distanceToGeometry(lat, lon, geom)` → `{ km, lat, lon, inside }`. Ponto mais próximo em Point/Line/Polygon/Multi*; `inside: true` e `km: 0` dentro de polígono
- `pointInGeometry(lat, lon, geom)` → boolean (Polygon/MultiPolygon, respeita buracos)

Para KMZ use `DecompressionStream('deflate-raw')` (Chrome Android 103+), como fazem os módulos ENEL e ambiental; o `DOMParser` do navegador lê o KML.

## Receita sugerida

1. `loadFile`: KMZ → descompactar → `doc.kml` → DOMParser → lista de `{ geometry, props, bbox }` em memória.
2. `scan`: filtra por `bboxIntersects(bboxAround(...), f.bbox)`, depois `distanceToGeometry`,
   mantém `km <= radiusKm`, devolve os mais próximos (limite sugerido: 50 itens).
3. Ambiental: polígonos com `inside` viram `level: 'danger'` (ex.: "Você está DENTRO de APP"),
   polígonos próximos viram `warning`.

## Testar

Abra com `?demo=1` para ver o módulo de demonstração (`js/modules/demo.js`), que também serve de exemplo.
