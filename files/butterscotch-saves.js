// Butterscotch save persistence bridge (main thread).
// The single-threaded runtime writes saves into MEMFS, which is volatile —
// the worker forwards every finished save write here and we persist it.
// IndexedDB primary, localStorage fallback (file:// support varies).
// One record per game namespace: { [fullPath]: ArrayBuffer }.
window.TobyButterscotchSaves = (function () {
  const DB_NAME = "toby-bs-saves";
  const STORE = "saves";
  let dbPromise = null;
  let useLocal = false;

  function openDb() {
    if (useLocal) return Promise.reject(new Error("localStorage fallback"));
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        let req;
        try { req = indexedDB.open(DB_NAME, 1); } catch (e) { useLocal = true; reject(e); return; }
        req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => { useLocal = true; reject(req.error || new Error("idb open failed")); };
      });
    }
    return dbPromise;
  }

  function lsKey(ns) { return "bs-saves:" + ns; }
  function lsLoad(ns) {
    try {
      const raw = localStorage.getItem(lsKey(ns));
      if (!raw) return {};
      const obj = JSON.parse(raw);
      const out = {};
      for (const k of Object.keys(obj)) {
        const bin = atob(obj[k]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        out[k] = bytes.buffer;
      }
      return out;
    } catch (e) { return {}; }
  }
  function lsStore(ns, map) {
    try {
      const obj = {};
      for (const k of Object.keys(map)) {
        const bytes = new Uint8Array(map[k]);
        let bin = "";
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        obj[k] = btoa(bin);
      }
      localStorage.setItem(lsKey(ns), JSON.stringify(obj));
    } catch (e) {}
  }

  async function idbGet(ns) {
    const db = await openDb();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(ns);
      req.onsuccess = () => resolve(req.result || {});
      req.onerror = () => resolve({});
    });
  }
  async function idbPut(ns, map) {
    const db = await openDb();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(map, ns);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // in-memory shadow so writes never block the game loop
  const cache = {};

  async function loadAll(ns) {
    if (cache[ns]) return cache[ns];
    let map = {};
    try { map = await idbGet(ns); } catch (e) { map = lsLoad(ns); }
    if (!map || typeof map !== "object") map = {};
    cache[ns] = map;
    return map;
  }
  async function write(ns, path, buffer) {
    const map = await loadAll(ns);
    map[path] = buffer;
    if (useLocal) { lsStore(ns, map); return; }
    try { await idbPut(ns, map); } catch (e) { useLocal = true; lsStore(ns, map); }
  }
  async function remove(ns, path) {
    const map = await loadAll(ns);
    delete map[path];
    if (useLocal) { lsStore(ns, map); return; }
    try { await idbPut(ns, map); } catch (e) { useLocal = true; lsStore(ns, map); }
  }
  return { loadAll, write, remove };
})();
