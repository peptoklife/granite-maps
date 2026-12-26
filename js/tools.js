/* Trailcheat: the Tools sheet. Record a track, measure a distance, save your markers as a GPX file, show a GPX
   track from another app, and switch the layers to suit a rider, a hiker or a hunter.
   Everything here happens on the visitor's device: nothing is uploaded, no file leaves the phone. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B || !B.map) return;
  var map = B.map;
  function $(id) { return document.getElementById(id); }
  var sheet = $('tools'), open = $('tools-open');
  if (!sheet || !open) return;

  function show(on) {
    sheet.hidden = !on;
    open.setAttribute('aria-expanded', on ? 'true' : 'false');
    if (on) $('tools-close').focus();
  }
  B.tools = show;
  open.addEventListener('click', function () { show(sheet.hidden); });
  $('tools-close').addEventListener('click', function () { show(false); open.focus(); });
  sheet.addEventListener('keydown', function (e) { if (e.key === 'Escape') { show(false); open.focus(); } });

  // ---- Presets: one tap sets the layer switches -------------------------------
  var BASIC = ['roads', 'land', 'wilderness', 'water', 'sites', 'buildings', 'ski'];
  var PRESETS = {
    rider: BASIC.concat(['mvum', 'trails', 'gates']),
    hiker: BASIC.concat(['trails', 'springs']),
    hunter: BASIC.concat(['mvum', 'trails', 'lots', 'hunting', 'burns', 'gates', 'springs', 'plss']),
    winter: BASIC.concat(['snow', 'snowdepth']),
    all: null
  };
  Object.keys(PRESETS).forEach(function (k) {
    var b = $('preset-' + k);
    if (!b) return;
    b.addEventListener('click', function () {
      B.groups.forEach(function (g) {
        var on = PRESETS[k] ? PRESETS[k].indexOf(g.id) >= 0 : ['steep', 'snowdepth', 'radar', 'cell'].indexOf(g.id) < 0;
        B.setGroup(g.id, on);
        if (on) B.layers.all(g.id);          // a set shows the whole layer, whatever part of it was switched off
      });
      B.toast('Layers set for: ' + b.textContent + '. Change any of them under Layers.');
      show(false);
    });
  });

  // ---- Measure ---------------------------------------------------------------
  var pts = [], measuring = false, bar = $('measure-bar'), out = $('measure-out');
  function metres(a, b) {
    var R = 6371008.8, r = Math.PI / 180, dLat = (b[1] - a[1]) * r, dLng = (b[0] - a[0]) * r;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function bearing(a, b) {
    var r = Math.PI / 180, y = Math.sin((b[0] - a[0]) * r) * Math.cos(b[1] * r);
    var x = Math.cos(a[1] * r) * Math.sin(b[1] * r) - Math.sin(a[1] * r) * Math.cos(b[1] * r) * Math.cos((b[0] - a[0]) * r);
    return (Math.atan2(y, x) / r + 360) % 360;
  }
  B.math = { metres: metres, bearing: bearing };
  function draw() {
    var src = map.getSource('measure');
    var data = { type: 'FeatureCollection', features: pts.map(function (p) { return { type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: {} }; }) };
    if (pts.length > 1) data.features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: pts }, properties: {} });
    if (src) src.setData(data);
    var m = 0;
    for (var i = 1; i < pts.length; i++) m += metres(pts[i - 1], pts[i]);
    if (!pts.length) { out.textContent = 'Tap the map to start a line.'; return; }
    if (pts.length === 1) { out.textContent = 'Tap the next point.'; return; }
    var miles = m / 1609.344, last = bearing(pts[pts.length - 2], pts[pts.length - 1]);
    out.textContent = (miles < 0.2 ? Math.round(m * 3.28084) + ' ft' : miles.toFixed(2) + ' mi') + ' (' +
      (m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(2) + ' km') + '), straight lines. Last leg heads ' + Math.round(last) + '° true.';
  }
  B.lines.measure = function () { return pts; };
  B.bars.measure = { hide: function () { if (measuring) setMeasuring(false); } };
  function setMeasuring(on) {
    if (on) B.only('measure');
    measuring = on;
    B.measuring = on;            // map.js leaves taps alone while this is set
    bar.hidden = !on;
    map.getCanvas().style.cursor = on ? 'crosshair' : '';
    if (on && !map.getSource('measure')) {
      map.addSource('measure', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'measure-case', type: 'line', source: 'measure', paint: { 'line-color': '#ffffff', 'line-width': 6 } });
      map.addLayer({ id: 'measure-line', type: 'line', source: 'measure', paint: { 'line-color': '#111827', 'line-width': 3, 'line-dasharray': [2, 1.2] } });
      map.addLayer({ id: 'measure-pt', type: 'circle', source: 'measure', filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': 5, 'circle-color': '#111827', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } });
    }
    if (!on) pts = [];
    draw();
  }
  map.on('click', function (e) {
    if (!measuring) return;
    pts.push([e.lngLat.lng, e.lngLat.lat]);
    draw();
  });
  $('tool-measure').addEventListener('click', function () {
    show(false);
    try { setMeasuring(true); } catch (e) { setMeasuring(false); B.toast('The map is still loading. Try again in a moment.', true); }
  });
  $('measure-undo').addEventListener('click', function () { pts.pop(); draw(); });
  $('measure-clear').addEventListener('click', function () { pts = []; draw(); });
  $('measure-done').addEventListener('click', function () { B.only(); open.focus(); });

  // ---- GPX out: the visitor's own markers -------------------------------------
  function esc(s) { return String(s == null ? '' : s).replace(/[<>&"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function saveFile(name, body) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Trailcheat" xmlns="http://www.topografix.com/GPX/1/1">\n' +
      body + '\n</gpx>\n'], { type: 'application/gpx+xml' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 30000);
  }
  B.saveFile = saveFile; B.esc = esc;
  $('tool-gpx-out').addEventListener('click', function () {
    var marks = B.marks();
    if (!marks.length) { B.toast('No markers yet. Press and hold the map, then "Drop a marker here".', true); return; }
    saveFile('trailcheat-markers.gpx', marks.map(function (m, i) {
        return '  <wpt lat="' + (+m.lat).toFixed(6) + '" lon="' + (+m.lng).toFixed(6) + '"><name>' + esc(m.name || 'Marker ' + (i + 1)) + '</name></wpt>';
      }).join('\n'));
    B.toast(marks.length + ' marker' + (marks.length === 1 ? '' : 's') + ' saved as trailcheat-markers.gpx. Open it in Avenza, Gaia, onX or any GPS app.');
  });

  // ---- Record my track ------------------------------------------------------
  // Off until the visitor starts it. Points are kept in this browser only and never sent. A web page cannot
  // follow a phone whose screen is locked, so the screen is kept on while recording and the page says so.
  var trk = { on: false, watch: null, lock: null, segs: [], held: 0 }, tbar = $('track-bar'), tout = $('track-out');
  function store(k, v) {
    try { if (v === null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); return true; } catch (e) { return false; }
  }
  try {
    trk.segs = JSON.parse(window.localStorage.getItem('track') || '[]').filter(function (s) {
      return Array.isArray(s) && s.every(function (p) { return Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]); });
    });
  } catch (e) { trk.segs = []; }
  B.lines.track = function () { return trk.segs.filter(function (s) { return s.length > 1; }).map(function (s) { return s.map(function (p) { return [p[0], p[1]]; }); }); };
  function count() { return trk.segs.reduce(function (n, s) { return n + s.length; }, 0); }
  function saveTrack() {
    if (store('track', JSON.stringify(trk.segs))) trk.held = 0;
    else B.toast('This browser has no room to save more track. Save it as GPX now.', true);
  }
  function drawTrack() {
    var data = { type: 'FeatureCollection', features: trk.segs.filter(function (s) { return s.length > 1; }).map(function (s) {
      return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: s.map(function (p) { return [p[0], p[1]]; }) } };
    }) };
    if (map.getSource('track')) map.getSource('track').setData(data);
    else try {                    // not isStyleLoaded(): that waits for map pictures, which a weak signal never finishes
      map.addSource('track', { type: 'geojson', data: data });
      map.addLayer({ id: 'track-case', type: 'line', source: 'track', paint: { 'line-color': '#ffffff', 'line-width': 7 } });
      map.addLayer({ id: 'track-line', type: 'line', source: 'track', paint: { 'line-color': '#1565c0', 'line-width': 4 } });
    } catch (e) { map.once('style.load', drawTrack); return; }
    var m = 0;
    trk.segs.forEach(function (s) { for (var i = 1; i < s.length; i++) m += metres(s[i - 1], s[i]); });
    tout.textContent = (trk.on ? 'Recording: ' : 'Track saved on this device: ') + (m / 1609.344).toFixed(2) + ' mi, ' + count() + ' points.' +
      (trk.on ? ' Keep this page open: recording pauses if the screen locks or you switch apps.' : '');
    $('track-stop').textContent = trk.on ? 'Stop' : 'Keep recording';
    tbar.hidden = !trk.on && !count();
  }
  function awake() {
    if (!trk.on || !navigator.wakeLock || document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then(function (l) {
      if (trk.on) trk.lock = l; else l.release();
    }, function () { /* the phone said no: low battery, say */ });
  }
  function stopTrack() {
    trk.on = false;
    if (trk.watch !== null) navigator.geolocation.clearWatch(trk.watch);
    trk.watch = null;
    if (trk.lock) { trk.lock.release(); trk.lock = null; }
    trk.segs = trk.segs.filter(function (s) { return s.length; });
    saveTrack();
    drawTrack();
  }
  function startTrack() {
    if (trk.on) return;
    if (!navigator.geolocation) { B.toast('This device does not share its location with web pages.', true); return; }
    trk.on = true;
    trk.segs.push([]);
    trk.watch = navigator.geolocation.watchPosition(function (g) {
      if (!trk.on || !trk.segs.length) return;                       // a late answer after Stop or Delete
      var c = g.coords, seg = trk.segs[trk.segs.length - 1], last = seg[seg.length - 1];
      if (c.accuracy > 60) return;                                   // too rough to draw
      var p = [+c.longitude.toFixed(6), +c.latitude.toFixed(6), Math.round(g.timestamp / 1000), c.altitude === null ? null : Math.round(c.altitude)];
      if (last && metres(last, p) < Math.max(6, c.accuracy / 3)) return;   // standing still
      if (last && p[2] - last[2] > 300) { trk.segs.push([p]); } else seg.push(p);     // a gap is not drawn as a straight line
      if (++trk.held >= 5) saveTrack();
      drawTrack();
    }, function (e) {
      if (e.code === 1) { stopTrack(); B.toast('Location is turned off for this site. Allow it in your browser settings to record.', true); }
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 60000 });
    awake();
    drawTrack();
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') awake(); else if (trk.on) saveTrack();
  });
  window.addEventListener('pagehide', function () { if (trk.on) saveTrack(); });
  $('tool-track').addEventListener('click', function () { show(false); startTrack(); });
  $('track-stop').addEventListener('click', function () { if (trk.on) stopTrack(); else startTrack(); });
  $('track-save').addEventListener('click', function () {
    if (count() < 2) { B.toast('No track yet: move a little first.', true); return; }
    saveFile('trailcheat-track.gpx', '  <trk><name>Trailcheat track</name>\n' + trk.segs.filter(function (s) { return s.length; }).map(function (s) {
      return '    <trkseg>' + s.map(function (p) {
        return '<trkpt lat="' + p[1] + '" lon="' + p[0] + '">' + (isFinite(p[3]) && p[3] !== null ? '<ele>' + Number(p[3]) + '</ele>' : '') +
          (isFinite(p[2]) ? '<time>' + new Date(p[2] * 1000).toISOString() + '</time>' : '') + '</trkpt>';
      }).join('') + '</trkseg>';
    }).join('\n') + '\n  </trk>');
    B.toast('Saved as trailcheat-track.gpx. Open it in Avenza, Gaia, onX or any GPS app.');
  });
  var sure = null;
  $('track-delete').addEventListener('click', function () {
    var b = this;
    if (!sure) {                                                     // a second tap within 4 seconds deletes
      b.textContent = 'Tap again to delete';
      sure = setTimeout(function () { sure = null; b.textContent = 'Delete'; }, 4000);
      return;
    }
    clearTimeout(sure); sure = null; b.textContent = 'Delete';
    if (trk.on) stopTrack();
    trk.segs = [];
    store('track', null);
    drawTrack();
  });
  if (count()) drawTrack();

  // ---- GPX in: show a track or waypoints from another app, on this device only --
  var file = $('tool-gpx-file'), shownLines = [];
  B.lines.gpx = function () { return shownLines; };
  $('tool-gpx-in').addEventListener('click', function () { file.click(); });
  file.addEventListener('change', function () {
    var f = file.files && file.files[0];
    if (!f) return;
    if (f.size > 20e6) { B.toast('That file is over 20 MB: too big to show.', true); file.value = ''; return; }
    var reader = new FileReader();
    reader.onload = function () {
      var doc = new DOMParser().parseFromString(String(reader.result), 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) { B.toast('That file could not be read as GPX.', true); return; }
      var feats = [], box = [180, 90, -180, -90];
      function pt(el) {
        var p = [parseFloat(el.getAttribute('lon')), parseFloat(el.getAttribute('lat'))];
        if (!isFinite(p[0]) || !isFinite(p[1]) || Math.abs(p[1]) > 90 || Math.abs(p[0]) > 180) return null;
        box = [Math.min(box[0], p[0]), Math.min(box[1], p[1]), Math.max(box[2], p[0]), Math.max(box[3], p[1])];
        return p;
      }
      function line(nodes) {
        var c = [];
        for (var i = 0; i < nodes.length; i++) { var p = pt(nodes[i]); if (p) c.push(p); }
        if (c.length > 1) feats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: c }, properties: {} });
      }
      var segs = doc.getElementsByTagName('trkseg'), rtes = doc.getElementsByTagName('rte'), wpts = doc.getElementsByTagName('wpt'), i;
      for (i = 0; i < segs.length; i++) line(segs[i].getElementsByTagName('trkpt'));
      for (i = 0; i < rtes.length; i++) line(rtes[i].getElementsByTagName('rtept'));
      for (i = 0; i < wpts.length && i < 2000; i++) {
        var p = pt(wpts[i]), n = wpts[i].getElementsByTagName('name')[0];
        if (p) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: { name: n ? n.textContent.slice(0, 80) : '' } });
      }
      if (!feats.length) { B.toast('No track, route or waypoint found in that file.', true); return; }
      var data = { type: 'FeatureCollection', features: feats };
      if (map.getSource('gpx')) map.getSource('gpx').setData(data);
      else {
        map.addSource('gpx', { type: 'geojson', data: data });
        map.addLayer({ id: 'gpx-case', type: 'line', source: 'gpx', paint: { 'line-color': '#ffffff', 'line-width': 7 } });
        map.addLayer({ id: 'gpx-line', type: 'line', source: 'gpx', paint: { 'line-color': '#c026d3', 'line-width': 4 } });
        map.addLayer({ id: 'gpx-pt', type: 'circle', source: 'gpx', filter: ['==', ['geometry-type'], 'Point'],
          paint: { 'circle-radius': 6, 'circle-color': '#c026d3', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } });
        map.addLayer({ id: 'gpx-name', type: 'symbol', source: 'gpx', filter: ['==', ['geometry-type'], 'Point'], minzoom: 11,
          layout: { 'text-field': ['get', 'name'], 'text-font': B.font, 'text-size': 11.5, 'text-offset': [0, 1], 'text-anchor': 'top', 'text-optional': true },
          paint: { 'text-color': '#581c87', 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 1.6 } });
      }
      $('tool-gpx-clear').hidden = false;
      shownLines = feats.filter(function (f) { return f.geometry.type === 'LineString'; }).map(function (f) { return f.geometry.coordinates; });
      $('tool-gpx-climb').hidden = !shownLines.length;
      map.fitBounds([[box[0], box[1]], [box[2], box[3]]], { padding: 60, maxZoom: 15 });
      show(false);
      B.toast('Showing ' + f.name.slice(0, 40) + ' in purple. It stays on this device and is gone when you close the page.');
    };
    reader.onerror = function () { B.toast('That file could not be opened.', true); };
    reader.readAsText(f);
    file.value = '';
  });
  $('tool-gpx-clear').addEventListener('click', function () {
    if (map.getSource('gpx')) map.getSource('gpx').setData({ type: 'FeatureCollection', features: [] });
    $('tool-gpx-clear').hidden = $('tool-gpx-climb').hidden = true;
    shownLines = [];
  });
})();
