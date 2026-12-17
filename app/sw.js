/*
 * Service worker do SoSMap Finder.
 * Fase 1 (atual): guarda os arquivos do app para abrir rápido e funcionar sem sinal;
 * busca sempre a versão nova quando há internet (network-first).
 * Fase 2 (offline): adicionar cache de tiles do mapa da região de trabalho.
 */
const VERSION = 'sosmap-v6';
const CAR_CACHE = 'sosmap-car-v1'; // blocos do CAR: cache sob demanda, sobrevive a novas versões do app
const ENEL_CACHE = 'sosmap-enel-v1'; // blocos da rede ENEL, idem
const APP_FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/geo.js', 'js/core.js', 'js/app.js', 'js/modules/demo.js',
  'js/modules/enel.js', 'js/modules/ambiental.js',
  '../ambiental/ambiental.js', '../ambiental/dados/ambiental-ce-rev40.geojson.gz', '../ambiental/dados/car/index.json', '../dados/enel/index.json', '../enel/src/enel-circuits.js', '../enel/src/kml-loader.js',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(APP_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== CAR_CACHE && k !== ENEL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // tiles e externos: direto na rede
  const bloco = url.pathname.includes('/ambiental/dados/car/') ? CAR_CACHE : url.pathname.includes('/dados/enel/tiles/') ? ENEL_CACHE : null;
  if (bloco && !url.pathname.endsWith('index.json')) {
    // cache-first: cada bloco (CAR ou ENEL) é baixado uma vez e fica no aparelho
    e.respondWith(caches.open(bloco).then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }))));
    return;
  }
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
