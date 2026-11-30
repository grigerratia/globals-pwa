const CACHE_PREFIX = 'globals-pwa-cache-';
let ACTIVE_CACHE = `${CACHE_PREFIX}v1`;

async function getPrecacheManifest() {
  try {
    const res = await fetch('/precache-manifest.json', { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const manifest = await getPrecacheManifest();
      if (manifest?.version) {
        ACTIVE_CACHE = `${CACHE_PREFIX}${manifest.version}`;
      }
      const cache = await caches.open(ACTIVE_CACHE);
      const urls = new Set([
        '/',
        '/index.html',
        '/manifest.webmanifest',
        '/favicon.png',
        '/icon-192.png',
        '/icon-512.png',
        '/apple-touch-icon.png',
        ...(Array.isArray(manifest?.urls) ? manifest.urls : [])
      ]);

      await Promise.allSettled(
        [...urls].map((u) =>
          cache.add(new Request(u, { cache: 'reload' })).catch(() => {})
        )
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const manifest = await getPrecacheManifest();
      if (manifest?.version) {
        ACTIVE_CACHE = `${CACHE_PREFIX}${manifest.version}`;
      }
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && k !== ACTIVE_CACHE)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (
    url.origin !== self.location.origin &&
    !url.hostname.includes('fonts.googleapis.com') &&
    !url.hostname.includes('fonts.gstatic.com')
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const networkResp = await fetch(request);
          if (networkResp && networkResp.ok) {
            const cache = await caches.open(ACTIVE_CACHE);
            cache.put('/index.html', networkResp.clone()).catch(() => {});
          }
          return networkResp;
        } catch {
          const cachedIndex =
            (await caches.match('/index.html')) ||
            (await caches.match('/'));
          return cachedIndex || new Response('Sin conexión', { status: 503 });
        }
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cached = await caches.match(request);
      if (cached) return cached;

      try {
        const resp = await fetch(request);
        if (resp && resp.ok && (resp.type === 'basic' || resp.type === 'cors')) {
          const cache = await caches.open(ACTIVE_CACHE);
          cache.put(request, resp.clone()).catch(() => {});
        }
        return resp;
      } catch {
        return new Response('', { status: 504 });
      }
    })()
  );
});
