/* Keeps the site working with no signal. tools/import_ski.py fills in the version and the file list. */
'use strict';
var SHELL = 'shell-lost-trail-a110bc1382aa', FILES = ["/favicon.svg", "/icons/icon-180.png", "/icons/icon-192.png", "/icons/icon-512.png", "/ski/app/css/explore.css", "/ski/app/css/site.css", "/ski/app/fonts/Noto%20Sans%20Regular/0-255.pbf", "/ski/app/img/food.svg", "/ski/app/img/lift-1.svg", "/ski/app/img/lift-2.svg", "/ski/app/img/lift-3.svg", "/ski/app/img/lift-4.svg", "/ski/app/img/lift-6.svg", "/ski/app/img/lift-8.svg", "/ski/app/img/lift-carpet.svg", "/ski/app/img/lift-gondola.svg", "/ski/app/img/lift-ropetow.svg", "/ski/app/img/lift-tbar.svg", "/ski/app/img/patrol.svg", "/ski/app/img/restroom.svg", "/ski/app/js/app.js", "/ski/app/js/cable.js", "/ski/app/js/explore.js", "/ski/app/js/extras.js", "/ski/app/js/map.js", "/ski/app/js/route.js", "/ski/app/js/snow.js", "/ski/app/js/words.js", "/ski/lost-trail/", "/ski/lost-trail/data/areas.geojson", "/ski/lost-trail/data/buildings.geojson", "/ski/lost-trail/data/dem.geojson", "/ski/lost-trail/data/info.geojson", "/ski/lost-trail/data/lifts.geojson", "/ski/lost-trail/data/peaks.geojson", "/ski/lost-trail/data/places.geojson", "/ski/lost-trail/data/runs.geojson", "/ski/lost-trail/data/steep.geojson", "/ski/lost-trail/data/tiles.geojson", "/ski/lost-trail/data/trees.geojson", "/ski/lost-trail/manifest.webmanifest", "/vendor/maplibre-gl/maplibre-gl.css", "/vendor/maplibre-gl/maplibre-gl.js"];

self.addEventListener('install', function (ev) {
  ev.waitUntil(caches.open(SHELL).then(function (c) {
    return c.addAll(FILES.map(function (u) { return new Request(u, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (ev) {
  ev.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('shell-lost-trail-') === 0 && k !== SHELL; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (ev) {
  var r = ev.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname === '/ski/lost-trail-sw.js' || /\/pack\.json$|\.pdf$/.test(u.pathname)) return;
  // Saving a map asks with no-store: that must reach the server, not an older saved copy. (Reloading a page uses other words, and must work with no signal.)
  if (r.cache === 'no-store') return;
  ev.respondWith(caches.open(SHELL).then(function (c) { return c.match(r.mode === 'navigate' ? '/ski/lost-trail/' : r, { ignoreSearch: true }); })
    .then(function (hit) { return hit || caches.match(r, { ignoreSearch: true }); })
    .then(function (hit) {
      return hit || fetch(r).catch(function (e) {
        if (r.mode === 'navigate') return caches.match('/ski/lost-trail/').then(function (h) { if (h) return h; throw e; });
        throw e;
      });
    }));
});
