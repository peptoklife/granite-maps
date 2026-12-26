/* Keeps the site working with no signal. tools/import_ski.py fills in the version and the file list. */
'use strict';
var SHELL = 'shell-bogus-basin-260678e45bf8', FILES = ["/favicon.svg", "/icons/icon-180.png", "/icons/icon-192.png", "/icons/icon-512.png", "/ski/app/css/explore.css", "/ski/app/css/site.css", "/ski/app/fonts/Noto%20Sans%20Regular/0-255.pbf", "/ski/app/img/food.svg", "/ski/app/img/lift-1.svg", "/ski/app/img/lift-2.svg", "/ski/app/img/lift-3.svg", "/ski/app/img/lift-4.svg", "/ski/app/img/lift-6.svg", "/ski/app/img/lift-8.svg", "/ski/app/img/lift-carpet.svg", "/ski/app/img/lift-gondola.svg", "/ski/app/img/lift-ropetow.svg", "/ski/app/img/lift-tbar.svg", "/ski/app/img/patrol.svg", "/ski/app/img/restroom.svg", "/ski/app/js/app.js", "/ski/app/js/cable.js", "/ski/app/js/explore.js", "/ski/app/js/extras.js", "/ski/app/js/map.js", "/ski/app/js/route.js", "/ski/app/js/snow.js", "/ski/app/js/words.js", "/ski/bogus-basin/", "/ski/bogus-basin/data/areas.geojson", "/ski/bogus-basin/data/buildings.geojson", "/ski/bogus-basin/data/dem.geojson", "/ski/bogus-basin/data/info.geojson", "/ski/bogus-basin/data/lifts.geojson", "/ski/bogus-basin/data/peaks.geojson", "/ski/bogus-basin/data/places.geojson", "/ski/bogus-basin/data/runs.geojson", "/ski/bogus-basin/data/steep.geojson", "/ski/bogus-basin/data/tiles.geojson", "/ski/bogus-basin/data/trees.geojson", "/ski/bogus-basin/manifest.webmanifest", "/vendor/maplibre-gl/maplibre-gl.css", "/vendor/maplibre-gl/maplibre-gl.js"];

self.addEventListener('install', function (ev) {
  ev.waitUntil(caches.open(SHELL).then(function (c) {
    return c.addAll(FILES.map(function (u) { return new Request(u, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (ev) {
  ev.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('shell-bogus-basin-') === 0 && k !== SHELL; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (ev) {
  var r = ev.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname === '/ski/bogus-basin-sw.js' || /\/pack\.json$|\.pdf$/.test(u.pathname)) return;
  // Saving a map asks with no-store: that must reach the server, not an older saved copy. (Reloading a page uses other words, and must work with no signal.)
  if (r.cache === 'no-store') return;
  ev.respondWith(caches.open(SHELL).then(function (c) { return c.match(r.mode === 'navigate' ? '/ski/bogus-basin/' : r, { ignoreSearch: true }); })
    .then(function (hit) { return hit || caches.match(r, { ignoreSearch: true }); })
    .then(function (hit) {
      return hit || fetch(r).catch(function (e) {
        if (r.mode === 'navigate') return caches.match('/ski/bogus-basin/').then(function (h) { if (h) return h; throw e; });
        throw e;
      });
    }));
});
