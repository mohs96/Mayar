/* Miyar Production-Safe Service Worker
 * CRITICAL SAFETY GUARANTEES:
 * 1. NEVER caches /api/* responses (all offline study packs live strictly in IndexedDB).
 * 2. Network-First for HTML navigation so fresh Vercel deploys load immediately online.
 * 3. Cache-First strictly for static hashed Vite assets (/assets/*), icons, and KaTeX/fonts.
 * 4. Cleans up old cache versions immediately on activate.
 */
const CACHE_VERSION = 'miyar-shell-v1';
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const HTML_CACHE = `${CACHE_VERSION}-html`;

const CORE_SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) =>
        Promise.all(
          CORE_SHELL_URLS.map((url) =>
            cache.add(url).catch(() => {
              // Never fail SW installation if a single optional icon is missing
            })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !key.startsWith(CACHE_VERSION))
            .map((staleKey) => caches.delete(staleKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isStaticAssetRequest(url) {
  const path = url.pathname;
  if (path.startsWith('/assets/')) return true;
  if (path.startsWith('/pdfjs/')) return true;
  if (/\.(?:js|css|woff2?|ttf|eot|svg|png|jpe?g|webp|ico)$/i.test(path)) return true;
  return false;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // HARD RULE: NEVER intercept or cache /api/ routes!
  if (url.pathname.startsWith('/api/')) return;

  // Ignore browser extension or non-http(s) requests
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Allow Google Fonts caching only for stylesheets/woff2
  const isSameOrigin = url.origin === self.location.origin;
  const isGoogleFonts =
    url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';

  if (!isSameOrigin && !isGoogleFonts) return;

  // Network-First for SPA HTML navigation so fresh deploys appear immediately online
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(HTML_CACHE).then((cache) => cache.put('/', copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cachedShell =
            (await caches.match(request, { ignoreSearch: true })) ||
            (await caches.match('/'));
          if (cachedShell) return cachedShell;
          return new Response(
            '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>مِعيار — وضع الأوفلاين</title></head><body style="font-family:sans-serif;text-align:center;padding:48px;background:#F8F7FC;color:#2D2352"><h1>أنت حالياً بدون إنترنت</h1><p>يرجى إعادة المحاولة عند توفر الاتصال أو فتح فصل محفوظ للأوفلاين.</p></body></html>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        })
    );
    return;
  }

  // Cache-First strictly for immutable hashed static assets, icons, and fonts
  if (isGoogleFonts || isStaticAssetRequest(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((response) => {
            if (response && (response.ok || response.type === 'opaque')) {
              const copy = response.clone();
              caches
                .open(STATIC_CACHE)
                .then((cache) => cache.put(request, copy))
                .catch(() => {});
            }
            return response;
          })
          .catch(() => cached || new Response('', { status: 504 }));
      })
    );
  }
});
