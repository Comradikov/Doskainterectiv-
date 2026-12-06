const CACHE = __CACHE__;
const PRECACHE = __PRECACHE__;
const assets = new Set(PRECACHE);

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      for (let i = 0; i < PRECACHE.length; i += 32)
        await cache.addAll(
          PRECACHE.slice(i, i + 32).map((path) => new Request(path, { cache: 'reload' })),
        );
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      const all = (await caches.keys()).filter((name) => name.startsWith('doska-shell-'));
      // Other tabs may still be using the previous build's lazy imports.
      await Promise.all(
        all
          .slice(0, -2)
          .filter((name) => name !== CACHE)
          .map((name) => caches.delete(name)),
      );
    })(),
  );
});
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});
self.addEventListener('fetch', (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    request.method !== 'GET' ||
    url.pathname.startsWith('/api/')
  )
    return;
  if (request.mode === 'navigate') {
    event.respondWith(
      caches
        .open(CACHE)
        .then((cache) => cache.match('/'))
        .then((page) => page ?? fetch(request)),
    );
  } else if (assets.has(url.pathname) || url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches
        .open(CACHE)
        .then((cache) => cache.match(url.pathname))
        .then(async (response) => response ?? (await caches.match(url.pathname)) ?? fetch(request)),
    );
  }
});
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    /* Ignore malformed metadata. */
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Доска', {
      body: data.body || 'Новое уведомление',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { path: data.path || '/' },
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = event.notification.data?.path;
  const url = new URL(typeof path === 'string' ? path : '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const existing = clients.find((client) => new URL(client.url).origin === url.origin);
      if (existing) {
        await existing.navigate(url.href);
        await existing.focus();
      } else await self.clients.openWindow(url.href);
    })(),
  );
});
