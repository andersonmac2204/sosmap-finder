/*
 * Adaptador: módulo Ambiental (APA/APP/Reserva Legal/UC…) -> contrato SoSMap.registerModule.
 * Código do módulo: ../ambiental/ambiental.js (mantido pela frente ambiental), expõe window.SoSAmbiental.
 * A base do Ceará vem junto com o app (BASE_URL); o usuário ainda pode carregar KMZ/KML extras.
 */
(function () {
  if (!window.SoSAmbiental) return console.warn('[SoSMap] ambiental.js não carregado');
  const BASE_URL = '../ambiental/dados/ambiental-ce-rev40.geojson.gz';
  const CAR_URL = '../ambiental/dados/car'; // CAR em blocos: só os blocos do raio são baixados
  let carOk = false;
  const LIMITE_NO_RAIO = 50;
  const amb = SoSAmbiental.create();
  let carregando = null, erroBase = null;

  // nível do módulo -> nível visual do app
  const NIVEL_DENTRO = { alto: 'danger', medio: 'warning', info: 'info' };

  SoSMap.registerModule({
    id: 'ambiental',
    name: 'Ambiental (APA, APP, Reserva Legal…)',
    shortName: 'Ambiental',
    order: 2,
    color: '#15803d',
    accepts: '.kmz,.kml,.geojson,.gz',

    init() {
      // não bloqueia a abertura do app: a varredura espera a base se ainda estiver baixando
      carregando = amb.loadUrl(BASE_URL)
        .then(() => amb.usarCAR(CAR_URL).then(() => (carOk = true)).catch((e) => console.warn('[SoSMap] CAR indisponível', e)))
        .catch((e) => { erroBase = e.message || String(e); console.error(e); });
      return carregando;
    },

    loadFile: (file) => amb.loadFile(file),

    status() {
      if (erroBase) return 'Base do CE não carregou: ' + erroBase;
      const c = amb.camadas;
      return c.length ? `${amb.total} feições · ${c.length} camada(s)${carOk ? ' · CAR (RL/APP) por área' : ''}` : 'Carregando base do Ceará…';
    },

    async scan({ lat, lon, radiusKm }) {
      if (carregando) await carregando;
      if (!amb.total) return { items: [], summary: 'Base ambiental indisponível. ' + (erroBase || '') };
      const r = carOk ? await amb.scanAsync(lat, lon, radiusKm) : amb.scan(lat, lon, radiusKm);
      const geo = amb.toGeoJSON(r).features; // mesma ordem de [...dentro, ...noRaio]
      const lista = [...r.dentro, ...r.noRaio];
      const items = [];
      lista.forEach((it, i) => {
        if (!it.dentro && items.length >= r.dentro.length + LIMITE_NO_RAIO) return;
        const geometry = geo[i].geometry;
        const near = SoSMap.geo.distanceToGeometry(lat, lon, geometry);
        items.push({
          title: (it.dentro ? 'DENTRO: ' : '') + it.nome,
          subtitle: [it.categoriaNome, it.protecao, it.esfera, it.direcao ? 'a ' + it.direcao : ''].filter(Boolean).join(' · '),
          badge: it.sigla || it.categoria,
          level: it.dentro ? NIVEL_DENTRO[it.nivel] || 'info' : 'info',
          color: it.cor,
          lat: isFinite(near.lat) ? near.lat : lat,
          lon: isFinite(near.lon) ? near.lon : lon,
          distanceKm: it.distanciaM / 1000,
          geometry,
          details: Object.assign(
            { Categoria: it.categoriaNome, Nível: { alto: 'Restrição forte', medio: 'Exige atenção/licença', info: 'Informativo' }[it.nivel], Observação: it.obs },
            it.atributos
          ),
        });
      });
      let summary = r.resumo;
      const omitidos = r.noRaio.length - (items.length - r.dentro.length);
      if (omitidos > 0) {
        const cont = Object.entries(r.porCategoria).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
        summary += ` No raio: ${cont}. Mostrando as ${LIMITE_NO_RAIO} mais próximas.`;
      }
      // destaque: área mais grave que contém o ponto, ou a mais próxima
      const grave = items.find((it) => it.level === 'danger') || items.find((it) => it.level === 'warning' && it.distanceKm === 0);
      const mun = r.municipio ? r.municipio.nome + ': ' : '';
      let headline;
      if (grave) headline = { text: `${mun}DENTRO de ${grave.badge} – ${grave.title.replace(/^DENTRO: /, '')}`, level: grave.level, item: grave };
      else if (items.length) headline = { text: `${mun}fora de áreas protegidas. Mais próxima: ${items[0].badge} a ${(items[0].distanceKm * 1000 < 1000 ? Math.round(items[0].distanceKm * 1000) + ' m' : items[0].distanceKm.toFixed(1).replace('.', ',') + ' km')}`, level: 'ok', item: items[0] };
      else headline = { text: `${mun}nenhuma restrição em ${radiusKm} km.`, level: 'ok' };
      return { items, summary, headline };
    },
  });
})();
