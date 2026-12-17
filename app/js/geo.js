/*
 * SoSMap.geo — utilitários geográficos compartilhados pelos módulos.
 * Coordenadas sempre em graus decimais WGS84. GeoJSON usa [lon, lat].
 */
(function () {
  const R = 6371.0088; // raio médio da Terra (km)
  const toRad = (d) => (d * Math.PI) / 180;

  /** Distância em km entre dois pontos (fórmula de Haversine). */
  function haversineKm(lat1, lon1, lat2, lon2) {
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  /** Caixa envolvente [minLon, minLat, maxLon, maxLat] de um círculo. Útil para pré-filtro rápido. */
  function bboxAround(lat, lon, radiusKm) {
    const dLat = radiusKm / 111.32;
    const dLon = radiusKm / (111.32 * Math.cos(toRad(lat)));
    return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
  }

  // Projeção local plana (km) centrada no ponto de referência: precisa o bastante para raios de até ~50 km.
  function projector(lat0, lon0) {
    const kx = 111.32 * Math.cos(toRad(lat0));
    const ky = 110.574;
    return (lon, lat) => [(lon - lon0) * kx, (lat - lat0) * ky];
  }

  // Ponto mais próximo de (0,0) no segmento AB, no plano local.
  function closestOnSegment(ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? -(ax * dx + ay * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return [ax + t * dx, ay + t * dy, t];
  }

  function ringContains(ring, lon, lat) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /** true se o ponto está dentro de um Polygon/MultiPolygon GeoJSON (considera buracos). */
  function pointInGeometry(lat, lon, geom) {
    if (!geom) return false;
    if (geom.type === 'Polygon') {
      if (!ringContains(geom.coordinates[0], lon, lat)) return false;
      for (let h = 1; h < geom.coordinates.length; h++) if (ringContains(geom.coordinates[h], lon, lat)) return false;
      return true;
    }
    if (geom.type === 'MultiPolygon') return geom.coordinates.some((p) => pointInGeometry(lat, lon, { type: 'Polygon', coordinates: p }));
    if (geom.type === 'GeometryCollection') return geom.geometries.some((g) => pointInGeometry(lat, lon, g));
    return false;
  }

  /**
   * Distância (km) do ponto até a geometria GeoJSON e o ponto mais próximo nela.
   * Para polígonos, retorna 0 quando o ponto está dentro.
   * Retorno: { km, lat, lon, inside }
   */
  function distanceToGeometry(lat, lon, geom) {
    const P = projector(lat, lon);
    let best = { km: Infinity, lat: null, lon: null, inside: false };
    const kx = 111.32 * Math.cos(toRad(lat)), ky = 110.574;
    const unproject = (x, y) => [lat + y / ky, lon + x / kx];

    function visitPoint(c) {
      const [x, y] = P(c[0], c[1]);
      const d = Math.hypot(x, y);
      if (d < best.km) best = { km: d, lat: c[1], lon: c[0], inside: false };
    }
    function visitLine(coords) {
      if (coords.length === 1) return visitPoint(coords[0]);
      for (let i = 1; i < coords.length; i++) {
        const [ax, ay] = P(coords[i - 1][0], coords[i - 1][1]);
        const [bx, by] = P(coords[i][0], coords[i][1]);
        const [cx, cy] = closestOnSegment(ax, ay, bx, by);
        const d = Math.hypot(cx, cy);
        if (d < best.km) {
          const [la, lo] = unproject(cx, cy);
          best = { km: d, lat: la, lon: lo, inside: false };
        }
      }
    }
    function visit(g) {
      if (!g) return;
      switch (g.type) {
        case 'Point': return visitPoint(g.coordinates);
        case 'MultiPoint': return g.coordinates.forEach(visitPoint);
        case 'LineString': return visitLine(g.coordinates);
        case 'MultiLineString': return g.coordinates.forEach(visitLine);
        case 'Polygon':
          if (pointInGeometry(lat, lon, g)) { best = { km: 0, lat, lon, inside: true }; return; }
          return g.coordinates.forEach(visitLine);
        case 'MultiPolygon': return g.coordinates.forEach((p) => visit({ type: 'Polygon', coordinates: p }));
        case 'GeometryCollection': return g.geometries.forEach(visit);
      }
    }
    visit(geom);
    return best;
  }

  /** Caixa envolvente de uma geometria GeoJSON: [minLon, minLat, maxLon, maxLat]. */
  function geometryBbox(geom) {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    (function walk(c) {
      if (typeof c[0] === 'number') {
        if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1];
        if (c[0] > b[2]) b[2] = c[0]; if (c[1] > b[3]) b[3] = c[1];
      } else c.forEach(walk);
    })(geom.type === 'GeometryCollection' ? geom.geometries.map((g) => g.coordinates) : geom.coordinates);
    return b;
  }

  const bboxIntersects = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

  window.SoSMap = window.SoSMap || {};
  window.SoSMap.geo = { haversineKm, bboxAround, pointInGeometry, distanceToGeometry, geometryBbox, bboxIntersects };
})();
