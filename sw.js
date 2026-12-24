/* App shell: network first, cache fallback, so updates show up and offline still works. */
importScripts('js/version.js');
const VERSION = self.DY_VERSION, CACHE = 'dareyou-v' + VERSION;
const SHELL = ['./', 'index.html', 'tokens.css', 'style.css', 'manifest.json', 'manifest-dark.json', 'icon.svg',
  'js/version.js', 'js/main.js', 'js/logic/analyze.js', 'js/logic/categorizer.js', 'js/logic/dates.js',
  'js/logic/elo.js', 'js/logic/model.js', 'js/logic/parser.js', 'js/logic/phrase.js', 'js/logic/session.js',
  'js/logic/store.js', 'js/logic/tasks.js', 'js/logic/tree.js', 'js/logic/vocab.js', 'js/ui/bet-actions.js',
  'js/ui/category-actions.js', 'js/ui/category-picker.js', 'js/ui/composer.js', 'js/ui/data-actions.js',
  'js/ui/deadline-picker.js', 'js/ui/dialogs.js', 'js/ui/dom.js', 'js/ui/html.js', 'js/ui/icons.js',
  'js/ui/layout.js', 'js/ui/render.js', 'js/ui/session-actions.js', 'js/ui/state.js', 'js/ui/step-editor.js',
  'js/ui/updates.js', 'js/ui/view-bets.js', 'js/ui/view-history.js', 'js/ui/view-sheet.js', 'js/ui/view-tree.js',
  'js/ui/wizard.js'];
// GitHub Pages lets browsers reuse files for 10 minutes; "reload" and "no-cache" ask the server anyway.
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('dareyou-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ version: VERSION });
  })());
});
// An open page asks which version is current; it offers a reload if its own is different.
self.addEventListener('message', (e) => { if (e.data === 'version?' && e.source) e.source.postMessage({ version: VERSION }); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return r;
  }).catch(() => caches.match(e.request)));
});
