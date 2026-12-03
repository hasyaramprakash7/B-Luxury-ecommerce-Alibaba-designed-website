/* B Luxury service worker (shopper / seller / admin apps share this file). */
const VERSION = 'v3-10';
const STATIC = 'bl-static-' + VERSION;
const PAGES = 'bl-pages-' + VERSION;
const MEDIA = 'bl-media-' + VERSION;
const MEDIA_MAX = 120;
const PRECACHE = [
  '/offline', '/css/app.css', '/css/pwa.css', '/js/market.js', '/js/pwa.js',
  '/img/logo-bluxury.png', '/icons/shopper-192.png', '/icons/seller-192.png', '/icons/admin-192.png',
];
// Logged-in / private areas: network only, never served from cache.
const PRIVATE = /^\/(account|orders|order|seller|admin|checkout|cart|messages|chat|rfq\/my|notifications|login|logout|signup|register)(\/|$)/;
const BYPASS = /^\/(api|ws)(\/|$)/;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(STATIC).then((c) => Promise.all(PRECACHE.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))))
      // no skipWaiting: the page shows an "Update" button and asks the worker to take over (SKIP_WAITING)
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bl-') && ![STATIC, PAGES, MEDIA].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Web Push: alerts that arrive while the app is closed (sent by src/lib/pushsend.ts, encrypted for this device)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  const show = self.registration.showNotification(d.title || 'B Luxury', {
    body: d.body || 'You have a new notification.', icon: d.icon || '/icons/shopper-192.png', badge: d.icon || '/icons/shopper-192.png',
    tag: d.tag || 'bl', renotify: true, data: { url: d.url || '/' },
  });
  const badge = self.navigator && self.navigator.setAppBadge ? self.navigator.setAppBadge().catch(() => {}) : Promise.resolve();
  e.waitUntil(Promise.all([show, badge]));
});

// tapping a system notification opens (or focuses) the page it points to
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if (c.url === url && 'focus' in c) return c.focus(); }
    for (const c of list) { if ('navigate' in c && new URL(c.url).origin === self.location.origin) return c.focus().then(() => c.navigate(url)); }
    return self.clients.openWindow(url);
  }));
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING' || (e.data && e.data.type === 'SKIP_WAITING')) self.skipWaiting();
});

async function offlineResponse() {
  const c = await caches.open(STATIC);
  return (await c.match('/offline')) || new Response('You are offline.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
}

async function trim(cacheName, max) {
  const c = await caches.open(cacheName);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]); // oldest-inserted first
}

async function mediaFirst(req) {
  const c = await caches.open(MEDIA);
  const hit = await c.match(req);
  if (hit) {
    // LRU touch: re-insert so it becomes most recent
    c.put(req, hit.clone()).catch(() => {});
    return hit;
  }
  const res = await fetch(req);
  if (res.ok && res.status === 200) {
    c.put(req, res.clone()).then(() => trim(MEDIA, MEDIA_MAX)).catch(() => {});
  }
  return res;
}

async function staleWhileRevalidate(req) {
  const c = await caches.open(STATIC);
  const hit = await c.match(req);
  const net = fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()).catch(() => {}); return res; }).catch(() => hit);
  return hit || net;
}

async function networkFirstHtml(req) {
  try {
    const res = await fetch(req);
    // Only cache public, cookie-free responses
    if (res.ok && !res.headers.get('set-cookie') && !/no-store|private/i.test(res.headers.get('cache-control') || '')) {
      const c = await caches.open(PAGES);
      c.put(req, res.clone()).then(() => trim(PAGES, 40)).catch(() => {});
    }
    return res;
  } catch {
    const c = await caches.open(PAGES);
    return (await c.match(req)) || offlineResponse();
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  if (p === '/sw.js' || BYPASS.test(p) || req.headers.has('authorization') || req.headers.has('range')) return;
  if (url.searchParams.has('install')) { /* fall through, normal HTML */ }

  const isNav = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
  if (isNav) {
    if (PRIVATE.test(p)) {
      e.respondWith(fetch(req).catch(() => offlineResponse()));
    } else {
      e.respondWith(networkFirstHtml(req));
    }
    return;
  }
  if (p.startsWith('/media/')) { e.respondWith(mediaFirst(req).catch(() => Response.error())); return; }
  if (/^\/(css|js|img|icons)\//.test(p) || p === '/offline') { e.respondWith(staleWhileRevalidate(req)); return; }
});
