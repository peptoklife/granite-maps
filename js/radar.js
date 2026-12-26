/* Trailcheat: weather radar. The National Weather Service's picture of rain and snow, and the last hour of it to play.
   Off until switched on. One picture is shown at a time, each a layer of its own under 'radar-anchor' (js/map.js), locked to one
   moment by its number at the server, so all the pieces of a picture are from the same minute. The time is always on screen:
   an old picture must never look like now, and a failure never like dry weather. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B || !B.map) return;
  var map = B.map, $ = function (id) { return document.getElementById(id); };
  var bar = $('radar-bar'), out = $('radar-out'), time = $('radar-time'), play = $('radar-play');
  var SERVER = 'https://mapservices.weather.noaa.gov/eventdriven/rest/services/radar/radar_base_reflectivity_time/ImageServer';
  var FRAMES = 10, FRESH = 5 * 60000, OPACITY = 0.7;
  var on = false, job = 0, frames = [], at = -1, playing = false, step = null, renew = null, asked = 0, failed = false, stop = null, bad = {}, home = null;

  function name(f) { return 'radar-' + f.id; }
  function age(f) { return Math.max(0, Math.round((Date.now() - f.t) / 60000)); }
  function say() {
    var f = frames[at];
    if (!f) return;
    var m = age(f), clock = new Date(f.t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    var last = at === frames.length - 1;
    out.textContent = clock + ', ' + (m < 90 ? m + ' min ago' : 'over ' + Math.floor(m / 60) + ' hours ago') +
      (failed ? '. No newer picture: check your signal.' : bad[f.id] ? '. Some or all of this picture did not load.' : last && m > 30 ? '. The service is running late.' : '');
    time.setAttribute('aria-valuetext', clock);
  }
  function url(f) {
    return 'again://' + SERVER + '/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png32&f=image&mosaicRule=' +
      encodeURIComponent(JSON.stringify({ mosaicMethod: 'esriMosaicLockRaster', lockRasterIds: [f.id] }));
  }
  function put(f) {
    if (map.getLayer(name(f)) || !map.getLayer('radar-anchor')) return;
    // A dot of the radar is about half a mile, so nothing finer than zoom 7 is asked for.
    map.addSource(name(f), { type: 'raster', tiles: [url(f)], tileSize: 512, maxzoom: 7, attribution: 'Radar: National Weather Service' });
    map.addLayer({ id: name(f), type: 'raster', source: name(f), paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 0 }, 'raster-fade-duration': 0 } }, 'radar-anchor');
  }
  function drop(f) {
    if (map.getLayer(name(f))) map.removeLayer(name(f));
    if (map.getSource(name(f))) map.removeSource(name(f));
    delete bad[f.id];
  }
  function show(i) {
    if (!frames[i]) return;
    at = i;
    put(frames[i]);
    frames.forEach(function (f, k) { if (map.getLayer(name(f))) map.setPaintProperty(name(f), 'raster-opacity', k === i ? OPACITY : 0); });
    time.value = i;
    say();
  }

  function pause() {
    playing = false;
    clearTimeout(step);
    play.classList.remove('on');
    play.setAttribute('aria-label', 'Play the last hour');
  }
  function there(f) { return bad[f.id] || (map.getSource(name(f)) && map.isSourceLoaded(name(f))); }
  function run() {
    pause();
    playing = true;
    play.classList.add('on');
    play.setAttribute('aria-label', 'Pause');
    var began = Date.now(), i = at >= frames.length - 1 ? -1 : at;
    // Two pictures ahead at a time: the server is not asked for the whole hour at once.
    (function next() {
      if (!playing) return;
      var n = (i + 1) % frames.length, f = frames[n];
      put(f);
      if (frames[n + 1]) put(frames[n + 1]);
      if (!there(f) && Date.now() - began < 9000) { step = setTimeout(next, 120); return; }
      if (!there(f)) bad[f.id] = true;
      began = Date.now();
      i = n;
      show(n);
      step = setTimeout(next, n === frames.length - 1 ? 1800 : 550);
    })();
  }

  function load() {
    var me = ++job;
    clearTimeout(renew);
    if (stop) stop.abort();
    stop = new AbortController();
    var mine = stop, timer = setTimeout(function () { mine.abort(); }, 15000);
    if (!frames.length) out.textContent = 'Getting the radar…';
    var q = SERVER + '/query?f=json&returnGeometry=false&outFields=objectid,idp_validtime&orderByFields=idp_validtime%20DESC&resultRecordCount=' + FRAMES + '&where=' + encodeURIComponent("idp_subset='CONUS'");
    fetch(q, { credentials: 'omit', cache: 'no-store', signal: stop.signal }).then(function (r) { if (!r.ok) throw new Error('radar ' + r.status); return r.json(); }).then(function (d) {
      clearTimeout(timer);
      if (me !== job || !on) return;
      var list = (d.features || []).map(function (x) { return { id: x.attributes.objectid, t: x.attributes.idp_validtime }; })
        .filter(function (f) { return f.id > 0 && f.t > 0; }).reverse();
      if (!list.length) throw new Error('no radar pictures');
      asked = Date.now(); failed = false;
      var wasLast = at < 0 || at === frames.length - 1, seen = frames[at] && frames[at].id, ids = list.map(function (f) { return f.id; });
      frames.filter(function (f) { return ids.indexOf(f.id) < 0 || bad[f.id]; }).forEach(drop);       // a picture that failed is asked for again
      frames = list;
      time.max = frames.length - 1;
      time.disabled = play.disabled = false;
      var i = wasLast ? -1 : ids.indexOf(seen);
      if (playing) run(); else show(i < 0 ? frames.length - 1 : i);
      later(FRESH);
    }).catch(function () {
      clearTimeout(timer);
      if (me !== job || !on) return;
      failed = true;
      if (frames.length) say();
      else {
        out.textContent = navigator.onLine === false ? 'The radar needs signal.' : 'The radar did not load. Trying again soon.';
        time.disabled = play.disabled = true;
      }
      later(60000);
    });
  }
  function later(ms) {
    clearTimeout(renew);
    renew = setTimeout(function () { if (!on) return; if (document.hidden) { later(60000); return; } load(); }, ms);
  }
  document.addEventListener('visibilitychange', function () {
    if (!on) return;
    if (document.hidden) { pause(); return; }
    say();
    if (Date.now() - asked > FRESH) load();
  });
  setInterval(function () { if (on && !playing && !document.hidden && frames[at]) say(); }, 30000);
  map.on('error', function (e) {
    var m = /^radar-(\d+)$/.exec((e && e.sourceId) || '');
    if (!m || !on) return;
    bad[m[1]] = true;
    if (frames[at] && String(frames[at].id) === m[1]) say();
  });

  function turn(want) {
    if (want === on) return;
    on = want;
    bar.hidden = !on;
    // Weather comes from outside this map: with the radar on, the map can be zoomed out to the whole Northwest.
    if (on) { home = { box: map.getMaxBounds(), zoom: map.getMinZoom() }; map.setMaxBounds([[-134, 32], [-98, 55]]); map.setMinZoom(4); }
    else { map.setMinZoom(home.zoom); map.setMaxBounds(home.box); }
    if (on) { load(); return; }
    job++;
    if (stop) stop.abort();
    pause();
    clearTimeout(renew);
    frames.forEach(drop);
    frames = []; at = -1; failed = false; bad = {};
  }
  play.addEventListener('click', function () { if (playing) pause(); else if (frames.length > 1) run(); });
  time.addEventListener('input', function () { pause(); show(+time.value); });
  $('radar-close').addEventListener('click', function () { B.setGroup('radar', false); });
  $('tool-radar').addEventListener('click', function () {
    B.tools(false);
    B.setGroup('radar', true);
    if (map.getZoom() > 9) B.toast('Zoom out to see the weather coming.');
  });
  B.radar = { turn: turn };
  var g = B.groups.filter(function (x) { return x.id === 'radar'; })[0];
  if (g.on && map.getLayer('radar-anchor')) turn(true);        // left on last time, and the map was ready before this file
})();
