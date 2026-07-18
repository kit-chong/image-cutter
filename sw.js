/*
  Cutting Table — service worker (offline support)
  ------------------------------------------------
  Strategy:
    • The app page (HTML) uses network-first, so when you're online you always
      get the latest version, and when you're offline you get the cached copy.
    • Libraries and fonts from CDNs are cache-first (they rarely change), so
      they load instantly and work offline after the first visit.
    • The ~45 MB AI model is NOT handled here — Transformers.js caches it itself
      in the browser, so it persists and loads offline automatically. We just
      pass those requests straight through so we don't store 45 MB twice.

  Bump CACHE_VERSION whenever this file changes to retire the old cache.
*/
const CACHE_VERSION = 'cutting-table-v3';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon.png'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE_VERSION).then((c) => c.addAll(SHELL)).catch(() => {})
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function isModelHost(url) {
  return url.hostname.includes('huggingface.co') ||
         url.hostname.includes('hf.co') ||
         url.hostname.includes('cdn-lfs');
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch { return; }

  // Let Transformers.js manage the big model files itself.
  if (isModelHost(url)) return;

  // The page itself: network-first (so updates land), fall back to cache offline.
  if (req.mode === 'navigate' || req.destination === 'document') {
    e.respondWith(
      fetch(req)
        .then((res) => { cachePut(req, res.clone()); return res; })
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // Everything else (scripts, fonts, styles, icon): cache-first, fill on first use.
  e.respondWith(
    caches.match(req).then((hit) =>
      hit || fetch(req).then((res) => { cachePut(req, res.clone()); return res; })
    ).catch(() => caches.match(req))
  );
});

function cachePut(req, res) {
  // Cache successful basic/cors responses; ignore opaque/errored ones quietly.
  if (!res || (res.status !== 200 && res.type !== 'opaque')) return;
  caches.open(CACHE_VERSION).then((c) => c.put(req, res)).catch(() => {});
}
