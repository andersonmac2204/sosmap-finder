/*
 * SoSMap Finder — tela principal: mapa, GPS, raio de varredura, resumo, abas de resultados,
 * compartilhamento e relatório.
 */
(function () {
  const $ = (s) => document.querySelector(s);

  const state = {
    radiusKm: Number(localStorage.getItem('sosmap.radius')) || 1,
    gps: null,          // última posição do GPS {lat, lon, acc}
    manual: null,       // ponto escolhido manualmente {lat, lon}
    follow: true,       // mapa acompanha o GPS
    scanning: null,     // AbortController da varredura em andamento
    scan: null,         // última varredura { lat, lon, radiusKm, at, entries: Map(id -> entry) }
    tab: null,          // aba ativa (id do módulo)
    facet: {},          // filtro (chip) escolhido por módulo, ex.: { 'enel-equip': 'CD' }
  };

  // ---------- Mapa ----------
  // preferCanvas: desenha linhas/polígonos num canvas só (bem mais leve em celular simples)
  // tolerance: área de toque maior para o dedo
  const map = L.map('map', { zoomControl: false, preferCanvas: true, renderer: L.canvas({ tolerance: 10 }), tap: false }).setView([-3.7319, -38.5267], 12);
  const ruas = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; OpenStreetMap', crossOrigin: '', // CORS: permite guardar no cache sem inflar o espaço
  });
  const satelite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Imagens &copy; Esri', crossOrigin: '',
  });
  const camadas = L.control.layers({ 'Ruas (online)': ruas, 'Satélite': satelite }, null, { position: 'topleft' }).addTo(map);
  // Mapa offline do Ceará (se já foi baixado): passa a ser o mapa padrão
  let mapaOff = null;
  function ativarMapaOffline() {
    if (mapaOff) { camadas.removeLayer(mapaOff); if (map.hasLayer(mapaOff)) map.removeLayer(mapaOff); }
    mapaOff = SoSMap.offline && SoSMap.offline.mapaLayer();
    if (!mapaOff) { if (!map.hasLayer(satelite)) ruas.addTo(map); return; }
    camadas.addBaseLayer(mapaOff, 'Ruas (offline)');
    if (!map.hasLayer(satelite)) { map.removeLayer(ruas); mapaOff.addTo(map); }
  }
  map.removeLayer(ruas);
  ativarMapaOffline();
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
  map.on('dragstart', () => (state.follow = false));
  SoSMap.map = map;

  const meMarker = L.circleMarker([0, 0], { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1, interactive: false });
  const accCircle = L.circle([0, 0], { radius: 0, stroke: false, fillColor: '#2563eb', fillOpacity: 0.12, interactive: false });
  const manualMarker = L.marker([0, 0], { title: 'Ponto escolhido', interactive: false });
  const radiusCircle = L.circle([0, 0], { radius: 0, color: '#16a34a', weight: 2, dashArray: '6 6', fillOpacity: 0.04, interactive: false });
  const resultLayer = L.featureGroup().addTo(map);

  const scanPoint = () => state.manual || state.gps;

  function refreshRadius() {
    const p = scanPoint();
    if (!p) return;
    radiusCircle.setLatLng([p.lat, p.lon]).setRadius(state.radiusKm * 1000);
    if (!map.hasLayer(radiusCircle)) radiusCircle.addTo(map);
    const fonte = state.manual
      ? 'ponto escolhido no mapa · <a href="#" id="use-gps">voltar ao GPS</a>'
      : `GPS ±${Math.round(state.gps.acc)} m`;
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
        else if (state.follow && !state.manual) map.panTo([state.gps.lat, state.gps.lon], { animate: false });
        refreshRadius();
      },
      (err) => {
        const msg = { 1: 'GPS negado', 2: 'GPS indisponível', 3: 'GPS sem sinal' }[err.code] || 'GPS erro';
        setGpsStatus('err', msg);
        if (err.code === 1) toast('Permita a localização nas configurações do navegador. Você ainda pode tocar e segurar no mapa para escolher um ponto.');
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
      if (scanPoint()) map.fitBounds(radiusCircle.getBounds(), { padding: [10, 10] });
    };
  });

  // ---------- Painel (recolher/expandir) ----------
  function setExpanded(on) {
    const panel = $('#panel');
    if (panel.classList.contains('expanded') === on) return;
    panel.classList.toggle('expanded', on);
    setTimeout(() => map.invalidateSize({ pan: false }), 230);
  }
  $('#panel-handle').onclick = () => setExpanded(!$('#panel').classList.contains('expanded'));

  // ---------- Varredura ----------
  $('#btn-scan').onclick = runScan;

  async function runScan() {
    const p = scanPoint();
    if (!p) return toast('Ainda sem localização. Aguarde o GPS ou toque e segure no mapa.');
    const mods = SoSMap.getModules().filter((m) => m.enabled);
    if (!mods.length) return toast('Nenhum módulo de varredura ativo.');

    if (state.scanning) state.scanning.abort();
    const ctrl = (state.scanning = new AbortController());
    const btn = $('#btn-scan');
    btn.disabled = true;
    btn.textContent = 'Varrendo…';
    closePopup();
    resultLayer.clearLayers();
    state.facet = {};
    state.scan = { lat: p.lat, lon: p.lon, radiusKm: state.radiusKm, at: new Date(), entries: new Map(), order: mods.map((m) => m.id) };
    if (!state.tab || !mods.some((m) => m.id === state.tab)) state.tab = mods[0].id;
    renderAll();
    map.fitBounds(radiusCircle.getBounds(), { padding: [10, 10] });

    try {
      await SoSMap.scanAll({ lat: p.lat, lon: p.lon, radiusKm: state.radiusKm, signal: ctrl.signal }, (entry) => {
        if (ctrl.signal.aborted) return;
        if (entry.result && entry.result.defaultFacet && !(entry.module.id in state.facet)) state.facet[entry.module.id] = entry.result.defaultFacet;
        entry.result && entry.result.items.forEach((it, i) => (it._i = i));
        entry.layer = drawEntry(entry);
        state.scan.entries.set(entry.module.id, entry);
        renderAll();
      });
    } catch (e) {
      if (e.name !== 'AbortError') toast('Erro na varredura: ' + e.message);
    } finally {
      if (state.scanning === ctrl) {
        state.scanning = null;
        btn.disabled = false;
        btn.textContent = 'Varrer área';
        renderBases();
      }
    }
  }

  // ---------- Helpers ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const fmtKm = (km) => (km === 0 ? 'aqui' : km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(2).replace('.', ',') + ' km');
  const navUrl = (lat, lon) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
  const shortName = (mod) => mod.shortName || mod.name;
  const clip = (v, n) => { const t = String(v); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

  /** Linha de destaque de um módulo: result.headline do módulo, ou montada a partir dos itens. */
  function headlineOf(entry) {
    if (entry.error) return { text: 'Erro: ' + entry.error, level: 'warning' };
    const r = entry.result;
    if (r.headline) return r.headline;
    const it = r.items[0];
    if (!it) return { text: r.summary || 'Nada encontrado no raio.', level: 'info' };
    return { text: `Mais próximo: ${it.title} · ${fmtKm(it.distanceKm)}`, level: it.level || 'info', item: it };
  }

  // ---------- Popup (um só, com proteção contra toque duplo) ----------
  // No Android um toque pode gerar dois cliques; o popup padrão do Leaflet alterna (abre/fecha).
  // Aqui o popup é único e reabrir o mesmo item em seguida é ignorado.
  const popup = L.popup({ autoPanPadding: [12, 12], maxWidth: 260, maxHeight: 200 });
  let lastPopup = { it: null, t: 0 };
  function showPopup(it) {
    const now = Date.now();
    if (lastPopup.it === it && now - lastPopup.t < 700 && map.hasLayer(popup)) return;
    lastPopup = { it, t: now };
    popup.setLatLng([it.lat, it.lon]).setContent(popupHtml(it)).openOn(map);
    markSelected(it);
  }
  function closePopup() { map.closePopup(popup); }
  map.on('popupclose', () => markSelected(null));

  function popupHtml(it) {
    const rows = Object.entries(it.details || {})
      .filter(([, v]) => v !== '' && v != null)
      .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(clip(v, 160))}</td></tr>`)
      .join('');
    return `<div class="popup"><h4>${esc(it.title)}</h4>${it.subtitle ? `<div class="sub">${esc(it.subtitle)}</div>` : ''}
      ${it.details && 'Distância' in it.details ? '' : `<div><b>Distância:</b> ${fmtKm(it.distanceKm)}</div>`}
      ${rows ? `<table>${rows}</table>` : ''}
      <a class="nav" href="${navUrl(it.lat, it.lon)}" target="_blank" rel="noopener">Como chegar ↗</a></div>`;
  }

  /** Itens da aba, respeitando o chip de filtro escolhido. */
  function visibleItems(entry) {
    if (!entry || !entry.result) return [];
    const f = state.facet[entry.module.id];
    return f ? entry.result.items.filter((it) => it.facet === f) : entry.result.items;
  }

  function drawEntry(entry) {
    const group = L.featureGroup();
    if (entry.error) return group;
    const mod = entry.module;
    // do mais longe para o mais perto: os mais próximos ficam por cima
    const vis = visibleItems(entry);
    const dense = vis.length > 150; // muitos pontos: marcadores menores
    vis.slice().reverse().forEach((it) => {
      const color = it.level === 'danger' ? '#dc2626' : it.level === 'warning' ? '#d97706' : it.color || mod.color;
      const onTap = (e) => { L.DomEvent.stop(e); showPopup(it); };
      if (it.geometry && it.geometry.type !== 'Point') {
        const area = /Polygon/.test(it.geometry.type);
        L.geoJSON(it.geometry, {
          style: { color, weight: area ? 2 : 3, opacity: 0.85, fillOpacity: area ? 0.12 : 0 },
          // polígonos grandes não capturam toque (senão qualquer toque no mapa abre um popup)
          interactive: !area,
        }).on('click', onTap).addTo(group);
      }
      L.circleMarker([it.lat, it.lon], { radius: dense ? (it.size ? 5 : 4) : it.size || 7, color: '#fff', weight: dense ? 1 : 2, fillColor: color, fillOpacity: 1 })
        .on('click', onTap).addTo(group);
    });
    if (entry.module.id === state.tab) group.addTo(resultLayer);
    return group;
  }

  /** No mapa fica só a camada da aba ativa (evita misturar milhares de pontos de temas diferentes). */
  function showTabLayer() {
    resultLayer.clearLayers();
    const e = state.scan && state.scan.entries.get(state.tab);
    if (e && e.layer) resultLayer.addLayer(e.layer);
  }

  // ---------- Resumo + abas + lista ----------
  function renderAll() {
    renderSummary();
    renderTabs();
    renderList();
  }

  function orderedEntries() {
    const s = state.scan;
    return s ? s.order.map((id) => s.entries.get(id)).filter(Boolean) : [];
  }

  function renderSummary() {
    const box = $('#summary');
    const s = state.scan;
    if (!s) return (box.hidden = true);
    box.hidden = false;
    const mods = SoSMap.getModules().filter((m) => s.order.includes(m.id));
    const rows = mods.map((mod) => {
      const entry = s.entries.get(mod.id);
      if (!entry) return `<div class="sum-row lvl-pending"><span class="dot" style="background:${esc(mod.color)}"></span><div class="sum-text"><b>${esc(shortName(mod))}</b> · buscando…</div></div>`;
      const h = headlineOf(entry);
      const go = h.item ? ` sum-go" data-mod="${esc(mod.id)}` : '';
      return `<div class="sum-row lvl-${esc(h.level || 'info')}${go}"><span class="dot" style="background:${esc(mod.color)}"></span>
        <div class="sum-text"><b>${esc(shortName(mod))}</b> · ${esc(h.text)}</div>${h.item ? '<span class="chev">›</span>' : ''}</div>`;
    }).join('');
    const done = s.entries.size === s.order.length;
    box.innerHTML = rows + (done ? `<div class="sum-actions">
        <button id="btn-share" class="act">Compartilhar</button>
        <button id="btn-report" class="act">Relatório PDF</button></div>` : '');
    box.querySelectorAll('.sum-go').forEach((b) => (b.onclick = () => {
      const h = headlineOf(s.entries.get(b.dataset.mod));
      if (!h.item) return;
      if (state.tab !== b.dataset.mod) {
        state.tab = b.dataset.mod;
        const e = s.entries.get(state.tab);
        if (e.result && e.result.facets && h.item.facet && state.facet[state.tab] && state.facet[state.tab] !== h.item.facet) {
          state.facet[state.tab] = null; // garante que o item apareça
          e.layer = drawEntry(e);
        }
        showTabLayer();
        renderTabs();
        renderList();
      }
      focusItem(h.item);
    }));
    if (done) {
      $('#btn-share').onclick = share;
      $('#btn-report').onclick = report;
    }
  }

  function renderTabs() {
    const nav = $('#tabs');
    const s = state.scan;
    if (!s) return (nav.hidden = true);
    nav.hidden = false;
    const mods = SoSMap.getModules().filter((m) => s.order.includes(m.id));
    nav.innerHTML = mods.map((mod) => {
      const e = s.entries.get(mod.id);
      const n = !e ? '…' : e.error ? '!' : e.result.items.length;
      const alert = e && e.result && e.result.items.some((it) => it.level === 'danger') ? ' alert' : '';
      return `<button role="tab" class="tab${mod.id === state.tab ? ' active' : ''}${alert}" data-mod="${esc(mod.id)}">${esc(shortName(mod))} <span class="n">${n}</span></button>`;
    }).join('');
    nav.querySelectorAll('.tab').forEach((b) => (b.onclick = () => {
      state.tab = b.dataset.mod;
      closePopup();
      showTabLayer();
      renderTabs();
      renderList();
      $('#results').scrollTop = 0;
    }));
  }

  function renderList() {
    const box = $('#results');
    const s = state.scan;
    if (!s) return (box.innerHTML = '<div class="empty">Escolha o raio e toque em "Varrer área".</div>');
    const entry = s.entries.get(state.tab);
    if (!entry) return (box.innerHTML = '<div class="empty">Buscando…</div>');
    if (entry.error) return (box.innerHTML = `<div class="group-error">${esc(entry.error)}</div>`);
    const r = entry.result;
    const MAX_ROWS = 200;
    const vis = visibleItems(entry);
    let html = r.summary ? `<div class="group-summary">${esc(r.summary)}</div>` : '';
    if (r.facets && r.facets.length) {
      const f = state.facet[entry.module.id] || null;
      const chip = (value, label, count, color) => `<button class="chip${(f || null) === value ? ' on' : ''}" data-f="${esc(value || '')}"${color ? ` style="--c:${esc(color)}"` : ''}>${esc(label)} <span>${count}</span></button>`;
      html += `<div class="chips">${chip(null, 'Todos', r.facets.reduce((a, x) => a + x.count, 0))}${r.facets.map((x) => chip(x.value, x.label, x.count, x.color)).join('')}</div>`;
    }
    if (!vis.length) html += '<div class="empty">Nada encontrado neste raio.</div>';
    html += vis.slice(0, MAX_ROWS).map((it) => `<div class="item lvl-${esc(it.level || 'info')}" data-i="${it._i}">
        <div class="main"><div class="title">${it.badge ? `<span class="badge"${it.color ? ` style="background:${esc(it.color)};color:#fff"` : ''}>${esc(it.badge)}</span>` : ''}${esc(it.title)}</div>
        ${it.subtitle ? `<div class="sub">${esc(it.subtitle)}</div>` : ''}</div>
        <div class="side"><div class="dist">${fmtKm(it.distanceKm)}</div>${it.nav ? `<a class="row-nav" href="${navUrl(it.lat, it.lon)}" target="_blank" rel="noopener">Rota ↗</a>` : ''}</div></div>`).join('');
    html += `<div class="list-foot">${vis.length > MAX_ROWS ? `Mostrando ${MAX_ROWS} de ${vis.length} (todos estão no mapa) · ` : `${vis.length} item(ns) · `}${entry.ms} ms</div>`;
    box.innerHTML = html;
    box.querySelectorAll('.item').forEach((row) => (row.onclick = (e) => {
      if (e.target.closest('.row-nav')) return; // o link de rota abre o Maps sem mexer no mapa
      focusItem(r.items[Number(row.dataset.i)]);
    }));
    box.querySelectorAll('.chip').forEach((c) => (c.onclick = () => {
      state.facet[entry.module.id] = c.dataset.f || null;
      closePopup();
      entry.layer = drawEntry(entry);
      showTabLayer();
      renderList();
      box.scrollTop = 0;
    }));
    markSelected(lastPopup.it && map.hasLayer(popup) ? lastPopup.it : null);
  }

  function markSelected(it) {
    const entry = state.scan && state.scan.entries.get(state.tab);
    document.querySelectorAll('#results .item.sel').forEach((el) => el.classList.remove('sel'));
    if (!it || !entry || !entry.result) return;
    const row = it._i != null && entry.result.items[it._i] === it && document.querySelector(`#results .item[data-i="${it._i}"]`);
    if (row) row.classList.add('sel');
  }

  /** Mostra um item no mapa. O painel não fecha: só sai do modo expandido para o mapa aparecer. */
  function focusItem(it) {
    const wasExpanded = $('#panel').classList.contains('expanded');
    setExpanded(false);
    const go = () => {
      map.setView([it.lat, it.lon], Math.max(map.getZoom(), 16), { animate: false });
      showPopup(it);
    };
    // espera o painel terminar de recolher para o mapa ter o tamanho certo
    wasExpanded ? setTimeout(go, 240) : go();
  }

  // ---------- Compartilhar / relatório ----------
  function scanText() {
    const s = state.scan;
    const fmtDate = s.at.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    const lines = [
      `*SoSMap Finder* · ${fmtDate}`,
      `Local: ${s.lat.toFixed(6)}, ${s.lon.toFixed(6)} (raio ${s.radiusKm} km)`,
      `https://maps.google.com/?q=${s.lat.toFixed(6)},${s.lon.toFixed(6)}`,
    ];
    orderedEntries().forEach((e) => {
      lines.push('', `*${shortName(e.module)}*: ${headlineOf(e).text}`);
      if (e.result) e.result.items.slice(0, 5).forEach((it) => lines.push(`• ${it.badge ? '[' + it.badge + '] ' : ''}${it.title} · ${fmtKm(it.distanceKm)}`));
    });
    return lines.join('\n');
  }

  async function share() {
    const text = scanText();
    if (navigator.share) {
      try { await navigator.share({ title: 'SoSMap Finder', text }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
  }

  function report() {
    const s = state.scan;
    const fmtDate = s.at.toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' });
    const sections = orderedEntries().map((e) => {
      const h = headlineOf(e);
      const items = e.result ? e.result.items.slice(0, 30) : [];
      const rows = items.map((it) => {
        const det = Object.entries(it.details || {}).filter(([k, v]) => v !== '' && v != null && k !== 'Distância').slice(0, 5)
          .map(([k, v]) => `${esc(k)}: ${esc(clip(v, 70))}`).join('<br>');
        return `<tr class="lvl-${esc(it.level || 'info')}"><td>${esc(it.badge || '')}</td><td><b>${esc(it.title)}</b>${it.subtitle ? '<br><small>' + esc(it.subtitle) + '</small>' : ''}</td>
          <td class="r">${fmtKm(it.distanceKm)}</td><td><small>${det}</small></td></tr>`;
      }).join('');
      const extra = e.result && e.result.items.length > items.length ? `<p><small>Mostrando ${items.length} de ${e.result.items.length}.</small></p>` : '';
      return `<h2>${esc(e.module.name)}</h2><p class="hl lvl-${esc(h.level || 'info')}">${esc(h.text)}</p>
        ${rows ? `<table><thead><tr><th>Tipo</th><th>Nome</th><th>Dist.</th><th>Detalhes</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>Nada encontrado no raio.</p>'}${extra}`;
    }).join('');
    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Relatório SoSMap ${s.lat.toFixed(5)},${s.lon.toFixed(5)}</title><style>
body{font-family:system-ui,Roboto,sans-serif;margin:16px;color:#111;font-size:13px}h1{font-size:18px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 4px;border-bottom:2px solid #0b5394}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:4px;text-align:left;vertical-align:top}.r{text-align:right;white-space:nowrap}
.hl{font-weight:700;padding:6px 8px;border-radius:6px;background:#eef2ff}.hl.lvl-danger{background:#fee2e2;color:#991b1b}.hl.lvl-warning{background:#fef3c7;color:#92400e}.hl.lvl-ok{background:#dcfce7;color:#166534}
tr.lvl-danger td{color:#991b1b}.no-print{margin:12px 0}.no-print button{font-size:15px;padding:10px 16px;border:0;border-radius:8px;background:#0b5394;color:#fff}
@media print{.no-print{display:none}body{margin:0}}</style></head><body>
<div class="no-print"><button onclick="print()">Salvar PDF / Imprimir</button></div>
<h1>SoSMap Finder · Relatório do local</h1>
<p>${esc(fmtDate)}<br>Coordenadas: <b>${s.lat.toFixed(6)}, ${s.lon.toFixed(6)}</b> · raio ${s.radiusKm} km<br>
<a href="https://maps.google.com/?q=${s.lat},${s.lon}">Abrir no Google Maps</a></p>${sections}
<p><small>Gerado pelo SoSMap Finder. Distâncias em linha reta até o ponto mais próximo de cada feição.</small></p></body></html>`;
    const w = window.open('', '_blank');
    if (!w) return toast('Permita pop-ups para gerar o relatório.');
    w.document.open();
    w.document.write(html);
    w.document.close();
    setTimeout(() => { try { w.print(); } catch (_) {} }, 400);
  }

  // ---------- Bases de dados (janela) ----------
  const dlg = $('#bases-dialog');
  $('#btn-bases').onclick = () => { renderBases(); dlg.showModal ? dlg.showModal() : dlg.setAttribute('open', ''); };
  dlg.querySelector('.sheet-close').onclick = () => (dlg.close ? dlg.close() : dlg.removeAttribute('open'));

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
        label.innerHTML = `+ Arquivo<input type="file" accept="${esc(mod.accepts || '.kmz,.kml')}" multiple>`;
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

  // ---------- Uso offline ----------
  const offDlg = $('#offline-dialog');
  const abrir = (d) => (d.showModal ? d.showModal() : d.setAttribute('open', ''));
  offDlg.querySelector('.sheet-close').onclick = () => (offDlg.close ? offDlg.close() : offDlg.removeAttribute('open'));
  $('#btn-offline').onclick = () => { renderOffline(); abrir(offDlg); };
  const emAndamento = {}; // id -> texto de progresso
  const noApk = /[?&]apk=1/.test(location.search) || document.referrer.startsWith('android-app://');
  if (noApk) localStorage.setItem('sosmap.apk', '1');
  const ehApk = localStorage.getItem('sosmap.apk') === '1';

  function rotulo(id) {
    const st = SoSMap.offline.estado(id);
    return { ok: 'Baixado ✓', desatualizado: 'Há versão nova', nao: 'Não baixado' }[st] || st;
  }
  async function renderOffline() {
    const off = SoSMap.offline;
    const list = $('#offline-list');
    list.innerHTML = '';
    for (const it of off.itens) {
      const row = document.createElement('div');
      row.className = 'base-row';
      const inf = off.info[it.id];
      const tam = inf ? ' · ' + off.MB(inf.bytes) : '';
      const st = off.estado(it.id);
      const prog = emAndamento[it.id];
      row.innerHTML = `<div class="name">${esc(it.nome)}<div class="status">${esc(prog || rotulo(it.id) + tam)}</div>
        ${prog ? '<progress max="100" value="' + (parseInt(prog) || 0) + '"></progress>' : ''}</div>`;
      if (!prog) {
        const b = document.createElement('button');
        b.className = 'act';
        b.textContent = st === 'ok' ? 'Remover' : st === 'desatualizado' ? 'Atualizar' : 'Baixar';
        b.onclick = () => (st === 'ok' ? removerItem(it.id) : baixarItem(it.id));
        row.appendChild(b);
      }
      list.appendChild(row);
    }
    const c = navigator.connection;
    $('#off-net').textContent = !navigator.onLine ? 'Sem internet agora.' : c && c.type === 'cellular' ? 'Atenção: você está no 4G. O download completo passa de 500 MB.' : '';
    $('#off-apk').hidden = ehApk || !/Android/i.test(navigator.userAgent);
    if (navigator.onLine) {
      let mudou = false;
      for (const it of off.itens) if (!off.info[it.id]) { try { await off.carregarInfo(it.id); mudou = true; } catch (e) { /* sem índice publicado ainda */ } }
      if (mudou) renderOffline();
    }
  }
  async function baixarItem(id) {
    if (emAndamento[id]) return;
    emAndamento[id] = '0% · preparando…';
    renderOffline();
    try {
      await SoSMap.offline.baixar(id, (n, t) => {
        const pct = Math.floor((n / t) * 100);
        const txt = pct + '% · ' + n + ' de ' + t + ' arquivos';
        if (txt !== emAndamento[id]) { emAndamento[id] = txt; if (offDlg.open) renderOffline(); }
      });
      delete emAndamento[id];
      if (id === 'mapa') ativarMapaOffline();
      toast(SoSMap.offline.itens.find((i) => i.id === id).nome + ': pronto para uso offline.');
    } catch (e) {
      delete emAndamento[id];
      toast(e.message || String(e));
    }
    renderOffline();
  }
  async function removerItem(id) {
    if (!confirm('Apagar do aparelho? Dá para baixar de novo depois.')) return;
    await SoSMap.offline.remover(id);
    if (id === 'mapa') ativarMapaOffline();
    renderOffline();
  }
  $('#off-all').onclick = async () => {
    for (const it of SoSMap.offline.itens) if (SoSMap.offline.estado(it.id) !== 'ok') await baixarItem(it.id);
  };
  // No app instalado: na primeira abertura, oferece o download; depois, avisa quando houver versão nova
  if (ehApk || matchMedia('(display-mode: standalone)').matches) {
    setTimeout(async () => {
      const off = SoSMap.offline;
      const falta = off.itens.some((it) => off.estado(it.id) === 'nao');
      if (falta && !localStorage.getItem('sosmap.offline.oferecido')) {
        localStorage.setItem('sosmap.offline.oferecido', '1');
        renderOffline(); abrir(offDlg);
      } else if (navigator.onLine) {
        for (const it of off.itens) { try { await off.carregarInfo(it.id); } catch (e) { /* ignora */ } }
        if (off.itens.some((it) => off.estado(it.id) === 'desatualizado')) toast('Há bases novas para uso offline: toque em ⬇ para atualizar.');
      }
    }, 1500);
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
  renderList();
  // Módulos ES (type="module") terminam de registrar antes do DOMContentLoaded.
  document.addEventListener('DOMContentLoaded', () => {
    renderBases();
    SoSMap.initModules(() => renderBases());
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW não registrado', e));
  }
})();
