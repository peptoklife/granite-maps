/* Trailcheat: "Stand here and look around". The camera stands on one spot, a little above the ground, and
   turns in place, so the hills on the screen can be matched with the hills outside. Heights are drawn as they are (1x).
   MapLibre 4.7.1 has no such view, so this file sets its camera by hand. The version is pinned: check all of this
   again (the names that start with _, nearZ, farZ, terrain.pointCoordinate) before moving to another one. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B || !B.map || !B.view3d || !window.maplibregl) return;
  var map = B.map, RAD = Math.PI / 180, MC = maplibregl.MercatorCoordinate;
  function $(id) { return document.getElementById(id); }

  var EYE = 5;               // metres above the ground. See CLAUDE.md for why it is not 1.7
  var NEAR = 2;              // nothing nearer than this is drawn (metres)
  var FAR = 80000;           // nor anything farther: 50 miles
  var ZOOM = 15;             // detail at your feet; it falls off with distance, which keeps the downloads small
  var AXIS = -5;             // the engine cannot point its camera higher than 5 degrees below level...
  var LOW = -50;             // ...so above that the picture is slid instead, like the shift lens of a building photographer
  var PEAKS_KM = 56;         // name summits up to 35 miles away
  var ROUND = 40075016.686;  // metres around the equator in MapLibre's sums
  var QUIET = { geolocateSource: true };   // our own movements: "My location" keeps its state

  var on = false, arriving = false, timer = null, back = null;
  var eye = null, head = 0, look = 0, fix = 0, cam = null, following = false, openedAt = 0;

  // ---- The bar at the bottom, and the names over the summits
  var bar = document.createElement('div');
  bar.id = 'stand-bar';
  bar.className = 'stand-bar';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Standing view');
  bar.hidden = true;
  bar.innerHTML = '<p id="stand-text"><span></span><span></span></p><p class="stand-small">Hills at their real height, seen from about ' + Math.round(EYE * 3.28084) +
    ' ft up. Bare ground: real trees can hide what shows here.</p><p id="stand-hidden" class="stand-small" hidden></p><div class="tool-row">' +
    '<button type="button" id="stand-phone" aria-pressed="false" hidden>Turn with my phone</button></div>';
  document.body.appendChild(bar);
  var peaksBox = document.createElement('div');
  peaksBox.className = 'stand-peaks';
  peaksBox.setAttribute('aria-hidden', 'true');
  map.getContainer().appendChild(peaksBox);
  var text = $('stand-text'), phone = $('stand-phone');

  function norm(d) { return ((d % 360) + 360) % 360; }
  function turnBetween(a, b) { return norm(b - a + 180) - 180; }
  var NAMES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  function say() {
    text.firstChild.className = arriving ? '' : 'sr-only';      // the dial (js/around.js) shows the direction
    text.lastChild.textContent = '';
    if (arriving) { text.firstChild.textContent = 'Loading the hills around this spot…'; return; }
    var h = Math.round(norm(head)) % 360, f = Math.round(turnBetween(0, fix));
    text.firstChild.textContent = 'Looking ' + h + '° ' + NAMES[Math.round(h / 45) % 8] + '. ';
    if (following) text.lastChild.textContent = 'Turning with your phone' + (f ? ' (' + Math.abs(f) + '° ' + (f > 0 ? 'right' : 'left') + ' by hand)' : '');
  }
  function tell() { if (B.around) B.around(on ? { eye: eye, head: head, cam: cam, summits: summits, following: following } : null); }    // js/around.js

  // ---- The ground, from the height tiles the map already holds
  var demTiles = null;
  function readTiles() {
    demTiles = {};
    var cache = map.style.sourceCaches.dem;
    if (!cache) return;
    Object.keys(cache._tiles).forEach(function (k) {
      var t = cache._tiles[k], c = t.tileID.canonical;
      if (t.dem) demTiles[c.z + '/' + c.x + '/' + c.y] = t.dem;
    });
  }
  function ground(x, y, finest) {          // x, y in MapLibre's 0 to 1 world; metres, or null where nothing is loaded
    if (!demTiles) readTiles();
    for (var z = 13; z >= (finest || 6); z--) {
      var n = 1 << z, tx = Math.floor(x * n), ty = Math.floor(y * n), d = demTiles[z + '/' + tx + '/' + ty];
      if (!d) continue;
      var px = (x * n - tx) * d.dim, py = (y * n - ty) * d.dim, i = Math.floor(px), j = Math.floor(py), a = px - i, b = py - j;
      return (d.get(i, j) * (1 - a) + d.get(i + 1, j) * a) * (1 - b) + (d.get(i, j + 1) * (1 - a) + d.get(i + 1, j + 1) * a) * b;
    }
    return null;
  }

  // ---- The camera
  function lens() {                        // a phone held upright sees too little to the sides with the map's own lens
    var el = map.getContainer(), v = 2 * Math.atan(Math.tan(27.5 * RAD) * el.clientHeight / Math.max(1, el.clientWidth)) / RAD;
    return Math.max(25, Math.min(60, v));
  }
  function place(event) {
    var tr = map.transform, h = tr.height, fov = lens(), f = 0.5 * h / Math.tan(fov / 2 * RAD);
    var most = fov / 2 + AXIS;             // sliding stops when the engine's middle reaches the bottom edge
    look = Math.max(LOW, Math.min(most, look));
    var axis = Math.min(look, AXIS), shift = look > AXIS ? Math.min(h / 2, f * Math.tan((look - AXIS) * RAD)) : 0;
    var world = 512 * Math.pow(2, ZOOM), out = Math.cos(axis * RAD) * f / world;
    var x = eye.x + out * Math.sin(head * RAD), y = eye.y - out * Math.cos(head * RAD);
    var center = new MC(x, y, 0).toLngLat(), scale = ROUND * Math.cos(center.lat * RAD) / world;       // metres in a pixel
    cam = { w: tr.width, h: h, f: f, axis: axis, shift: shift, fov: fov, scale: scale };
    delete map._requestedCameraState;
    map._elevationFreeze = true;           // or MapLibre stands the camera back on the ground at the middle of the screen
    tr.fov = fov;
    tr.zoom = ZOOM;
    tr.padding = { top: 2 * shift, bottom: 0, left: 0, right: 0 };
    tr.pitch = 90 + axis;
    tr.bearing = head;
    tr.center = center;
    tr.elevation = eye.alt + Math.sin(axis * RAD) * f * scale;
    sky();
    say();
    map.fire('move', QUIET);
    map.fire('rotate', QUIET);
    if (event) map.fire('moveend', QUIET);
    tell();
  }
  // Near and far limits: MapLibre works them out from the zoom, for a camera high in the air.
  function limits(yes) {
    var tr = map.transform;
    if (!yes) { delete tr.nearZ; delete tr.farZ; return; }
    Object.defineProperty(tr, 'nearZ', { configurable: true, get: function () { return NEAR / cam.scale; }, set: function () {} });
    Object.defineProperty(tr, 'farZ', { configurable: true, get: function () { return FAR / cam.scale; }, set: function () {} });
  }
  function sky() {
    var y = cam.h / 2 + cam.f * Math.tan(look * RAD);              // where level is on the screen, near enough for a color
    map.getContainer().style.background = 'linear-gradient(#7fb2dc ' + Math.round(y - cam.h * 0.7) + 'px,#e6eff3 ' + Math.round(y) + 'px)';
  }
  // The three directions of the camera: ahead, right, up (east, north, up).
  function basis() {
    var b = head * RAD, e = cam.axis * RAD, s = Math.sin(b), c = Math.cos(b);
    return { a: [s * Math.cos(e), c * Math.cos(e), Math.sin(e)], r: [c, -s, 0], u: [-s * Math.sin(e), -c * Math.sin(e), Math.cos(e)] };
  }
  function toScreen(east, north, up) {
    var q = basis(), v = [east, north, up], dot = function (p) { return p[0] * v[0] + p[1] * v[1] + p[2] * v[2]; };
    var d = dot(q.a);
    return d <= 0 ? null : { x: cam.w / 2 + cam.f * dot(q.r) / d, y: cam.h / 2 + cam.shift - cam.f * dot(q.u) / d };
  }

  // Walk over the ground from the eye toward sin/cos of a heading. each(distance, height above the eye) returns true to stop.
  function walk(se, cn, limit, each) {
    for (var d = 10; d < limit; d += Math.max(12, d * 0.012)) {
      var g = ground(eye.x + se * d / eye.m, eye.y - cn * d / eye.m);
      if (g !== null && each(d, g - eye.alt)) return d;
    }
    return null;
  }
  // The ground under a point of the screen. MapLibre's own answer comes from a 16 bit picture, far too coarse from here.
  function pick(p) {
    var q = basis(), X = p.x - cam.w / 2, Y = cam.h / 2 + cam.shift - p.y, v = [0, 1, 2].map(function (i) { return cam.f * q.a[i] + X * q.r[i] + Y * q.u[i]; });
    var flat = Math.hypot(v[0], v[1]) || 1e-6, slope = v[2] / flat, se = v[0] / flat, cn = v[1] / flat, best = -9, edge = 10, last = 0;
    var d = walk(se, cn, FAR, function (at, up) {
      if (up / at > best) { best = up / at; edge = at; }
      if (up >= slope * at) return true;
      last = at;
      return false;
    });
    var hit = d !== null;
    if (hit) for (var i = 0; i < 12; i++) {
      var mid = (last + d) / 2, g = ground(eye.x + se * mid / eye.m, eye.y - cn * mid / eye.m);
      if (g !== null && g - eye.alt >= slope * mid) d = mid; else last = mid;
    } else d = edge;                       // sky: the skyline under it
    return { hit: hit, at: new MC(eye.x + se * d / eye.m, eye.y - cn * d / eye.m, 0) };
  }

  // ---- Names of the summits in view. The names are the ones search uses (layers/<area>/places.json, USGS place names).
  var lists = {}, summits = [], shown = [], stale = true, lookedAt = null, thinking = 0;
  function getJson(url) {
    return fetch(url, { cache: 'no-cache' }).catch(function () { return fetch(url, { cache: 'force-cache' }); })
      .then(function (r) { if (!r.ok) throw new Error(url); return r.json(); });
  }
  function nearSummits() {
    var here = eye, padLat = PEAKS_KM / 111, padLng = padLat / Math.cos(eye.lat * RAD);
    summits = [];
    getJson('layers/areas.json').then(function (areas) {
      return Promise.all(areas.filter(function (a) {
        return a.box[0] < here.lng + padLng && a.box[2] > here.lng - padLng && a.box[1] < here.lat + padLat && a.box[3] > here.lat - padLat;
      }).map(function (a) {
        if (!lists[a.id]) {
          lists[a.id] = getJson('layers/' + a.id + '/places.json').then(function (all) {
            return all.filter(function (p) { return p[1] === 'Summit' && p.length === 4; });
          });
          lists[a.id].catch(function () { delete lists[a.id]; });
        }
        return lists[a.id].catch(function () { return []; });        // the names are an extra: the view works without them
      }));
    }).then(function (found) {
      if (eye !== here) return;
      var seen = {};
      [].concat.apply([], found).forEach(function (p) {
        var key = p[0] + p[2] + p[3], c = MC.fromLngLat([p[2], p[3]]), e = (c.x - eye.x) * eye.m, n = (eye.y - c.y) * eye.m, d = Math.hypot(e, n);
        if (seen[key] || d > PEAKS_KM * 1000 || d < 150) return;
        seen[key] = true;
        summits.push({ name: p[0], c: c, d: d, e: e, n: n, az: norm(Math.atan2(e, n) / RAD) });
      });
      stale = true;
      soon();
    }).catch(function () { /* no names */ });
  }
  // A summit is named only when no ground stands in the way, counting the curve of the earth.
  function drop(d) { return d * d * 0.87 / (2 * 6371000); }
  function visible(s) {
    var top = null, R = Math.min(200, s.d * 0.05) / eye.m;            // the name's point can miss the top by a little
    for (var i = -2; i <= 2; i++) for (var j = -2; j <= 2; j++) {
      var g = ground(s.c.x + i * R / 2, s.c.y + j * R / 2);
      if (g !== null && (top === null || g > top)) top = g;
    }
    if (top === null) return false;
    s.up = top - eye.alt;
    var angle = (s.up - drop(s.d)) / s.d;
    var hidden = walk(s.e / s.d, s.n / s.d, s.d - Math.max(250, s.d * 0.03), function (d, up) { return (up - drop(d)) / d > angle + 0.001; });
    s.angle = angle;
    return hidden === null;
  }
  function think() {
    thinking = 0;
    if (!on || arriving) return;
    readTiles();
    settleEye();
    var half = Math.atan(cam.w / 2 / cam.f) / RAD + 12;
    lookedAt = head;
    stale = false;
    shown = summits.filter(function (s) { return Math.abs(turnBetween(head, s.az)) < half && visible(s); })
      .sort(function (a, b) { return b.angle - a.angle; }).slice(0, 40);
    shown.forEach(function (s) {
      if (s.el) return;
      s.el = document.createElement('div');
      s.el.className = 'stand-peak';
      var mi = s.d / 1609.344;
      s.el.innerHTML = '<b></b><span></span><i></i>';
      s.el.firstChild.textContent = s.name;
      s.el.childNodes[1].textContent = (mi < 10 ? mi.toFixed(1) : Math.round(mi)) + ' mi';
    });
    peaksBox.textContent = '';
    shown.forEach(function (s) { s.el.style.display = ''; peaksBox.appendChild(s.el); });
    shown.forEach(function (s) { s.w = s.el.offsetWidth; });
    names();
    tell();
  }
  function soon() { if (!thinking) thinking = setTimeout(think, 250); }
  function names() {                       // put each name over its summit, the most prominent first, none on top of another
    var taken = [], most = cam.w < 600 ? 8 : 16, n = 0;
    shown.forEach(function (s) {
      var p = toScreen(s.e, s.n, s.up), ok = false, y = 0, x = 0;
      if (p && p.x > 4 && p.x < cam.w - 4 && p.y > 40 && p.y < cam.h - 100 && n < most) {
        for (var i = 0; i < 15 && !ok; i++) {                         // five rows; over the summit, then to its right, then to its left
          y = p.y - 52 - Math.floor(i / 3) * 36;
          x = Math.max(4, Math.min(cam.w - s.w - (y < 100 ? 106 : 64), p.x - [s.w / 2, 8, s.w - 8][i % 3]));       // clear of the dial and the buttons on the right
          ok = y > 4 && p.x > x && p.x < x + s.w && !taken.some(function (t) {
            return (x < t.r + 4 && x + s.w > t.l - 4 && y < t.b + 2 && y + 34 > t.t - 2) ||      // on another name
              (p.x > t.l - 3 && p.x < t.r + 3 && t.t > y && t.t < p.y) ||                       // its line would cross a name
              (t.x > x - 3 && t.x < x + s.w + 3 && y > t.t && y < t.y);                         // it would cover a line
          });
        }
      }
      s.el.style.display = ok ? '' : 'none';
      if (!ok) return;
      n++;
      taken.push({ l: x, r: x + s.w, t: y, b: y + 34, x: p.x, y: p.y });
      s.el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
      s.el.lastChild.style.cssText = 'left:' + (p.x - x).toFixed(1) + 'px;height:' + Math.max(0, p.y - y - 34).toFixed(1) + 'px';
    });
  }

  // ---- Turning: by hand, by the arrow keys, by the phone's compass
  function turned() {
    if (Math.abs(turnBetween(openedAt, head)) > 3) B.closeSpot();     // its spot would leave the screen
    place();
    if (lookedAt === null || Math.abs(turnBetween(lookedAt, head)) > 6) soon();
  }
  // With the compass on, a drag to the side does not fight it: it is kept as a correction, so the view can be lined up
  // with a real hill and stays lined up as the phone turns.
  function turnBy(right, up) {
    if (following) fix += right;
    head = norm(head + right);
    look += up;
    turned();
  }
  function follow() {
    if (!on || arriving || !B.compass) return;
    var h = B.compass.heading(), was = following;
    following = B.compass.on() && h !== null;
    if (was !== following) { fix = 0; say(); }
    if (!following || drag) return;
    var to = norm(h + fix);
    if (Math.abs(turnBetween(head, to)) < 0.05) return;
    head = to;
    turned();
  }
  function phoneButton() {
    phone.hidden = !B.compass || !B.compass.sensor;
    var yes = !!(B.compass && B.compass.on());
    phone.setAttribute('aria-pressed', String(yes));
    phone.textContent = yes ? 'Stop turning' : 'Turn with my phone';
    follow();
  }
  phone.addEventListener('click', function () { B.compass.toggle(); });      // straight from the tap: iPhones insist

  var drag = null, downAt = 0, area = map.getCanvasContainer();
  // Letting go after a press and hold sends a click too, which would close the popup the hold just opened.
  area.addEventListener('click', function (e) { if (on && Date.now() - downAt > 550) e.stopPropagation(); }, true);
  area.addEventListener('pointerdown', function (e) {
    downAt = Date.now();
    if (!on || arriving || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  });
  window.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;               // still a tap
    if (!drag.moved) { drag.moved = true; B.closeSpot(); }
    drag.x = e.clientX; drag.y = e.clientY;
    if (on && !arriving) turnBy(-dx / cam.f / RAD, dy / cam.f / RAD);          // the hill stays under the finger
  });
  ['pointerup', 'pointercancel'].forEach(function (n) {
    window.addEventListener(n, function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var moved = drag.moved;
      drag = null;
      if (moved && on && !arriving) { stale = true; place(true); soon(); }
    });
  });
  window.addEventListener('blur', function () { drag = null; });      // the finger was lifted somewhere we cannot see
  map.getCanvas().addEventListener('keydown', function (e) {
    var k = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 3], ArrowDown: [0, -3] }[e.key];
    if (!on || arriving || !k) return;
    e.preventDefault();
    turnBy(k[0], k[1]);
  });
  document.addEventListener('keydown', function (e) { if (on && e.key === 'Escape') leave(); });

  // ---- What the map must stop doing meanwhile, and get back afterwards
  var HANDLERS = ['dragPan', 'dragRotate', 'scrollZoom', 'boxZoom', 'doubleClickZoom', 'touchZoomRotate', 'touchPitch', 'keyboard'];
  var hidden = [];
  // Road names lie flat on the ground and cannot be read from here, and property and section lines would cover the hills.
  // The two aerial photo servers and the steepness server draw each piece on request: the far view would ask them for
  // too much, so the quick USGS photo stands in. Hill shading would fetch the heights a second time.
  function calm() {
    map.getLayersOrder().forEach(function (id) {
      if (map.getLayoutProperty(id, 'visibility') === 'none') return;
      if (['symbol', 'hillshade'].indexOf(map.getLayer(id).type) < 0 && String(map.getLayer(id).source).indexOf('radar-') && ['sat', 'naip', 'naip2', 'naip3', 'steep', 'snowdepth', 'cell', 'tax_lots', 'plss', 'plss_towns'].indexOf(map.getLayer(id).source) < 0) return;
      map.setLayoutProperty(id, 'visibility', 'none');
      if (hidden.indexOf(id) < 0) hidden.push(id);
    });
  }
  function calmOff() {
    var photo = map.getLayoutProperty('satquick', 'visibility') !== 'none';
    hidden.concat(['sat', 'naip', 'naip2', 'naip3']).forEach(function (id) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', (id !== 'sat' && !/^naip/.test(id)) || photo ? 'visible' : 'none');
    });
    hidden = [];
  }
  ['base-topo', 'base-sat'].forEach(function (id) { $(id).addEventListener('click', function () { if (on) calm(); }); });

  function settleEye() {                   // the ground gets finer as tiles arrive: keep the eye the same height above it
    var g = ground(eye.x, eye.y);
    if (g !== null && Math.abs(g + EYE - eye.alt) > 0.2) { eye.alt = g + EYE; place(); }
  }
  function arrive() {
    if (!on || !arriving) return;
    readTiles();
    var g = ground(eye.x, eye.y, 12);
    if (g === null) return;
    clearTimeout(timer);
    arriving = false;
    eye.alt = g + EYE;
    place();
    limits(true);
    map.terrain.pointCoordinate = function (p) { return pick(p).at; };
    place(true);
    phoneButton();
    nearSummits();
    soon();
  }

  function stand(lngLat) {
    B.only('stand');                       // the bars at the bottom would be in the way
    if (!B.inArea(lngLat)) { B.toast('That spot is outside the area this map covers.', true); return; }
    var c = MC.fromLngLat(lngLat), first = !on;
    if (first) {
      var m = map.getCenter();
      back = { center: [m.lng, m.lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), in3d: B.view3d.on(),
        carry: B.geo._updateCamera, fov: map.transform.fov, bounds: map.getMaxBounds(), hands: HANDLERS.filter(function (n) { return map[n].isEnabled(); }) };
      map.stop();
      if (!B.view3d.stand(true)) return;                            // it has said why
      head = norm(back.bearing);
      on = true;
      if (B.view3d.changed) B.view3d.changed();                     // the compass button now turns the view
      HANDLERS.forEach(function (n) { map[n].disable(); });
      map.setMaxBounds(null);
      B.geo._updateCamera = function () {};                         // a new position must not carry the camera off
      document.documentElement.classList.add('standing');
      calm();
      bar.hidden = false;
      lit();
      B.toast('Drag to look around. To go back to the map, tap the lit person button at the top right.');
    } else { limits(false); normalCamera(); }
    eye = { lng: lngLat.lng, lat: lngLat.lat, x: c.x, y: c.y, alt: 0, m: ROUND * Math.cos(lngLat.lat * RAD) };
    look = lens() * 0.15; fix = 0; shown = []; summits = []; lookedAt = null;
    peaksBox.textContent = '';
    arriving = true;
    phoneButton();
    say();
    // Straight down on the spot until its height is in.
    map.jumpTo({ center: lngLat, zoom: ZOOM, pitch: 0, bearing: head }, QUIET);
    clearTimeout(timer);
    timer = setTimeout(function () {
      if (!on || !arriving) return;
      leave();
      B.toast('The heights for this spot did not load, so the map is back where it was. Check your signal and try again.', true);
    }, 20000);
    arrive();
  }
  function normalCamera() {
    map._elevationFreeze = false;
    delete map._requestedCameraState;
    map.transform.padding = { top: 0, bottom: 0, left: 0, right: 0 };
    map.transform.fov = back.fov;
  }
  // Put everything back. 3D itself is the caller's: leave() ends or restores it, and js/map3d.js calls this when 3D goes off.
  function undo() {
    setTimeout(function () { B.only(); }, 0);
    on = arriving = following = false;
    drag = null;
    tell();
    clearTimeout(timer);
    B.closeSpot();
    limits(false);
    normalCamera();
    if (map.terrain) delete map.terrain.pointCoordinate;
    B.geo._updateCamera = back.carry;
    calmOff();
    map.setMaxBounds(back.bounds);
    back.hands.forEach(function (n) { map[n].enable(); });
    map.getContainer().style.background = '';
    peaksBox.textContent = '';
    shown = []; summits = []; demTiles = null;
    bar.hidden = true;
    lit();
    document.documentElement.classList.remove('standing');
  }
  function leave() {
    if (!on) return;
    readTiles();
    var b = back, c = MC.fromLngLat(b.center), g = ground(c.x, c.y);
    undo();
    B.view3d.stand(false, b.in3d);
    if (b.in3d && g !== null) map.transform.elevation = g * map.terrain.exaggeration;
    map.jumpTo({ center: b.center, zoom: b.zoom, bearing: b.bearing, pitch: b.pitch }, QUIET);
    map.getCanvas().focus({ preventScroll: true });
  }

  // ---- The switch, under 3D and the compass: lit while standing, and a tap goes back to the map as it was
  function Switch() {}
  Switch.prototype.onAdd = function () {
    var box = this.box = document.createElement('div');
    box.className = 'maplibregl-ctrl view3d';
    box.innerHTML = '<button type="button" id="stand-switch"><svg viewBox="0 0 32 32" width="34" height="34" aria-hidden="true" fill="currentColor">' +
      '<circle cx="16" cy="6.5" r="4"/><path d="M16 12c-4 0-6 2-6 5v5h3v8h6v-8h3v-5c0-3-2-5-6-5z"/>' +
      '<path d="M6.5 9a11 11 0 0 0 0 12M25.5 9a11 11 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>';
    return box;
  };
  Switch.prototype.onRemove = function () { this.box.remove(); };
  map.addControl(new Switch(), 'top-right');
  var knob = $('stand-switch');
  function lit() {
    var t = on ? 'Back to the map' : 'Stand here and look around: the open spot, or the middle of the map';
    knob.setAttribute('aria-pressed', String(on));
    knob.setAttribute('aria-label', t);
    knob.title = t;
  }
  lit();
  knob.addEventListener('click', function () {
    if (on) { leave(); return; }
    var at = B.spotAt() || map.getCenter();
    B.closeSpot();
    stand(at);
  });

  map.on('sourcedata', function (e) {
    if (!on || e.sourceId !== 'dem' || !e.tile || !e.tile.dem) return;
    demTiles = null;
    if (arriving) arrive(); else soon();
  });
  map.on('render', function () { if (arriving) arrive(); else if (on) names(); });
  map.on('idle', function () { if (on && !arriving && stale) soon(); });
  map.on('resize', function () { if (on && !arriving) { stale = true; place(true); soon(); } });
  if (B.compass) { B.compass.turned = follow; B.compass.changed = phoneButton; }

  B.stand = {
    here: stand,
    on: function () { return on; },
    turn: function (by, done) { if (!on || arriving) return; turnBy(by, 0); if (done) { stale = true; place(true); soon(); } },
    // 3D was switched off, or its heights never came: back to the flat map, where the visitor was.
    dropped: function () {
      if (!on) return;
      var b = back;
      undo();
      map.jumpTo({ center: b.center, zoom: b.zoom, bearing: 0, pitch: 0 }, QUIET);
    },
    skyAt: function (p) { return on && (arriving || !pick(p).hit); }
  };
  map.on('click', function () { openedAt = head; });
  map.on('contextmenu', function () { openedAt = head; });
  map.on('touchstart', function () { openedAt = head; });
})();
