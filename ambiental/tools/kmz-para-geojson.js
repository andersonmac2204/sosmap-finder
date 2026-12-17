#!/usr/bin/env node
/*
 * Converte a base KMZ/KML em GeoJSON compacto para o celular (carrega muito mais rápido que o KMZ).
 *   npm i @xmldom/xmldom
 *   node tools/kmz-para-geojson.js "ÁREAS PROTEGIDAS ... .kmz" dados/ambiental-ce.geojson.gz [toleranciaM=2]
 * - arredonda coordenadas em 5 casas (~1 m)
 * - simplifica linhas/polígonos (Douglas-Peucker) com tolerância em metros (padrão 2 m)
 * - grava .geojson ou .geojson.gz (gzip) conforme a extensão
 */
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const { DOMParser } = require('@xmldom/xmldom');
const A = require(path.join(__dirname, '..', 'ambiental.js'));

const [, , entrada, saida, tolArg] = process.argv;
if (!entrada || !saida) { console.error('uso: node kmz-para-geojson.js entrada.kmz saida.geojson[.gz] [toleranciaM]'); process.exit(1); }
const tolM = +(tolArg || 2);

function dp(pts, tol2, kx, ky) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = pts[a][0] * kx, ay = pts[a][1] * ky, bx = pts[b][0] * kx, by = pts[b][1] * ky;
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    let maxD = -1, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] * kx - ax, py = pts[i][1] * ky - ay;
      let t = L ? (px * dx + py * dy) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = px - t * dx, ey = py - t * dy, d = ex * ex + ey * ey;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol2) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const r5 = v => Math.round(v * 1e5) / 1e5;
function simpl(pts, anel) {
  const lat = pts[0][1], ky = 111195, kx = ky * Math.cos(lat * Math.PI / 180);
  let s = dp(pts, tolM * tolM, kx, ky).map(p => [r5(p[0]), r5(p[1])]);
  s = s.filter((p, i) => i === 0 || p[0] !== s[i - 1][0] || p[1] !== s[i - 1][1]);
  if (anel && s.length < 4) return null;
  return s;
}

(async () => {
  const amb = A.create({ domParser: new DOMParser({ onError: () => {} }) });
  const t0 = Date.now();
  const n = await amb.loadBuffer(fs.readFileSync(entrada), path.basename(entrada));
  const fc = amb.toGeoJSON();
  let vAntes = 0, vDepois = 0;
  const conta = g => JSON.stringify(g.coordinates).split('],[').length;
  const feats = [];
  for (const f of fc.features) {
    const g = f.geometry; vAntes += conta(g);
    if (g.type === 'Polygon') g.coordinates = g.coordinates.map(r => simpl(r, true)).filter(Boolean);
    else if (g.type === 'MultiPolygon') g.coordinates = g.coordinates.map(p => p.map(r => simpl(r, true)).filter(Boolean)).filter(p => p.length);
    else if (g.type === 'LineString') g.coordinates = simpl(g.coordinates);
    else if (g.type === 'MultiLineString') g.coordinates = g.coordinates.map(l => simpl(l));
    else if (g.type === 'Point') g.coordinates = g.coordinates.map(r5);
    else if (g.type === 'MultiPoint') g.coordinates = g.coordinates.map(p => p.map(r5));
    if (!g.coordinates.length) continue;
    vDepois += conta(g);
    const p = f.properties;
    // só o necessário: atributos originais + nome/pasta (a categoria é recalculada ao carregar)
    const props = { ...p }; for (const k of ['nome', 'pasta', 'categoria', 'nivel', 'cor', 'dentro', 'distanciaM', 'estimada']) delete props[k];
    feats.push({ type: 'Feature', properties: { name: p.nome, folder: p.pasta, ...props }, geometry: g });
  }
  const out = { type: 'FeatureCollection', fonte: path.basename(entrada), gerado: new Date().toISOString(), toleranciaM: tolM, features: feats };
  let buf = Buffer.from(JSON.stringify(out));
  const tam = buf.length;
  if (/\.gz$/i.test(saida)) buf = zlib.gzipSync(buf, { level: 9 });
  fs.writeFileSync(saida, buf);
  console.log(`${n} feições, ${vAntes} -> ${vDepois} vértices, ${(tam / 1e6).toFixed(1)} MB JSON, arquivo ${(buf.length / 1e6).toFixed(1)} MB, ${Date.now() - t0} ms`);
})();
