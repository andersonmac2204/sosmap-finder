/*
 * Módulo de DEMONSTRAÇÃO — só aparece com ?demo=1 na URL.
 * Gera pontos e um polígono fictícios ao redor do usuário para testar a tela.
 * Serve também de exemplo de como escrever um módulo (ver MODULOS.md).
 */
(function () {
  if (!/[?&]demo=1\b/.test(location.search)) return;

  SoSMap.registerModule({
    id: 'demo',
    name: 'Demonstração',
    color: '#7c3aed',

    async scan({ lat, lon, radiusKm }) {
      const items = [];
      for (let i = 0; i < 6; i++) {
        const r = (radiusKm * (i + 1)) / 7;
        const ang = i * 1.1;
        const pLat = lat + (r / 111.32) * Math.sin(ang);
        const pLon = lon + (r / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.cos(ang);
        items.push({
          id: 'demo-' + i,
          title: 'Poste fictício ' + (i + 1),
          subtitle: 'Alimentador DEMO-0' + (i % 3 + 1),
          lat: pLat,
          lon: pLon,
          badge: 'Poste',
          details: { Alimentador: 'DEMO-0' + (i % 3 + 1), Tensão: '13,8 kV', Observação: 'Dado de teste' },
        });
      }
      // Um polígono fictício cobrindo o ponto, para testar o alerta "dentro de área"
      const d = 0.004;
      items.push({
        id: 'demo-area',
        title: 'Área fictícia de proteção',
        subtitle: 'Você está dentro desta área',
        lat, lon, distanceKm: 0,
        level: 'danger',
        badge: 'APA',
        geometry: { type: 'Polygon', coordinates: [[[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]] },
        details: { Categoria: 'APA (teste)', Fonte: 'Demonstração' },
      });
      return { items, summary: 'Dados fictícios para teste da interface.' };
    },
  });
})();
