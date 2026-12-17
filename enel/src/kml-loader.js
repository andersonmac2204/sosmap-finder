/**
 * kml-loader.js — leitor leve de KMZ/KML para o SoSMap Finder (sem dependências).
 *
 * - Descompacta KMZ com DecompressionStream('deflate-raw') (Chrome Android 103+, WebView atual).
 * - Lê KML com DOMParser (navegador) ou um DOMParser injetado (Node: @xmldom/xmldom).
 * - Converte Placemarks em GeoJSON Features, levando junto nome, descrição,
 *   ExtendedData (Data e SchemaData) e as pastas (Folder) onde o item estava.
 *
 * Pode ser usado também pelo módulo ambiental (APA/APP/Reserva Legal).
 */

// ---------- ZIP (KMZ) ----------

/** Lê as entradas de um ZIP. Retorna [{name, data:Uint8Array}] só dos arquivos pedidos. */
export async function unzip(buffer, filter = () => true) {
  const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  // Procura o "End of central directory" (assinatura 0x06054b50) no fim do arquivo.
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('KMZ inválido: não é um arquivo ZIP');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = [];
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('KMZ corrompido (diretório central)');
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || !filter(name)) continue;
    const lNameLen = dv.getUint16(localOff + 26, true);
    const lExtraLen = dv.getUint16(localOff + 28, true);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const raw = u8.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = await inflateRaw(raw);
    else throw new Error(`KMZ usa compressão não suportada (método ${method})`);
    out.push({ name, data });
  }
  return out;
}

async function inflateRaw(raw) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Este navegador não descompacta KMZ. Atualize o Chrome/WebView ou use KML/GeoJSON.');
  }
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Detecta KMZ (ZIP) pelos primeiros bytes "PK". */
export function isZip(buffer) {
  const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return u8.length > 3 && u8[0] === 0x50 && u8[1] === 0x4b;
}

// ---------- KML -> GeoJSON ----------

const kids = (el, name) => {
  const r = [];
  for (let c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && local(c) === name) r.push(c);
  return r;
};
const kid = (el, name) => kids(el, name)[0] || null;
const local = (el) => el.localName || String(el.nodeName).replace(/^.*:/, '');
const text = (el) => (el ? (el.textContent || '').trim() : '');

function parseCoords(s) {
  // Aceita o padrão "lon,lat[,alt] lon,lat[,alt]" e também variações reais:
  // "lon, lat, 0" (espaço após vírgula) e "lon,lat,0,lon,lat,0" (tudo por vírgula, base ENEL CE).
  const norm = s.trim().replace(/\s*,\s*/g, ',');
  if (!norm) return [];
  const pts = [];
  const push = (lon, lat) => { if (Number.isFinite(lon) && Number.isFinite(lat)) pts.push([lon, lat]); };
  for (const tok of norm.split(/\s+/)) {
    const n = tok.split(',').filter((x) => x !== '').map(Number);
    if (n.length <= 3) { push(n[0], n[1]); continue; }
    const step = n.length % 3 === 0 ? 3 : n.length % 2 === 0 ? 2 : 3;
    for (let i = 0; i + 1 < n.length; i += step) push(n[i], n[i + 1]);
  }
  return pts;
}

function parseGeometry(el) {
  switch (local(el)) {
    case 'Point': {
      const c = parseCoords(text(kid(el, 'coordinates')));
      return c.length ? { type: 'Point', coordinates: c[0] } : null;
    }
    case 'LineString':
    case 'LinearRing': {
      const c = parseCoords(text(kid(el, 'coordinates')));
      return c.length > 1 ? { type: 'LineString', coordinates: c } : null;
    }
    case 'Polygon': {
      const ring = (b) => { const lr = b && kid(b, 'LinearRing'); return lr ? parseCoords(text(kid(lr, 'coordinates'))) : null; };
      const outer = ring(kid(el, 'outerBoundaryIs'));
      if (!outer || outer.length < 3) return null;
      const holes = kids(el, 'innerBoundaryIs').map(ring).filter((r) => r && r.length >= 3);
      return { type: 'Polygon', coordinates: [outer, ...holes] };
    }
    case 'MultiGeometry': {
      const geoms = [];
      for (let c = el.firstChild; c; c = c.nextSibling) {
        if (c.nodeType !== 1) continue;
        const g = parseGeometry(c);
        if (g) geoms.push(...(g.type === 'GeometryCollection' ? g.geometries : [g]));
      }
      return geoms.length === 1 ? geoms[0] : geoms.length ? { type: 'GeometryCollection', geometries: geoms } : null;
    }
    default:
      return null;
  }
}

const GEOM_TAGS = ['Point', 'LineString', 'LinearRing', 'Polygon', 'MultiGeometry'];

/** Extrai pares chave/valor de tabelas HTML na descrição (padrão de exportação do ArcGIS/QGIS). */
export function parseDescriptionTable(html) {
  const props = {};
  if (!html || !/<t[dh]/i.test(html)) return props;
  const strip = (s) => s.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = rowRe.exec(html))) {
    const cells = [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((x) => strip(x[1]));
    if (cells.length === 2 && cells[0] && cells[0].length < 60) props[cells[0]] = cells[1];
  }
  return props;
}

/**
 * Converte um texto KML em GeoJSON FeatureCollection.
 * @param {string} kmlText
 * @param {{DOMParser?: any, source?: string}} opts
 */
export function kmlToGeoJSON(kmlText, opts = {}) {
  const Parser = opts.DOMParser || globalThis.DOMParser;
  if (!Parser) throw new Error('DOMParser indisponível');
  const doc = new Parser().parseFromString(kmlText, 'text/xml');
  const features = [];

  const walk = (el, folders) => {
    for (let c = el.firstChild; c; c = c.nextSibling) {
      if (c.nodeType !== 1) continue;
      const tag = local(c);
      if (tag === 'Folder' || tag === 'Document') {
        const nm = text(kid(c, 'name'));
        walk(c, tag === 'Folder' && nm ? [...folders, nm] : folders);
      } else if (tag === 'Placemark') {
        const f = placemark(c, folders);
        if (f) features.push(f);
      } else if (tag === 'kml') {
        walk(c, folders);
      }
    }
  };

  const placemark = (pm, folders) => {
    let geom = null;
    for (let c = pm.firstChild; c && !geom; c = c.nextSibling) {
      if (c.nodeType === 1 && GEOM_TAGS.includes(local(c))) geom = parseGeometry(c);
    }
    if (!geom) return null;
    const description = text(kid(pm, 'description'));
    const props = { ...parseDescriptionTable(description) };
    const ext = kid(pm, 'ExtendedData');
    if (ext) {
      for (const d of kids(ext, 'Data')) props[d.getAttribute('name')] = text(kid(d, 'value'));
      for (const sd of kids(ext, 'SchemaData')) {
        for (const s of kids(sd, 'SimpleData')) props[s.getAttribute('name')] = text(s);
      }
    }
    return {
      type: 'Feature',
      id: pm.getAttribute('id') || undefined,
      geometry: geom,
      properties: {
        name: text(kid(pm, 'name')) || props.name || props.NOME || '',
        description,
        folder: folders.join(' / '),
        source: opts.source || '',
        ...props,
      },
    };
  };

  walk(doc, []);
  return { type: 'FeatureCollection', features };
}

/** Decodifica bytes de XML respeitando o encoding do cabeçalho (ex.: ISO-8859-1 de shapefile). */
export function decodeXml(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const head = String.fromCharCode(...u8.subarray(0, 200));
  const m = /encoding\s*=\s*["']([\w.:-]+)["']/i.exec(head);
  let enc = m ? m[1].toLowerCase() : 'utf-8';
  try { return new TextDecoder(enc).decode(u8); } catch { return new TextDecoder('utf-8').decode(u8); }
}

/**
 * Carrega um arquivo KMZ ou KML (ArrayBuffer/Uint8Array/string) e devolve GeoJSON.
 * KMZ com vários .kml dentro: todos são lidos e juntados.
 */
export async function loadKmlOrKmz(input, opts = {}) {
  if (typeof input === 'string') return kmlToGeoJSON(input, opts);
  if (!isZip(input)) return kmlToGeoJSON(decodeXml(input), opts);
  const entries = await unzip(input, (n) => n.toLowerCase().endsWith('.kml'));
  if (!entries.length) throw new Error('KMZ sem arquivo .kml dentro');
  const all = { type: 'FeatureCollection', features: [] };
  for (const e of entries) {
    const fc = kmlToGeoJSON(decodeXml(e.data), { ...opts, source: opts.source || e.name });
    all.features.push(...fc.features);
  }
  return all;
}
