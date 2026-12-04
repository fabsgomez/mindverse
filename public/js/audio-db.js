// Almacén de grabaciones en IndexedDB (solo en este navegador; nunca se envían a ningún servidor).
// Cada registro: { id: 'draft' o id de la ficha, segments: [{ blob, ms, mime }], updated }.
// Una grabación puede tener varios segmentos si la persona la retoma otro día.
window.MV = window.MV || {};

MV.audioDb = (() => {
  const supported = 'indexedDB' in window;
  let dbp = null;
  function open() {
    if (!supported) return Promise.reject(new Error('Este navegador no permite guardar audio localmente.'));
    dbp = dbp || new Promise((resolve, reject) => {
      const req = indexedDB.open('mindverse-audio', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('clips', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbp = null; reject(req.error || new Error('No se pudo abrir el almacén de audio.')); };
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction('clips', mode);
      const out = fn(t.objectStore('clips'));
      t.oncomplete = () => resolve(out?.result ?? out);
      t.onerror = () => reject(t.error || new Error('Error de almacenamiento'));
      t.onabort = () => reject(t.error || new Error('Sin espacio para guardar el audio'));
    });
  }
  const get = (id) => tx('readonly', (s) => s.get(id)).then((r) => r || null).catch(() => null);
  const put = (id, segments) => tx('readwrite', (s) => s.put({ id, segments, updated: Date.now() }));
  const del = (id) => tx('readwrite', (s) => s.delete(id)).catch(() => {});
  const clear = () => tx('readwrite', (s) => s.clear()).catch(() => {});
  const keys = () => tx('readonly', (s) => s.getAllKeys()).catch(() => []);
  async function move(from, to) {
    const r = await get(from); if (!r) return false;
    await put(to, r.segments); await del(from); return true;
  }
  async function usage() {
    try { const e = await navigator.storage?.estimate?.(); return e ? { used: e.usage, quota: e.quota } : null; } catch { return null; }
  }
  return { supported, get, put, del, clear, keys, move, usage };
})();
