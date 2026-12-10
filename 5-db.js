/* ============================================================
   طبقة قاعدة البيانات — IndexedDB
   كل البيانات محفوظة محليًا على الجهاز، فالنظام يعمل بدون إنترنت.
   ============================================================ */

const DB_NAME = 'kashier-db';
const DB_VERSION = 1;

export const STORES = {
  products: 'products',
  sales: 'sales',
  movements: 'movements',
  settings: 'settings',
  outbox: 'outbox'
};

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.products)) {
        const s = db.createObjectStore(STORES.products, { keyPath: 'id' });
        s.createIndex('category', 'category');
        s.createIndex('barcode', 'barcode');
      }
      if (!db.objectStoreNames.contains(STORES.sales)) {
        const s = db.createObjectStore(STORES.sales, { keyPath: 'id' });
        s.createIndex('ts', 'ts');
      }
      if (!db.objectStoreNames.contains(STORES.movements)) {
        const s = db.createObjectStore(STORES.movements, { keyPath: 'id' });
        s.createIndex('ts', 'ts');
        s.createIndex('productId', 'productId');
      }
      if (!db.objectStoreNames.contains(STORES.settings)) {
        db.createObjectStore(STORES.settings, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.outbox)) {
        const s = db.createObjectStore(STORES.outbox, { keyPath: 'id' });
        s.createIndex('ts', 'ts');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode = 'readonly') {
  return openDB().then(db => db.transaction(store, mode).objectStore(store));
}

function reqToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getAll(store) {
  const s = await tx(store);
  return reqToPromise(s.getAll());
}

export async function get(store, id) {
  const s = await tx(store);
  return reqToPromise(s.get(id));
}

export async function put(store, value) {
  const s = await tx(store, 'readwrite');
  await reqToPromise(s.put(value));
  return value;
}

export async function putMany(store, values) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, 'readwrite');
    const s = t.objectStore(store);
    values.forEach(v => s.put(v));
    t.oncomplete = () => resolve(values.length);
    t.onerror = () => reject(t.error);
  });
}

export async function del(store, id) {
  const s = await tx(store, 'readwrite');
  return reqToPromise(s.delete(id));
}

export async function clear(store) {
  const s = await tx(store, 'readwrite');
  return reqToPromise(s.clear());
}

/* ------------------------- الإعدادات ------------------------- */

const DEFAULT_SETTINGS = {
  shopName: 'كاشير ذكي',
  phone: '',
  lowStockDefault: 5,
  syncUrl: '',
  currency: 'ج.م'
};

export async function getSettings() {
  const rows = await getAll(STORES.settings);
  const out = { ...DEFAULT_SETTINGS };
  rows.forEach(r => { out[r.key] = r.value; });
  return out;
}

export async function setSetting(key, value) {
  return put(STORES.settings, { key, value });
}

export async function saveSettings(obj) {
  const entries = Object.entries(obj);
  await putMany(STORES.settings, entries.map(([key, value]) => ({ key, value })));
  return getSettings();
}

/* ------------------------- طابور المزامنة ------------------------- */

export async function enqueue(op) {
  const row = { id: 'out-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7), ts: Date.now(), tries: 0, ...op };
  await put(STORES.outbox, row);
  return row;
}

export async function pendingCount() {
  const rows = await getAll(STORES.outbox);
  return rows.length;
}
