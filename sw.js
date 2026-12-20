/* Service worker: núcleo em precache, pdf.js e fontes em cache runtime ao primeiro uso.
   Aumente VERSAO a cada alteração de ficheiros do núcleo (o CI verifica). */
const VERSAO = 'talao-claro-v16';
const CACHE_RUNTIME = 'talao-claro-runtime-v1';
const NUCLEO = ['./', './index.html', './styles.css', './rules.js', './util.js', './engine.js',
  './importar.js', './app.js', './manifest.json', './icon.svg', './icon-192.png',
  './fonts/plex-sans-400.woff2', './fonts/plex-sans-600.woff2'];
const RUNTIME = [/\/lib\/pdf(\.worker)?\.min\.mjs$/, /\/fonts\/.*\.woff2$/, /\/icon-(192|512)\.png$/, /\/apple-touch-icon\.png$/];

self.addEventListener('install', (e) => {
  // cache:'reload' evita encher a cache nova com respostas velhas da cache HTTP
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(NUCLEO.map((u) => new Request(u, { cache: 'reload' })))));
  // sem skipWaiting: a página avisa "versão nova" e a pessoa recarrega quando quiser
});
self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(
    ks.filter((k) => k !== VERSAO && k !== CACHE_RUNTIME).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (e.request.mode === 'navigate') {
    // navegação: rede primeiro, senão o index em cache (ignorando query string)
    e.respondWith(fetch(e.request).catch(() => caches.match('./index.html', { ignoreSearch: true })));
    return;
  }
  const runtime = RUNTIME.some((re) => re.test(url.pathname));
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((guardado) => {
    if (guardado) return guardado;
    return fetch(e.request).then((resposta) => {
      if (runtime && resposta.ok) {
        const copia = resposta.clone();
        caches.open(CACHE_RUNTIME).then((c) => c.put(e.request, copia));
      }
      return resposta;
    });
  }));
});
