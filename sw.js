/* SteadyGain Service Worker v1.0.0 */
const CACHE_NAME = 'steadygain-shell-v1';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Cache each asset individually so a redirect on './' on some hosts never aborts install
    await Promise.allSettled(
      APP_SHELL.map(async (url) => {
        try {
          const req = new Request(url, { cache: 'reload' });
          const res = await fetch(req);
          if (res && res.ok) {
            await cache.put(url, res);
          }
        } catch (err) {
          // Non-fatal; asset will be fetched/cached on demand
        }
      })
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k !== CACHE_NAME)
        .map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Only cache GET requests
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Only handle same-origin http/https requests; never intercept Gemini API or external hosts
  if (url.origin !== self.location.origin) return;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Navigation requests (HTML): network-first, fall back to cached index.html
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    event.respondWith((async () => {
      try {
        const netRes = await fetch(req);
        if (netRes && netRes.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put('./index.html', netRes.clone()).catch(() => {});
        }
        return netRes;
      } catch (err) {
        const cache = await caches.open(CACHE_NAME);
        return (
          (await cache.match('./index.html')) ||
          (await cache.match('./')) ||
          new Response('SteadyGain is offline. Please reopen after connecting once.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          })
        );
      }
    })());
    return;
  }

  // Static app shell assets: cache-first, background revalidate
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req, { ignoreSearch: true });
    const fetchPromise = fetch(req)
      .then((res) => {
        if (res && res.ok) {
          cache.put(req, res.clone()).catch(() => {});
        }
        return res;
      })
      .catch(() => null);

    if (cached) {
      event.waitUntil(fetchPromise);
      return cached;
    }
    const netRes = await fetchPromise;
    return netRes || Response.error();
  })());
});
