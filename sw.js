// Tablet surumu (PWA) icin onbellek. Electron'da kayit edilmez (file:// uzerinde SW yok).
// Uygulama dosyalari once AGDAN istenir (guncelleme hemen gelsin), ag yoksa onbellekten.
// Buyuk ve degismeyen kutuphaneler (vendor/) once onbellekten gelir.
const SURUM = 'akor-v1';
const CEKIRDEK = ['./', 'index.html', 'studio.js', 'manifest.webmanifest',
  'ikon-192.png', 'ikon-512.png', 'vendor/three.min.js', 'vendor/vexflow.min.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SURUM).then(c => c.addAll(CEKIRDEK)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== SURUM).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) {                 // yazi tipleri vb.: onbellek, yoksa ag
    e.respondWith(caches.match(r).then(h => h || fetch(r).then(y => {
      const k = y.clone(); caches.open(SURUM).then(c => c.put(r, k)); return y;
    }).catch(() => h)));
    return;
  }
  if (u.pathname.includes('/vendor/')) {
    e.respondWith(caches.match(r).then(h => h || fetch(r).then(y => {
      if (y.ok) { const k = y.clone(); caches.open(SURUM).then(c => c.put(r, k)); }
      return y;
    })));
    return;
  }
  e.respondWith(fetch(r).then(y => {
    if (y.ok) { const k = y.clone(); caches.open(SURUM).then(c => c.put(r, k)); }
    return y;
  }).catch(() => caches.match(r).then(h => h || caches.match('index.html'))));
});
