// =============================================================================
// Bankscart Service Worker — STRICT STATIC-ASSETS-ONLY POLICY.
// NEVER caches:
//   - /api/* responses (always network-only)
//   - HTML / document navigations or authenticated pages (/borrower, /lender, /admin, /login)
//   - Any personal data, cookies, or non-GET / cross-origin requests
//   - Localhost dev builds (so Turbopack non-hashed CSS/JS chunks never go stale)
// ONLY caches verified immutable static assets (/_next/static/*, /icons/*, /splash/*, /favicon*).
// =============================================================================

const CACHE_NAME = 'bankscart-static-v4';
const IS_LOCAL_DEV =
  self.location.hostname === 'localhost' ||
  self.location.hostname === '127.0.0.1';

const PRECACHE_ASSETS = [
  '/brand/bankscart-logo.png',
  '/brand/bankscart-mark.png',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-maskable-192x192.png',
  '/icons/icon-maskable-512x512.png',
  '/favicon.ico',
];

const STATIC_PATH_PREFIXES = [
  '/_next/static/',
  '/brand/',
  '/icons/',
  '/splash/',
  '/favicon/',
];

const STATIC_EXACT_PATHS = new Set([
  '/favicon.ico',
]);

const FORBIDDEN_PREFIXES = [
  '/api/',
  '/borrower',
  '/lender',
  '/admin',
  '/login',
  '/register',
  '/reset-password',
];

function isCacheableStaticRequest(request) {
  if (IS_LOCAL_DEV) return false;
  if (request.method !== 'GET') return false;
  if (request.mode === 'navigate') return false;

  const accept = request.headers.get('accept') || '';
  if (accept.includes('text/html')) return false;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return false;
  }

  // Strictly same-origin only.
  if (url.origin !== self.location.origin) return false;

  const p = url.pathname;
  if (FORBIDDEN_PREFIXES.some((prefix) => p === prefix || p.startsWith(prefix))) {
    return false;
  }

  if (STATIC_EXACT_PATHS.has(p)) return true;
  if (STATIC_PATH_PREFIXES.some((prefix) => p.startsWith(prefix))) return true;

  return false;
}

self.addEventListener('install', (event) => {
  if (IS_LOCAL_DEV) {
    event.waitUntil(self.skipWaiting());
    return;
  }
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('bankscart-static-') && (IS_LOCAL_DEV || k !== CACHE_NAME))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Pass straight through to the network for dev, APIs, HTML, authenticated routes,
  // cross-origin requests, and mutations — never touch Cache Storage.
  if (!isCacheableStaticRequest(request)) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached) return cached;

      const response = await fetch(request);
      // Only store successful, non-opaque, non-HTML, non-no-store responses.
      const contentType = response.headers.get('content-type') || '';
      const cacheControl = response.headers.get('cache-control') || '';
      if (
        response.ok &&
        response.type === 'basic' &&
        !contentType.includes('text/html') &&
        !contentType.includes('application/json') &&
        !cacheControl.toLowerCase().includes('no-store') &&
        !cacheControl.toLowerCase().includes('private')
      ) {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })
  );
});

// ---- Phone alerts (Phase 94) ---------------------------------------------------------------------
// The message carries only a language and a portal. The words are fixed here, so nothing personal or financial can
// ever appear on a locked screen. Nothing is stored or cached.
const ALERT_TEXT = { en: 'You have a new update on Bankscart', hi: 'Bankscart पर आपके लिए एक नई सूचना है' };
const ALERT_PAGES = { borrower: '/borrower/notifications', lender: '/lender/notifications' };

self.addEventListener('push', (event) => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch { /* show the plain alert */ }
  const lang = message.lang === 'hi' ? 'hi' : 'en';
  event.waitUntil(
    self.registration.showNotification('Bankscart', {
      body: ALERT_TEXT[lang],
      lang,
      icon: '/icons/icon-192x192.png',
      badge: '/icons/icon-96x96.png',
      tag: 'bankscart-update',
      data: { page: ALERT_PAGES[message.portal] || '/login' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const page = Object.values(ALERT_PAGES).includes(event.notification.data?.page) ? event.notification.data.page : '/login';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) => {
      const tab = open.find((c) => new URL(c.url).origin === self.location.origin);
      if (tab) return tab.navigate(page).then((c) => (c || tab).focus()).catch(() => self.clients.openWindow(page));
      return self.clients.openWindow(page);
    })
  );
});
