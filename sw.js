// Change the cache version when releasing any change to a precached file.
const prefix = `my-tv-tracker:${self.registration.scope}:`;
const cacheName = `${prefix}1.0.0`;
const shell = [
  './index.html', './styles.css', './app.js', './model.js', './manifest.webmanifest',
  './assets/hero.webp', './assets/icon-192.png', './assets/icon-512.png', './assets/icon-maskable-512.png',
];
const scope = new URL(self.registration.scope);
const index = new URL('./index.html', scope).href;
const cachedURLs = new Set(shell.map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(shell.map(path => new Request(new URL(path, scope), { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const appNavigation = event.request.mode === 'navigate'
    && url.origin === scope.origin
    && (url.pathname === scope.pathname || url.pathname === new URL(index).pathname);
  if (!appNavigation && !cachedURLs.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(appNavigation ? index : event.request) || fetch(event.request);
  })());
});
