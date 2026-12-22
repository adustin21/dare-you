/* App-shell cache: network first, cache fallback, so updates show up and offline still works. */
const CACHE = 'dareyou-v5';
const SHELL = ['./', 'index.html', 'tokens.css', 'style.css', 'manifest.json', 'manifest-dark.json', 'icon.svg',
  'js/icons.js', 'js/store.js', 'js/dates.js', 'js/tree.js', 'js/elo.js', 'js/session.js', 'js/tasks.js', 'js/parser.js',
  'js/phrase.js', 'js/categorizer.js', 'js/analyze.js', 'js/ui.js', 'js/app.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    const copy = r.clone();
    caches.open(CACHE).then((c) => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request)));
});
