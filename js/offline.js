/* Trailcheat: save a piece of the live map in this browser, so the map, its layers and the 3D view open there
   with no signal. Nothing is asked for until the visitor taps Save, and everything stays on the device.

   Saved: USGS topo, USGS imagery, the 3D heights, the layer files and the site's own files. NOT saved: the sharper Oregon
   (OSIP) photo, whose service states no license and has tile export switched off, and USGS NAIP Plus, whose
   server makes each picture on request and refuses bursts. sw.js serves the saved copy; the cache names are listed there. */
(function () {
  'use strict';
  var B = window.BCM, tools = document.querySelector('.tools-body');
  if (!B || !B.map || !tools) return;
  var map = B.map;
  function $(id) { return document.getElementById(id); }

  // ---- Limits, so that saving never floods the public servers
  var SIZES = [3, 6, 12];            // miles on a side: the sizes of the PDF sheets
  var FINEST = 16;                   // the finest zoom USGS publishes for both base maps (about 5.5 ft a dot here)
  var MOST_PICTURES = 6500;          // one area; 12 x 12 miles of both maps is about 6,000
  var MOST_AREAS = 5;
  // How far past the box, in km, each wider view reaches: the far hills for "Stand here and look around" (js/stand.js).
  var REACH = { 9: 80, 10: 56, 11: 28, 12: 12 };
  var AT_ONCE = 4, GAP = 40;         // 4 requests at a time, and never more than 25 a second
  var TRIES = 4, GIVE_UP = 25;       // tries for one file; failures in a row before stopping altogether
  // Measured 25 Dec 2026, in KB a picture, and MB of layer files an area. Only used for the estimate.
  var KB = { topo: 18, sat: 25, dem: 125 };
  var LAYER_MB = { granite: 15, winom: 1, eaglecap: 29, weiser: 8, cascade: 10, lowman: 8, homedale: 7, boise: 13, atlanta: 7,
    silvercity: 6, murphy: 7, bruneau: 6 };

  var ROOT = new URL('.', window.location.href).href;
  var OURS = { 'X-BCM-Save': '1' };  // tells sw.js to stay out of the way; only ever sent to this site
  var FONT = 'vendor/fonts/Noto%20Sans%20Regular/0-255.pbf';
  var CAN = 'serviceWorker' in navigator && 'caches' in window && window.isSecureContext;

  // ---- The list of saved areas. Kept beside the pictures, so the browser clears both or neither.
  var list = [], layersAt = 0;
  async function readList() {
    if (!(await caches.has('bcm-meta'))) return;
    var r = await (await caches.open('bcm-meta')).match(ROOT + 'saved-areas');
    if (!r) return;
    var d = await r.json();
    list = d.areas || []; layersAt = d.layersAt || 0;
  }
  async function writeList() {
    await (await caches.open('bcm-meta')).put(ROOT + 'saved-areas', new Response(JSON.stringify({ areas: list, layersAt: layersAt })));
  }

  // ---- What an area needs
  function boxOf(c, miles) {
    var lat = miles * 1609.344 / 2 / 111132, lng = miles * 1609.344 / 2 / (111320 * Math.cos(c.lat * Math.PI / 180));
    return [c.lng - lng, c.lat - lat, c.lng + lng, c.lat + lat];
  }
  function tileX(lng, z) { return Math.floor((lng + 180) / 360 * Math.pow(2, z)); }
  function tileY(lat, z) { return Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * Math.pow(2, z)); }
  // The addresses must be letter for letter what the map asks for, so they come from the map itself.
  function template(kind) {
    return kind === 'dem' ? B.view3d.heights : map.getStyle().sources[kind === 'sat' ? 'satquick' : 'topo'].tiles[0];
  }
  function pictures(box, bases) {
    var out = [];
    bases.concat('dem').forEach(function (kind) {
      var t = template(kind), last = kind === 'dem' ? 13 : FINEST;
      for (var z = 7; z <= last; z++) {
        var ring = z <= 12 ? 1 : 0;       // wider views a little past the edge, so the map does not stop dead there
        var up = (REACH[z] || 0) / 111.132, side = up / Math.cos(box[1] * Math.PI / 180);
        var x0 = Math.min(tileX(box[0], z) - ring, tileX(box[0] - side, z)), x1 = Math.max(tileX(box[2], z) + ring, tileX(box[2] + side, z));
        var y0 = Math.min(tileY(box[3], z) - ring, tileY(box[3] + up, z)), y1 = Math.max(tileY(box[1], z) + ring, tileY(box[1] - up, z));
        for (var x = x0; x <= x1; x++)
          for (var y = y0; y <= y1; y++)
            out.push({ z: z, kind: kind, url: t.replace('{z}', z).replace('{x}', x).replace('{y}', y) });
      }
    });
    return out.sort(function (a, b) { return a.z - b.z; });      // wide views first: a part-saved area is still a map
  }
  var AREAS = null;
  async function areas() {
    if (!AREAS) {
      var r = await fetch('layers/areas.json');
      if (!r.ok) throw new Error('areas');
      AREAS = await r.json();
    }
    return AREAS;
  }
  function areasIn(all, box) {
    function hit(a) { return a.box[0] < box[2] && a.box[2] > box[0] && a.box[1] < box[3] && a.box[3] > box[1]; }
    return all.filter(function (a) { return hit(a) || all.some(function (o) { return o.beside === a.id && hit(o); }); });
  }
  var NAMES = 'layers/names.json';
  function layerFiles(all, recs) {
    var out = ['layers/areas.json'];
    // Search: the landmarks of every area, and every name within about 35 miles (also the summits named in the standing view)
    out.push(NAMES);
    all.filter(function (a) {
      return recs.some(function (r) { return a.box[0] < r.box[2] + 0.75 && a.box[2] > r.box[0] - 0.75 && a.box[1] < r.box[3] + 0.51 && a.box[3] > r.box[1] - 0.51; });
    }).forEach(function (a) { out.push('layers/' + a.id + '/places.json'); });
    all.filter(function (a) { return recs.some(function (r) { return r.layers.indexOf(a.id) >= 0; }); }).forEach(function (a) {
      a.files.forEach(function (f) { if (f !== 'places') out.push('layers/' + a.id + '/' + f + '.json'); });
    });
    return out;
  }

  // ---- Fetching, gently
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function timed(url, ms, options, stop) {
    var c = new AbortController(), t = setTimeout(function () { c.abort(); }, ms), end = function () { c.abort(); };
    if (stop) stop.addEventListener('abort', end);
    return fetch(url, Object.assign({ signal: c.signal }, options)).then(async function (r) {
      return { ok: r.ok, status: r.status, headers: r.headers, body: await r.blob() };
    }).finally(function () { clearTimeout(t); if (stop) stop.removeEventListener('abort', end); });
  }
  function signal() {
    return timed(ROOT + 'favicon.svg?check', 6000, { headers: OURS, cache: 'no-store' }).then(function (r) { return r.ok; }, function () { return false; });
  }
  function stopped() { var e = new Error('stopped'); e.name = 'AbortError'; return e; }
  var nextStart = 0;
  async function get(url, job, own) {
    for (var n = 1; ; n++) {
      if (job.stop.signal.aborted) throw stopped();
      var wait = Math.max(0, nextStart - Date.now());
      nextStart = Math.max(nextStart, Date.now()) + GAP;
      await sleep(wait);
      var r = null;
      try { r = await timed(url, 60000, own ? { headers: OURS, cache: 'no-cache' } : {}, job.stop.signal); } catch (e) { /* below */ }
      if (job.stop.signal.aborted) throw stopped();
      if (r && r.ok && r.body.size && (own || /^image\//.test(r.body.type))) { job.fails = 0; return r; }
      if (!(await signal())) {           // no signal: wait for it, and do not count this try
        job.waiting = true; job.tell();
        while (!(await signal())) { if (job.stop.signal.aborted) throw stopped(); await sleep(4000); }
        job.waiting = false; job.tell();
        n--;
        await sleep(1000);
        continue;
      }
      if (++job.fails >= GIVE_UP) { job.refused = true; job.stop.abort(); throw stopped(); }
      if (n >= TRIES) return null;
      var ask = r && parseInt(r.headers.get('Retry-After'), 10);
      await sleep(ask > 0 ? Math.min(ask, 60) * 1000 : Math.pow(3, n - 1) * 1000 * (0.7 + Math.random() * 0.6));
    }
  }
  // Runs work over a list, a few at a time. One error stops the rest.
  async function each(items, work) {
    var i = 0, broke = null;
    async function worker() {
      while (i < items.length && !broke) { try { await work(items[i++]); } catch (e) { broke = broke || e; } }
    }
    await Promise.all(Array.apply(null, Array(AT_ONCE)).map(worker));
    if (broke) throw broke;
  }
  function put(cache, url, r) {
    var h = {};
    r.headers.forEach(function (v, k) { if (!/^(content-encoding|content-length|vary|set-cookie|age)$/i.test(k)) h[k] = v; });
    return cache.put(url, new Response(r.body, { headers: h }));
  }

  // ---- The site's own files, as one whole copy: a half-made copy is never used, and a new one replaces the old at once.
  async function copySite(job) {
    var name = 'bcm-site-' + Date.now(), c = await caches.open(name), files = [FONT, 'js/plan-worker.js'], seen = {};
    try {
      var pages = ['map.html', 'index.html', 'downloads.html'];
      for (var i = 0; i < pages.length; i++) {
        var r = await get(ROOT + pages[i], job, true);
        if (!r) throw new Error('site');
        await put(c, ROOT + pages[i], r);
        // The pages say which files they need, so a script added later is not forgotten here.
        new DOMParser().parseFromString(await r.body.text(), 'text/html').querySelectorAll('script[src], link[href], img[src]')
          .forEach(function (n) { files.push(n.getAttribute('src') || n.getAttribute('href')); });
      }
      files = files.map(function (f) { return new URL(f, ROOT).href; }).filter(function (u) { return u.indexOf(ROOT) === 0 && !seen[u] && (seen[u] = true); });
      await each(files, async function (u) {
        var f = await get(u, job, true);
        if (!f) throw new Error('site');
        await put(c, u, f);
      });
      await c.put(ROOT + 'copy-is-whole', new Response('yes'));
    } catch (e) { await caches.delete(name); throw e; }
    await Promise.all((await caches.keys()).filter(function (n) { return n.indexOf('bcm-site-') === 0 && n < name; })
      .map(function (n) { return caches.delete(n); }));
  }
  function newJob(tell) { return { stop: new AbortController(), fails: 0, waiting: false, refused: false, tell: tell || function () {} }; }

  // ---- Saving
  var job = null;
  async function count(rec) {               // counted from what is really there, never from memory
    var have = {}, keys = await (await caches.open('bcm-area-' + rec.id)).keys(), all = pictures(rec.box, rec.bases);
    keys.forEach(function (k) { have[k.url] = true; });
    rec.total = all.length;
    return all.filter(function (p) { return !have[p.url]; });
  }
  async function save(rec) {
    var lock = null;
    job = newJob(draw);
    job.rec = rec; job.done = 0; job.all = 0; job.step = 'Getting ready'; job.began = Date.now();
    show('saving');
    try { lock = await navigator.wakeLock.request('screen'); } catch (e) { /* not on this phone, or it said no */ }
    rec.problem = '';
    try {
      if (navigator.storage && navigator.storage.persist) await navigator.storage.persist().catch(function () {});
      if (list.indexOf(rec) < 0) list.push(rec);
      await writeList();
      await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
      await navigator.serviceWorker.ready;
      watch();
      job.step = 'Saving the site and its layers'; draw();
      await copySite(job);
      var all = await areas(), lc = await caches.open('bcm-layers'), files = layerFiles(all, [rec]), lost = 0;
      job.all = files.length;
      await each(files, async function (f) {
        var r = await get(ROOT + f, job, true);
        if (r) { await put(lc, ROOT + f, r); job.done++; draw(); } else if (f !== NAMES) lost++;
      });
      if (!layersAt) layersAt = Date.now();
      rec.layersLost = lost;
      rec.name = await nameOf(rec) || rec.name;
      var cache = await caches.open('bcm-area-' + rec.id), left = await count(rec);
      job.step = 'pictures'; job.all = rec.total; job.done = rec.total - left.length; job.start = job.done; job.began = Date.now(); draw();
      await each(left, async function (p) {
        var r = await get(p.url, job, false);
        if (!r) return;
        await put(cache, p.url, r);
        rec.bytes += r.body.size;
        job.done++;
        if (job.done % 100 === 0) await writeList();
        draw();
      });
    } catch (e) {
      if (e.name === 'QuotaExceededError' || /quota/i.test(e.message)) rec.problem = 'room';
      else if (job.refused) rec.problem = 'refused';
      else if (e.name === 'AbortError') rec.problem = 'stopped';
      else { rec.problem = 'failed'; if (window.console) console.warn(e); }
      job.stop.abort();
    }
    try {
      rec.missing = (await count(rec)).length;
      rec.date = Date.now();
      rec.whole = !rec.problem && !rec.missing && !rec.layersLost;
      await writeList();
    } catch (e) { rec.whole = false; rec.problem = rec.problem || 'room'; }
    if (lock) lock.release().catch(function () {});
    job = null;
    show('list');
    B.toast(rec.whole ? 'Saved. This area now opens with no signal. Try it once in airplane mode before you go.' : 'Not everything was saved: ' + state(rec), !rec.whole);
  }
  async function nameOf(rec) {              // the nearest town, looked up in the files just saved
    var best = null, c = [(rec.box[0] + rec.box[2]) / 2, (rec.box[1] + rec.box[3]) / 2], lc = await caches.open('bcm-layers');
    for (var i = 0; i < rec.layers.length; i++) {
      var r = await lc.match(ROOT + 'layers/' + rec.layers[i] + '/places.json');
      (r ? await r.json() : []).forEach(function (p) {
        if (p[1] !== 'Town or place' || p.length !== 4) return;
        var d = Math.pow((p[2] - c[0]) * 0.71, 2) + Math.pow(p[3] - c[1], 2);
        if (!best || d < best.d) best = { d: d, n: p[0] };
      });
    }
    return best && 'Near ' + best.n;
  }
  async function remove(rec) {
    await caches.delete('bcm-area-' + rec.id);
    list = list.filter(function (r) { return r !== rec; });
    if (!list.length) {                     // nothing saved: leave nothing behind, the worker included
      var names = await caches.keys();
      await Promise.all(names.filter(function (n) { return /^bcm-/.test(n); }).map(function (n) { return caches.delete(n); }));
      var reg = await navigator.serviceWorker.getRegistration(ROOT);
      if (reg) await reg.unregister();
      layersAt = 0;
      return;
    }
    await writeList();
    var lc = await caches.open('bcm-layers'), all = await lc.match(ROOT + 'layers/areas.json');
    if (!all) return;
    var keep = layerFiles(await all.json(), list).map(function (f) { return ROOT + f; });
    await Promise.all((await lc.keys()).filter(function (k) { return keep.indexOf(k.url) < 0; }).map(function (k) { return lc.delete(k); }));
  }
  // With signal, the saved copy of the site is renewed at each visit and the layers every 3 days. Unchanged files cost a few bytes.
  async function renew() {
    if (job || !list.length || !online || !(await navigator.serviceWorker.getRegistration(ROOT))) return;
    var quiet = newJob();
    try {
      await copySite(quiet);
      if (Date.now() - layersAt < 3 * 86400000) return;
      AREAS = null;
      var lc = await caches.open('bcm-layers');
      await each(layerFiles(await areas(), list), async function (f) {
        var r = await get(ROOT + f, quiet, true);
        if (r && list.length) await put(lc, ROOT + f, r);
      });
      if (list.length) { layersAt = Date.now(); await writeList(); }
    } catch (e) { /* the copy already saved still works */ }
  }

  // ---- The card: choose, saving, list
  function el(tag, text, cls, parent) {
    var n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    if (parent) parent.appendChild(n);
    return n;
  }
  function btn(text, act, parent, pressed) {
    var b = el('button', text, '', parent);
    b.type = 'button';
    if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
    b.addEventListener('click', act);
    return b;
  }
  el('h3', 'Offline', '', tools);
  var openRow = el('div', '', 'tool-row', tools);
  btn('Save this area for offline', openCard, openRow).id = 'tool-offline';
  // After the layer sets, so it shows without scrolling on a phone.
  var sets = tools.querySelector('.tool-row');
  tools.insertBefore(openRow.previousSibling, sets.nextSibling);
  tools.insertBefore(openRow, sets.nextSibling.nextSibling);

  var card = el('section', '', 'tools offline-card', document.body);
  card.setAttribute('aria-label', 'Save this area for offline');
  card.hidden = true;
  var view = '', miles = 6, bases = ['topo', 'sat'], center = null, room = null;
  var IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  var HOME = navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

  function mb(bytes) { var m = bytes / 1e6; return (m < 10 ? Math.max(0.1, m).toFixed(1) : String(Math.round(m))) + ' MB'; }
  function kinds(b) { return b.length > 1 ? 'topo and satellite' : b[0] === 'sat' ? 'satellite' : 'topo'; }
  function estimate() {
    var box = boxOf(center, miles), all = pictures(box, bases), kb = 0;
    all.forEach(function (p) { kb += KB[p.kind]; });
    var near = AREAS ? areasIn(AREAS, box) : [], layers = 0;
    near.forEach(function (a) { layers += LAYER_MB[a.id] || 10; });
    return { box: box, count: all.length, bytes: kb * 1000 + (layers + 4) * 1e6, near: near };
  }
  function minutes(s) { return s < 50 ? 'under a minute' : s < 90 ? 'about a minute' : 'about ' + Math.round(s / 60) + ' minutes'; }

  async function openCard() {
    $('tools-close').click();
    if (!CAN) { B.toast('This browser cannot save the map. A private window cannot either. The Downloads page has maps that work offline.', true); return; }
    if (job) { show('saving'); return; }
    show('choose');
    try { await areas(); } catch (e) { /* save() says so if it still fails */ }
    try { room = await navigator.storage.estimate(); } catch (e) { room = null; }
    if (view === 'choose') show('choose');
  }
  function close() {
    card.hidden = true; view = '';
    drawBoxes();
    $('tools-open').focus();
  }
  card.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

  function show(what) {
    var fresh = view !== what;
    view = what;
    card.hidden = false;
    card.textContent = '';
    var head = el('div', '', 'panel-head', card);
    el('h2', what === 'list' ? 'Saved areas' : what === 'saving' ? 'Saving' : 'Save this area for offline', '', head);
    var x = btn('✕', close, head);
    x.className = 'icon-btn';
    x.setAttribute('aria-label', what === 'saving' ? 'Hide (saving goes on)' : 'Close');
    var body = el('div', '', 'tools-body', card);
    ({ choose: choose, saving: saving, list: showList })[what](body);
    if (what === 'choose' && fresh) frame();
    drawBoxes();
    if (fresh) x.focus();
  }

  function choose(body) {
    if (!center) center = map.getCenter();
    el('p', IOS && !HOME ? 'Move the map to place the box.' : 'Move the map to place the box. What is inside it is saved on this device, with every layer and the 3D heights.', 'hint', body);
    var row = el('div', '', 'tool-row pick', body);
    SIZES.forEach(function (n) { btn(n + ' × ' + n + ' mi', function () { miles = n; show('choose'); frame(); }, row, miles === n); });
    row = el('div', '', 'tool-row pick', body);
    [['Topo', ['topo']], ['Satellite', ['sat']], ['Both', ['topo', 'sat']]].forEach(function (d) {
      btn(d[0], function () { bases = d[1]; show('choose'); }, row, kinds(bases) === kinds(d[1]));
    });
    el('p', '', 'offline-size', body).id = 'offline-size';
    if (IOS && !HOME) {
      el('p', 'iPhone and iPad: first add this map to your Home Screen (Share, then Add to Home Screen) and save from there. ' +
        'Safari can delete saved maps after 7 days of use without opening this site, and the two do not share what they saved.', 'offline-warn', body);
    }
    row = el('div', '', 'tool-row', body);
    btn('Save', start, row).className = 'go';
    if (list.length) btn('Saved areas (' + list.length + ')', function () { show('list'); }, row);
    var more = el('details', '', 'offline-more', body);
    el('summary', 'Good to know', '', more);
    ['Save on Wi-Fi, and keep this page open until it says it is saved.',
      'The satellite pictures saved are USGS imagery, softer than the Oregon and Idaho photos you see with signal.',
      'Steep ground shading, snow depth, weather and web links still need signal.',
      'Your browser can clear saved maps if the device runs short of room. For a trip that matters, carry a PDF from Downloads too.'
    ].forEach(function (t) { el('p', t, 'hint', more); });
    size();
  }
  function size() {
    var n = $('offline-size');
    if (!n || view !== 'choose') return;
    var e = estimate();
    n.textContent = 'About ' + mb(e.bytes) + ', ' + minutes(Math.max(e.count / 20, e.bytes / 1.5e6)) + ' on good Wi-Fi (' + e.count.toLocaleString('en-US') + ' pictures).' +
      (AREAS && !e.near.length ? ' There are no roads or trails on this map here, only the base map.' : '');
  }
  function start() {
    var e = estimate();
    if (navigator.onLine === false) { B.toast('Saving needs signal. Try again on Wi-Fi.', true); return; }
    if (!AREAS) { B.toast('The list of layers did not load. Check your signal, close this and open it again.', true); return; }
    if (list.length >= MOST_AREAS) { B.toast(MOST_AREAS + ' areas is the most this map keeps. Delete one first.', true); return; }
    if (e.count > MOST_PICTURES) { B.toast('That area is too big. Choose a smaller one.', true); return; }
    if (room && room.quota && room.quota - (room.usage || 0) < e.bytes * 1.2) {
      B.toast('This browser has room for about ' + mb(Math.max(0, room.quota - (room.usage || 0))) + ' more. Choose a smaller area or free some space.', true);
      return;
    }
    save({ id: Date.now().toString(36), name: e.near.length ? e.near[0].name : 'Saved area', box: e.box, miles: miles, bases: bases.slice(),
      layers: e.near.map(function (a) { return a.id; }), bytes: 0, total: e.count, missing: e.count, whole: false, date: Date.now() });
  }

  function saving(body) {
    el('p', '', 'offline-size', body).id = 'offline-step';
    var bar = el('progress', '', '', body);
    bar.id = 'offline-bar';
    bar.setAttribute('aria-label', 'Saving');
    el('p', 'Keep this page open and in front. You can go on using the map.', 'hint', body);
    var row = el('div', '', 'tool-row', body);
    btn('Cancel', function () { if (job) job.stop.abort(); this.disabled = true; this.textContent = 'Stopping…'; }, row);
    draw();
  }
  function draw() {
    var s = $('offline-step'), bar = $('offline-bar');
    if (!job || !s) return;
    var pics = job.step === 'pictures', took = (Date.now() - job.began) / 1000, n = job.done - (job.start || 0);
    if (job.all) { bar.max = job.all; bar.value = job.done; } else bar.removeAttribute('value');
    s.textContent = job.waiting ? 'Waiting for signal. It goes on by itself.' : !pics ? job.step + '…' :
      job.done.toLocaleString('en-US') + ' of ' + job.all.toLocaleString('en-US') + ' pictures, ' + mb(job.rec.bytes) +
      (n > 40 && took > 4 ? '. Left: ' + minutes((job.all - job.done) * took / n) + '.' : '.');
  }

  function state(rec) {
    var n = rec.missing.toLocaleString('en-US'), most = 'Saved except ' + n + ' picture' + (rec.missing === 1 ? '' : 's');
    if (rec.whole) return 'Saved in full';
    if (rec.missing === rec.total) return 'Nothing saved yet' + (rec.problem === 'room' ? ': this device or browser ran out of room.' : '.');
    if (rec.problem === 'room') return most + ': this device or browser ran out of room.';
    if (rec.problem === 'refused') return most + ': a map server stopped answering. Try again later.';
    if (rec.missing) return most + '.';
    return 'Pictures saved, but some of the site or its layers are not. Tap Continue.';
  }
  function showList(body) {
    if (!list.length) el('p', 'Nothing is saved on this device.', 'hint', body);
    list.forEach(function (rec) {
      var d = el('div', '', 'offline-item', body);
      el('h3', rec.name + ', ' + rec.miles + ' × ' + rec.miles + ' miles', '', d);
      el('p', kinds(rec.bases).replace(/^./, function (c) { return c.toUpperCase(); }) + ', ' + mb(rec.bytes) + ' of pictures, ' +
        new Date(rec.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }), '', d);
      el('p', state(rec), rec.whole ? 'offline-ok' : 'offline-bad', d);
      var row = el('div', '', 'tool-row', d), sure = null;
      btn('Show', function () { close(); goTo(rec); }, row);
      if (!rec.whole) btn('Continue', function () { if (!job) save(rec); }, row);
      var del = btn('Delete', function () {
        if (job) { B.toast('Wait until saving has finished, or cancel it first.', true); return; }
        if (!sure) { del.textContent = 'Tap again to delete'; sure = setTimeout(function () { sure = null; del.textContent = 'Delete'; }, 4000); return; }
        clearTimeout(sure);
        del.disabled = true;
        remove(rec).catch(function () { B.toast('That did not delete. Try again.', true); }).then(function () { if (view === 'list') show('list'); note(); });
      }, row);
    });
    btn('Save another area', function () { center = null; show('choose'); }, el('div', '', 'tool-row', body)).disabled = !!job;
  }

  // ---- The box on the map
  function middle() {              // the middle of the map that the card leaves free
    var m = map.getContainer().getBoundingClientRect(), c = card.getBoundingClientRect();
    var wide = c.left - m.left > 300;                     // beside the map on wide screens, under it on phones
    return { x: wide ? (c.left - m.left) / 2 : m.width / 2, y: (wide ? m.height : c.top - m.top) / 2, w: wide ? c.left - m.left : m.width,
      h: wide ? m.height : c.top - m.top, all: m };
  }
  function frame() {
    var p = middle(), across = miles * 1609.344 / (Math.max(120, Math.min(p.w, p.h)) * 0.8);
    var z = Math.log2(40075016.7 * Math.cos(center.lat * Math.PI / 180) / 512 / across);
    map.easeTo({ center: center, zoom: Math.max(8, z), offset: [p.x - p.all.width / 2, p.y - p.all.height / 2], duration: 400 });
  }
  map.on('move', function () {
    if (view !== 'choose' || !card.offsetHeight) return;
    var p = middle();
    center = map.unproject([p.x, p.y]);
    drawBoxes();
  });
  map.on('moveend', function () { size(); note(); });
  function ring(b) { return [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]; }
  function drawBoxes() {
    var feats = [];
    if (!online || view === 'list' || view === 'choose' || view === 'saving') {
      list.forEach(function (r) { feats.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ring(r.box) } }); });
    }
    if (view === 'choose' && center) feats.push({ type: 'Feature', properties: { pick: true }, geometry: { type: 'LineString', coordinates: ring(boxOf(center, miles)) } });
    var data = { type: 'FeatureCollection', features: feats }, s = map.getSource('offline-box');
    if (s) { s.setData(data); return; }
    if (!feats.length) return;
    try {
      map.addSource('offline-box', { type: 'geojson', data: data });
      map.addLayer({ id: 'offline-case', type: 'line', source: 'offline-box', paint: { 'line-color': '#ffffff', 'line-width': 6 } });
      map.addLayer({ id: 'offline-dash', type: 'line', source: 'offline-box', filter: ['!', ['has', 'pick']],
        paint: { 'line-color': '#111827', 'line-width': 2.5, 'line-dasharray': [3, 2] } });
      map.addLayer({ id: 'offline-pick', type: 'line', source: 'offline-box', filter: ['has', 'pick'], paint: { 'line-color': '#111827', 'line-width': 3 } });
    } catch (e) { map.once('style.load', drawBoxes); }
  }
  function goTo(rec) { map.fitBounds([[rec.box[0], rec.box[1]], [rec.box[2], rec.box[3]]], { padding: 24, duration: 0 }); }

  // ---- With no signal: say so, and say where the saved map is
  var online = true, wasOff = false, poll = null;
  var bar = el('div', '', 'offline-note', map.getContainer()), words = el('span', '', '', bar), act = btn('', null, bar), doIt = null;
  bar.hidden = true;
  bar.setAttribute('role', 'status');
  act.addEventListener('click', function () { if (doIt) doIt(); });
  function saysThis(text, button, f) {
    if (words.textContent !== text) words.textContent = text;
    act.hidden = !button;
    act.textContent = button || '';
    doIt = f || null;
  }
  function areaAt(c) {
    var here = list.filter(function (r) { return c.lng >= r.box[0] && c.lng <= r.box[2] && c.lat >= r.box[1] && c.lat <= r.box[3]; });
    var b = shownBase();
    return here.filter(function (r) { return r.bases.indexOf(b) >= 0; })[0] || here[0];
  }
  function shownBase() { return $('base-sat').getAttribute('aria-pressed') === 'true' ? 'sat' : 'topo'; }
  function note() {
    bar.hidden = online ? !wasOff : !list.length;
    if (bar.hidden) return;
    if (online) {
      var recording = !$('track-bar').hidden && $('track-stop').textContent === 'Stop';
      if (recording) saysThis('Signal is back. After you stop your track, reload the page for the full map.');
      else saysThis('Signal is back.', 'Load the full map', function () { window.location.reload(); });
      return;
    }
    var rec = areaAt(map.getCenter()), b = shownBase();
    if (!rec) saysThis('Offline: this spot is not saved', 'Go to saved area', function () { goTo(list[list.length - 1]); });
    else if (rec.bases.indexOf(b) < 0) saysThis('Offline: ' + (b === 'sat' ? 'satellite' : 'topo') + ' was not saved here', b === 'sat' ? 'Show topo' : 'Show satellite', function () { $(b === 'sat' ? 'base-topo' : 'base-sat').click(); });
    else saysThis('Offline: showing saved area' + (rec.whole ? ', inside the dashed box' : '. ' + state(rec)));
  }
  async function look() {
    if (!list.length && !wasOff) return;
    var was = online;
    online = await signal();
    var w = navigator.serviceWorker.controller;
    if (w) w.postMessage({ signal: online });
    if (!online) wasOff = true;
    if (was !== online) drawBoxes();
    note();
    clearTimeout(poll);
    if (!online) poll = setTimeout(look, 10000);
  }
  ['base-topo', 'base-sat'].forEach(function (id) { $(id).addEventListener('click', note); });

  var watching = false;
  function watch() {
    if (watching) return;
    watching = true;
    window.addEventListener('online', look);
    window.addEventListener('offline', look);
    navigator.serviceWorker.addEventListener('message', function (e) { if (e.data === 'no-signal' && online) look(); });
  }

  if (!CAN) return;
  var moved = false;
  map.on('movestart', function () { moved = true; });
  readList().then(async function () {
    if (!list.length) return;               // most visitors: nothing saved, nothing more to do
    watch();
    await look();
    if (!online && !moved && !areaAt(map.getCenter())) {
      var rec = list[list.length - 1];
      goTo(rec);
      if (rec.bases.indexOf(shownBase()) < 0) $(rec.bases[0] === 'sat' ? 'base-sat' : 'base-topo').click();
    }
    setTimeout(renew, 8000);
  }).catch(function (e) { if (window.console) console.warn(e); });
})();
