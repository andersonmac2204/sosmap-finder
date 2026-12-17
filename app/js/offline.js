/*
 * SoSMap Finder — uso offline.
 * Baixa para o aparelho (uma vez, de preferência no Wi-Fi):
 *   - mapa: mapa de ruas do Ceará (PMTiles do OpenStreetMap, em partes de 20 MB em /mapa/)
 *   - enel: todos os blocos da rede ENEL (/dados/enel/tiles/)
 *   - car:  todos os blocos do CAR, RL e APP (/ambiental/dados/car/)
 * Os arquivos vão para os mesmos caches que o sw.js usa, então o resto do app
 * não muda: ele só passa a achar tudo no aparelho.
 * Expõe SoSMap.offline = { itens, estado(id), baixar(id, onProgress), remover(id), mapaLayer() }.
 */
(function () {
  const abs = (rel) => new URL(rel, location.href).href;
  const CACHE = { mapa: 'sosmap-mapa-v1', enel: 'sosmap-enel-v1', car: 'sosmap-car-v1' };
  const FLAG = (id) => 'sosmap.offline.' + id; // versão baixada por completo (localStorage)
  const MB = (b) => (b / 1e6).toFixed(0) + ' MB';

  async function json(rel) {
    const r = await fetch(abs(rel), { cache: 'no-cache' });
    if (!r.ok) throw new Error('Falha ao ler ' + rel + ' (' + r.status + ')');
    return r.json();
  }

  // Lista de arquivos e versão de cada item, lidas dos índices publicados
  const fontes = {
    mapa: async () => {
      const idx = await json('../mapa/index.json');
      return { versao: idx.versao, bytes: idx.bytes, urls: idx.partes.map((p) => abs('../mapa/' + p)), idx };
    },
    enel: async () => {
      const idx = await json('../dados/enel/index.json');
      const keys = Object.keys(idx.tiles);
      return { versao: String(idx.gerado_em || idx.versao), bytes: 314e6, urls: keys.map((k) => abs(`../dados/enel/tiles/${k}.json`)) };
    },
    car: async () => {
      const idx = await json('../ambiental/dados/car/index.json');
      const urls = []; let bytes = 0;
      for (const [tema, t] of Object.entries(idx.temas)) {
        bytes += t.bytes || 0;
        for (const k of Object.keys(t.tiles)) urls.push(abs(`../ambiental/dados/car/${tema}/${k}.json.gz`));
      }
      return { versao: String(idx.gerado_em || idx.v) + ':' + urls.length, bytes: bytes || 72e6, urls };
    },
  };

  const itens = [
    { id: 'mapa', nome: 'Mapa de ruas do Ceará', desc: 'Mapa de fundo sem internet' },
    { id: 'enel', nome: 'Rede ENEL (alimentadores)', desc: 'Todos os blocos da rede MT' },
    { id: 'car', nome: 'CAR (Reserva Legal e APP)', desc: 'Áreas ambientais do CAR no CE' },
  ];
  const info = {}; // id -> {versao, bytes, urls}

  async function carregarInfo(id) {
    if (!info[id]) info[id] = await fontes[id]();
    return info[id];
  }

  // Estado: 'ok' (baixado e atual), 'desatualizado', 'parcial', 'nao'
  function estado(id) {
    const salvo = localStorage.getItem(FLAG(id));
    if (!salvo) return 'nao';
    if (info[id] && info[id].versao !== salvo) return 'desatualizado';
    return 'ok';
  }

  async function baixar(id, onProgress, signal) {
    const it = await carregarInfo(id);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    const cache = await caches.open(CACHE[id]);
    if (id === 'mapa') { // versão nova do mapa: apaga as partes antigas
      for (const req of await cache.keys()) if (!it.urls.includes(req.url)) await cache.delete(req);
    }
    let feitos = 0;
    const total = it.urls.length;
    const fila = it.urls.slice();
    const atualizar = localStorage.getItem(FLAG(id)) && localStorage.getItem(FLAG(id)) !== it.versao;
    async function worker() {
      while (fila.length) {
        if (signal && signal.aborted) throw new Error('Cancelado');
        const url = fila.shift();
        if (!atualizar && (await cache.match(url))) { feitos++; onProgress && onProgress(feitos, total); continue; }
        let tentativa = 0;
        for (;;) {
          try {
            const r = await fetch(url, { cache: 'no-cache', signal });
            if (!r.ok) throw new Error('HTTP ' + r.status);
            await cache.put(url, r);
            break;
          } catch (e) {
            if ((signal && signal.aborted) || ++tentativa >= 3) throw new Error('Falha ao baixar (' + (e.message || e) + '). Toque de novo para continuar de onde parou.');
            await new Promise((ok) => setTimeout(ok, 1500 * tentativa));
          }
        }
        feitos++; onProgress && onProgress(feitos, total);
      }
    }
    const n = id === 'mapa' ? 2 : 6;
    await Promise.all(Array.from({ length: n }, worker));
    localStorage.setItem(FLAG(id), it.versao);
    if (id === 'mapa') localStorage.setItem('sosmap.mapa.idx', JSON.stringify(it.idx));
    return it;
  }

  async function remover(id) {
    await caches.delete(CACHE[id]);
    localStorage.removeItem(FLAG(id));
    if (id === 'mapa') localStorage.removeItem('sosmap.mapa.idx');
  }

  // ---------- Mapa offline: PMTiles lido das partes guardadas no cache ----------
  class PartesSource {
    constructor(idx) { this.idx = idx; this.blobs = new Map(); }
    getKey() { return 'sosmap-mapa-' + this.idx.versao; }
    blob(i) {
      if (!this.blobs.has(i)) {
        const url = abs('../mapa/' + this.idx.partes[i]);
        this.blobs.set(i, caches.open(CACHE.mapa).then((c) => c.match(url)).then((r) => {
          if (!r) { this.blobs.delete(i); throw new Error('Parte do mapa ausente: ' + url); }
          return r.blob(); // fica em disco; só o trecho pedido é lido
        }));
      }
      return this.blobs.get(i);
    }
    async getBytes(offset, length) {
      const P = this.idx.parte_bytes;
      const fim = Math.min(offset + length, this.idx.bytes);
      const pedacos = [];
      for (let o = offset; o < fim;) {
        const i = Math.floor(o / P);
        const ate = Math.min(fim, (i + 1) * P);
        pedacos.push((await this.blob(i)).slice(o - i * P, ate - i * P));
        o = ate;
      }
      return { data: await new Blob(pedacos).arrayBuffer() };
    }
  }

  function mapaLayer() {
    const idx = JSON.parse(localStorage.getItem('sosmap.mapa.idx') || 'null');
    if (!idx || estado('mapa') === 'nao' || !window.pmtiles || !window.protomapsL) return null;
    const p = new pmtiles.PMTiles(new PartesSource(idx));
    return protomapsL.leafletLayer({
      url: p, flavor: 'light', lang: 'pt', maxDataZoom: idx.maxzoom || 15, maxZoom: 19,
      attribution: '&copy; OpenStreetMap, Protomaps',
    });
  }

  window.SoSMap = window.SoSMap || {};
  SoSMap.offline = { itens, info, carregarInfo, estado, baixar, remover, mapaLayer, MB };
})();
