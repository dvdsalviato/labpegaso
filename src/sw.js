// Tiene in cache l'app così si apre anche senza rete. I dati li gestisce Firestore.
const VERSIONE = '__BUILD__';
const CACHE = `lab-${VERSIONE}`;
const BASE = ['./', `app.js?v=${VERSIONE}`, `style.css?v=${VERSIONE}`, 'manifest.webmanifest', 'icons/icon-192.png',
  'font/barlow-400.woff2', 'font/barlow-500.woff2', 'font/barlow-600.woff2', 'icons/favicon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((k) => Promise.all(k.filter((x) => x.startsWith('lab-') && x !== CACHE).map((x) => caches.delete(x))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/__/') || url.pathname.endsWith('/versione.json')) return; // accesso Google e controllo versione
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('./')));
    return;
  }
  e.respondWith(caches.match(e.request).then((c) => c || fetch(e.request)));
});
