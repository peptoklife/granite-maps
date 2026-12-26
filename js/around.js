/* Trailcheat: for the standing view (js/stand.js) only. A dial at the top right, and a small round map: on both,
   up is the way the visitor looks. They follow the view itself, whatever turned it (a finger, a key, the phone).
   The small map is a plain picture, drawn north up and turned by the browser: a second MapLibre would need a second
   graphics context, which a phone short of memory may take from the big map. It is made when standing starts
   and thrown away when it ends. It asks USGS for at most nine topo pictures at a time, never finer than zoom 16,
   by the same addresses as the map, so it works inside a saved area. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B || !B.map) return;
  var map = B.map, RAD = Math.PI / 180, SVG = 'http://www.w3.org/2000/svg', MIN = 8, MAX = 16, LINES_FROM = 11.5;
  var NAMES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  function $(id) { return document.getElementById(id); }
  var bar = $('stand-bar'), dial = $('dial'), box = $('around'), disc = $('around-disc'), wedge = $('around-wedge');
  var show = $('around-show'), hide = $('around-hide'), more = $('around-in'), less = $('around-out');
  bar.appendChild(box);
  bar.querySelector('.tool-row').appendChild(show);
  var view = null, frame = 0, ground = null, over = null, side = 0, dots = 1, half = 0;
  var zoom = 10, small = false;                    // 5 miles to the edge on a phone: far enough for the nearest summits. Kept until the page is closed, never stored

  // ---- The dial
  var face = dial.querySelector('svg'), rose, letters = [];
  function put(parent, tag, a) {
    var n = document.createElementNS(SVG, tag);
    Object.keys(a).forEach(function (k) { n.setAttribute(k, a[k]); });
    return parent.appendChild(n);
  }
  (function () {
    var ticks = '';
    for (var a = 15; a < 360; a += 15) {
      var s = Math.sin(a * RAD), c = -Math.cos(a * RAD), r = a % 45 ? 37.5 : 34.5;
      ticks += 'M' + (44 + 41 * s).toFixed(2) + ' ' + (44 + 41 * c).toFixed(2) + 'L' + (44 + r * s).toFixed(2) + ' ' + (44 + r * c).toFixed(2);
    }
    rose = put(face, 'g', {});
    put(rose, 'path', { d: ticks });
    put(rose, 'path', { 'class': 'north', d: 'M44 2.5 48.500 11h-9z' });
    ['N', 'E', 'S', 'W'].forEach(function (t, i) {
      var n = put(face, 'text', i ? {} : { 'class': 'north' });
      n.textContent = t;
      letters.push(n);
    });
    put(face, 'path', { 'class': 'ahead', d: 'M44 9 38.500-1h11z' });
  })();
  function turnDial(head) {
    var h = Math.round(head) % 360;
    rose.setAttribute('transform', 'rotate(' + (-head).toFixed(2) + ' 44 44)');
    letters.forEach(function (n, i) {              // the letters go round but stay upright
      var a = (i * 90 - head) * RAD;
      n.setAttribute('x', (44 + 27.5 * Math.sin(a)).toFixed(2));
      n.setAttribute('y', (44 - 27.5 * Math.cos(a)).toFixed(2));
      n.setAttribute('dy', '.36em');
    });
    dial.querySelector('b').textContent = NAMES[Math.round(h / 45) % 8];
    dial.querySelector('span').textContent = h + '°';
  }

  // ---- The topo pictures
  var tiles = {}, wait = 0;
  function dropTiles() {
    clearTimeout(wait);
    wait = 0;
    Object.keys(tiles).forEach(function (k) { forget(k); });
  }
  function forget(k) {
    var t = tiles[k];
    t.img.onload = t.img.onerror = null;
    if (!t.ok) t.img.removeAttribute('src');       // stops asking
    delete tiles[k];
  }
  function ask(z, x, y, wanted) {
    var n = 1 << z, k;
    x = ((x % n) + n) % n;
    if (y < 0 || y >= n) return;
    k = z + '/' + x + '/' + y;
    wanted[k] = true;
    var t = tiles[k];
    if (t && t.bad && Date.now() - t.bad > 20000) { forget(k); t = null; }
    if (t) {                                       // not there (no signal, not saved): the wider picture stands in
      if (t.bad && z > MIN) ask(z - 1, x >> 1, y >> 1, wanted);
      return;
    }
    t = tiles[k] = { z: z, x: x, y: y, img: new Image(), ok: false, bad: 0 };
    t.img.crossOrigin = 'anonymous';               // as MapLibre asks, so the browser keeps one copy for both
    t.img.onload = function () { t.ok = true; paint(); };
    t.img.onerror = function () { t.bad = Date.now(); request(); };
    t.img.src = map.getStyle().sources.topo.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y);
  }
  function level() { return Math.max(MIN, Math.min(MAX, Math.round(zoom))); }
  function request() {
    clearTimeout(wait);
    wait = setTimeout(function () {                // a pinch passes through several zooms: ask only where it stops
      if (!ground) return;
      var z = level(), n = 1 << z, r = side / 2 / (256 * Math.pow(2, zoom)), wanted = {};
      for (var x = Math.floor((view.eye.x - r) * n); x <= Math.floor((view.eye.x + r) * n); x++)
        for (var y = Math.floor((view.eye.y - r) * n); y <= Math.floor((view.eye.y + r) * n); y++) ask(z, x, y, wanted);
      var keys = Object.keys(tiles);
      keys.forEach(function (k, i) { if (!wanted[k] && (!tiles[k].ok || i < keys.length - 40)) forget(k); });
      paint();
    }, 180);
  }

  // ---- Our own roads and trails, in the colors of the legend, only where their switches are on
  var L = {}, near = {}, KM = 12;
  Object.keys(window.LEGEND).forEach(function (k) { L[k] = window.LEGEND[k].color; });
  var LINES = [
    ['roads', 'roads_added', function (p) {
      return { closed: [L.roadClosed, 1.2, 1], unclear: [L.roadUnclear, 1.2, 1], open: [L.roadOpen, 1.2], main: [L.roadMain, 2.6] }[p.kind] || [L.roadOther, 1.2];
    }, '#2b2118'],
    ['mvum', 'mvum_roads', function (p) { return [/^[34]$/.test(p.symbol) ? L.mvumHighway : /^1[12]$/.test(p.symbol) ? L.mvumSpecial : L.mvumAll, 2, p.seasonal]; }, '#241a10'],
    ['mvum', 'mvum_trails', function (p) {
      return [/^[56]$/.test(p.symbol) ? L.mvumAll : /^([78]|1[67])$/.test(p.symbol) ? L.mvumTrail50 : /^(9|10)$/.test(p.symbol) ? L.mvumMoto : L.mvumSpecial, 2, p.seasonal];
    }, '#241a10'],
    ['trails', 'trails', function (p) { return p.wilderness ? [L.trailWilderness, 2] : p.motor ? [L.trailMotor, 1.8] : [L.trailOther, 1.5, 1]; }, '#fff']
  ];
  function close(name, style) {                    // the lines around the visitor, from what the big map holds
    var all = B.held(name), n = near[name];
    if (!all || !all.length) return [];
    if (n && n.all === all && n.eye === view.eye) return n.lines;
    var e = view.eye, dy = KM / 111, dx = dy / Math.cos(e.lat * RAD), out = [];
    all.forEach(function (f) {
      var g = f.geometry;
      if (!g || !B.layers.shows(name, f.properties || {})) return;      // its part is switched off (js/layers.js)
      (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []).forEach(function (c) {
        if (!c.some(function (p) { return Math.abs(p[0] - e.lng) < dx && Math.abs(p[1] - e.lat) < dy; })) return;
        var at = [];
        c.forEach(function (p) {
          var s = Math.sin(p[1] * RAD);
          at.push(p[0] / 360 + 0.5 - e.x, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) - e.y);
        });
        out.push({ at: at, s: style(f.properties || {}) });
      });
    });
    near[name] = { all: all, eye: e, lines: out };
    return out;
  }
  // "What are you driving?" and the ski card hide or recolor lines. The small map cannot follow that, so it leaves its own out.
  function thinned() {
    return ['ride-bar', 'ski-bar'].some(function (id) { return $(id) && !$(id).hidden; });
  }
  function lines(g, world) {
    if (zoom < LINES_FROM || thinned()) return;
    g.lineJoin = 'round';
    LINES.forEach(function (d) {
      if (!B.groups.some(function (x) { return x.id === d[0] && x.on; })) return;
      var by = {};
      close(d[1], d[2]).forEach(function (l) { (by[l.s.join()] = by[l.s.join()] || { s: l.s, all: [] }).all.push(l.at); });
      Object.keys(by).forEach(function (k) {
        var s = by[k].s, w = s[1] * Math.max(0.7, Math.min(2, Math.pow(1.35, zoom - 13)));
        g.beginPath();
        by[k].all.forEach(function (at) {
          for (var i = 0; i < at.length; i += 2) g[i ? 'lineTo' : 'moveTo'](at[i] * world, at[i + 1] * world);
        });
        g.setLineDash([]);
        g.lineWidth = w + 1.4; g.strokeStyle = d[3]; g.globalAlpha = 0.65; g.stroke();
        g.setLineDash(s[2] ? [w * 3, w * 1.6] : []);
        g.lineWidth = w; g.strokeStyle = s[0]; g.globalAlpha = 1; g.stroke();
      });
    });
    g.setLineDash([]);
  }

  // ---- Drawing. The ground is painted only when the zoom or a picture changes; turning only turns the canvas.
  function paint() {
    if (!ground) return;
    var g = ground.getContext('2d'), world = 256 * Math.pow(2, zoom), z = level();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, ground.width, ground.height);
    g.setTransform(dots, 0, 0, dots, side / 2 * dots, side / 2 * dots);
    // wider pictures first, then finer ones left from before, and the right ones on top
    function rank(t) { return t.z === z ? 99 : t.z < z ? t.z : 60 - t.z; }
    Object.keys(tiles).map(function (k) { return tiles[k]; }).filter(function (t) { return t.ok && t.z <= z + 2; })
      .sort(function (a, b) { return rank(a) - rank(b); }).forEach(function (t) {
        var s = world / (1 << t.z), x = t.x * s - view.eye.x * world, y = t.y * s - view.eye.y * world;
        if (x < side / 2 && y < side / 2 && x + s > -side / 2 && y + s > -side / 2) g.drawImage(t.img, x, y, s + 0.3, s + 0.3);
      });
    lines(g, world);
  }
  function names() {                               // summits: marks and names that stay upright: the ones ahead first, then the nearest
    var g = over.getContext('2d'), r = side / 2, s = Math.sin(view.head * RAD), c = Math.cos(view.head * RAD), taken = [];
    var px = 256 * Math.pow(2, zoom) / view.eye.m;                                                 // pixels in a metre
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, over.width, over.height);
    g.setTransform(dots, 0, 0, dots, r * dots, r * dots);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.font = '700 11px ' + window.getComputedStyle(document.body).fontFamily;
    function aside(p) { return Math.cos((p.az - view.head) * RAD) < Math.cos(half) ? 1 : 0; }
    view.summits.filter(function (p) { return p.d * px < r - 9; }).sort(function (a, b) { return aside(a) - aside(b) || a.d - b.d; }).slice(0, 30).forEach(function (p) {
      var x = (p.e * c - p.n * s) * px, y = -(p.e * s + p.n * c) * px, w = g.measureText(p.name).width / 2 + 2;
      g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 5, y + 4); g.lineTo(x - 5, y + 4); g.closePath();
      g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = '#7a3412'; g.fill();
      var at = 0, up = [y - 12, y + 12].filter(function (v) {                 // over its mark, or else under it
        var room = Math.sqrt(Math.max(0, (r - 2) * (r - 2) - Math.pow(Math.abs(v) + 6, 2))) - w;     // the circle is narrow at its top
        at = Math.max(-room, Math.min(room, x));
        return room >= 0 && v < r - 28 && !(Math.abs(at) < w + 7 && Math.abs(v) < 14) &&              // not over the visitor's dot
          !taken.some(function (t) { return Math.abs(t[0] - at) < t[2] + w && Math.abs(t[1] - v) < 13; });
      })[0];
      if (up === undefined) return;
      at = Math.sqrt((r - 2) * (r - 2) - Math.pow(Math.abs(up) + 6, 2)) - w;
      at = Math.max(-at, Math.min(at, x));
      taken.push([at, up, w]);
      g.lineWidth = 3; g.strokeText(p.name, at, up); g.fillStyle = '#183d35'; g.fillText(p.name, at, up);
    });
  }
  function draw() {
    frame = 0;
    if (!view) return;
    turnDial(view.head);
    if (!ground) return;
    ground.style.transform = 'rotate(' + (-view.head).toFixed(2) + 'deg)';
    // The view's edges, laid on the ground, half way up the screen. Looking down, they stand wider apart.
    var k = view.cam, a = half = Math.atan2(k.w / 2, k.f * Math.cos(k.axis * RAD) - k.shift * Math.sin(k.axis * RAD)), x = (50 * Math.sin(a)).toFixed(2), y = (-50 * Math.cos(a)).toFixed(2);
    wedge.setAttribute('d', 'M0 0L-' + x + ' ' + y + 'A50 50 0 0 1 ' + x + ' ' + y + 'Z');
    names();
  }
  function soon() { if (!frame) frame = window.requestAnimationFrame(draw); }

  // ---- Making it and throwing it away
  function make() {
    ground = document.createElement('canvas');
    over = document.createElement('canvas');
    disc.insertBefore(ground, disc.firstChild);
    disc.insertBefore(over, disc.lastElementChild);                  // over the wedge
    fit();
  }
  function fit() {
    if (!ground) return;
    side = disc.clientWidth;
    dots = Math.min(2, window.devicePixelRatio || 1);
    [ground, over].forEach(function (c) { c.width = c.height = Math.round(side * dots); });
    request(); paint(); soon();
  }
  function unmake() {
    stopTurn();
    if (!ground) return;
    dropTiles();
    [ground, over].forEach(function (c) { c.width = c.height = 0; c.remove(); });      // iPhones free the memory only at size 0
    ground = over = null;
    fingers = {};
  }
  function arrange() {
    box.hidden = !view || small;
    show.hidden = !small;
    bar.classList.toggle('with-map', !box.hidden);
    if (box.hidden) unmake(); else if (!ground) make();
    steps();
  }
  function steps() { more.disabled = zoom >= MAX; less.disabled = zoom <= MIN; }

  // js/stand.js calls this at each change of its view, and with null when standing ends.
  B.around = function (now) {
    var was = view;
    view = now;
    dial.hidden = !now;
    if (!now) { near = {}; window.cancelAnimationFrame(frame); frame = 0; }
    if (!now !== !was) arrange();
    else if (now && was.eye !== now.eye) { near = {}; stopTurn(); request(); paint(); }
    if (now) soon();
  };

  // ---- Zoom, and a tap that turns the view that way
  function zoomTo(z) {
    z = Math.max(MIN, Math.min(MAX, z));
    if (z === zoom) return;
    zoom = z;
    steps(); request(); paint(); soon();
  }
  more.addEventListener('click', function () { zoomTo(Math.floor(zoom + 1.01)); });
  less.addEventListener('click', function () { zoomTo(Math.ceil(zoom - 1.01)); });
  hide.addEventListener('click', function () { small = true; arrange(); show.focus({ preventScroll: true }); });
  show.addEventListener('click', function () { small = false; arrange(); hide.focus({ preventScroll: true }); });
  disc.addEventListener('wheel', function (e) {
    e.preventDefault();
    zoomTo(zoom - Math.max(-1, Math.min(1, e.deltaY * (e.deltaMode ? 20 : 1) / 240)));
  }, { passive: false });

  var fingers = {}, tap = null, apart = 0, turning = 0;
  function gap() {
    var k = Object.keys(fingers);
    return k.length === 2 ? Math.max(10, Math.hypot(fingers[k[0]].x - fingers[k[1]].x, fingers[k[0]].y - fingers[k[1]].y)) : 0;
  }
  disc.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (Object.keys(fingers).length > 1) return;
    fingers[e.pointerId] = { x: e.clientX, y: e.clientY };
    disc.setPointerCapture(e.pointerId);
    tap = Object.keys(fingers).length === 1 ? { x: e.clientX, y: e.clientY } : null;
    apart = gap();
  });
  disc.addEventListener('pointermove', function (e) {
    if (!fingers[e.pointerId]) return;
    fingers[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 8) tap = null;
    var now = gap();
    if (now && apart) zoomTo(zoom + Math.log(now / apart) / Math.LN2);
    apart = now;
  });
  ['pointerup', 'pointercancel'].forEach(function (n) {
    disc.addEventListener(n, function (e) {
      if (!fingers[e.pointerId]) return;
      delete fingers[e.pointerId];
      apart = 0;
      if (n === 'pointerup' && tap) toward(e.clientX, e.clientY);
      tap = null;
    });
  });
  function toward(x, y) {
    var r = disc.getBoundingClientRect(), dx = x - r.left - r.width / 2, dy = r.top + r.height / 2 - y;
    if (!view || Math.hypot(dx, dy) < 12) return;                    // on the visitor: no direction
    if (view.following) { B.toast('The view is turning with your phone. Tap “Stop turning” first.'); return; }
    var by = Math.atan2(dx, dy) / RAD, done = 0, from = 0;
    stopTurn();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { B.stand.turn(by, true); return; }
    turning = window.requestAnimationFrame(function step(t) {
      from = from || t;
      var p = Math.min(1, (t - from) / (250 + Math.abs(by) * 4)), to = by * p * p * (3 - 2 * p);
      turning = p < 1 ? window.requestAnimationFrame(step) : 0;
      B.stand.turn(to - done, p === 1);
      done = to;
    });
  }
  function stopTurn() { window.cancelAnimationFrame(turning); turning = 0; }
  map.getCanvasContainer().addEventListener('pointerdown', stopTurn);        // a hand on the view wins
  document.addEventListener('keydown', stopTurn);

  window.addEventListener('resize', fit);
  window.addEventListener('online', function () { if (ground) request(); });
  document.addEventListener('bcm:layers', function () { near = {}; paint(); });
  // Roads that load after the visitor arrived.
  map.on('idle', function () {
    if (ground && LINES.some(function (d) { var h = B.held(d[1]); return h && h.length && (!near[d[1]] || near[d[1]].all !== h); })) paint();
  });
})();
