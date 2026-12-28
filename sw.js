/* Bed Wars service worker — v1.8.2 PWA layer.
   Strategy (never trap players on an old build):
   - HTML / navigations: network-first, cache only as offline fallback.
   - Versioned game scripts (?v=NNN): cache-first (URL changes per release).
   - Other static assets (js/glb/png): stale-while-revalidate.
   - API / websocket / cross-origin: never intercepted.
   Bump CACHE when shipping a new build; old caches are deleted on activate
   and clients are claimed immediately. pwa.js shows an "update ready" toast
   and only reloads when the player is NOT in a match. */
'use strict';

var CACHE = 'bedwars-v183-pwa1';
var CORE = [
  '/',
  '/bedwars_3d.html',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
  '/three.min.js',
  '/GLTFLoader.js',
  '/enhance.js?v=183',
  '/overhaul.js?v=183',
  '/lobby.js?v=183',
  '/qr.js?v=183',
  '/account.js?v=183',
  '/graphics.js?v=183',
  '/animations.js?v=182',
  '/qol.js?v=183',
  '/pwa.js?v=183'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // addAll is all-or-nothing; cache individually so one missing asset
      // (e.g. mid-deploy) never blocks the whole install.
      return Promise.all(CORE.map(function (url) {
        return cache.add(url).catch(function () { /* optional */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function isCacheableAsset(url) {
  return /\.(?:js|css|png|jpe?g|gif|svg|ico|glb|gltf|bin|wasm|woff2|mp3|ogg|wav|json)$/i.test(url.pathname);
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; // backend API etc: untouched
  if (url.pathname.indexOf('/api/') !== -1) return;

  var isNav = req.mode === 'navigate' || /\.html$/i.test(url.pathname) || url.pathname === '/';
  if (isNav) {
    // Network-first: a fresh deploy is picked up on the next load, the
    // cached shell only saves an offline launch.
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put('/bedwars_3d.html', copy); });
        }
        return res;
      }).catch(function () {
        return caches.match('/bedwars_3d.html').then(function (hit) {
          return hit || caches.match('/');
        });
      })
    );
    return;
  }

  if (!isCacheableAsset(url)) return;

  var versioned = /[?&]v=\d+/.test(url.search);
  if (versioned) {
    // ?v=182 style URLs are immutable per release: cache-first.
    event.respondWith(
      caches.match(req).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) { c.put(req, copy); });
          }
          return res;
        });
      })
    );
    return;
  }

  // Everything else: serve cache fast, refresh in the background.
  event.respondWith(
    caches.match(req).then(function (hit) {
      var refresh = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || refresh;
    })
  );
});
