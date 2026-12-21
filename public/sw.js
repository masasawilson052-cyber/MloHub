const BUILD_ID = '__MLOHUB_BUILD_ID__';
const CACHE_NAME = `mlohub-shell-v2-${BUILD_ID}`;
const APP_SHELL = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/icons/android-chrome-192.png',
  '/icons/android-chrome-512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never cache Supabase API / auth requests
  if (url.pathname.startsWith('/rest/') || url.pathname.startsWith('/auth/') || url.pathname.startsWith('/functions/')) {
    return;
  }

  // Navigation requests: network-first, fallback to cached shell or bilingual offline.html
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('/offline.html')))
    );
    return;
  }

  // Static hashed app shell assets & icons: cache-first for instant Slow 3G loads
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/_expo/static/') || url.pathname.startsWith('/icons/') || url.pathname.startsWith('/assets/'))
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            caches.open(CACHE_NAME).then((c) => c.put(req, res.clone())).catch(() => {});
          }
          return res;
        });
      })
    );
  }
});

// Web Push notification handler (works with screen locked / tab backgrounded on Android Chrome)
self.addEventListener('push', (event) => {
  let data = { title: 'MloHub', body: 'Una arifa mpya kutoka MloHub.', url: '/', tag: 'mlohub-alert', requireInteraction: false };
  try {
    if (event.data) {
      const parsed = event.data.json();
      data = { ...data, ...parsed };
    }
  } catch {
    if (event.data) {
      data.body = event.data.text();
    }
  }

  const isKitchenOrder =
    data.eventType === 'ORDER_PLACED' ||
    data.eventType === 'NEW_ORDER' ||
    data.requireInteraction === true;

  event.waitUntil(
    self.registration.showNotification(data.title || 'MloHub', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: data.tag || 'mlohub-notification',
      renotify: true,
      requireInteraction: isKitchenOrder,
      vibrate: isKitchenOrder ? [300, 150, 300, 150, 400] : [200, 100, 200],
      data: { url: data.url || (isKitchenOrder ? '/restaurant-portal' : '/orders') },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification && event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client && client.url.includes(self.location.origin)) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
