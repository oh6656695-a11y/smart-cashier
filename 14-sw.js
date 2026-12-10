/* Service Worker — بيخلي النظام يفتح ويشتغل بدون إنترنت بعد أول زيارة */
const CACHE = 'kashier-v1.0.0';
const ASSETS = [
  './',
  'index.html',
  'docs.html',
  'manifest.webmanifest',
  'styles.css',
  'app.js',
  'db.js',
  'util.js',
  'voice.js',
  'barcode.js',
  'reports.js',
  'seed.js',
  'sync.js',
  'zxing.min.js',
  'cairo-arabic.woff2',
  'cairo-latin.woff2',
  'icon-192.png',
  'icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c =>
      /* كل ملف بيتخزن لوحده: لو ملف واحد ناقص، الباقي يفضل متخزن */
      Promise.all(ASSETS.map(url => c.add(url).catch(() => null)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
        return res;
      }).catch(() => caches.match(req).then(r => r || caches.match('index.html')))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(cached => cached || fetch(req).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy));
      return res;
    }).catch(() => cached))
  );
});
