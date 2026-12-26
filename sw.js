/* Trail Cheat: the offline worker. It is switched on only when a visitor saves an area (js/offline.js), and
   removes itself when the last saved area is deleted. Everyone else never has it.

   Rules, because a bad worker could leave people stuck on an old site:
   - The site's own pages, scripts and data come from the network whenever it answers. The saved copy is only the fallback.
   - Saved map pictures come from the saved copy first: they are the same pictures, and it spares the public servers.
   - Anything not listed here is left alone.
   - NEVER delete this file from the site: a browser that cannot find it keeps the old worker. To switch the worker off
     everywhere, set KILL to 'worker' (saved maps stay on the devices, unused) or 'everything' (saved maps go too) and
     publish. Browsers look for a new sw.js each time the site is opened, past this worker and past their own cache. */
'use strict';
var KILL = '';                       // '' | 'worker' | 'everything'

// Cache names, shared with js/offline.js: bcm-meta (the list of saved areas), bcm-site-<time> (one whole copy of the
// site's own files), bcm-layers (roads, trails and other layer files), bcm-area-<id> (one saved area's pictures).
var KNOWN = /^bcm-(meta$|layers$|site-|area-)/;
var ROOT = self.registration.scope;
var PAGE_WAIT = 5000, FILE_WAIT = 10000, WEAK_WAIT = 3000, PICTURE_WAIT = 25000;

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    var names = await caches.keys();
    await Promise.all(names.filter(function (n) {
      return /^bcm-/.test(n) && (KILL === 'everything' || !KNOWN.test(n));
    }).map(function (n) { return caches.delete(n); }));
    await self.clients.claim();
    if (KILL) await self.registration.unregister();
  })());
});

// ---- Is there signal? Learned from what the network does, and from the page (js/offline.js), which checks too.
var good = 0, bad = 0;               // when the network last answered, and last failed
function heard(ok) {
  if (ok) { good = Date.now(); bad = 0; return; }
  if (!bad) self.clients.matchAll().then(function (all) { all.forEach(function (c) { c.postMessage('no-signal'); }); });
  bad = Date.now(); good = 0;
}
function offline() {
  if (bad && Date.now() - bad < 15000) return true;
  return navigator.onLine === false && Date.now() - good > 30000;   // some computers say "offline" when they are not
}
self.addEventListener('message', function (e) { if (e.data && typeof e.data.signal === 'boolean') heard(e.data.signal); });
function within(promise, ms) {
  return new Promise(function (yes, no) {
    var t = setTimeout(function () { no(new Error('too slow')); }, ms);
    promise.then(function (v) { clearTimeout(t); yes(v); }, function (e) { clearTimeout(t); no(e); });
  });
}
// A map server that fails does not mean there is no signal: ask our own site, at most once every 10 seconds.
var asking = null, asked = 0;
function check() {
  if (asking && Date.now() - asked < 10000) return asking;
  asked = Date.now();
  asking = within(fetch(ROOT + 'favicon.svg?check', { cache: 'no-store' }), 4000)
    .then(function () { heard(true); }, function () { heard(false); });
  return asking;
}

// ---- The site's own files
var fromCopy = {};                   // pages opened from the saved copy take all their files from it, never a mix
function keyOf(url) {
  var p = url.pathname.slice(new URL(ROOT).pathname.length);
  if (!p) p = 'index.html';
  if (!/\.[a-z0-9]+$/i.test(p)) p += '.html';                      // the live site drops ".html" from addresses
  return ROOT + p;
}
async function saved(key) {
  var names = (await caches.keys()).filter(function (n) { return n.indexOf('bcm-site-') === 0; }).sort().reverse();
  for (var i = 0; i < names.length; i++) {
    var c = await caches.open(names[i]);
    if (!(await c.match(ROOT + 'copy-is-whole'))) continue;        // half written: never used
    var hit = await c.match(key, { ignoreVary: true });
    if (hit) return hit;
    break;
  }
  return caches.match(key, { cacheName: 'bcm-layers', ignoreVary: true });
}
// The whole answer, not only its first bytes: a weak signal can stall half way.
async function whole(req) {
  var r = await fetch(req);
  if (r.type === 'opaqueredirect' || r.redirected || !r.body) return r;
  var body = await r.blob();
  return new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers });
}
async function site(event, url) {
  var req = event.request, page = req.mode === 'navigate', copy = await saved(keyOf(url));
  function useCopy() {
    if (page && event.resultingClientId) fromCopy[event.resultingClientId] = true;
    return copy;
  }
  if (!copy) {
    try { var r = await within(fetch(req), offline() ? WEAK_WAIT : 60000); heard(true); return r; }
    catch (e) {
      // An area that was not saved: no roads there rather than an error. The page says the spot is not saved.
      if (e.name !== 'AbortError' && /\/layers\/[a-z]+\/[a-z_]+\.json$/.test(url.pathname)) {
        await check();
        if (offline()) return new Response('{"type":"FeatureCollection","features":[]}', { headers: { 'Content-Type': 'application/json' } });
      }
      return Response.error();
    }
  }
  if (offline() || (!page && fromCopy[event.clientId])) return useCopy();
  var net = whole(req);
  net.then(function () { heard(true); }, function () { /* handled below */ });
  try {
    var fresh = await within(net, page ? PAGE_WAIT : FILE_WAIT);
    return fresh.status >= 500 ? useCopy() : fresh;
  } catch (e) {
    if (e.name !== 'AbortError') heard(false);
    return useCopy();
  }
}

// ---- Map pictures
var CLEAR = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4AWMAAQAABQABNtCI3QAAAABJRU5ErkJggg==';   // one see-through dot
function clear() {
  return new Response(Uint8Array.from(atob(CLEAR), function (c) { return c.charCodeAt(0); }), { headers: { 'Content-Type': 'image/png' } });
}
function kindOf(url) {
  if (url.hostname === 'basemap.nationalmap.gov') return 'saved';
  if (url.hostname === 's3.amazonaws.com' && url.pathname.indexOf('/elevation-tiles-prod/') === 0) return 'saved';
  // Sharper photos that are not saved: with no signal they are left clear, so the saved USGS photo shows through.
  if (url.hostname === 'imagery.oregonexplorer.info' || url.hostname === 'imagery.nationalmap.gov' || url.hostname === 'gis.achdidaho.org' ||
    (url.hostname === 'planetarycomputer.microsoft.com' && url.pathname.indexOf('/tiles/') > 0)) return 'photo';
  if (url.hostname === 'elevation.nationalmap.gov') return 'steep';   // never left clear: no color would look like safe ground
  return '';
}
async function picture(req, kind) {
  var hit = kind === 'saved' && await caches.match(req.url, { ignoreVary: true });
  if (hit) return hit;
  try { return await within(fetch(req), offline() ? WEAK_WAIT : PICTURE_WAIT); }
  catch (e) {
    if (e.name === 'AbortError') return Response.error();
    if (!offline()) await check();
    if (!offline() || kind === 'steep') return Response.error();
    // "Not found" makes the map stretch the nearest wider picture it has, without an error message.
    return kind === 'photo' ? clear() : new Response('', { status: 404 });
  }
}

if (!KILL) self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET' || req.headers.get('X-BCM-Save')) return;   // js/offline.js saving or checking: straight to the network
  var url = new URL(req.url), kind = kindOf(url);
  if (kind) event.respondWith(picture(req, kind));
  else if (req.url.indexOf(ROOT) === 0) event.respondWith(site(event, url).catch(function () { return fetch(req); }));
});
