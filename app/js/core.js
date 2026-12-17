/*
 * SoSMap core — registro de módulos de varredura e armazenamento das bases.
 * O contrato completo dos módulos está em MODULOS.md.
 */
(function () {
  const SoSMap = (window.SoSMap = window.SoSMap || {});
  const modules = [];

  /** Registra um módulo de varredura. Ver MODULOS.md. */
  SoSMap.registerModule = function (mod) {
    if (!mod || !mod.id || !mod.name || typeof mod.scan !== 'function') {
      throw new Error('SoSMap.registerModule: módulo precisa de id, name e scan()');
    }
    if (modules.some((m) => m.id === mod.id)) throw new Error('Módulo duplicado: ' + mod.id);
    modules.push(Object.assign({ color: '#2563eb', enabled: true }, mod));
  };
  SoSMap.getModules = () => modules.slice().sort((a, b) => (a.order || 99) - (b.order || 99));

  // ---- Armazenamento das bases (arquivos KMZ/KML) no IndexedDB do aparelho ----
  // Os arquivos ficam salvos no celular, então o usuário só carrega uma vez.
  const DB_NAME = 'sosmap', STORE = 'files';
  function db() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const out = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
      t.onerror = () => reject(t.error);
    });
  }
  SoSMap.store = {
    /** Salva um arquivo para o módulo (substitui um de mesmo nome). */
    saveFile: (moduleId, file) =>
      tx('readwrite', (s) => s.put({ key: moduleId + '/' + file.name, moduleId, name: file.name, blob: file, savedAt: Date.now() })),
    /** Lista os arquivos salvos de um módulo: [{name, blob, savedAt}]. */
    listFiles: async (moduleId) => {
      const all = await tx('readonly', (s) => s.getAll());
      return (all || []).filter((r) => r.moduleId === moduleId);
    },
    removeFile: (moduleId, name) => tx('readwrite', (s) => s.delete(moduleId + '/' + name)),
  };

  /**
   * Inicializa todos os módulos: chama init() e reabre os arquivos já salvos via loadFile().
   * onUpdate(mod) é chamado sempre que o status de um módulo muda.
   */
  SoSMap.initModules = async function (onUpdate) {
    // em paralelo: um módulo com base grande não atrasa os outros
    await Promise.all(modules.map(async (mod) => {
      try {
        if (mod.init) await mod.init({ store: SoSMap.store, geo: SoSMap.geo });
        if (mod.loadFile) {
          for (const rec of await SoSMap.store.listFiles(mod.id)) {
            const f = rec.blob instanceof File ? rec.blob : new File([rec.blob], rec.name);
            await mod.loadFile(f);
          }
        }
      } catch (e) {
        console.error('[SoSMap] falha ao iniciar módulo', mod.id, e);
        mod.lastError = e.message || String(e);
      }
      onUpdate && onUpdate(mod);
    }));
  };

  /** Carrega um arquivo escolhido pelo usuário em um módulo e salva no aparelho. */
  SoSMap.addFileToModule = async function (mod, file) {
    await mod.loadFile(file);
    await SoSMap.store.saveFile(mod.id, file);
  };

  /**
   * Executa a varredura em todos os módulos ativos, em paralelo.
   * Retorna [{ module, result | error }]. Resultado de cada módulo chega por onPartial assim que fica pronto.
   */
  SoSMap.scanAll = async function ({ lat, lon, radiusKm, signal }, onPartial) {
    const active = modules.filter((m) => m.enabled);
    return Promise.all(
      active.map(async (mod) => {
        const t0 = performance.now();
        let entry;
        try {
          const result = (await mod.scan({ lat, lon, radiusKm, signal })) || { items: [] };
          result.items = (result.items || [])
            .filter((it) => it && isFinite(it.lat) && isFinite(it.lon))
            .map((it) => {
              if (!isFinite(it.distanceKm)) it.distanceKm = SoSMap.geo.haversineKm(lat, lon, it.lat, it.lon);
              return it;
            })
            .sort((a, b) => a.distanceKm - b.distanceKm);
          entry = { module: mod, result, ms: Math.round(performance.now() - t0) };
        } catch (e) {
          if (e && e.name === 'AbortError') throw e;
          console.error('[SoSMap] erro na varredura', mod.id, e);
          entry = { module: mod, error: e.message || String(e) };
        }
        onPartial && onPartial(entry);
        return entry;
      })
    );
  };
})();
