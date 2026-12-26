/* Trail Cheat: sun and shade. Where the sun is on a day and time, when the hills let it reach a spot, and which ground on the
   map lies in the shade of the hills. Worked out on this device from the ground heights. Trees and clouds are not in it. */
(function () {
  'use strict';
  var B = window.BCM, H = B && B.heights;
  if (!H) return;
  var map = B.map, R = Math.PI / 180;
  function $(id) { return document.getElementById(id); }
  var bar = $('sun-bar'), out = $('sun-out'), sub = $('sun-sub'), day = $('sun-day'), time = $('sun-time');
  var NAMES = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

  // Height and direction of the sun in degrees (good to about 0.1 degree), with the air's bending added.
  function sun(when, lat, lng) {
    var d = when / 864e5 - 10957.5, M = (357.5291 + 0.98560028 * d) * R, e = 23.4393 * R;
    var L = (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) * R + (280.459 + 0.98564736 * d) * R;
    var dec = Math.asin(Math.sin(e) * Math.sin(L)), ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L));
    var hour = (280.4606 + 360.98564737 * d + lng) * R - ra, f = lat * R;
    var up = Math.asin(Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(hour)) / R;
    var az = Math.atan2(Math.sin(hour), Math.cos(hour) * Math.sin(f) - Math.tan(dec) * Math.cos(f)) / R + 180;
    if (up > -2) up += 0.0167 / Math.tan((up + 7.31 / (up + 4.4)) * R);
    return { up: up, az: (az + 360) % 360 };
  }

  var on = false, spot = null, pin = null, skyline = null, ground = null, job = 0, jobSpot = 0, frame = 0;
  var pic = document.createElement('canvas');
  function when(minutes) {
    var p = day.value.split('-').map(Number);
    return p.length === 3 && p[0] ? new Date(p[0], p[1] - 1, p[2], 0, minutes === undefined ? +time.value : minutes) : new Date();
  }
  function clock(d) { return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
  function curve(m) { return m * m * 0.87 / 12742000; }          // the earth falls away

  // How high the hills stand around the spot, in degrees, for each degree of the compass
  function lookAround() {
    var mine = ++jobSpot, lat = spot.lat, z1 = 13, z2 = 10;
    skyline = null;
    var a = H.px(z1, spot.lng, lat), m1 = H.metresPerPx(z1, lat), r1 = 3000 / m1, b = H.px(z2, spot.lng, lat), m2 = H.metresPerPx(z2, lat), r2 = 30000 / m2;
    Promise.all([H.block(z1, a[0] - r1, a[1] - r1, a[0] + r1, a[1] + r1), H.block(z2, b[0] - r2, b[1] - r2, b[0] + r2, b[1] + r2)]).then(function (g) {
      if (mine !== jobSpot) return;
      var eye = H.smooth(g[0], a[0], a[1]) + 1.7, sky = [];
      if (eye < -9000) throw new Error('The ground heights did not load here.');
      for (var az = 0; az < 360; az++) {
        var s = Math.sin(az * R), c = -Math.cos(az * R), best = -1, d, h;
        for (d = 3; d < r1; d += d < 60 ? 1 : 2) { h = H.smooth(g[0], a[0] + s * d, a[1] + c * d); best = Math.max(best, (h - eye) / (d * m1)); }
        for (d = 3000 / m2; d < r2; d++) { h = H.near(g[1], b[0] + s * d, b[1] + c * d); if (h > -9000) best = Math.max(best, (h - eye - curve(d * m2)) / (d * m2)); }
        sky.push(Math.atan(best) / R);
      }
      skyline = { a: sky, missing: g[0].missing + g[1].missing };
      say();
    }).catch(function (e) { if (mine === jobSpot) { skyline = { bad: e.message }; say(); } });
  }
  function lit(s) {                                   // the top edge of the sun is above the hill, or above level ground
    var i = Math.floor(s.az), t = s.az - i, hill = skyline.a[i % 360] * (1 - t) + skyline.a[(i + 1) % 360] * t;
    return s.up + 0.27 > Math.max(hill, 0);
  }
  function spells() {
    var list = [], from = null, last = null;
    for (var m = 0; m <= 1440; m += 5) {
      var yes = m < 1440 && lit(sun(when(m), spot.lat, spot.lng));
      if (yes && from === null) from = m;
      if (!yes && from !== null) { list.push([from, last]); from = null; }
      last = m;
    }
    return list.filter(function (s) { return s[1] - s[0] >= 10; });
  }
  function say() {
    if (!on) return;
    var t = when(), s = sun(t, spot.lat, spot.lng);
    $('sun-clock').textContent = clock(t);
    time.setAttribute('aria-valuetext', clock(t));
    var place = s.up < -0.6 ? 'the sun is down' : 'sun in the ' + NAMES[Math.round(s.az / 45) % 8] + ', ' + Math.max(0, Math.round(s.up)) + '° up';
    out.textContent = clock(t) + ': ' + place + (skyline && skyline.a && s.up >= -0.6 ? (lit(s) ? '. The pin is in the sun.' : '. The pin is in the shade.') : '.');
    if (!skyline) sub.textContent = 'Looking at the hills around the pin…';
    else if (skyline.bad) sub.textContent = skyline.bad;
    else {
      var l = spells();
      sub.textContent = (l.length ? 'Direct sun at the pin that day: ' + l.map(function (p) { return clock(when(p[0])) + ' to ' + clock(when(p[1])); }).join(', and ') + '.'
        : 'The hills keep the pin in the shade all that day.') + (skyline.missing ? ' Some far hills did not load, so shade may come sooner.' : '');
    }
  }

  // ---- The shade on the map: for each small square, walk toward the sun and see whether ground stands in the way
  function fetchGround() {
    if (!on) return;
    var zoom = map.getZoom(), mine = ++job, note = $('sun-note');
    if (zoom < 10) { ground = null; clear(); note.textContent = 'Zoom in to see the shade on the map.'; return; }
    note.textContent = 'Dark blue is ground in the shade of hills. Tap the map to move the pin. Trees and clouds are not counted. Times are your device’s clock.';
    var b = B.flatBounds(), z = Math.max(9, Math.min(13, Math.floor(zoom))), far = z - 2;
    var nw = H.px(z, b.getWest(), b.getNorth()), se = H.px(z, b.getEast(), b.getSouth()), mid = map.getCenter().lat, m = H.metresPerPx(z, mid), pad = 82;
    var reach = Math.min(20000, m * 1400) / (m * 4);
    Promise.all([H.block(z, nw[0] - pad, nw[1] - pad, se[0] + pad, se[1] + pad),
      H.block(far, nw[0] / 4 - reach, nw[1] / 4 - reach, se[0] / 4 + reach, se[1] / 4 + reach)]).then(function (g) {
      if (mine !== job || !on) return;
      ground = { near: g[0], far: g[1], x: nw[0], y: nw[1], w: se[0] - nw[0], h: se[1] - nw[1], z: z, m: m, reach: reach, lat: mid, lng: map.getCenter().lng };
      if (g[0].missing + g[1].missing) note.textContent = 'Some ground heights did not load, so shade is missing in places. Move the map to try again.';
      paint();
    }).catch(function (e) { if (mine === job) { ground = null; clear(); note.textContent = e.message; } });
  }
  function clear() { if (map.getLayer('shade')) map.setLayoutProperty('shade', 'visibility', 'none'); }
  function shadeMap(g, s) {
    var cell = Math.max(1, Math.sqrt(g.w * g.h / 36000)), w = Math.ceil(g.w / cell), h = Math.ceil(g.h / cell);
    pic.width = w; pic.height = h;
    var c = pic.getContext('2d'), img = c.createImageData(w, h), rise = Math.tan((s.up + 0.27) * R), dx = Math.sin(s.az * R), dy = -Math.cos(s.az * R);
    var near = g.near, far = g.far, top = Math.max(near.top, far.top), m = g.m, end = g.reach;
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) {
      var X = g.x + (i + 0.5) * g.w / w, Y = g.y + (j + 0.5) * g.h / h, h0 = H.smooth(near, X, Y), dark = false, d, need;
      if (h0 < -9000) continue;
      h0 += 2;
      for (d = 1.5; d <= 80; d += d < 20 ? 1 : 2) {
        need = h0 + rise * d * m;
        if (need > top) break;
        if (H.smooth(near, X + dx * d, Y + dy * d) > need) { dark = true; break; }
      }
      if (!dark && d > 80) for (d = 20; d < end; d++) {
        need = h0 + rise * d * m * 4 + curve(d * m * 4);
        if (need > top) break;
        if (H.near(far, X / 4 + dx * d, Y / 4 + dy * d) > need) { dark = true; break; }
      }
      if (dark) { var k = (j * w + i) * 4; img.data[k] = 12; img.data[k + 1] = 22; img.data[k + 2] = 66; img.data[k + 3] = 138; }
    }
    c.putImageData(img, 0, 0);
  }
  function lngLat(z, x, y) {
    var n = 256 * Math.pow(2, z);
    return [x / n * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) / R];
  }
  function paint() {
    if (!on || !ground) return;
    var g = ground, s = sun(when(), g.lat, g.lng);
    if (s.up < -0.3) { clear(); return; }              // night: all of it is dark, so nothing to tell apart
    shadeMap(g, s);
    var x2 = g.x + g.w, y2 = g.y + g.h, at = [lngLat(g.z, g.x, g.y), lngLat(g.z, x2, g.y), lngLat(g.z, x2, y2), lngLat(g.z, g.x, y2)];
    var src = map.getSource('shade');
    if (!src) {
      map.addSource('shade', { type: 'canvas', canvas: pic, coordinates: at, animate: false });
      map.addLayer({ id: 'shade', type: 'raster', source: 'shade', paint: { 'raster-fade-duration': 0 } }, B.firstOverlay());
    } else { src.setCoordinates(at); src.play(); src.pause(); }
    map.setLayoutProperty('shade', 'visibility', 'visible');
    map.triggerRepaint();
  }
  function changed() { if (!frame) frame = requestAnimationFrame(function () { frame = 0; say(); paint(); }); }

  // ---- On and off
  function put(at) {
    spot = at;
    if (!pin) pin = new window.maplibregl.Marker({ color: '#e08a00' });
    pin.setLngLat(at).addTo(map);
    lookAround(); say();
  }
  function now() {
    var d = new Date(), two = function (n) { return (n < 10 ? '0' : '') + n; };
    day.value = d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
    time.value = Math.round((d.getHours() * 60 + d.getMinutes()) / 10) * 10;
  }
  function open(at) {
    if (B.stand && B.stand.on()) { B.toast('Leave the standing view first.', true); return; }
    B.only('sun');
    on = B.busy = true;
    if (!day.value) now();
    bar.hidden = false;
    put(at); fetchGround(); paint();
  }
  function close() {
    if (!on) return;
    on = B.busy = false; job++; jobSpot++;
    bar.hidden = true;
    if (pin) pin.remove();
    clear(); ground = null;
  }
  B.bars.sun = { hide: close };
  map.on('moveend', fetchGround);
  map.on('click', function (e) { if (on) put(e.lngLat); });
  time.addEventListener('input', changed);
  day.addEventListener('change', changed);
  $('sun-now').addEventListener('click', function () { now(); changed(); });
  $('sun-close').addEventListener('click', function () { B.only(); });
  $('tool-sun').addEventListener('click', function () { B.tools(false); open(B.spotAt() || map.getCenter()); });
  B.actions.push({ icon: 'sun', label: 'Sun & shade', run: function (c) { open(c.lngLat); } });
  B.sunAt = sun;                       // for tests
})();
