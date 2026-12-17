// Pré-processa KMZ/KML pesado em GeoJSON compacto (6 casas decimais, sem altitude).
// Uso: node tools/kmz-to-geojson.mjs entrada.kmz saida.geojson
import { readFileSync, writeFileSync } from 'node:fs';
import { DOMParser } from '@xmldom/xmldom';
import { loadKmlOrKmz } from '../src/kml-loader.js';
const [, , input, output] = process.argv;
if (!input || !output) { console.error('Uso: node tools/kmz-to-geojson.mjs entrada.kmz saida.geojson'); process.exit(1); }
const fc = await loadKmlOrKmz(readFileSync(input), { DOMParser, source: input.split('/').pop() });
const round = (c) => (typeof c[0] === 'number' ? [+c[0].toFixed(6), +c[1].toFixed(6)] : c.map(round));
const g = (geom) => geom.type === 'GeometryCollection' ? { ...geom, geometries: geom.geometries.map(g) } : { ...geom, coordinates: round(geom.coordinates) };
for (const f of fc.features) {
  f.geometry = g(f.geometry);
  if (/<table/i.test(f.properties.description)) delete f.properties.description; // já virou propriedades
}
writeFileSync(output, JSON.stringify(fc));
const kinds = {}; fc.features.forEach((f) => (kinds[f.geometry.type] = (kinds[f.geometry.type] || 0) + 1));
console.log(`${fc.features.length} feições`, kinds, `→ ${output}`);
