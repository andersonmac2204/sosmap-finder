/*
 * Adaptador: módulo ENEL (rede MT, alimentadores) -> contrato SoSMap.registerModule.
 * Código do módulo: ../../../enel/src/ (mantido pela frente ENEL).
 * A base real vem em blocos (../dados/enel/): só os blocos do raio são baixados.
 */
import { createCircuitIndex, createTileLoader, formatDistance } from '../../../enel/src/enel-circuits.js';

const TILES_URL = '../dados/enel/';
// groupBy: um resultado por alimentador (o ponto mais próximo dele); senão viram milhares de trechos
const index = createCircuitIndex({ groupBy: 'Alimentador' });
const tiles = createTileLoader(index, TILES_URL);
const arquivos = [];
let meta = null, erroBase = null;

// Os dois módulos (alimentadores e equipamentos) varrem ao mesmo tempo: as cargas de blocos
// são enfileiradas para o segundo esperar o primeiro terminar (senão vê o índice ainda vazio).
let fila = Promise.resolve();
function ensureArea(lat, lon, radiusKm) {
  const run = fila.then(() => tiles.ensure(lat, lon, radiusKm));
  fila = run.catch(() => {});
  return run;
}

const IGNORAR = new Set(['name', 'Nome', 'Observação', 'Alimentador', 'Potência (kVA)', 'Afetação', 'Tipo']);

/** Converte um resultado do índice ENEL no formato de item do app. */
function toItem(it, equip = false) {
  const p = it.properties || {};
  const dist = formatDistance(it.distanceM, it.bearingDeg);
  const details = { Alimentador: p.Alimentador, 'Distância': dist, Nome: it.name, 'Potência (kVA)': p['Potência (kVA)'], 'Afetação': p['Afetação'], Tipo: p.Tipo };
  for (const [k, v] of Object.entries(p)) if (!IGNORAR.has(k)) details[k] = v;
  const tipo = p.Tipo || it.type;
  return {
    title: equip ? it.name || '(sem nome)' : p.Alimentador ? `${p.Alimentador} · ${it.name}` : it.name || '(sem nome)',
    subtitle: equip ? equipLine(p, dist) : dist,
    badge: tipo, // siglas como vêm na base (Tramo, DMUM, CD, RT)
    facet: tipo,
    lat: it.nearest.lat,
    lon: it.nearest.lon,
    distanceKm: it.inside ? 0 : it.distanceM / 1000,
    geometry: it.geometry && it.geometry.type !== 'Point' ? it.geometry : undefined,
    details,
    color: equip ? COR_TIPO[tipo] : undefined,
    size: equip && tipo === 'CD' ? 9 : undefined,
    nav: equip, // botão de rota direto na lista
  };
}

// CD (transformador) é a referência dos projetos: cor e marcador próprios, potência e clientes na 1ª linha
const COR_TIPO = { CD: '#ea580c', DMUM: '#7c3aed', RT: '#0891b2' };
function equipLine(p, dist) {
  const kva = p['Potência (kVA)'] && !/not disp/i.test(p['Potência (kVA)']) ? p['Potência (kVA)'].replace(/,00$/, '') + ' kVA' : '';
  const cli = p['Afetação'] ? p['Afetação'].replace(/Clientes?/i, 'clientes') : '';
  return [kva, cli, p.Alimentador && 'Alim. ' + p.Alimentador, dist].filter(Boolean).join(' · ');
}

SoSMap.registerModule({
  id: 'enel',
  name: 'Rede ENEL (alimentadores)',
  shortName: 'Alimentadores',
  order: 1,
  color: '#e4007c',
  accepts: '.kmz,.kml,.geojson,.json',

  async init() {
    try { meta = await tiles.getMeta(); } catch (e) { erroBase = e.message || String(e); }
  },

  // arquivo extra opcional (KMZ/KML/GeoJSON) escolhido pelo usuário
  async loadFile(file) {
    await index.loadFile(file, file.name);
    if (!arquivos.includes(file.name)) arquivos.push(file.name);
  },

  status() {
    const partes = [];
    if (meta) partes.push(`Base ENEL CE: ${meta.alimentadores || '?'} alimentadores, ${tiles.loaded.length} bloco(s) no aparelho`);
    else if (erroBase) partes.push('Base ENEL indisponível: ' + erroBase);
    if (arquivos.length) partes.push(arquivos.join(', '));
    return partes.join(' · ') || 'Carregando…';
  },

  async scan({ lat, lon, radiusKm }) {
    if (meta) await ensureArea(lat, lon, radiusKm);
    if (!index.size) return { items: [], summary: 'Base da ENEL indisponível. ' + (erroBase || '') };
    const r = index.scan(lat, lon, radiusKm, { limit: 100 });
    const items = r.items.map((it) => toItem(it));
    const first = items[0];
    const headline = first
      ? { text: `${first.details.Alimentador || first.title} a ${first.subtitle}`, level: 'info', item: first }
      : { text: `Nenhum alimentador em ${radiusKm} km.`, level: 'warning' };
    const summary = items.length ? `${items.length} alimentador(es) em ${radiusKm} km, do mais próximo ao mais distante.` : undefined;
    return { items, summary, headline };
  },
});

// Equipamentos (CD, DMUM, RT…): todos os itens do raio, sem agrupar por alimentador e sem trechos de linha.
const LIMITE_EQUIP = 2000;
SoSMap.registerModule({
  id: 'enel-equip',
  name: 'Rede ENEL (equipamentos)',
  shortName: 'Equipamentos',
  order: 1.5,
  color: '#9d174d',

  async scan({ lat, lon, radiusKm }) {
    if (meta) await ensureArea(lat, lon, radiusKm);
    if (!index.size) return { items: [], summary: 'Base da ENEL indisponível.' };
    const r = index.scan(lat, lon, radiusKm, { groupBy: null, excludeTypes: ['Tramo'], limit: LIMITE_EQUIP });
    const items = r.items.map((it) => toItem(it, true));
    const counts = Object.entries(r.countsByType || {}).filter(([t]) => t !== 'Tramo')
      .sort((a, b) => (b[0] === 'CD') - (a[0] === 'CD') || b[1] - a[1]); // CD primeiro
    const facets = counts.map(([value, count]) => ({ value, label: value, count, color: COR_TIPO[value] }));
    const total = counts.reduce((a, [, n]) => a + n, 0);
    // destaque: o mais próximo de cada tipo
    const prox = {};
    for (const it of items) if (!prox[it.facet]) prox[it.facet] = it;
    const fmt = (it) => (it.distanceKm < 1 ? Math.round(it.distanceKm * 1000) + ' m' : it.distanceKm.toFixed(1).replace('.', ',') + ' km');
    const cd = prox.CD;
    const headline = cd
      ? { text: `CD ${cd.title} a ${fmt(cd)}` + (cd.details['Potência (kVA)'] && !/not disp/i.test(cd.details['Potência (kVA)']) ? ` · ${cd.details['Potência (kVA)'].replace(/,00$/, '')} kVA` : ''), level: 'info', item: cd }
      : items.length
      ? { text: Object.values(prox).sort((a, b) => a.distanceKm - b.distanceKm).slice(0, 3).map((it) => `${it.facet} a ${fmt(it)}`).join(' · '), level: 'info', item: items[0] }
      : { text: `Nenhum equipamento em ${radiusKm} km.`, level: 'warning' };
    const summary = `${total} equipamento(s) em ${radiusKm} km` + (total > items.length ? `, mostrando os ${items.length} mais próximos.` : '.');
    return { items, summary, headline, facets, defaultFacet: prox.CD ? 'CD' : null };
  },
});
