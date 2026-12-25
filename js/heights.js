/* Trail Cheat: ground heights read on the device, for "How much it climbs" and "Sun and shade". The same free tiles the 3D view
   uses (Terrain Tiles, USGS 3DEP). Nothing is asked of that server until one of the two is opened. Zoom 13 is the finest. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B || !B.map) return;
  var DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/', kept = new Map(), KEEP = 120, honest = null;

  function canvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c.getContext('2d', { willReadFrequently: true });
  }
  // Some privacy browsers blur what a page reads back from a picture. Heights would be nonsense then: say so instead.
  function readsTrue() {
    if (honest !== null) return honest;
    var g = canvas(16, 16), d = g.createImageData(16, 16), i;
    for (i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : (i * 37) % 256;
    g.putImageData(d, 0, 0);
    var back = g.getImageData(0, 0, 16, 16).data;
    honest = Array.prototype.every.call(back, function (v, n) { return v === d.data[n]; });
    return honest;
  }
  function tile(z, x, y) {
    var key = z + '/' + x + '/' + y, had = kept.get(key);
    if (had) { kept.delete(key); kept.set(key, had); return had; }
    var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 20000);
    var p = fetch(DEM + key + '.png', { signal: stop.signal }).then(function (r) { if (!r.ok) throw new Error(key); return r.blob(); })
      .then(function (b) { return createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); })
      .then(function (pic) {
        var g = canvas(256, 256), out = new Float32Array(65536);
        g.drawImage(pic, 0, 0);
        var d = g.getImageData(0, 0, 256, 256).data;
        for (var i = 0; i < 65536; i++) out[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
        return out;
      }).finally(function () { clearTimeout(timer); });
    kept.set(key, p);
    p.catch(function () { kept.delete(key); });
    if (kept.size > KEEP) kept.delete(kept.keys().next().value);
    return p;
  }
  // Pixels at zoom z, counted from the top left of the world map
  function px(z, lng, lat) {
    var n = 256 * Math.pow(2, z), s = Math.sin(lat * Math.PI / 180);
    return [(lng + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
  }
  function metresPerPx(z, lat) { return 156543.034 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z); }

  // One block of heights covering x0..x1, y0..y1 (pixels). missing: how many tiles did not come.
  function block(z, x0, y0, x1, y1) {
    if (!readsTrue()) return Promise.reject(new Error('This browser hides picture data from pages, so the heights cannot be read here.'));
    var a = Math.floor(x0 / 256), b = Math.floor(y0 / 256), c = Math.floor(x1 / 256), d = Math.floor(y1 / 256);
    if ((c - a + 1) * (d - b + 1) > 64) return Promise.reject(new Error('That is too much ground at once. Zoom in.'));
    var w = (c - a + 1) * 256, h = (d - b + 1) * 256, all = new Float32Array(w * h).fill(-9999), jobs = [], missing = 0, top = -9999;
    for (var x = a; x <= c; x++) for (var y = b; y <= d; y++) (function (x, y) {
      jobs.push(tile(z, x, y).then(function (t) {
        for (var r = 0; r < 256; r++) all.set(t.subarray(r * 256, r * 256 + 256), ((y - b) * 256 + r) * w + (x - a) * 256);
      }, function () { missing++; }));
    })(x, y);
    return Promise.all(jobs).then(function () {
      if (missing === jobs.length) throw new Error('The ground heights did not load. Check your signal and try again.');
      for (var i = 0; i < all.length; i++) if (all[i] > top) top = all[i];
      return { z: z, x: a * 256, y: b * 256, w: w, h: h, a: all, top: top, missing: missing };
    });
  }
  function near(m, X, Y) {                  // the closest height
    var x = Math.floor(X - m.x), y = Math.floor(Y - m.y);
    return x < 0 || y < 0 || x >= m.w || y >= m.h ? -9999 : m.a[y * m.w + x];
  }
  function smooth(m, X, Y) {                // between the four closest
    var x = X - m.x - 0.5, y = Y - m.y - 0.5, i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
    if (i < 0 || j < 0 || i + 1 >= m.w || j + 1 >= m.h) return near(m, X, Y);
    var k = j * m.w + i, p = m.a[k], q = m.a[k + 1], r = m.a[k + m.w], s = m.a[k + m.w + 1];
    if (p < -9000 || q < -9000 || r < -9000 || s < -9000) return near(m, X, Y);
    return (p * (1 - u) + q * u) * (1 - v) + (r * (1 - u) + s * u) * v;
  }
  // Heights in metres for a list of [lng, lat]: only the tiles the line runs through
  function along(z, pts) {
    if (!readsTrue()) return Promise.reject(new Error('This browser hides picture data from pages, so the heights cannot be read here.'));
    var want = {}, got = {};
    var at = pts.map(function (p) {
      var q = px(z, p[0], p[1]);
      [-0.5, 0.5].forEach(function (a) { [-0.5, 0.5].forEach(function (b) { want[Math.floor((q[0] + a) / 256) + '/' + Math.floor((q[1] + b) / 256)] = 1; }); });
      return q;
    });
    var keys = Object.keys(want);
    if (keys.length > 100) return Promise.reject(new Error('That line is too long to work out.'));
    return Promise.all(keys.map(function (k) { return tile(z, +k.split('/')[0], +k.split('/')[1]).then(function (t) { got[k] = t; }); })).then(function () {
      function one(i, j) { return got[Math.floor(i / 256) + '/' + Math.floor(j / 256)][(j % 256) * 256 + i % 256]; }
      return at.map(function (q) {
        var x = q[0] - 0.5, y = q[1] - 0.5, i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
        return (one(i, j) * (1 - u) + one(i + 1, j) * u) * (1 - v) + (one(i, j + 1) * (1 - u) + one(i + 1, j + 1) * u) * v;
      });
    }, function () { throw new Error('The ground heights did not load. Check your signal and try again.'); });
  }
  B.heights = { block: block, near: near, smooth: smooth, along: along, px: px, metresPerPx: metresPerPx };
})();
