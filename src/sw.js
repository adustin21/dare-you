/* App shell: network first, cache fallback, so updates show up and offline still works. */
const VERSION = __VERSION__,
  CACHE = 'dareyou-v' + VERSION;
// The build fills in the list of files (see vite.config.js).
const SHELL = __SHELL__;
// GitHub Pages lets browsers reuse files for 10 minutes; "reload" and "no-cache" ask the server anyway.
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('dareyou-') && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
      for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ version: VERSION });
    })(),
  );
});
// An open page asks which version is current; it offers a reload if its own is different.
self.addEventListener('message', (e) => {
  if (e.data === 'version?' && e.source) e.source.postMessage({ version: VERSION });
});
// ignoreVary: a server that sends "Vary: Origin" (vite preview does) would otherwise hide the cached files offline.
const kept = (request) => caches.match(request, { ignoreVary: true });
async function fresh(e) {
  const r = await fetch(e.request, { cache: 'no-cache' });
  if (r.ok) {
    const copy = r.clone();
    e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
  }
  return r;
}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // a sealed card is named after what is in it, so a kept one is never out of date
  const card = url.pathname.includes('/packs/');
  e.respondWith(card ? kept(e.request).then((r) => r || fresh(e)) : fresh(e).catch(() => kept(e.request)));
});
