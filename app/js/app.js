/*
 * SoSMap Finder — tela principal: mapa, GPS, raio de varredura e lista de resultados.
 */
(function () {
  const { geo } = SoSMap;
  const $ = (s) => document.querySelector(s);

  const state = {
    radiusKm: Number(localStorage.getItem('sosmap.radius')) || 1,
    gps: null,          // última posição do GPS {lat, lon, acc}
    manual: null,       // ponto escolhido manualmente {lat, lon}
    follow: true,       // mapa acompanha o GPS
    scanning: null,     // AbortController da varredura em andamento
  };

  // ---------- Mapa ----------
  const map = L.map('map', { zoomControl: false, attributionControl: true }).setView([-3.7319, -38.5267], 12); // Fortaleza
  const ruas = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; OpenStreetMap',
  }).addTo(map);
  const satelite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Imagens &copy; Esri',
  });
  L.control.layers({ Ruas: ruas, 'Satélite': satelite }, null, { position: 'topleft' }).addTo(map);
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
  map.on('dragstart', () => (state.follow = false));

  const meMarker = L.circleMarker([0, 0], { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 });
  const accCircle = L.circle([0, 0], { radius: 0, stroke: false, fillColor: '#2563eb', fillOpacity: 0.12, interactive: false });
  const manualMarker = L.marker([0, 0], { title: 'Ponto escolhido' });
  const radiusCircle = L.circle([0, 0], { radius: 0, color: '#16a34a', weight: 2, dashArray: '6 6', fillOpacity: 0.04, interactive: false });
  const resultLayer = L.featureGroup().addTo(map);

  // Ponto usado na varredura: o escolhido manualmente ou, se não houver, o GPS.
  const scanPoint = () => state.manual || state.gps;

  function refreshRadius() {
    const p = scanPoint();
    if (!p) return;
    radiusCircle.setLatLng([p.lat, p.lon]).setRadius(state.radiusKm * 1000);
    if (!map.hasLayer(radiusCircle)) radiusCircle.addTo(map);
    const fonte = state.manual
      ? 'Ponto escolhido no mapa — <a href="#" id="use-gps">voltar ao GPS</a>'
      : `GPS (precisão ~${Math.round(state.gps.acc)} m)`;
    $('#point-info').innerHTML = `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)} · ${fonte}`;
    const back = $('#use-gps');
    if (back) back.onclick = (e) => { e.preventDefault(); clearManual(); };
  }

  // ---------- GPS ----------
  function setGpsStatus(cls, text) {
    const el = $('#gps-status');
    el.className = 'gps-status ' + cls;
    el.textContent = text;
  }
  if ('geolocation' in navigator) {
    navigator.geolocation.watchPosition(
      (pos) => {
        const first = !state.gps;
        state.gps = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy };
        meMarker.setLatLng([state.gps.lat, state.gps.lon]).addTo(map);
        accCircle.setLatLng([state.gps.lat, state.gps.lon]).setRadius(state.gps.acc).addTo(map);
        setGpsStatus(state.gps.acc <= 50 ? 'ok' : 'weak', `GPS ±${Math.round(state.gps.acc)} m`);
        if (first) map.setView([state.gps.lat, state.gps.lon], 15);
        else if (state.follow && !state.manual) map.panTo([state.gps.lat, state.gps.lon]);
        refreshRadius();
      },
      (err) => {
        const msg = { 1: 'GPS negado', 2: 'GPS indisponível', 3: 'GPS sem sinal' }[err.code] || 'GPS erro';
        setGpsStatus('err', msg);
        if (err.code === 1) toast('Permita o acesso à localização nas configurações do navegador. Você ainda pode tocar e segurar no mapa para escolher um ponto.');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
  } else {
    setGpsStatus('err', 'Sem GPS');
  }

  $('#btn-locate').onclick = () => {
    clearManual();
    state.follow = true;
    if (state.gps) map.setView([state.gps.lat, state.gps.lon], Math.max(map.getZoom(), 15));
    else toast('Aguardando sinal do GPS…');
  };

  // Toque longo (ou clique direito) no mapa: escolher ponto manualmente
  map.on('contextmenu', (e) => {
    state.manual = { lat: e.latlng.lat, lon: e.latlng.lng };
    state.follow = false;
    manualMarker.setLatLng(e.latlng).addTo(map);
    refreshRadius();
    toast('Ponto escolhido. Toque em "Varrer área".');
  });
  function clearManual() {
    state.manual = null;
    map.removeLayer(manualMarker);
    refreshRadius();
  }

  // ---------- Raio ----------
  document.querySelectorAll('.radius-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.km) === state.radiusKm);
    btn.onclick = () => {
      state.radiusKm = Number(btn.dataset.km);
      localStorage.setItem('sosmap.radius', state.radiusKm);
      document.querySelectorAll('.radius-btn').forEach((b) => b.classList.toggle('active', b === btn));
      refreshRadius();
      const p = scanPoint();
      if (p) map.fitBounds(radiusCircle.getBounds(), { padding: [10, 10] });
    };
  });

  // ---------- Varredura ----------
  $('#btn-scan').onclick = runScan;

  async function runScan() {
    const p = scanPoint();
    if (!p) return toast('Ainda sem localização. Aguarde o GPS ou toque e segure no mapa.');
    const mods = SoSMap.getModules().filter((m) => m.enabled);
    if (!mods.length) return toast('Nenhum módulo de varredura instalado ainda.');

    if (state.scanning) state.scanning.abort();
    const ctrl = (state.scanning = new AbortController());
    const btn = $('#btn-scan');
    btn.disabled = true;
    btn.textContent = 'Varrendo…';
    resultLayer.clearLayers();
    $('#results').innerHTML = '';
    map.fitBounds(radiusCircle.getBounds(), { padding: [10, 10] });

    try {
      await SoSMap.scanAll({ lat: p.lat, lon: p.lon, radiusKm: state.radiusKm, signal: ctrl.signal }, (entry) => {
        if (ctrl.signal.aborted) return;
        renderGroup(entry);
      });
    } catch (e) {
      if (e.name !== 'AbortError') toast('Erro na varredura: ' + e.message);
    } finally {
      if (state.scanning === ctrl) {
        state.scanning = null;
        btn.disabled = false;
        btn.textContent = 'Varrer área';
        renderBases(); // atualiza status (ex.: blocos baixados)
      }
    }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const fmtKm = (km) => (km === 0 ? 'aqui' : km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(2).replace('.', ',') + ' km');

  function popupHtml(it) {
    const rows = Object.entries(it.details || {})
      .filter(([, v]) => v !== '' && v != null)
      .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`)
      .join('');
    const nav = `https://www.google.com/maps/dir/?api=1&destination=${it.lat},${it.lon}`;
    return `<div class="popup"><h4>${esc(it.title)}</h4>${it.subtitle ? `<div>${esc(it.subtitle)}</div>` : ''}
      ${it.details && 'Distância' in it.details ? '' : `<div><b>Distância:</b> ${fmtKm(it.distanceKm)}</div>`}
      ${rows ? `<table>${rows}</table>` : ''}
      <a class="nav" href="${nav}" target="_blank" rel="noopener">Como chegar ↗</a></div>`;
  }

  function renderGroup({ module: mod, result, error, ms }) {
    const box = document.createElement('div');
    box.className = 'group';
    const n = result ? result.items.length : 0;
    box.innerHTML = `<div class="group-head"><span class="dot" style="background:${esc(mod.color)}"></span>${esc(mod.name)}
      <span class="count">${error ? 'erro' : n + ' encontrado(s)'}${ms != null ? ' · ' + ms + ' ms' : ''}</span></div>`;

    if (error) {
      box.insertAdjacentHTML('beforeend', `<div class="group-error">${esc(error)}</div>`);
    } else {
      if (result.summary) box.insertAdjacentHTML('beforeend', `<div class="group-summary">${esc(result.summary)}</div>`);
      if (!n) box.insertAdjacentHTML('beforeend', `<div class="empty">Nada encontrado neste raio.</div>`);
      result.items.forEach((it) => {
        const layer = drawItem(mod, it);
        const row = document.createElement('div');
        row.className = 'item lvl-' + (it.level || 'info');
        row.innerHTML = `<div class="main"><div class="title">${it.badge ? `<span class="badge">${esc(it.badge)}</span>` : ''}${esc(it.title)}</div>
          ${it.subtitle ? `<div class="sub">${esc(it.subtitle)}</div>` : ''}</div><div class="dist">${fmtKm(it.distanceKm)}</div>`;
        row.onclick = () => {
          $('#panel').classList.remove('expanded');
          setTimeout(() => map.invalidateSize(), 220);
          if (layer.getBounds && it.geometry && it.geometry.type !== 'Point' && it.distanceKm > 0) map.fitBounds(layer.getBounds(), { maxZoom: 17 });
          else map.setView([it.lat, it.lon], Math.max(map.getZoom(), 16));
          layer.openPopup ? layer.openPopup([it.lat, it.lon]) : null;
        };
        box.appendChild(row);
      });
    }
    // Grupos com alerta (warning/danger) sobem para o topo da lista
    const results = $('#results');
    const urgent = result && result.items.some((it) => it.level === 'danger' || it.level === 'warning');
    urgent ? results.prepend(box) : results.appendChild(box);
  }

  function drawItem(mod, it) {
    const color = it.level === 'danger' ? '#dc2626' : it.level === 'warning' ? '#d97706' : it.color || mod.color;
    let layer;
    if (it.geometry && it.geometry.type !== 'Point') {
      layer = L.geoJSON(it.geometry, {
        style: { color, weight: 3, opacity: 0.9, fillOpacity: 0.15 },
      });
      // marcador no ponto mais próximo, para ficar fácil de tocar
      L.circleMarker([it.lat, it.lon], { radius: 6, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 })
        .bindPopup(popupHtml(it)).addTo(resultLayer);
    } else {
      layer = L.circleMarker([it.lat, it.lon], { radius: 7, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 });
    }
    layer.bindPopup(popupHtml(it));
    layer.addTo(resultLayer);
    return layer;
  }

  // ---------- Painel / bases ----------
  $('#panel-handle').onclick = () => {
    $('#panel').classList.toggle('expanded');
    setTimeout(() => map.invalidateSize(), 220);
  };

  function renderBases() {
    const list = $('#bases-list');
    const mods = SoSMap.getModules();
    if (!mods.length) return (list.innerHTML = '<div class="empty">Nenhum módulo instalado.</div>');
    list.innerHTML = '';
    mods.forEach((mod) => {
      const row = document.createElement('div');
      row.className = 'base-row';
      const status = mod.lastError ? 'Erro: ' + mod.lastError : mod.status ? mod.status() : '';
      row.innerHTML = `<input type="checkbox" ${mod.enabled ? 'checked' : ''} aria-label="Ativar ${esc(mod.name)}">
        <div class="name">${esc(mod.name)}<div class="status">${esc(status)}</div></div>`;
      row.querySelector('input[type=checkbox]').onchange = (e) => (mod.enabled = e.target.checked);
      if (mod.loadFile) {
        const label = document.createElement('label');
        label.innerHTML = `Carregar<input type="file" accept="${esc(mod.accepts || '.kmz,.kml')}" multiple>`;
        label.querySelector('input').onchange = async (e) => {
          for (const f of e.target.files) {
            try {
              toast('Lendo ' + f.name + '…');
              await SoSMap.addFileToModule(mod, f);
              mod.lastError = null;
              toast(f.name + ' carregado.');
            } catch (err) {
              mod.lastError = err.message || String(err);
              toast('Falha ao ler ' + f.name + ': ' + mod.lastError);
            }
          }
          renderBases();
        };
        row.appendChild(label);
      }
      list.appendChild(row);
    });
  }

  let toastTimer;
  function toast(msg) {
    let el = $('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), 2500);
  }
  SoSMap.toast = toast;

  // ---------- Início ----------
  $('#results').innerHTML = '<div class="empty">Escolha o raio e toque em "Varrer área".</div>';
  // Módulos ES (type="module") terminam de registrar antes do DOMContentLoaded.
  document.addEventListener('DOMContentLoaded', () => {
    renderBases();
    SoSMap.initModules(() => renderBases());
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW não registrado', e));
  }
})();
