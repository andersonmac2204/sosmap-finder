// Testa a base real pré-processada (dados/ambiental-ce-rev40.geojson.gz). Uso: node test/base-real.test.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const A = require('../ambiental.js');
(async () => {
  const g = A.create();
  await g.loadBuffer(fs.readFileSync(path.join(__dirname, '../dados/ambiental-ce-rev40.geojson.gz')), 'rev40');
  const casos = [
    [-3.7445, -38.4846, r => r.municipio.nome === 'Fortaleza' && r.dentro.some(i => i.sigla === 'PE' && /Cocó/.test(i.nome))],
    [-3.7275, -38.5275, r => !r.restrito && r.noRaio.some(i => i.categoria === 'ZPA')],
    [-5.50, -38.47, r => r.dentro.some(i => i.categoria === 'ACUDE' && /Castanhão/.test(i.nome))],
    [-7.2306, -39.4097, r => r.municipio.nome === 'Crato' && r.noRaio.some(i => i.categoria === 'RIO')],
    [-7.226625, -39.405362, r => r.dentro.some(i => i.categoria === 'APP' && i.estimada)], // ~15 m do Rio Granjeiro
  ];
  for (const [la, lo, ok] of casos) { const r = g.scan(la, lo, 3); console.log(r.resumo); assert(ok(r), `falhou em ${la},${lo}`); }
  const r = g.scan(-3.7445, -38.4846, 5), fc = g.toGeoJSON(r);
  assert(fc.features.every((f, i) => f.properties.nome === [...r.dentro, ...r.noRaio][i].nome));
  console.log('BASE REAL OK');
})().catch(e => { console.error(e); process.exit(1); });
