/* Service worker: guarda a app para funcionar sem internet. Aumente VERSAO a cada alteração. */
const VERSAO = 'talao-claro-v14';
const FICHEIROS = ['./', './index.html', './styles.css', './rules.js', './engine.js', './app.js', './manifest.json', './icon.svg', './importar.js', './lib/pdf.min.js', './lib/pdf.worker.min.js', './fonts/plex-sans-400.woff2', './fonts/plex-sans-500.woff2', './fonts/plex-sans-600.woff2', './fonts/plex-serif-500.woff2', './fonts/plex-serif-600.woff2'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(FICHEIROS))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
