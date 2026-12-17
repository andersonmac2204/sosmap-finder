/*!
 * SoSMap Finder — Módulo Ambiental
 * Sem dependências. Roda no navegador do celular (Chrome Android 103+) e no Node 18+.
 *
 * Uso:
 *   const amb = SoSAmbiental.create();
 *   await amb.loadUrl('dados/ambiental-ce.geojson'); // .kml, .kmz, .geojson ou .geojson.gz (recomendado: pré-processado)
 *   await amb.loadFile(fileOuBlob);                   // input type=file
 *   amb.loadGeoJSON(fc, 'nome');                      // GeoJSON já em memória
 *   const r = amb.scan(-3.7319, -38.5267, 3);         // lat, lon, raio em km
 *   r.municipio  -> { nome, regiao, codigo_ibg } (se a base tiver limites municipais)
 *   r.dentro     -> áreas que CONTÊM o ponto (inclui "APP estimada" perto de rio/açude), ordenadas por nível
 *   r.noRaio     -> áreas/linhas/pontos que tocam o círculo, ordenadas por distância
 *   r.restrito   -> true se há algo de nível alto ou médio em r.dentro
 *   r.resumo     -> frase curta para a tela
 *   amb.toGeoJSON(r) -> features na MESMA ordem de [...dentro, ...noRaio]
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SoSAmbiental = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- Categorias ----------
  // nivel: 'alto' (restrição forte), 'medio' (exige atenção/licença), 'info' (só informativo)
  const CAT = {
    APP:      { nome: 'Área de Preservação Permanente', nivel: 'alto',  cor: '#d62728' },
    RL:       { nome: 'Reserva Legal',                  nivel: 'alto',  cor: '#2ca02c' },
    UC:       { nome: 'Unidade de Conservação',         nivel: 'alto',  cor: '#9467bd' },
    APA:      { nome: 'Área de Proteção Ambiental',     nivel: 'medio', cor: '#ff7f0e' },
    ZA:       { nome: 'Zona de Amortecimento de UC',    nivel: 'medio', cor: '#ffbb78' },
    TI:       { nome: 'Terra Indígena',                 nivel: 'alto',  cor: '#8c564b' },
    QUI:      { nome: 'Território Quilombola',          nivel: 'alto',  cor: '#e377c2' },
    CORREDOR: { nome: 'Corredor Ecológico',             nivel: 'medio', cor: '#98df8a' },
    ASSENT:   { nome: 'Assentamento Rural (INCRA)',     nivel: 'medio', cor: '#c49c94' },
    IPHAN:    { nome: 'Sítio Arqueológico / IPHAN',     nivel: 'medio', cor: '#7f7f7f' },
    ZPA:      { nome: 'Zona de Preservação Ambiental',  nivel: 'alto',  cor: '#b5001f' },
    ZRA:      { nome: 'Zona de Recuperação Ambiental',  nivel: 'medio', cor: '#f7b6d2' },
    ZIA:      { nome: 'Zona de Interesse Ambiental',    nivel: 'medio', cor: '#dbdb8d' },
    ORLA:     { nome: 'Zona de Orla',                   nivel: 'info',  cor: '#9edae5' },
    ZONA:     { nome: 'Zoneamento municipal',           nivel: 'info',  cor: '#c7c7c7' },
    ANALISE:  { nome: 'Área em análise (não é UC)',     nivel: 'medio', cor: '#bcbd22' },
    ACUDE:    { nome: 'Açude',                          nivel: 'medio', cor: '#1f77b4' },
    RIO:      { nome: 'Rio',                            nivel: 'info',  cor: '#17becf' },
    HIDRO:    { nome: 'Infraestrutura hídrica (adutora/canal)', nivel: 'info', cor: '#3d6fb4' },
    DNOCS:    { nome: 'Perímetro irrigado (DNOCS)',     nivel: 'info',  cor: '#aec7e8' },
    VN:       { nome: 'Vegetação Nativa',               nivel: 'medio', cor: '#17becf' },
    AUR:      { nome: 'Área de Uso Restrito',           nivel: 'medio', cor: '#bcbd22' },
    MUN:      { nome: 'Município',                      nivel: 'info',  cor: '#444444' },
    OUTRA:    { nome: 'Outra camada',                   nivel: 'info',  cor: '#7f7f7f' },
  };
  const ORDEM_NIVEL = { alto: 0, medio: 1, info: 2 };

  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  // Siglas de UC (SNUC). terceiro campo = proteção integral
  const SIGLAS = [
    [/area de protecao ambiental|\bapa\b/, 'APA', false],
    [/area de relevante interesse ecologico|\barie\b/, 'ARIE', false],
    [/reserva particular|\brppn\b/, 'RPPN', false],
    [/parque nacional|\bparna\b/, 'PARNA', true],
    [/parque estadual|\bpe\b/, 'PE', true],
    [/parque (natural )?municipal|\bpnm\b/, 'PNM', true],
    [/monumento natural|\bmona\b/, 'MONA', true],
    [/refugio d[ae] vida silvestre|\brevis\b/, 'REVIS', true],
    [/reserva de desenvolvimento sustentavel|\brds\b/, 'RDS', false],
    [/reserva extrativista|\bresex\b/, 'RESEX', false],
    [/floresta (nacional|estadual)|\bflona\b/, 'FLONA', false],
    [/estacao ecologica|\besec\b/, 'ESEC', true],
    [/reserva biologica|\brebio\b/, 'REBIO', true],
    [/parque/, 'PARQUE', true],
  ];

  // Classifica pela pasta (tema) e pelo nome (subtipo). Feito para a base
  // "ÁREAS PROTEGIDAS ESTADO DO CEARÁ" e com modo genérico para outras bases (CAR/SICAR etc.).
  function classificar(nome, pasta, attrs = {}) {
    const p = norm(pasta), n = norm(nome);
    const hint = norm([attrs.tipo, attrs.TIPO, attrs.categoria, attrs.CATEGORIA, attrs.nom_tema].filter(Boolean).join(' '));
    const pn = p + ' | ' + n + ' | ' + hint;
    const r = (id, extra = {}) => ({ id, ...CAT[id], ...extra });

    if (/municipios|limites[ _]municipais/.test(p)) return r('MUN');
    if (/amortecimento/.test(pn)) return r('ZA');
    if (/terras? indigena/.test(p) || /terra indigena|^ti\b/.test(n)) return r('TI');
    if (/assentamento/.test(p)) return r('ASSENT');
    if (/quilomb/.test(pn)) return r('QUI');
    if (/corredor ecologico/.test(p)) return r('CORREDOR', /intangivel/.test(n) ? { nivel: 'alto' } : {});
    if (/iphan|patrimonio historico/.test(p)) return r('IPHAN');
    if (/perimetros? irrig|dnocs/.test(p)) return r('DNOCS');
    if (/recursos hidricos|cogerh/.test(p)) {
      if (/acude/.test(p)) return r('ACUDE');
      if (/eixo|adutora|eixao|canal/.test(p)) return r('HIDRO');
      return r('RIO');
    }
    if (/zoneamento|zona de orla/.test(p)) {
      if (/preservacao|\bzpa\b/.test(pn)) return r('ZPA');
      if (/recuperacao|\bzra\b/.test(pn)) return r('ZRA');
      if (/interesse ambiental|\bzia\b/.test(pn)) return r('ZIA');
      if (/orla/.test(pn)) return r('ORLA');
      return r('ZONA');
    }
    if (/em analise|nao sao uc/.test(p)) return r('ANALISE');
    if (/unidades? de conservacao|\brppn\b/.test(p) || /unidade de conservacao/.test(hint)) return uc(n + ' ' + hint, p);

    // Genérico
    if (/\bapps?\b|preservacao permanente/.test(pn)) return r('APP');
    if (/reserva legal|\barl\b|\brl\b/.test(pn)) return r('RL');
    if (/uso restrito/.test(pn)) return r('AUR');
    if (/vegetacao nativa|remanescente/.test(pn)) return r('VN');
    for (const [re] of SIGLAS) if (re.test(n) || re.test(hint)) return uc(n + ' ' + hint, p);
    if (/unidade de conservacao|\buc\b/.test(pn)) return uc(n, p);
    return r('OUTRA');
  }
  function uc(texto, p) {
    let sigla = 'UC', pi = null;
    for (const [re, s, integral] of SIGLAS) if (re.test(texto)) { sigla = s; pi = integral; break; }
    if (/protecao integral/.test(p)) pi = true; else if (/uso sustentavel/.test(p)) pi = false;
    const esfera = /federal/.test(p) ? 'Federal' : /estadual/.test(p) ? 'Estadual' : /municipal/.test(p) ? 'Municipal' : '';
    const id = sigla === 'APA' ? 'APA' : 'UC';
    // Proteção integral e RPPN = alto; APA e demais de uso sustentável = médio
    const nivel = pi === true || sigla === 'RPPN' ? 'alto' : pi === false || id === 'APA' ? 'medio' : CAT[id].nivel;
    return { id, ...CAT[id], nivel, sigla, esfera, protecao: pi === true ? 'Proteção Integral' : pi === false ? 'Uso Sustentável' : '' };
  }

  // ---------- Leitura de KMZ (zip) sem bibliotecas ----------
  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('Navegador sem DecompressionStream. Atualize o Chrome.');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function unzipKmls(buf) {
    const u8 = new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('KMZ inválido (zip não reconhecido)');
    const n = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const out = [], dec = new TextDecoder('utf-8');
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const lho = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + xlen + clen;
      if (!/\.kml$/i.test(name)) continue;
      const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
      const data = u8.subarray(start, start + csize);
      const raw = method === 0 ? data : method === 8 ? await inflateRaw(data) : null;
      if (raw) out.push({ name, text: decodeXml(raw) });
    }
    if (!out.length) throw new Error('Nenhum .kml dentro do KMZ');
    return out;
  }
  function decodeXml(bytes) {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
    const m = head.match(/encoding=["']([\w-]+)["']/i);
    let enc = m ? m[1].toLowerCase() : 'utf-8';
    if (enc === 'iso-8859-1' || enc === 'latin1') enc = 'windows-1252';
    try { return new TextDecoder(enc).decode(bytes); } catch (e) { return new TextDecoder('utf-8').decode(bytes); }
  }

  // ---------- Parser KML ----------
  const localName = n => n.localName || String(n.nodeName).replace(/^.*:/, '');
  const txt = el => (el && el.textContent || '').trim();
  const kids = (el, tag) => { const o = []; for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && localName(n) === tag) o.push(n); return o; };
  const kidText = (el, tag) => { const k = kids(el, tag)[0]; return k ? txt(k) : ''; };
  function all(el, tag, out = []) {
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType !== 1) continue;
      if (localName(n) === tag) out.push(n);
      all(n, tag, out);
    }
    return out;
  }
  function parseCoords(s) {
    const pts = [];
    for (const p of s.trim().split(/\s+/)) {
      if (!p) continue;
      const c = p.split(','), lon = +c[0], lat = +c[1];
      if (isFinite(lon) && isFinite(lat)) pts.push([lon, lat]);
    }
    return pts;
  }
  const semTags = h => h.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

  // Atributos da description: nota de revisão, tabelas <td>chave</td><td>valor</td> e "<b>Chave:</b> valor"
  function attrsDescricao(desc, a) {
    let achou = false;
    const nota = desc.match(/<b>\s*NOTA[^<]*<\/b>([\s\S]*?)(?:<br>\s*<br>|<html|$)/i);
    if (nota) { a.nota = semTags(nota[1]).slice(0, 600); achou = true; }
    for (const tr of desc.split(/<tr[^>]*>/i).slice(1)) {
      const cells = tr.split(/<\/t[dh]>/i); cells.pop();
      const tds = cells.map(x => x.replace(/^[\s\S]*<t[dh][^>]*>/i, ''));
      if (tds.length === 2) {
        const k = semTags(tds[0]), v = semTags(tds[1]);
        if (k && k.length <= 60 && !(k in a)) { a[k] = v; achou = true; }
      }
    }
    const re = /<b>\s*([^<:]{2,50}):\s*<\/b>\s*([^<]*)/gi;
    let m;
    while ((m = re.exec(desc))) { const k = m[1].trim(), v = m[2].trim(); if (v && !(k in a)) { a[k] = v; achou = true; } }
    if (!achou) { const t = semTags(desc); if (t) a.descricao = t.slice(0, 500); }
  }
  function atributos(pm) {
    const a = {};
    for (const d of all(pm, 'Data')) { const k = d.getAttribute('name'); if (k) a[k] = kidText(d, 'value'); }
    for (const d of all(pm, 'SimpleData')) { const k = d.getAttribute('name'); if (k) a[k] = txt(d); }
    const desc = kidText(pm, 'description');
    if (desc) attrsDescricao(desc, a);
    for (const k in a) if (!a[k] || String(a[k]).length > 600) delete a[k]; // tira vazios e WKT gigantes
    return a;
  }
  function pastaDe(pm, cache) {
    const el = pm.parentNode;
    if (!el || el.nodeType !== 1) return '';
    if (cache.has(el)) return cache.get(el);
    let nome = '';
    if (localName(el) === 'Folder') for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && localName(n) === 'name') { nome = txt(n); break; }
    const r = [pastaDe(el, cache), nome].filter(Boolean).join(' / ');
    cache.set(el, r);
    return r;
  }
  function geometrias(pm) {
    const polys = [], lines = [], points = [];
    for (const pg of all(pm, 'Polygon')) {
      const rings = [];
      for (const tag of ['outerBoundaryIs', 'innerBoundaryIs']) for (const b of kids(pg, tag)) {
        const c = all(b, 'coordinates')[0];
        const r = c ? parseCoords(txt(c)) : [];
        if (r.length >= 3) rings.push(r);
      }
      if (rings.length) polys.push(rings);
    }
    for (const ls of all(pm, 'LineString')) { const c = all(ls, 'coordinates')[0]; const r = c ? parseCoords(txt(c)) : []; if (r.length >= 2) lines.push(r); }
    for (const pt of all(pm, 'Point')) { const c = all(pt, 'coordinates')[0]; const r = c ? parseCoords(txt(c)) : []; if (r.length) points.push(r[0]); }
    // Prioridade: polígono > linha > ponto (o ponto de rótulo de um açude/rio é descartado)
    return polys.length ? { polys, lines: [], points: [] } : lines.length ? { polys: [], lines, points: [] } : { polys: [], lines: [], points };
  }
  function parseKml(text, arquivo, domParser) {
    const P = domParser || (typeof DOMParser !== 'undefined' ? new DOMParser() : null);
    if (!P) throw new Error('DOMParser indisponível (no Node, passe { domParser } em create()).');
    const doc = P.parseFromString(text, 'text/xml');
    const feats = [], cache = new Map();
    for (const pm of all(doc, 'Placemark')) {
      const g = geometrias(pm);
      if (!g.polys.length && !g.lines.length && !g.points.length) continue;
      feats.push(montarFeicao(kidText(pm, 'name'), atributos(pm), pastaDe(pm, cache), arquivo, g));
    }
    return feats;
  }

  function montarFeicao(nome, attrs, pasta, arquivo, g) {
    const cat = classificar(nome, pasta, attrs);
    const bb = [Infinity, Infinity, -Infinity, -Infinity];
    const add = p => { const x = p[0], y = p[1]; if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y; };
    for (const pol of g.polys) pol[0].forEach(add);
    for (const l of g.lines) l.forEach(add);
    g.points.forEach(add);
    return {
      nome: nome || attrs.nome || attrs.NOME || attrs.Nome_UC || '(sem nome)', cat, pasta, arquivo, attrs,
      polys: g.polys, lines: g.lines, points: g.points, bbox: bb,
    };
  }

  // GeoJSON -> feições internas (saída de tools/kmz-para-geojson.mjs ou do kml-loader.js do módulo ENEL)
  function parseGeoJSON(fc, arquivo) {
    const out = [];
    for (const f of fc.features || []) {
      if (!f.geometry) continue;
      const g = { polys: [], lines: [], points: [] };
      const geoms = f.geometry.type === 'GeometryCollection' ? f.geometry.geometries : [f.geometry];
      for (const x of geoms) {
        if (x.type === 'Polygon') g.polys.push(x.coordinates);
        else if (x.type === 'MultiPolygon') g.polys.push(...x.coordinates);
        else if (x.type === 'LineString') g.lines.push(x.coordinates);
        else if (x.type === 'MultiLineString') g.lines.push(...x.coordinates);
        else if (x.type === 'Point') g.points.push(x.coordinates);
        else if (x.type === 'MultiPoint') g.points.push(...x.coordinates);
      }
      g.polys = g.polys.map(p => p.filter(r => r.length >= 3)).filter(p => p.length);
      g.lines = g.lines.filter(l => l.length >= 2);
      if (g.polys.length) { g.lines = []; g.points = []; } else if (g.lines.length) g.points = [];
      if (!g.polys.length && !g.lines.length && !g.points.length) continue;
      const pr = { ...(f.properties || {}) };
      const nome = pr.name || pr.nome || '', pasta = pr.folder || pr.pasta || '';
      const fonte = pr.source || arquivo;
      for (const k of ['name', 'nome', 'folder', 'pasta', 'description', 'source']) delete pr[k];
      out.push(montarFeicao(nome, pr, pasta, fonte, g));
    }
    return out;
  }

  // ---------- Geometria (projeção local em metros) ----------
  const R = 6371008.8, D2R = Math.PI / 180;
  function projetor(lat0, lon0) {
    const kx = Math.cos(lat0 * D2R) * R * D2R, ky = R * D2R;
    return p => [(p[0] - lon0) * kx, (p[1] - lat0) * ky];
  }
  function pontoNoAnel(ring) { // ponto na origem
    let dentro = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > 0) !== (yj > 0) && 0 < (xj - xi) * (-yi) / (yj - yi) + xi) dentro = !dentro;
    }
    return dentro;
  }
  function distSeg(a, b) { // da origem ao segmento ab
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    let t = L ? (-a[0] * dx - a[1] * dy) / L : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = a[0] + t * dx, ey = a[1] + t * dy;
    return Math.sqrt(ex * ex + ey * ey);
  }
  function distLinha(coords, proj) {
    let prev = proj(coords[0]), d = Infinity;
    for (let i = 1; i < coords.length; i++) { const cur = proj(coords[i]); const x = distSeg(prev, cur); if (x < d) d = x; prev = cur; }
    return d;
  }
  function avaliar(f, proj) {
    let dentro = false, d = Infinity;
    for (const pol of f.polys) {
      const rings = pol.map(r => r.map(proj));
      let inPol = pontoNoAnel(rings[0]);
      if (inPol) for (let h = 1; h < rings.length; h++) if (pontoNoAnel(rings[h])) { inPol = false; break; }
      if (inPol) dentro = true;
      for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const x = distSeg(r[j], r[i]); if (x < d) d = x; }
    }
    for (const l of f.lines) { const x = distLinha(l, proj); if (x < d) d = x; }
    for (const p of f.points) { const q = proj(p); const x = Math.hypot(q[0], q[1]); if (x < d) d = x; }
    return { dentro, dist: d };
  }
  function rumo(lat0, lon0, f) {
    const [w, s, e, n] = f.bbox;
    const dy = (s + n) / 2 - lat0, dx = ((w + e) / 2 - lon0) * Math.cos(lat0 * D2R);
    return ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(((Math.atan2(dx, dy) / D2R + 360) % 360) / 45) % 8];
  }
  // Nome para exibição: acrescenta o tipo quando o nome sozinho não diz o que é (ex.: "Quixeramobim" -> "Açude Quixeramobim")
  const PREFIXO = { ACUDE: 'Açude', RIO: '', HIDRO: 'Adutora/canal', IPHAN: 'Sítio IPHAN', ASSENT: 'Assentamento', TI: 'TI', QUI: 'Quilombo', DNOCS: 'Perímetro irrigado', CORREDOR: 'Corredor Ecológico Rio Pacoti –' };
  function rotulo(f) {
    const pre = PREFIXO[f.cat.id];
    if (!pre) return f.nome;
    const n = norm(f.nome), pr = norm(pre).split(/[ /]/)[0];
    if (n.startsWith(pr) || (f.cat.id === 'ASSENT' && /^p[a-z]{1,2}\b/.test(n)) || (f.cat.id === 'QUI' && /quilomb/.test(n))) return f.nome;
    if (f.cat.id === 'HIDRO') { const seg = f.pasta.split(' / ').slice(-1)[0]; return `${pre} ${seg && norm(seg) !== n ? seg + ' – ' : ''}${f.nome}`; }
    return `${pre} ${f.nome}`;
  }
  const tipoGeom = f => f.polys.length ? 'area' : f.lines.length ? 'linha' : 'ponto';

  // ---------- API ----------
  function create(opts = {}) {
    // Faixas de APP estimadas (Código Florestal, Lei 12.651/2012): rio < 10 m de largura = 30 m (mínimo).
    const appRioM = opts.appRioM ?? 30;
    // Reservatório artificial: faixa definida na licença; 100 m é o valor conservador (zona rural).
    const appAcudeM = opts.appAcudeM ?? 100;
    const features = [], camadas = [];
    // CAR em tiles (carregados sob demanda perto do usuário)
    const car = { base: null, index: null, temas: [], tiles: new Map(), max: opts.maxTilesCAR ?? 80 };

    function registrar(f, nome) { features.push(...f); camadas.push({ arquivo: nome, feicoes: f.length }); return f.length; }
    async function loadText(text, nome) { return registrar(parseKml(text, nome, opts.domParser), nome); }
    function loadGeoJSON(fc, nome = 'geojson') { if (typeof fc === 'string') fc = JSON.parse(fc); return registrar(parseGeoJSON(fc, nome), nome); }
    async function loadBuffer(buf, nome = 'camada') {
      const u8 = new Uint8Array(buf);
      if (u8[0] === 0x1f && u8[1] === 0x8b) { // .geojson.gz
        const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
        return loadBuffer(await new Response(s).arrayBuffer(), nome);
      }
      if (u8[0] === 0x50 && u8[1] === 0x4b) {
        let total = 0;
        for (const k of await unzipKmls(buf)) total += await loadText(k.text, nome);
        return total;
      }
      const t = decodeXml(u8);
      return /^\s*[{\[]/.test(t) ? loadGeoJSON(t, nome) : loadText(t, nome);
    }
    async function bytesUrl(url) {
      const r = await fetch(url); if (!r.ok) throw new Error('Falha ao baixar ' + url + ' (' + r.status + ')');
      let u8 = new Uint8Array(await r.arrayBuffer());
      if (u8[0] === 0x1f && u8[1] === 0x8b) u8 = new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
      return u8;
    }
    // Liga a base do CAR em tiles (gerada por tools/car-gpkg-para-tiles.py). temas: ['RL','APP','AUR','VN'] ou omitido = todos
    async function usarCAR(baseUrl, temas) {
      car.base = baseUrl.replace(/\/$/, '');
      car.index = JSON.parse(new TextDecoder().decode(await bytesUrl(car.base + '/index.json')));
      car.temas = temas || Object.keys(car.index.temas);
      camadas.push({ arquivo: 'CAR (' + car.temas.join(', ') + ')', feicoes: car.temas.reduce((a, t) => a + (car.index.temas[t] ? car.index.temas[t].feicoes : 0), 0) });
      return car.index;
    }
    function decodeTile(js, tema) {
      const out = [];
      const NOMES = { RL: 'Reserva Legal', APP: 'APP (CAR)', AUR: 'Uso Restrito (CAR)', VN: 'Vegetação Nativa (CAR)' };
      for (const f of js.f) {
        const [id, vals, parts, tipo] = f;
        const attrs = {};
        js.campos.forEach((c, i) => { const v = vals[i]; attrs[c] = js.dic[c] && typeof v === 'number' && Number.isInteger(v) && js.dic[c][v] !== undefined ? js.dic[c][v] : v; });
        const dec = flat => { const r = []; let x = 0, y = 0; for (let i = 0; i < flat.length; i += 2) { x += flat[i]; y += flat[i + 1]; r.push([x / 1e5, y / 1e5]); } return r; };
        const g = tipo === 'L' ? { polys: [], lines: parts.map(p => dec(p[0])), points: [] } : { polys: parts.map(p => p.map(dec)), lines: [], points: [] };
        const nome = `${attrs.nom_tema || NOMES[tema] || tema} – ${attrs.cod_imovel || id}`;
        const feat = montarFeicao(nome, attrs, 'CAR / ' + (NOMES[tema] || tema), 'CAR ' + tema, g);
        feat.uid = tema + ':' + id;
        out.push(feat);
      }
      return out;
    }
    // Baixa (ou pega do cache) os tiles do CAR que cobrem o círculo. Chame antes de scan(), ou use scanAsync().
    async function prepararArea(lat, lon, radiusKm = 1) {
      if (!car.index) return 0;
      const passo = car.index.passo, m = Math.max(radiusKm * 1000, appAcudeM) / (R * D2R);
      const mLon = m / Math.max(0.01, Math.cos(lat * D2R));
      const pend = [];
      for (let tx = Math.floor((lon - mLon) / passo); tx <= Math.floor((lon + mLon) / passo); tx++)
        for (let ty = Math.floor((lat - m) / passo); ty <= Math.floor((lat + m) / passo); ty++)
          for (const tema of car.temas) {
            const key = `${tx}_${ty}`, k = tema + '/' + key;
            const info = car.index.temas[tema];
            if (!info || !info.tiles[key]) continue;
            if (car.tiles.has(k)) { const v = car.tiles.get(k); car.tiles.delete(k); car.tiles.set(k, v); continue; } // LRU
            pend.push(bytesUrl(`${car.base}/${tema}/${key}.json.gz`).then(u8 => car.tiles.set(k, decodeTile(JSON.parse(new TextDecoder().decode(u8)), tema))));
          }
      await Promise.all(pend);
      while (car.tiles.size > car.max) car.tiles.delete(car.tiles.keys().next().value);
      return pend.length;
    }
    async function scanAsync(lat, lon, radiusKm = 1) { await prepararArea(lat, lon, radiusKm); return scan(lat, lon, radiusKm); }
    async function loadFile(file) { return loadBuffer(await file.arrayBuffer(), file.name); }
    async function loadUrl(url) {
      const r = await fetch(url); if (!r.ok) throw new Error('Falha ao baixar ' + url);
      return loadBuffer(await r.arrayBuffer(), decodeURIComponent(url.split('/').pop()));
    }

    function item(f, dentro, dist, lat, lon, extra = {}) {
      const c = f.cat;
      return {
        nome: rotulo(f), nomeOriginal: f.nome, categoria: c.id, categoriaNome: c.nome, nivel: c.nivel, cor: c.cor,
        sigla: c.sigla || '', esfera: c.esfera || '', protecao: c.protecao || '',
        tipoGeometria: tipoGeom(f), dentro, distanciaM: dentro ? 0 : Math.round(dist), distBordaM: Math.round(dist),
        direcao: dentro ? null : rumo(lat, lon, f), pasta: f.pasta, arquivo: f.arquivo, atributos: f.attrs, _f: f, ...extra,
      };
    }

    function scan(lat, lon, radiusKm = 1) {
      const raioM = radiusKm * 1000, margem = Math.max(raioM, appAcudeM, appRioM);
      const dLat = margem / (R * D2R), dLon = dLat / Math.max(0.01, Math.cos(lat * D2R));
      const proj = projetor(lat, lon);
      const dentro = [], noRaio = [];
      let municipio = null;
      const vistos = new Set();
      const todas = [features];
      for (const t of car.tiles.values()) todas.push(t);
      for (const lista of todas) for (const f of lista) {
        if (f.uid) { if (vistos.has(f.uid)) continue; vistos.add(f.uid); }
        const b = f.bbox;
        if (b[0] > lon + dLon || b[2] < lon - dLon || b[1] > lat + dLat || b[3] < lat - dLat) continue;
        const { dentro: inside, dist } = avaliar(f, proj);
        const cid = f.cat.id;
        if (cid === 'MUN') {
          if (inside) municipio = { nome: f.attrs.Municipio || f.nome, regiao: f.attrs.regiao || '', codigo_ibg: f.attrs.codigo_ibg || '' };
          continue;
        }
        // APP estimada às margens de rios e açudes
        const faixa = cid === 'RIO' ? appRioM : cid === 'ACUDE' && f.polys.length ? appAcudeM : 0;
        if (faixa && !inside && dist <= faixa) {
          dentro.push(item(f, true, dist, lat, lon, {
            categoria: 'APP', categoriaNome: CAT.APP.nome, nivel: 'alto', cor: CAT.APP.cor, estimada: true,
            nome: `APP estimada (${faixa} m) – ${cid === 'RIO' && !/^(rio|riacho|corrego|ribeirao)/.test(norm(f.nome)) ? 'Rio ' : ''}${rotulo(f)}`,
            obs: `A ${Math.round(dist)} m da margem. A largura real da APP depende da largura do rio ou da licença do reservatório.`,
          }));
          continue;
        }
        if (inside) dentro.push(item(f, true, dist, lat, lon));
        else if (dist <= raioM) noRaio.push(item(f, false, dist, lat, lon));
      }
      // Se o ponto está numa APP declarada no CAR, as APPs só estimadas ficam redundantes
      if (dentro.some(d => d.categoria === 'APP' && !d.estimada)) for (let i = dentro.length - 1; i >= 0; i--) if (dentro[i].estimada) dentro.splice(i, 1);
      dentro.sort((a, b) => ORDEM_NIVEL[a.nivel] - ORDEM_NIVEL[b.nivel]);
      noRaio.sort((a, b) => a.distanciaM - b.distanciaM);
      const porCategoria = {};
      for (const i of [...dentro, ...noRaio]) porCategoria[i.categoria] = (porCategoria[i.categoria] || 0) + 1;
      const relevantes = dentro.filter(d => d.nivel !== 'info');
      const restrito = relevantes.length > 0;
      let resumo;
      if (!features.length) resumo = 'Nenhuma base ambiental carregada.';
      else if (restrito) resumo = '⚠️ Ponto DENTRO de: ' + [...new Set(relevantes.map(i => i.nome))].join('; ');
      else {
        const prox = noRaio.find(i => i.nivel !== 'info');
        resumo = prox
          ? `Fora de áreas protegidas. Mais próxima: ${prox.nome} a ${fmtDist(prox.distanciaM)} (${prox.direcao}).`
          : `✅ Nenhuma restrição ambiental em ${radiusKm} km.`;
      }
      if (municipio) resumo = `${municipio.nome}: ${resumo}`;
      return { lat, lon, radiusKm, municipio, restrito, dentro, noRaio, porCategoria, resumo, basesCarregadas: camadas.slice() };
    }

    function geom(f) {
      if (f.polys.length) return f.polys.length === 1 ? { type: 'Polygon', coordinates: f.polys[0] } : { type: 'MultiPolygon', coordinates: f.polys };
      if (f.lines.length) return f.lines.length === 1 ? { type: 'LineString', coordinates: f.lines[0] } : { type: 'MultiLineString', coordinates: f.lines };
      return f.points.length === 1 ? { type: 'Point', coordinates: f.points[0] } : { type: 'MultiPoint', coordinates: f.points };
    }
    function toGeoJSON(resultado) {
      const itens = resultado ? [...resultado.dentro, ...resultado.noRaio]
        : features.map(f => ({ _f: f, nome: f.nome, categoria: f.cat.id, nivel: f.cat.nivel, cor: f.cat.cor, atributos: f.attrs }));
      return {
        type: 'FeatureCollection',
        features: itens.map(i => ({
          type: 'Feature',
          properties: { ...i.atributos, nome: i.nome, pasta: i._f.pasta, categoria: i.categoria, nivel: i.nivel, cor: i.cor, dentro: !!i.dentro, distanciaM: i.distanciaM, estimada: !!i.estimada },
          geometry: geom(i._f),
        })),
      };
    }

    return {
      loadFile, loadUrl, loadBuffer, loadText, loadGeoJSON, scan, scanAsync, usarCAR, prepararArea, toGeoJSON,
      get camadas() { return camadas.slice(); }, get total() { return features.length; },
      clear() { features.length = 0; camadas.length = 0; car.tiles.clear(); car.index = null; },
    };
  }

  function fmtDist(m) { return m < 1000 ? m + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km'; }

  return { create, CATEGORIAS: CAT, fmtDist, _internos: { parseKml, parseGeoJSON, unzipKmls, classificar, decodeXml } };
});
