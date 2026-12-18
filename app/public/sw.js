/**
 * JamEats Service Worker
 *
 * Minimal offline-first shell:
 *  - Precache the app shell ("/"), the offline fallback page ("/offline"), and brand icons.
 *  - Precache the `_next/static` chunks referenced by the offline page HTML so it renders offline.
 *  - Navigation requests: network first, falling back to the cached page or /offline.
 *  - Same-origin static assets: stale-while-revalidate.
 *  - Cross-origin requests (images, APIs) are never intercepted.
 */

const CACHE_VERSION = 'jameats-v6';
const SHELL_URLS = [
  '/',
  '/offline',
  '/manifest.json',
  '/logo.png',
  '/logo-mark.png',
  '/icons/icon-192x192.png',
];
const OFFLINE_URL = '/offline';
const OFFLINE_ASSET_RE = /\/_next\/static\/[^"'\\\s<>()]+/g;
const NO_CACHE_NAV_PREFIXES = ['/admin', '/vendor', '/orders', '/profile', '/cart', '/login'];

function isProtectedNavPath(pathname) {
  return NO_CACHE_NAV_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

async function precacheUrl(cache, url) {
  try {
    const response = await fetch(url, { cache: 'reload' });
    if (response && response.ok) {
      await cache.put(url, response);
    }
  } catch {
    // Best-effort precache: never block install on a single missing asset.
  }
}

async function precacheOfflinePage(cache) {
  let response;
  try {
    response = await fetch(OFFLINE_URL, { cache: 'reload' });
  } catch {
    return;
  }
  if (!response || !response.ok) return;

  let html = '';
  try {
    html = await response.clone().text();
  } catch {
    html = '';
  }
  await cache.put(OFFLINE_URL, response);

  const assetUrls = new Set();
  let match;
  OFFLINE_ASSET_RE.lastIndex = 0;
  while ((match = OFFLINE_ASSET_RE.exec(html)) !== null) {
    assetUrls.add(match[0]);
  }
  await Promise.allSettled(Array.from(assetUrls).map((assetUrl) => precacheUrl(cache, assetUrl)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      await Promise.allSettled(
        SHELL_URLS.filter((url) => url !== OFFLINE_URL).map((url) => precacheUrl(cache, url)),
      );
      await precacheOfflinePage(cache);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // App navigations: network first, fall back to cache (public routes only), then offline page.
  if (request.mode === 'navigate') {
    const protectedNav = isProtectedNavPath(url.pathname);
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (!protectedNav && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches
              .open(CACHE_VERSION)
              .then((cache) => cache.put(request, copy))
              .catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_VERSION);
          if (!protectedNav) {
            const cached = await cache.match(request);
            if (cached) return cached;
          }
          const offline = await cache.match(OFFLINE_URL);
          if (offline) return offline;
          return new Response('Offline', {
            status: 503,
            statusText: 'Offline',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }),
    );
    return;
  }

  // Same-origin static assets: serve from cache, revalidate in background.
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/logo.png' ||
    url.pathname === '/logo-mark.png' ||
    url.pathname === '/manifest.json'
  ) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        const cached = await cache.match(request);
        const network = fetch(request)
          .then((response) => {
            if (response.ok && response.type === 'basic') {
              cache.put(request, response.clone()).catch(() => {});
            }
            return response;
          })
          .catch(() => cached || Response.error());
        return cached || network;
      }),
    );
  }
});
