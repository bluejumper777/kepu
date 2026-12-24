/* 小朋友科普 · service worker. Registered by index.html only when served over http(s).
 * - install: precache the site (missing files are skipped, they never break install)
 * - same-origin GETs: stale-while-revalidate (fast and works offline; updates show on the next visit)
 * - activate: delete old caches of this site
 * After changing any file in web/, bump VERSION so installed home-screen copies refresh. */
(function () {
  'use strict';

  var VERSION = '1.1.0';
  var CACHE = 'kepu-shell-' + VERSION;
  var AUDIO_LIST = 'audio/files.json';   // narration clips, written by tools/build-audio.py
  var SHELL = [
    './',
    'index.html',
    'share.html',
    'manifest.webmanifest',
    'audio/manifest.js',
    'js/lib/qrcode.js',
    'icons/icon.svg',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/icon-maskable-512.png',
    'icons/apple-touch-icon.png'
  ];

  function addAll(cache, urls) {
    return Promise.all(urls.map(function (url) {
      return cache.add(new Request(url, { cache: 'reload' })).catch(function () { /* missing: skip */ });
    }));
  }

  // The site plus every narration clip (about 3 MB), so it plays offline after the first visit.
  self.addEventListener('install', function (event) {
    event.waitUntil(caches.open(CACHE).then(function (cache) {
      return addAll(cache, SHELL).then(function () {
        return fetch(AUDIO_LIST, { cache: 'reload' }).then(function (r) { return r.ok ? r.json() : []; })
          .then(function (list) { return addAll(cache, Array.isArray(list) ? list : []); })
          .catch(function () { /* no list: clips are cached when first played */ });
      });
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

  /* Narration clips: cache-first. Safari asks for media with a Range header and only plays proper 206
   * answers, so ranges are cut out of the cached full file (same approach as 小朋友学拼音/web/sw.js). */
  function audioFirst(req) {
    var key = stripSearch(req.url);
    return caches.open(CACHE).then(function (cache) {
      return cache.match(key).then(function (hit) {
        if (hit) return ranged(req, hit);
        return fetch(key, { credentials: 'same-origin' }).then(function (res) {
          if (cacheable(res)) cache.put(key, res.clone()).catch(function () { /* quota */ });
          return ranged(req, res);
        });
      });
    }).catch(function () { return new Response('', { status: 504, statusText: 'Offline' }); });
  }

  function ranged(req, res) {
    var range = req.headers.get('range');
    if (!range || !res || res.status !== 200) return res;
    var m = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
    if (!m || (m[1] === '' && m[2] === '')) return res;
    return res.arrayBuffer().then(function (buf) {
      var size = buf.byteLength, start, end;
      if (m[1] === '') { start = Math.max(0, size - parseInt(m[2], 10)); end = size - 1; }
      else { start = parseInt(m[1], 10); end = m[2] === '' ? size - 1 : Math.min(parseInt(m[2], 10), size - 1); }
      if (!(start < size) || start > end) {
        return new Response('', { status: 416, statusText: 'Range Not Satisfiable', headers: { 'Content-Range': 'bytes */' + size } });
      }
      var body = buf.slice(start, end + 1);
      return new Response(body, {
        status: 206, statusText: 'Partial Content',
        headers: {
          'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg',
          'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
          'Content-Length': String(body.byteLength),
          'Accept-Ranges': 'bytes'
        }
      });
    });
  }

  self.addEventListener('fetch', function (event) {
    var req = event.request;
    if (req.method !== 'GET' || req.url.indexOf(self.location.origin + '/') !== 0) return;
    if (/\/audio\/tts\/[^\/?#]+\.mp3(\?|#|$)/i.test(req.url)) { event.respondWith(audioFirst(req)); return; }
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
