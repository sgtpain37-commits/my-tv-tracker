// Change the cache version when releasing any change to a precached file.
const prefix = `my-tv-tracker:${self.registration.scope}:`;
const cacheName = `${prefix}1.1.4`;
const shell = [
  './index.html', './styles.css', './app.js', './model.js', './tvmaze.js', './manifest.webmanifest',
  './assets/hero.webp', './assets/icon-192.png', './assets/icon-512.png', './assets/icon-maskable-512.png',
];
const scope = new URL(self.registration.scope);
const index = new URL('./index.html', scope).href;
const artworkCache = `my-tv-tracker-tvmaze:${scope.href}:artwork-v1`;
const artworkOrigin = 'https://static.tvmaze.com';
const artworkLimit = 180;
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
  if (['image', ''].includes(event.request.destination) && event.request.mode === 'cors'
      && url.origin === artworkOrigin && url.pathname.startsWith('/uploads/images/')) {
    event.respondWith(serveArtwork(event.request));
    return;
  }
  const appNavigation = event.request.mode === 'navigate'
    && url.origin === scope.origin
    && (url.pathname === scope.pathname || url.pathname === new URL(index).pathname);
  if (!appNavigation && !cachedURLs.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(appNavigation ? index : event.request) || fetch(event.request);
  })());
});

async function serveArtwork(request) {
  try {
    const cache = await caches.open(artworkCache).catch(() => null);
    const saved = await cache?.match(request).catch(() => null);
    if (saved) return saved;
    const response = await fetch(request);
    if (cache && response.ok && !response.redirected && response.headers.get('Content-Type')?.startsWith('image/')) {
      try {
        await cache.put(request, response.clone());
        const keys = await cache.keys();
        if (keys.length > artworkLimit) {
          await Promise.all(keys.slice(0, keys.length - artworkLimit).map(key => cache.delete(key)));
        }
      } catch {
        // Display the image even when the browser cannot retain it offline.
      }
    }
    return response;
  } catch {
    return Response.error();
  }
}
