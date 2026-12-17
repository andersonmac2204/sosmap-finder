/**
 * enel-circuits.js — busca de circuitos/alimentadores ENEL CE por raio (1/3/5 km).
 *
 * Uso no app:
 *   import { createCircuitIndex } from './enel-circuits.js';
 *   const enel = createCircuitIndex();
 *   await enel.loadFile(file);          // KMZ, KML ou GeoJSON (File/Blob/ArrayBuffer)
 *   const r = enel.scan(lat, lon, 3);   // raio em km
 *   r.items -> [{ name, distanceM, nearest:{lat,lon}, bearingDeg, properties, geometry, ... }]
 *
 * Índice espacial: grade de células (~1,1 km) indexando cada trecho de linha,
 * então um alimentador comprido só é testado nos trechos perto do usuário.
 */
import { loadKmlOrKmz } from './kml-loader.js';

const R = 6371008.8;
const RAD = Math.PI / 180;
const CELL = 0.01; // graus (~1,1 km no Ceará)

export function createCircuitIndex(options = {}) {
  const opts = { layer: 'enel', groupBy: null, DOMParser: undefined, ...options };
  let features = [];
  let grid = new Map();

  const key = (cx, cy) => cx * 100000 + cy; // cx,cy inteiros pequenos (graus*100)
  const addToCells = (fi, minX, minY, maxX, maxY) => {
    const x0 = Math.floor(minX / CELL), x1 = Math.floor(maxX / CELL);
    const y0 = Math.floor(minY / CELL), y1 = Math.floor(maxY / CELL);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = key(x, y);
      let s = grid.get(k);
      if (!s) grid.set(k, (s = []));
      if (s[s.length - 1] !== fi) s.push(fi);
    }
  };

  // Lista de "partes": pontos, linhas e anéis de polígono de uma geometria
  const parts = (g, out = { points: [], lines: [], polys: [] }) => {
    if (!g) return out;
    if (g.type === 'Point') out.points.push(g.coordinates);
    else if (g.type === 'MultiPoint') out.points.push(...g.coordinates);
    else if (g.type === 'LineString') out.lines.push(g.coordinates);
    else if (g.type === 'MultiLineString') out.lines.push(...g.coordinates);
    else if (g.type === 'Polygon') out.polys.push(g.coordinates);
    else if (g.type === 'MultiPolygon') out.polys.push(...g.coordinates);
    else if (g.type === 'GeometryCollection') g.geometries.forEach((x) => parts(x, out));
    return out;
  };

  function add(fc) {
    for (const f of fc.features || []) {
      const p = parts(f.geometry);
      if (!p.points.length && !p.lines.length && !p.polys.length) continue;
      const fi = features.length;
      features.push({ f, p });
      for (const [x, y] of p.points) addToCells(fi, x, y, x, y);
      const segs = (line) => {
        for (let i = 1; i < line.length; i++) {
          const [ax, ay] = line[i - 1], [bx, by] = line[i];
          addToCells(fi, Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by));
        }
      };
      p.lines.forEach(segs);
      // Polígonos: indexa a área toda (bbox), para achar "dentro" mesmo longe da borda
      for (const rings of p.polys) {
        let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
        for (const [x, y] of rings[0]) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
        addToCells(fi, a, b, c, d);
      }
    }
    return features.length;
  }

  async function loadFile(input, name = input && input.name) {
    let buf = input;
    if (typeof Blob !== 'undefined' && input instanceof Blob) buf = await input.arrayBuffer();
    const lower = String(name || '').toLowerCase();
    let fc;
    if (lower.endsWith('.geojson') || lower.endsWith('.json')) {
      fc = JSON.parse(typeof buf === 'string' ? buf : new TextDecoder().decode(buf));
    } else {
      fc = await loadKmlOrKmz(buf, { DOMParser: opts.DOMParser, source: name || '' });
    }
    add(fc);
    return { features: fc.features.length, total: features.length };
  }

  function clear() { features = []; grid = new Map(); }

  /**
   * @param {number} lat
   * @param {number} lon
   * @param {number} radiusKm 1, 3, 5 (ou qualquer valor)
   * @param {{limit?:number, groupBy?:string|null, types?:string[]|null, excludeTypes?:string[]|null}} o
   *   types/excludeTypes filtram pelo campo Tipo (ex.: excludeTypes:['Tramo'] = só equipamentos)
   */
  function scan(lat, lon, radiusKm, o = {}) {
    const t0 = Date.now();
    const radiusM = radiusKm * 1000;
    const groupBy = o.groupBy !== undefined ? o.groupBy : opts.groupBy;
    const limit = o.limit ?? 50;
    const cosLat = Math.cos(lat * RAD);
    // Projeção local em metros (equiretangular) — erro desprezível até ~10 km
    const toXY = (pLon, pLat) => [(pLon - lon) * RAD * R * cosLat, (pLat - lat) * RAD * R];
    const toLL = (x, y) => [lat + y / (R * RAD), lon + x / (R * RAD * cosLat)];

    const dLat = radiusM / (R * RAD), dLon = dLat / cosLat;
    const cand = new Set();
    const x0 = Math.floor((lon - dLon) / CELL), x1 = Math.floor((lon + dLon) / CELL);
    const y0 = Math.floor((lat - dLat) / CELL), y1 = Math.floor((lat + dLat) / CELL);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const s = grid.get(key(x, y));
      if (s) for (const fi of s) cand.add(fi);
    }

    const hits = [];
    for (const fi of cand) {
      const { f, p } = features[fi];
      let best = Infinity, bx = 0, by = 0, inside = false;
      const tryPt = (x, y) => { const d = Math.hypot(x, y); if (d < best) { best = d; bx = x; by = y; } };
      const trySeg = (ax, ay, cx, cy) => {
        const vx = cx - ax, vy = cy - ay, l2 = vx * vx + vy * vy;
        const t = l2 ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / l2)) : 0;
        tryPt(ax + t * vx, ay + t * vy);
      };
      const line = (coords) => {
        let [ax, ay] = toXY(coords[0][0], coords[0][1]);
        if (coords.length === 1) return tryPt(ax, ay);
        for (let i = 1; i < coords.length; i++) {
          const [cx, cy] = toXY(coords[i][0], coords[i][1]);
          trySeg(ax, ay, cx, cy); ax = cx; ay = cy;
        }
      };
      for (const [x, y] of p.points) { const [px, py] = toXY(x, y); tryPt(px, py); }
      p.lines.forEach(line);
      for (const rings of p.polys) {
        rings.forEach(line);
        if (pointInRings(lon, lat, rings)) inside = true;
      }
      if (inside) { best = 0; bx = 0; by = 0; }
      if (best > radiusM) continue;
      const [nLat, nLon] = toLL(bx, by);
      const props = f.properties || {};
      hits.push({
        layer: opts.layer,
        id: f.id ?? fi,
        name: props.name || '',
        folder: props.folder || '',
        type: f.geometry.type,
        distanceM: Math.round(best),
        inside,
        nearest: { lat: +nLat.toFixed(6), lon: +nLon.toFixed(6) },
        bearingDeg: best ? Math.round((Math.atan2(bx, by) / RAD + 360) % 360) : 0,
        properties: props,
        geometry: f.geometry,
      });
    }
    hits.sort((a, b) => a.distanceM - b.distanceM);

    const countsByType = {};
    for (const h of hits) { const t = h.properties.Tipo || h.type; countsByType[t] = (countsByType[t] || 0) + 1; }
    let items = hits;
    const tipo = (h) => h.properties.Tipo || h.type;
    if (o.types) items = items.filter((h) => o.types.includes(tipo(h)));
    if (o.excludeTypes) items = items.filter((h) => !o.excludeTypes.includes(tipo(h)));
    if (groupBy) {
      const seen = new Set();
      items = items.filter((h) => {
        const g = h.properties[groupBy] ?? h.name;
        if (seen.has(g)) return false;
        seen.add(g); return true;
      });
    }
    return {
      layer: opts.layer,
      center: { lat, lon },
      radiusKm,
      total: items.length,
      countsByType, // todos os itens no raio, antes de filtros/agrupamento
      items: items.slice(0, limit),
      ms: Date.now() - t0,
    };
  }

  return { loadFile, add, clear, scan, get size() { return features.length; } };
}

function pointInRings(x, y, rings) {
  let inside = false;
  rings.forEach((ring, ri) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    if (ri === 0) inside = c; else if (c) inside = false; // buraco
  });
  return inside;
}

/** Texto curto para a lista do app: "1,2 km a NE". */
export function formatDistance(m, bearingDeg) {
  const dist = m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;
  if (!m) return 'no local';
  const dirs = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
  return `${dist} a ${dirs[Math.round(bearingDeg / 45) % 8]}`;
}

/**
 * Carrega sob demanda os blocos gerados por tools/build-tiles.py.
 *   const tiles = createTileLoader(enel, 'dados/enel/');   // pasta com index.json e tiles/
 *   await tiles.ensure(lat, lon, 5);                        // baixa só os blocos do raio
 *   enel.scan(lat, lon, 5)
 * Blocos já carregados ficam na memória; o cache offline fica a cargo do service worker do app.
 */
export function createTileLoader(index, baseUrl, { fetch: f = globalThis.fetch } = {}) {
  const base = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
  const loaded = new Set();
  const seen = new Set(); // itens que cruzam a borda vêm em mais de um bloco
  let meta = null;
  const prep = (fc) => {
    const out = [];
    for (const ft of fc.features || []) {
      const p = ft.properties || (ft.properties = {});
      if (!p.Tipo && p.Capacidade) p.Tipo = 'RT';
      const k = `${p.Alimentador}|${p.name}|${JSON.stringify(ft.geometry.coordinates)}`;
      if (seen.has(k)) continue;
      seen.add(k); out.push(ft);
    }
    return { type: 'FeatureCollection', features: out };
  };
  async function getMeta() {
    if (!meta) { const r = await f(base + 'index.json'); if (!r.ok) throw new Error('index.json não encontrado'); meta = await r.json(); }
    return meta;
  }
  async function ensure(lat, lon, radiusKm) {
    const m = await getMeta();
    const t = m.tile || 0.1;
    const dLat = (radiusKm * 1000) / 111195, dLon = dLat / Math.cos(lat * RAD);
    const want = [];
    for (let x = Math.floor((lon - dLon) / t); x <= Math.floor((lon + dLon) / t); x++)
      for (let y = Math.floor((lat - dLat) / t); y <= Math.floor((lat + dLat) / t); y++) {
        const k = `${x}_${y}`;
        if (m.tiles[k] && !loaded.has(k)) want.push(k);
      }
    await Promise.all(want.map(async (k) => {
      loaded.add(k);
      try { const r = await f(`${base}tiles/${k}.json`); if (!r.ok) throw new Error(r.status); index.add(prep(await r.json())); }
      catch (e) { loaded.delete(k); throw new Error(`Falha ao carregar bloco ${k}: ${e.message}`); }
    }));
    return { novos: want.length, carregados: loaded.size };
  }
  return { ensure, getMeta, get loaded() { return [...loaded]; } };
}
