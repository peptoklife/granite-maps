/* Trailcheat: the way back to a marked spot, sharing a spot, and how much a route climbs.
   Your position is read only after you tap one of these, stays on this device, and is never sent to us. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B || !B.map) return;
  var map = B.map, FT = 3.28084;
  function $(id) { return document.getElementById(id); }
  function metres(a, b) { return B.math.metres(a, b); }
  var NAMES = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  function toward(deg) { return NAMES[Math.round(deg / 45) % 8]; }
  function far(m) {
    var mi = m / 1609.344;
    return mi < 0.2 ? Math.round(m * FT / 10) * 10 + ' ft' : mi.toFixed(mi < 10 ? 2 : 1) + ' mi';
  }
  function num(n) { return Math.round(n).toLocaleString('en-US'); }
  function blocked(e) {
    B.toast(e && e.code === 1 ? 'Location is blocked. Allow it for this site in your browser settings, then try again.'
      : 'Could not find your location. Try again where you have a clear view of the sky.', true);
  }
  // The best of several readings: the first one a phone gives can be a mile off.
  function whereAmI(done) {
    if (!navigator.geolocation) { B.toast('This device does not share its location with web pages.', true); return; }
    B.toast('Finding your location…');
    var best = null, over = false, id = null, timer;
    function end(err) {
      if (over) return;
      over = true;
      clearTimeout(timer);
      navigator.geolocation.clearWatch(id);
      if (best) { $('toast').hidden = true; done(best); } else blocked(err);
    }
    id = navigator.geolocation.watchPosition(function (g) {
      if (over) return;
      var first = !best;
      if (!best || g.coords.accuracy <= best.within) best = { at: [g.coords.longitude, g.coords.latitude], within: g.coords.accuracy };
      if (best.within <= 15) end();
      else if (first) { clearTimeout(timer); timer = setTimeout(end, 8000); }      // 8 seconds to get better, then take the best
    }, function (e) { if (e.code === 1 || !best) end(e); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 25000 });
    timer = setTimeout(end, 30000);
  }
  B.whereAmI = whereAmI;
  function within(m) { return 'within about ' + num(Math.max(10, m * FT)) + ' ft'; }

  // ---- Way back: an arrow and a distance to a marked spot ---------------------
  var bar = $('way-bar'), out = $('way-out'), sub = $('way-sub'), needle = $('way-needle'), turn = $('way-compass');
  var goal = null, watch = null, lock = null, me = null, tick = null, quiet = false;
  function save() { try { if (goal) window.localStorage.setItem('wayback', JSON.stringify(goal)); else window.localStorage.removeItem('wayback'); } catch (e) { /* private mode */ } }
  function line() {
    var data = { type: 'FeatureCollection', features: goal && me ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [me.at, [goal.lng, goal.lat]] } },
      { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: me.at } }] : [] };
    if (map.getSource('wayback')) { map.getSource('wayback').setData(data); return; }
    if (!data.features.length) return;
    try {
      map.addSource('wayback', { type: 'geojson', data: data });
      map.addLayer({ id: 'wayback-case', type: 'line', source: 'wayback', paint: { 'line-color': '#ffffff', 'line-width': 6 } });
      map.addLayer({ id: 'wayback-me', type: 'circle', source: 'wayback', filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': 8, 'circle-color': '#1da1f2', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } });
      map.addLayer({ id: 'wayback-line', type: 'line', source: 'wayback', paint: { 'line-color': '#d7263d', 'line-width': 3, 'line-dasharray': [2, 1.4] } });
    } catch (e) { map.once('style.load', line); }
  }
  function say() {
    if (!goal) return;
    var compass = B.compass && B.compass.on() && B.compass.heading() !== null;
    turn.hidden = !(B.compass && B.compass.sensor) || B.compass.on();
    if (!me) { out.textContent = 'Finding you…'; sub.textContent = 'To: ' + goal.name; needle.setAttribute('visibility', 'hidden'); return; }
    var d = metres(me.at, [goal.lng, goal.lat]), dir = B.math.bearing(me.at, [goal.lng, goal.lat]);
    var old = Date.now() - me.when > 30000;
    if (d < Math.max(12, Math.min(me.within, 40))) {
      out.textContent = 'You are there, ' + within(Math.max(d, me.within)) + '.';
      needle.setAttribute('visibility', 'hidden');
    } else {
      out.textContent = far(d) + ' ' + toward(dir) + ' to ' + goal.name;
      needle.setAttribute('visibility', 'visible');
      needle.setAttribute('transform', 'rotate(' + (dir - (compass ? B.compass.heading() : 0)).toFixed(0) + ' 24 24)');
    }
    sub.textContent = (old ? 'Your position is ' + num((Date.now() - me.when) / 1000) + ' seconds old. ' : 'You are placed ' + within(me.within) + '. ') +
      (compass ? 'The arrow points the way from how you hold the phone.' : 'Up on the arrow is north, as on the map.') + ' Straight line, not a route.';
  }
  function awake() {
    if (watch === null || !navigator.wakeLock || document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then(function (l) { if (watch !== null) lock = l; else l.release(); }, function () { /* low battery */ });
  }
  document.addEventListener('visibilitychange', awake);
  function stopWatch() {
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = null; me = null;
    if (lock) { lock.release(); lock = null; }
    clearInterval(tick); tick = null;
  }
  function follow(to, fit) {
    if (!navigator.geolocation) { B.toast('This device does not share its location with web pages.', true); return; }
    stopWatch();
    goal = { lat: +to.lat, lng: +to.lng, name: String(to.name || 'your marker').slice(0, 60) };
    save();
    B.only('way');
    $('way-go').hidden = true;
    bar.hidden = false;
    watch = navigator.geolocation.watchPosition(function (g) {
      var first = !me;
      me = { at: [g.coords.longitude, g.coords.latitude], within: g.coords.accuracy, when: Date.now() };
      line(); say();
      if (first && fit) map.fitBounds([[Math.min(me.at[0], goal.lng), Math.min(me.at[1], goal.lat)], [Math.max(me.at[0], goal.lng), Math.max(me.at[1], goal.lat)]],
        { padding: { top: 210, left: 50, right: 70, bottom: 90 }, maxZoom: 16 });
    }, function (e) { if (e.code === 1) { end(); blocked(e); } }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 60000 });
    tick = setInterval(say, 150);
    awake(); line(); say();
  }
  function end() { stopWatch(); goal = null; save(); line(); bar.hidden = true; }
  B.bars.way = { hide: function () { quiet = !bar.hidden || quiet; bar.hidden = true; }, back: function () { if (quiet && goal) bar.hidden = false; quiet = false; } };
  $('way-stop').addEventListener('click', end);
  turn.addEventListener('click', function () { B.compass.toggle(); });                  // straight from the tap: iPhones insist
  $('tool-truck').addEventListener('click', function () {
    B.tools(false);
    whereAmI(function (r) {
      var m = B.addMark({ lng: r.at[0], lat: r.at[1] }, 'Truck or camp', true);
      if (!m) return;
      map.easeTo({ center: r.at, zoom: Math.max(map.getZoom(), 15) });
      B.toast('Marked, ' + within(r.within) + '. When you want to come back: Tools, “Way back”.', r.within > 60);
      try { window.localStorage.setItem('truck', JSON.stringify({ lat: r.at[1], lng: r.at[0] })); } catch (e) { /* private mode */ }
    });
  });
  $('tool-back').addEventListener('click', function () {
    var marks = B.marks(), t = null;
    try { t = JSON.parse(window.localStorage.getItem('truck') || 'null'); } catch (e) { /* none */ }
    // the truck, if its marker is still there; else the newest marker
    var to = (t && marks.filter(function (m) { return metres([m.lng, m.lat], [t.lng, t.lat]) < 2; })[0]) || marks[marks.length - 1];
    B.tools(false);
    if (!to) { B.toast('Nothing marked yet. Tap “Mark my truck or camp” first, or drop a marker on the map.', true); return; }
    follow(to, true);
  });
  // Driving directions: handed to the maps app the visitor already has. The spot is sent only on this tap.
  // Those maps know little about forest roads, their seasons or locked gates: the visitor is told so.
  B.actions.unshift({ icon: 'directions', label: 'Directions', run: function (c) {
    var to = c.lngLat.lat.toFixed(5) + ',' + c.lngLat.lng.toFixed(5), apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    var a = document.createElement('a');
    a.href = apple ? 'https://maps.apple.com/?dirflg=d&daddr=' + to : 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + to;
    a.target = '_blank'; a.rel = 'noopener noreferrer';
    document.body.appendChild(a); a.click(); a.remove();
    B.toast('Opening ' + (apple ? 'Apple' : 'Google') + ' Maps. Its route may use closed, rough or private roads: check signs, gates and closures.');
  } });
  B.actions.push({ icon: 'back', label: 'Way back to here', run: function (c) { follow({ lat: c.lngLat.lat, lng: c.lngLat.lng, name: c.name || 'the spot you picked' }, true); } });
  try {                                     // the page was closed or reloaded on the way: offer to go on
    var was = JSON.parse(window.localStorage.getItem('wayback') || 'null');
    if (was && isFinite(was.lat) && isFinite(was.lng) && !B.embed) {
      goal = was; bar.hidden = false; turn.hidden = true;
      out.textContent = 'Carry on to ' + was.name + '?';
      sub.textContent = 'Straight line, not a route.';
      needle.setAttribute('visibility', 'hidden');
      var on = $('way-go');
      on.hidden = false;
      on.addEventListener('click', function () { on.hidden = true; follow(was, true); });
      $('way-stop').addEventListener('click', function () { on.hidden = true; });
    }
  } catch (e) { /* nothing to carry on */ }

  // ---- Share a spot: the phone's own share sheet, a text message, or the clipboard --
  function link(at) { return window.location.origin + '/map#at=' + at[1].toFixed(5) + ',' + at[0].toFixed(5); }      // after the #: never reaches our server
  function send(at, words) {
    var full = words + '\nMap: ' + link(at);
    if (navigator.share) {
      navigator.share({ text: full }).catch(function (e) { if (!e || e.name !== 'AbortError') copy(full); });
    } else copy(full);
  }
  function copy(text) {
    if (!navigator.clipboard) { window.prompt('Copy this:', text); return; }
    navigator.clipboard.writeText(text).then(function () { B.toast('Copied: the coordinates and a link that opens this map there.'); },
      function () { window.prompt('Copy this:', text); });
  }
  function spotWords(at) { return at[1].toFixed(6) + ', ' + at[0].toFixed(6); }
  B.actions.push({ icon: 'share', label: 'Share location', run: function (c) { var at = [c.lngLat.lng, c.lngLat.lat]; send(at, (c.name || 'Meet here') + ': ' + spotWords(at)); } });
  var sbar = $('share-bar'), found = null;
  B.bars.share = { hide: function () { sbar.hidden = true; } };
  function mine() {
    return 'I am at ' + spotWords(found.at) + ' (' + within(found.within) + ', ' + found.when + ').';
  }
  $('tool-share').addEventListener('click', function () {
    B.tools(false);
    whereAmI(function (r) {
      found = r;
      r.when = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      B.only('share');
      $('share-out').textContent = mine();
      $('share-text').href = 'sms:?&body=' + encodeURIComponent(mine() + ' Map: ' + link(r.at));
      sbar.hidden = false;
      map.easeTo({ center: r.at, zoom: Math.max(map.getZoom(), 14) });
    });
  });
  $('share-send').hidden = !navigator.share;
  $('share-send').addEventListener('click', function () { send(found.at, mine()); });
  $('share-copy').addEventListener('click', function () { copy(mine() + '\nMap: ' + link(found.at)); });
  $('share-close').addEventListener('click', function () { B.only(); });

  // ---- Climb: the ups and downs along a route -----------------------------------
  var cbar = $('climb-bar'), chart = $('climb-chart'), cout = $('climb-out'), read = $('climb-read'), shape = null, job = 0, dot = null;
  // The whole trail or road, not only the piece tapped: pieces of the same name that carry on from its ends.
  function wholeLine(source, lngLat, props) {
    var key = props.name || props.id, at = [lngLat.lng, lngLat.lat], pieces = [];
    (B.held(source) || []).forEach(function (f) {
      var p = f.properties, g = f.geometry;
      if (key ? (p.name || p.id) !== key : p.kind !== props.kind) return;
      (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []).forEach(function (c) { if (c.length > 1) pieces.push(c); });
    });
    var best = -1, d = Infinity, k = Math.cos(at[1] * Math.PI / 180);
    pieces.forEach(function (c, i) {
      for (var j = 1; j < c.length; j++) {
        var ax = (c[j - 1][0] - at[0]) * k, ay = c[j - 1][1] - at[1], bx = (c[j][0] - at[0]) * k - ax, by = c[j][1] - at[1] - ay;
        var t = Math.max(0, Math.min(1, -(ax * bx + ay * by) / (bx * bx + by * by || 1))), e = Math.hypot(ax + t * bx, ay + t * by);
        if (e < d) { d = e; best = i; }
      }
    });
    if (best < 0) return null;
    var whole = pieces.splice(best, 1)[0].slice();
    if (!key) return whole;
    for (var end = 0; end < 2; end++) {            // from one end, then from the other
      for (var n = 0; n < 400; n++) {
        var tip = whole[whole.length - 1], from = B.math.bearing(whole[whole.length - 2], tip), next = null, turnBy = 100;
        for (var i = 0; i < pieces.length; i++) [0, 1].forEach(function (r) {
          var c = pieces[i], s = r ? c[c.length - 1] : c[0], s2 = r ? c[c.length - 2] : c[1];
          if (metres(tip, s) > 40) return;
          var bend = Math.abs((B.math.bearing(s, s2) - from + 540) % 360 - 180);
          if (bend < turnBy) { turnBy = bend; next = [i, r]; }        // the straightest way on; never back along itself
        });
        if (!next) break;
        var add = pieces.splice(next[0], 1)[0].slice();
        if (next[1]) add.reverse();
        whole = whole.concat(metres(tip, add[0]) < 1 ? add.slice(1) : add);
      }
      whole.reverse();
    }
    return whole;
  }
  function measureUp(lines) {
    lines = lines.filter(function (l) { return l.length > 1; });
    var total = 0;
    lines.forEach(function (l) { for (var i = 1; i < l.length; i++) total += metres(l[i - 1], l[i]); });
    if (total < 60) return Promise.reject(new Error('That line is too short to measure a climb.'));
    var step = Math.max(12, total / 900), pts = [], dist = [], gone = 0;
    lines.forEach(function (l) {
      pts.push(l[0]); dist.push(gone);
      var left = step;
      for (var i = 1; i < l.length; i++) {
        var leg = metres(l[i - 1], l[i]), t = left;
        while (t < leg) {
          pts.push([l[i - 1][0] + (l[i][0] - l[i - 1][0]) * t / leg, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * t / leg]);
          dist.push(gone + t);
          t += step;
        }
        left = t - leg; gone += leg;
      }
      if (gone - dist[dist.length - 1] > 1) { pts.push(l[l.length - 1]); dist.push(gone); }
    });
    return B.heights.along(total > 1.2e5 ? 11 : total > 5e4 ? 12 : 13, pts).then(function (raw) {
      // The heights are about 40 ft apart: a line along a hillside picks up false bumps. Average over about 300 ft.
      var h = raw.map(function (_, i) {
        var s = 0, w = 0, half = Math.min(45, dist[i], total - dist[i]) + 0.01;      // evenly to both sides, so the ends keep their height
        for (var j = i; j >= 0 && dist[i] - dist[j] <= half; j--) { s += raw[j]; w++; }
        for (j = i + 1; j < raw.length && dist[j] - dist[i] <= half; j++) { s += raw[j]; w++; }
        return s / w;
      });
      var up = 0, down = 0, ref = h[0], steep = 0, where = 0, i, a = 0;
      for (i = 1; i < h.length; i++) {                 // count a rise or fall once it is real (10 ft)
        if (Math.abs(h[i] - ref) >= 3) { if (h[i] > ref) up += h[i] - ref; else down += ref - h[i]; ref = h[i]; }
        while (dist[i] - dist[a + 1] >= 90) a++;
        var run = dist[i] - dist[a];
        if (run >= 60 && Math.abs(h[i] - h[a]) / run > steep) { steep = Math.abs(h[i] - h[a]) / run; where = (i + a) >> 1; }
      }
      return { pts: pts, dist: dist, h: h, up: up, down: down, steep: steep, where: where, total: total,
        low: Math.min.apply(null, h), high: Math.max.apply(null, h) };
    });
  }
  var W = 420, H = 132, LEFT = 46, RIGHT = 8, TOP = 10, BASE = 22;
  function X(d) { return LEFT + d / shape.total * (W - LEFT - RIGHT); }
  function Y(m) { return TOP + (shape.hi - m) / (shape.hi - shape.lo) * (H - TOP - BASE); }
  function drawChart() {
    // At least 300 ft from bottom to top, so that a flat road does not look like a mountain
    var mid = (shape.low + shape.high) / 2, half = Math.max(46, (shape.high - shape.low) / 2 * 1.08);
    shape.lo = mid - half; shape.hi = mid + half;
    var ft = half * 2 * FT, gap = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000].filter(function (g) { return ft / g <= 4; })[0] || 10000;
    var s = '', f = Math.ceil(shape.lo * FT / gap) * gap;
    for (; f <= shape.hi * FT; f += gap) {
      var y = Y(f / FT).toFixed(1);
      s += '<line class="grid" x1="' + LEFT + '" x2="' + (W - RIGHT) + '" y1="' + y + '" y2="' + y + '"/><text x="' + (LEFT - 6) + '" y="' + (+y + 4) + '" text-anchor="end">' + f.toLocaleString('en-US') + '</text>';
    }
    var d = shape.h.map(function (m, i) { return (i ? 'L' : 'M') + X(shape.dist[i]).toFixed(1) + ' ' + Y(m).toFixed(1); }).join('');
    s += '<path class="ground" d="' + d + 'L' + X(shape.total).toFixed(1) + ' ' + (H - BASE) + 'L' + LEFT + ' ' + (H - BASE) + 'Z"/><path class="top" d="' + d + '"/>';
    var mi = shape.total / 1609.344;
    [0, mi / 2, mi].forEach(function (v, i) {
      s += '<text x="' + X(v * 1609.344).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="' + ['start', 'middle', 'end'][i] + '">' + (i ? v.toFixed(v < 10 ? 1 : 0) + ' mi' : '0') + '</text>';
    });
    s += '<g id="climb-cursor" visibility="hidden"><line class="cursor" y1="' + TOP + '" y2="' + (H - BASE) + '"/><circle r="5"/></g>';
    chart.innerHTML = s;                              // numbers only: nothing here comes from a file or a page
    chart.setAttribute('aria-label', 'Height along the route, from ' + num(shape.h[0] * FT) + ' ft to ' + num(shape.h[shape.h.length - 1] * FT) + ' ft. Use the left and right arrow keys to read it.');
  }
  function grade(i) {
    var a = i, b = i;
    while (a > 0 && shape.dist[i] - shape.dist[a] < 45) a--;
    while (b < shape.h.length - 1 && shape.dist[b] - shape.dist[i] < 45) b++;
    return (shape.h[b] - shape.h[a]) / Math.max(1, shape.dist[b] - shape.dist[a]);
  }
  function pointAt(i) {
    shape.i = i = Math.max(0, Math.min(shape.h.length - 1, i));
    var g = grade(i), c = $('climb-cursor'), x = X(shape.dist[i]).toFixed(1);
    c.setAttribute('visibility', 'visible');
    c.firstChild.setAttribute('x1', x); c.firstChild.setAttribute('x2', x);
    c.lastChild.setAttribute('cx', x); c.lastChild.setAttribute('cy', Y(shape.h[i]).toFixed(1));
    read.textContent = 'At ' + (shape.dist[i] / 1609.344).toFixed(2) + ' mi: ' + num(shape.h[i] * FT) + ' ft, ' +
      (Math.abs(g) < 0.015 ? 'about level' : Math.round(Math.abs(g) * 100) + '% ' + (g > 0 ? 'up' : 'down'));
    if (!dot) {
      var el = document.createElement('div');
      el.className = 'climb-dot';
      dot = new window.maplibregl.Marker({ element: el });
    }
    dot.setLngLat(shape.pts[i]).addTo(map);
  }
  function fromPointer(e) {
    if (!shape) return;
    var r = chart.getBoundingClientRect(), d = ((e.clientX - r.left) / r.width * W - LEFT) / (W - LEFT - RIGHT) * shape.total, i = 0;
    while (i < shape.dist.length - 1 && shape.dist[i] < d) i++;
    pointAt(i);
  }
  chart.addEventListener('pointerdown', function (e) { chart.setPointerCapture(e.pointerId); fromPointer(e); });
  chart.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' || e.buttons) fromPointer(e); });
  chart.addEventListener('keydown', function (e) {
    if (!shape || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    var by = Math.max(1, Math.round(shape.h.length / 60));
    pointAt((shape.i || 0) + (e.key === 'ArrowRight' ? by : -by));
  });
  function drawRoute(lines) {
    var data = { type: 'FeatureCollection', features: lines.map(function (l) { return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: l } }; }) };
    if (map.getSource('climb')) { map.getSource('climb').setData(data); return; }
    map.addSource('climb', { type: 'geojson', data: data });
    map.addLayer({ id: 'climb-case', type: 'line', source: 'climb', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 9 } });
    map.addLayer({ id: 'climb-line', type: 'line', source: 'climb', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#2a78d6', 'line-width': 5 } });
  }
  function told() {
    var deg = Math.round(Math.atan(shape.steep) * 180 / Math.PI);
    cout.textContent = shape.name + ': ' + (shape.total / 1609.344).toFixed(1) + ' mi. Climbs ' + num(shape.up * FT) + ' ft, drops ' + num(shape.down * FT) +
      ' ft. Steepest 300 ft: ' + Math.round(shape.steep * 100) + '% (' + deg + '°).';
  }
  function climb(lines, name) {
    var mine = ++job;
    B.only('climb');
    shape = null;
    if (dot) dot.remove();
    chart.innerHTML = ''; read.textContent = '';
    cout.textContent = 'Working out the climb…';
    cbar.hidden = false;
    try { drawRoute(lines); } catch (e) { /* the map is still starting: the numbers still work */ }
    measureUp(lines).then(function (s) {
      if (mine !== job || cbar.hidden) return;
      shape = s; shape.name = name;
      told(); drawChart();
      read.textContent = 'High point ' + num(s.high * FT) + ' ft, low point ' + num(s.low * FT) + ' ft. Slide along the chart to read any place.';
      var x = s.pts.map(function (p) { return p[0]; }), y = s.pts.map(function (p) { return p[1]; });
      map.fitBounds([[Math.min.apply(null, x), Math.min.apply(null, y)], [Math.max.apply(null, x), Math.max.apply(null, y)]],
        { padding: { top: 90, left: 40, right: 70, bottom: 290 }, maxZoom: 16 });
    }).catch(function (e) { if (mine === job) { cout.textContent = e.message; } });
  }
  B.climb = climb;
  B.bars.climb = { hide: function () {
    job++; cbar.hidden = true; shape = null;
    if (dot) dot.remove();
    if (map.getSource('climb')) map.getSource('climb').setData({ type: 'FeatureCollection', features: [] });
  } };
  $('climb-close').addEventListener('click', function () { B.only(); });
  $('climb-turn').addEventListener('click', function () {
    if (!shape) return;
    var t = shape.total;
    shape.h.reverse(); shape.pts.reverse();
    shape.dist = shape.dist.map(function (d) { return t - d; }).reverse();
    var u = shape.up; shape.up = shape.down; shape.down = u;
    told(); drawChart(); pointAt(0);
  });
  var LINES = { mvum_roads: 'Road', mvum_trails: 'Trail', trails: 'Trail', roads_added: 'Road', snow_trails: 'Snowmobile trail', ski_runs: 'Ski run' };
  B.actions.push({ icon: 'climb', label: 'Elevation profile', show: function (c) { return !!LINES[c.source]; }, run: function (c) {
    var l = wholeLine(c.source, c.lngLat, c.props);
    if (l) climb([l], c.props.name || (LINES[c.source] + (c.props.id ? ' ' + c.props.id : '')));
    else B.toast('That line is not loaded any more. Tap it again.', true);
  } });
  $('measure-climb').addEventListener('click', function () {
    var l = B.lines.measure();
    if (l.length < 2) { B.toast('Tap at least two points first.', true); return; }
    climb([l.slice()], 'Your line');
  });
  $('track-climb').addEventListener('click', function () {
    var l = B.lines.track();
    if (!l.length) { B.toast('No track yet: move a little first.', true); return; }
    climb(l, 'Your track');
  });
  $('tool-gpx-climb').addEventListener('click', function () { B.tools(false); climb(B.lines.gpx(), 'Your GPX file'); });
})();
