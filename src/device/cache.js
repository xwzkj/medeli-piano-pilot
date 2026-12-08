// Raw bytes plus the manifest fingerprint. Store each verified table in one transaction.
// A restricted browser profile can still synchronize using the in-session Map.
export function createTableCache(indexedDB = globalThis.indexedDB) {
  const memory = new Map();
  let opening;
  function database() {
    if (!opening) opening = new Promise(resolve => {
      if (!indexedDB) { resolve(null); return; }
      try {
        const request = indexedDB.open('piano-pilot-device-tables', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('tables');
        request.onerror = request.onblocked = () => resolve(null);
        request.onsuccess = () => resolve(request.result);
      } catch { resolve(null); }
    });
    return opening;
  }
  return {
    async get(id, kind) {
      const key = JSON.stringify([id, kind]);
      if (memory.has(key)) return memory.get(key);
      const db = await database();
      if (!db) return undefined;
      return new Promise(resolve => {
        try {
          const request = db.transaction('tables').objectStore('tables').get(key);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => resolve(undefined);
        } catch { resolve(undefined); }
      });
    },
    async put(id, kind, record) {
      const key = JSON.stringify([id, kind]);
      memory.set(key, record);
      const db = await database();
      if (!db) return;
      return new Promise(resolve => {
        try {
          const tx = db.transaction('tables', 'readwrite');
          tx.oncomplete = tx.onerror = tx.onabort = resolve;
          tx.objectStore('tables').put(record, key);
        } catch { resolve(); }
      });
    },
  };
}
