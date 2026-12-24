/* 小朋友科普 · service worker. Registered by index.html only when served over http(s).
 * - install: precache the site (missing files are skipped, they never break install)
 * - same-origin GETs: stale-while-revalidate (fast and works offline; updates show on the next visit)
 * - activate: delete old caches of this site
 * After changing any file in web/, bump VERSION so installed home-screen copies refresh. */
(function () {
  'use strict';

  var VERSION = '1.0.0';
  var CACHE = 'kepu-shell-' + VERSION;
  var SHELL = [
    './',
    'index.html',
    'share.html',
    'manifest.webmanifest',
    'js/lib/qrcode.js',
    'icons/icon.svg',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/icon-maskable-512.png',
    'icons/apple-touch-icon.png'
  ];

  self.addEventListener('install', function (event) {
    event.waitUntil(caches.open(CACHE).then(function (cache) {
      return Promise.all(SHELL.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () { /* missing: skip */ });
      }));
    }).then(function () { return self.skipWaiting(); }));
  });

  self.addEventListener('activate', function (event) {
    event.waitUntil(caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k.indexOf('kepu-') === 0 && k !== CACHE;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); }));
  });

  function cacheable(res) { return res && res.status === 200 && (res.type === 'basic' || res.type === 'default'); }
  function stripSearch(u) { return u.split('#')[0].split('?')[0]; }

  self.addEventListener('fetch', function (event) {
    var req = event.request;
    if (req.method !== 'GET' || req.url.indexOf(self.location.origin + '/') !== 0) return;
    var isNav = req.mode === 'navigate';
    event.respondWith(caches.open(CACHE).then(function (cache) {
      return cache.match(req, { ignoreSearch: isNav }).then(function (hit) {
        var net = fetch(req).then(function (res) {
          if (cacheable(res)) cache.put(isNav ? stripSearch(req.url) : req, res.clone()).catch(function () { /* quota */ });
          return res;
        });
        if (hit) {
          event.waitUntil(net.catch(function () { /* offline: keep the cached copy */ }));
          return hit;
        }
        return net.catch(function () {
          if (isNav) {
            return cache.match('index.html').then(function (idx) {
              return idx || new Response('', { status: 504, statusText: 'Offline' });
            });
          }
          return new Response('', { status: 504, statusText: 'Offline' });
        });
      });
    }));
  });
})();
