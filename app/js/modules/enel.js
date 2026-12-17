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

const IGNORAR = new Set(['name', 'Nome', 'Observação', 'Alimentador', 'Potência (kVA)', 'Afetação', 'Tipo']);

SoSMap.registerModule({
  id: 'enel',
  name: 'Rede ENEL (alimentadores)',
  shortName: 'Rede ENEL',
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
    if (meta) await tiles.ensure(lat, lon, radiusKm);
    if (!index.size) return { items: [], summary: 'Base da ENEL indisponível. ' + (erroBase || '') };
    const r = index.scan(lat, lon, radiusKm, { limit: 100 });
    const items = r.items.map((it) => {
      const p = it.properties || {};
      const dist = formatDistance(it.distanceM, it.bearingDeg);
      const details = { Alimentador: p.Alimentador, 'Distância': dist, Nome: it.name, 'Potência (kVA)': p['Potência (kVA)'], 'Afetação': p['Afetação'], Tipo: p.Tipo };
      for (const [k, v] of Object.entries(p)) if (!IGNORAR.has(k)) details[k] = v;
      return {
        title: p.Alimentador ? `${p.Alimentador} · ${it.name}` : it.name || '(sem nome)',
        subtitle: dist,
        badge: p.Tipo, // siglas como vêm na base (Tramo, DMUM, CD, RT)
        lat: it.nearest.lat,
        lon: it.nearest.lon,
        distanceKm: it.inside ? 0 : it.distanceM / 1000,
        geometry: it.geometry,
        details,
      };
    });
    const first = items[0];
    const headline = first
      ? { text: `${first.details.Alimentador || first.title} a ${first.subtitle}`, level: 'info', item: first }
      : { text: `Nenhum alimentador em ${radiusKm} km.`, level: 'warning' };
    const summary = items.length ? `${items.length} alimentador(es) em ${radiusKm} km, do mais próximo ao mais distante.` : undefined;
    return { items, summary, headline };
  },
});
