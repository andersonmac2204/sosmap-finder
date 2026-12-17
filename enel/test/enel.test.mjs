import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOMParser } from '@xmldom/xmldom';
import { createCircuitIndex, formatDistance } from '../src/enel-circuits.js';

const kmz = readFileSync(new URL('../sample/enel-amostra.kmz', import.meta.url));
const kml = readFileSync(new URL('../sample/enel-amostra.kml', import.meta.url), 'utf8');
const C = { lat: -3.7319, lon: -38.5267 };

test('KMZ e KML dão o mesmo resultado', async () => {
  const a = createCircuitIndex({ DOMParser }); await a.loadFile(kmz, 'x.kmz');
  const b = createCircuitIndex({ DOMParser }); await b.loadFile(kml, 'x.kml');
  assert.equal(a.size, 51); assert.equal(b.size, 51);
  assert.deepEqual(a.scan(C.lat, C.lon, 3).items.map((i) => i.name), b.scan(C.lat, C.lon, 3).items.map((i) => i.name));
});

test('raios 1/3/5 km crescem e vêm ordenados', async () => {
  const ix = createCircuitIndex({ DOMParser }); await ix.loadFile(kmz, 'x.kmz');
  const r = [1, 3, 5].map((k) => ix.scan(C.lat, C.lon, k, { limit: 999 }));
  console.log('totais 1/3/5 km:', r.map((x) => x.total), 'ms:', r.map((x) => x.ms));
  assert.ok(r[0].total <= r[1].total && r[1].total <= r[2].total);
  for (const x of r) {
    const d = x.items.map((i) => i.distanceM);
    assert.deepEqual(d, [...d].sort((p, q) => p - q));
    assert.ok(d.every((v) => v <= x.radiusKm * 1000));
  }
  const top = r[2].items[0];
  console.log('mais próximo:', top.name, formatDistance(top.distanceM, top.bearingDeg), top.properties.ALIMENTADOR || top.properties.TIPO);
});

test('lê ExtendedData, SchemaData, tabela da descrição e pasta', async () => {
  const ix = createCircuitIndex({ DOMParser }); await ix.loadFile(kmz, 'x.kmz');
  const items = ix.scan(C.lat, C.lon, 20, { limit: 999 }).items;
  const lin = items.find((i) => i.type === 'LineString');
  assert.equal(lin.properties.TENSAO_KV, '13.8'); assert.ok(lin.properties.ALIMENTADOR);
  assert.ok(lin.folder.startsWith('SE '));
  const ch = items.find((i) => i.type === 'Point');
  assert.equal(ch.properties.EQUIPAMENTO, 'Chave fusível');
});

test('dentro de polígono = 0 m', async () => {
  const ix = createCircuitIndex({ DOMParser }); await ix.loadFile(kmz, 'x.kmz');
  const lat = -3.7319 + 1530 / 111320, lon = -38.5267 + 2500 / (111320 * Math.cos(-3.7319 * Math.PI / 180));
  const it = ix.scan(lat, lon, 1).items.find((i) => i.type === 'Polygon');
  assert.equal(it.distanceM, 0); assert.equal(it.inside, true); assert.equal(formatDistance(0, 0), 'no local');
});

test('distância bate com haversine', async () => {
  const ix = createCircuitIndex({ DOMParser });
  ix.add({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'P' }, geometry: { type: 'Point', coordinates: [-38.5, -3.72] } }] });
  const R = 6371008.8, rad = Math.PI / 180, la1 = C.lat * rad, la2 = -3.72 * rad;
  const h = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((-38.5 - C.lon) * rad / 2) ** 2;
  const hv = 2 * R * Math.asin(Math.sqrt(h));
  const got = ix.scan(C.lat, C.lon, 5).items[0].distanceM;
  assert.ok(Math.abs(got - hv) < 3, `${got} vs ${hv}`);
});

test('groupBy deixa um item por alimentador', async () => {
  const ix = createCircuitIndex({ DOMParser }); await ix.loadFile(kmz, 'x.kmz');
  const r = ix.scan(C.lat, C.lon, 5, { groupBy: 'ALIMENTADOR', limit: 999 });
  const keys = r.items.map((i) => i.properties.ALIMENTADOR ?? i.name);
  assert.equal(new Set(keys).size, keys.length);
});

test('desempenho: 20 mil linhas sintéticas', () => {
  const ix = createCircuitIndex();
  const features = [];
  for (let i = 0; i < 20000; i++) {
    const x = -41 + Math.random() * 4, y = -7.5 + Math.random() * 4.7; const c = [[x, y]];
    for (let k = 0; k < 20; k++) c.push([c[k][0] + (Math.random() - .5) * .004, c[k][1] + (Math.random() - .5) * .004]);
    features.push({ type: 'Feature', properties: { name: 'L' + i }, geometry: { type: 'LineString', coordinates: c } });
  }
  let t = Date.now(); ix.add({ type: 'FeatureCollection', features }); const tIdx = Date.now() - t;
  const r = ix.scan(-3.73, -38.52, 5);
  console.log(`índice: ${tIdx} ms, busca 5 km: ${r.ms} ms, achados: ${r.total}`);
  assert.ok(r.ms < 200);
});

test('KML em ISO-8859-1 mantém acentos', async () => {
  const xml = '<?xml version="1.0" encoding="ISO-8859-1"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Alimentador Messejana ação</name><Point><coordinates>-38.5267,-3.7319,0</coordinates></Point></Placemark></Document></kml>';
  const ix = createCircuitIndex({ DOMParser }); await ix.loadFile(Buffer.from(xml, 'latin1'), 'x.kml');
  assert.equal(ix.scan(-3.7319, -38.5267, 1).items[0].name, 'Alimentador Messejana ação');
});

test('formato real ENEL: prefixos ns, Document aninhado, coordenadas só com vírgula e "lon, lat"', async () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ns0:kml xmlns:ns0="http://www.opengis.net/kml/2.2" xmlns:ns1="http://www.opengis.net/kml/2.2" xmlns:ns2="http://www.opengis.net/kml/2.2"><ns1:Document><ns1:Document><ns1:Folder><ns1:name>Tramo</ns1:name>
<ns2:Placemark><ns2:name>T1</ns2:name><ns2:ExtendedData><ns2:Data name="Alimentador"><ns2:value>ANN01P3</ns2:value></ns2:Data></ns2:ExtendedData>
<ns2:LineString><ns2:coordinates>-38.5267,-3.7319,0,-38.5200,-3.7319,0</ns2:coordinates></ns2:LineString></ns2:Placemark>
<ns2:Placemark><ns2:name>CD1</ns2:name><ns2:Point><ns2:coordinates>-38.5267, -3.7300, 0</ns2:coordinates></ns2:Point></ns2:Placemark>
</ns1:Folder></ns1:Document></ns1:Document></ns0:kml>`;
  const ix = createCircuitIndex({ DOMParser }); await ix.loadFile(xml, 'ANN01P3.kml');
  assert.equal(ix.size, 2);
  const its = ix.scan(-3.7330, -38.5230, 1).items;
  const t = its.find((i) => i.name === 'T1');
  assert.equal(t.geometry.coordinates.length, 2); assert.ok(t.distanceM < 130 && t.distanceM > 110, String(t.distanceM));
  assert.equal(t.folder, 'Tramo'); assert.equal(t.properties.Alimentador, 'ANN01P3');
  assert.ok(its.find((i) => i.name === 'CD1'));
});

test('blocos (build-tiles.py): carrega só o raio e não duplica', async () => {
  const { createTileLoader } = await import('../src/enel-circuits.js');
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, mkdirSync, writeFileSync, readFileSync: rf } = await import('node:fs');
  const dir = mkdtempSync('/tmp/tiles-'); mkdirSync(dir + '/src');
  writeFileSync(dir + '/src/A01.kml', `<?xml version="1.0"?><ns0:kml xmlns:ns0="http://www.opengis.net/kml/2.2"><ns0:Document><ns0:Placemark><ns0:name>T1</ns0:name><ns0:ExtendedData><ns0:Data name="Tipo"><ns0:value>Tramo</ns0:value></ns0:Data></ns0:ExtendedData><ns0:LineString><ns0:coordinates>-38.5267,-3.7319,0,-38.5200,-3.7319,0</ns0:coordinates></ns0:LineString></ns0:Placemark><ns0:Placemark><ns0:name>LONGE</ns0:name><ns0:Point><ns0:coordinates>-40.1, -5.1, 0</ns0:coordinates></ns0:Point></ns0:Placemark></ns0:Document></ns0:kml>`);
  execFileSync('python3', ['-I', new URL('../tools/build-tiles.py', import.meta.url).pathname, dir + '/src', dir + '/out']);
  let fetched = 0;
  const fakeFetch = async (u) => { fetched++; try { const t = rf(u, 'utf8'); return { ok: true, json: async () => JSON.parse(t) }; } catch { return { ok: false, status: 404 }; } };
  const ix = createCircuitIndex(); const tl = createTileLoader(ix, dir + '/out', { fetch: fakeFetch });
  await tl.ensure(-3.7319, -38.5230, 5); await tl.ensure(-3.7319, -38.5230, 5);
  assert.equal(ix.size, 1); assert.equal(fetched, 2); // index + 1 bloco
  const it = ix.scan(-3.7319, -38.5230, 1).items[0];
  assert.equal(it.properties.Alimentador, 'A01'); assert.equal(it.distanceM, 0);
});

test('blocos vizinhos: item repetido na borda aparece uma vez; RT reconhecido', async () => {
  const { createTileLoader } = await import('../src/enel-circuits.js');
  const line = { type: 'Feature', properties: { name: 'T', Alimentador: 'A' }, geometry: { type: 'LineString', coordinates: [[-38.501, -3.75], [-38.499, -3.75]] } };
  const rt = { type: 'Feature', properties: { name: 'R', Alimentador: 'A', Capacidade: '3x200A' }, geometry: { type: 'Point', coordinates: [-38.502, -3.75] } };
  const files = { 'b/index.json': { tile: 0.1, tiles: { '-386_-38': 2, '-385_-38': 1 } }, 'b/tiles/-386_-38.json': { features: [line, rt] }, 'b/tiles/-385_-38.json': { features: [line] } };
  const ff = async (u) => ({ ok: true, json: async () => structuredClone(files[u]) });
  const ix = createCircuitIndex(); await createTileLoader(ix, 'b', { fetch: ff }).ensure(-3.75, -38.5, 1);
  const its = ix.scan(-3.75, -38.5, 1).items;
  assert.equal(its.length, 2); assert.equal(its.find((i) => i.name === 'R').properties.Tipo, 'RT');
});
