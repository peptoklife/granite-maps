/* The 3D view, runs by steepness, and the list of runs, lifts and food. Only on the 3D page (PAGE3D=<slug> python3 tools/build_site.py). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var W = window.SkiWords, WORD = W.rating, far = W.far, clock = W.clock;
  var MONTH = ['December', 'January', 'February', 'March'];
  var FACE = { N: 'north', NE: 'northeast', E: 'east', SE: 'southeast', S: 'south', SW: 'southwest', W: 'west', NW: 'northwest' };
  var SLOPE = ['#fff0b8', '#ffb23e', '#e0521b', '#6d0f2b'];
  var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var CAME = /[#&]v=/.test(location.hash);          // opened from a shared link, before the map writes its own place there
  function el(tag, text, cls) { var e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }

  /* ---------- trees: one small fir drawn many times. Each number set is east, north, ground, height. */
  function trees(base, about, tall) {
    var gl, prog, vao, u = {}, n = 0, at, unit, tr;
    function shader(type, text) { var s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); return s; }
    return {
      id: 'trees', type: 'custom', renderingMode: '3d',
      onAdd: function (map, g) {
        gl = g; tr = map;
        if (!(window.WebGL2RenderingContext && gl instanceof WebGL2RenderingContext)) return;          // an old phone goes without trees
        Promise.all([about, fetch(base + 'data/trees.bin').then(function (r) { if (!r.ok) throw new Error('trees ' + r.status); return r.arrayBuffer(); })]).then(function (r) {
          var b = r[0].bounds, p = maplibregl.MercatorCoordinate.fromLngLat([b[0], b[1]], 0), q = maplibregl.MercatorCoordinate.fromLngLat([b[2], b[3]], 0);
          unit = p.meterInMercatorCoordinateUnits(); at = { x: p.x, y: p.y, w: (q.x - p.x) / unit, h: (q.y - p.y) / unit, low: r[0].low };
          prog = gl.createProgram();
          gl.attachShader(prog, shader(gl.VERTEX_SHADER, '#version 300 es\nprecision highp float;layout(location=0) in vec4 c;layout(location=1) in vec4 t;uniform mat4 m;uniform vec4 box;uniform float tall;out vec3 col;void main(){float h=t.w*655.35;float r=clamp(h*.28,1.5,4.2);float g=fract(dot(floor(t.xy*65535.),vec2(.618,.414)));vec3 p=vec3(t.x*box.x+c.x*r,t.y*box.y+c.y*r,(box.z+t.z*3276.75)*tall-1.5+c.z*(h+1.5));gl_Position=m*vec4(p,1.);col=mix(vec3(.17,.27,.18),vec3(.31,.42,.27),g)*c.w*(.72+.5*c.z);}'));
          gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float;in vec3 col;out vec4 f;void main(){f=vec4(col,1.);}'));
          gl.linkProgram(prog);
          if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('trees: ' + gl.getProgramInfoLog(prog));
          ['m', 'box', 'tall'].forEach(function (k) { u[k] = gl.getUniformLocation(prog, k); });
          // Three layers of branches, each a cone, like a fir.
          var c = [], K = 6;
          [[0.06, 0.56, 1], [0.32, 0.79, 0.74], [0.6, 1, 0.46]].forEach(function (y, q) {
            for (var i = 0; i < K; i++) {
              var a = (i + q / 2) / K * 2 * Math.PI, e = a + 2 * Math.PI / K, s = 1 + 0.38 * Math.cos((a + e) / 2 + Math.PI * 0.75);          // lit from the north-west, like the slopes
              c.push(Math.cos(a) * y[2], Math.sin(a) * y[2], y[0], s, Math.cos(e) * y[2], Math.sin(e) * y[2], y[0], s, 0, 0, y[1], s * 1.12);
            }
          });
          vao = gl.createVertexArray(); gl.bindVertexArray(vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(c), gl.STATIC_DRAW);
          gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, r[1], gl.STATIC_DRAW);
          gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_SHORT, true, 0, 0); gl.vertexAttribDivisor(1, 1);
          gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
          n = Math.min(Math.floor(r[1].byteLength / 8), Math.round(r[0].n * (innerWidth > 900 ? 1 : 0.45))); map.triggerRepaint();
        }).catch(function (e) { console.warn(e.message); });
      },
      render: function (g, m) {
        if (!n) return;
        var M = new Float32Array(16), i;          // put the corner of the forest at zero and count in metres, or the trees shake
        for (i = 0; i < 4; i++) { M[i] = m[i] * unit; M[4 + i] = m[4 + i] * unit; M[8 + i] = m[8 + i] * unit; M[12 + i] = m[i] * at.x + m[4 + i] * at.y + m[12 + i] - m[8 + i] * unit * tr.transform.elevation; }          // MapLibre 4.7.1 counts height from the ground at the middle of the map
        gl.useProgram(prog); gl.uniformMatrix4fv(u.m, false, M); gl.uniform4f(u.box, at.w, at.h, at.low, 0); gl.uniform1f(u.tall, tall);
        gl.disable(gl.CULL_FACE); gl.bindVertexArray(vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 54, n); gl.bindVertexArray(null);
      }
    };
  }
  /* ---------- ground heights. Tiles we do not have are worked out from a coarser one, so the ground never falls away. */
  function heights(base, have) {
    var own = {}, kept = {}, level = 0;          // level: a height to use where there is no data at all
    have.forEach(function (k) { own[k] = true; });
    function pixels(key) {
      if (!kept[key]) kept[key] = fetch(base + 'dem/' + key + '.webp').then(function (r) { if (!r.ok) throw new Error('height ' + r.status); return r.blob(); }).then(function (b) { return createImageBitmap(b, { colorSpaceConversion: 'none' }); }).then(function (im) {
        var c = document.createElement('canvas'); c.width = c.height = 512;
        var g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
        var d = g.getImageData(0, 0, 512, 512).data, h = new Float32Array(512 * 512);
        for (var i = 0; i < h.length; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
        return h;
      }).catch(function (e) { delete kept[key]; throw e; });
      return kept[key];
    }
    // Heights the camera uses. They are all here before 3D starts, so it never flies to a spot whose ground is still loading.
    var grid = have.map(function (k) { return k.split('/').map(Number); }).filter(function (a) { return a[0] === 11 || a[0] === 12; }).sort(function (a, b) { return b[0] - a[0]; });
    var ready = Promise.all(grid.map(function (a) { return pixels(a.join('/')); })).then(function (H) {
      level = H.length ? H[H.length - 1][512 * 256 + 256] : 0;
      return function (lngLat) {
        var c = maplibregl.MercatorCoordinate.fromLngLat(lngLat);
        for (var i = 0; i < grid.length; i++) {
          var n = Math.pow(2, grid[i][0]), x = (c.x * n - grid[i][1]) * 512 - 0.5, y = (c.y * n - grid[i][2]) * 512 - 0.5;
          if (x < -0.5 || y < -0.5 || x > 511.5 || y > 511.5) continue;
          x = Math.min(510.999, Math.max(0, x)); y = Math.min(510.999, Math.max(0, y));
          var u = Math.floor(x), v = Math.floor(y), f = x - u, g = y - v, k = v * 512 + u, h = H[i];
          return (h[k] * (1 - f) + h[k + 1] * f) * (1 - g) + (h[k + 512] * (1 - f) + h[k + 513] * f) * g;
        }
        return level;
      };
    });
    function paint(at) {
      var c = document.createElement('canvas'); c.width = c.height = 512;
      var g = c.getContext('2d'), im = g.createImageData(512, 512), d = im.data;
      for (var y = 0, i = 0; y < 512; y++) for (var x = 0; x < 512; x++, i += 4) {
        var v = at(x, y) + 32768; d[i] = v >> 8; d[i + 1] = v & 255; d[i + 2] = (v - Math.floor(v)) * 256; d[i + 3] = 255;
      }
      g.putImageData(im, 0, 0);
      return new Promise(function (ok, no) { c.toBlob(function (b) { if (b) ok(b.arrayBuffer()); else no(new Error('height picture')); }, 'image/png'); });
    }
    maplibregl.addProtocol('dem', function (q) {
      var a = q.url.slice(6).split('/').map(Number), z = a[0], x = a[1], y = a[2], up = 0;
      if (own[a.join('/')]) return fetch(base + 'dem/' + a.join('/') + '.webp').then(function (r) { if (!r.ok) throw new Error('height ' + r.status); return r.arrayBuffer(); }).then(function (b) { return { data: b }; });
      while (z - up >= 9 && !own[[z - up, x >> up, y >> up].join('/')]) up++;
      if (z - up < 9) return paint(function () { return level; }).then(function (b) { return { data: b }; });
      var k = 1 << up, ox = (x % k) * 512 / k, oy = (y % k) * 512 / k;
      return pixels([z - up, x >> up, y >> up].join('/')).then(function (h) {
        return paint(function (px, py) {
          var u = Math.min(510.999, Math.max(0, ox + (px + 0.5) / k - 0.5)), v = Math.min(510.999, Math.max(0, oy + (py + 0.5) / k - 0.5)), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, n = j * 512 + i;
          return (h[n] * (1 - f) + h[n + 1] * f) * (1 - g) + (h[n + 512] * (1 - f) + h[n + 513] * f) * g;
        });
      }).then(function (b) { return { data: b }; });
    });
    return ready;
  }

  window.SkiExplore = function (o) {
    var map = o.map, R = window.SkiRoute, info = null, names = [], is3d = false, byId = {}, color = 'rating';
    var slug = o.base.replace(/\//g, ''), STARS = 'stars-' + slug, stars = {};
    try { (JSON.parse(localStorage.getItem(STARS)) || []).forEach(function (n) { stars[n] = true; }); } catch (e) { /* private mode */ }
    o.data.runs.features.forEach(function (f) { byId[f.properties.osm_id] = f; });
    function get(n) { return fetch(o.base + 'data/' + n + '.geojson').then(function (r) { if (!r.ok) throw new Error(n + ' ' + r.status); return r.json(); }); }
    // Parts of the address after #, next to the place on the map that MapLibre keeps there.
    function mark(k, v) {
      var p = location.hash.slice(1).split('&').filter(function (x) { return x && x.split('=')[0] !== k; });
      if (v) p.push(k + '=' + encodeURIComponent(v));
      history.replaceState(history.state, '', location.pathname + location.search + (p.length ? '#' + p.join('&') : ''));
    }
    function marked(k) { var v = null; location.hash.slice(1).split('&').forEach(function (x) { var a = x.split('='); if (a[0] === k) { try { v = decodeURIComponent(a[1] || ''); } catch (e) { v = null; } } }); return v; }

    // Move the map so that a spot sits `up` pixels above the middle of the screen.
    // MapLibre 4.7.1 drops the ground height when code moves a 3D map, and the camera ends up under the hill. Put it back at every step.
    var trip = null, inside = map._elevateCameraIfInsideTerrain;
    map._elevateCameraIfInsideTerrain = function (t) {
      if (ground && !map.handlers._terrainMovement) {
        var k = trip ? Math.min(1, (performance.now() - trip.t) / Math.max(1, trip.ms)) : 1, h = ground(t.center);
        t.elevation = k < 1 ? trip.h + (trip.to - trip.h) * k * k * (3 - 2 * k) : h;
      }
      var r = inside.call(map, t); r.elevation = t.elevation; return r;
    };
    map.on('moveend', function () { trip = null; if (is3d) { map._elevationFreeze = false; map.triggerRepaint(); } });
    // Icons are hidden behind hills by a picture of the ground that the library can leave out of date. Draw it again when things settle.
    var stale = true;
    map.on('move', function () { stale = true; });
    map.on('data', function (e) { if (e.sourceId === 'dem' && e.tile) stale = true; });
    map.on('idle', function () { if (is3d && stale) { stale = false; map.painter.terrainFacilitator.dirty = true; map.triggerRepaint(); } });
    function fly(to, up) {
      var w = maplibregl.MercatorCoordinate.fromLngLat(to.center), t = to.bearing * Math.PI / 180;
      var d = (up || 0) / (512 * Math.pow(2, to.zoom)) / Math.cos(to.pitch * Math.PI / 180);          // part of the world map, along the ground towards you
      to.center = new maplibregl.MercatorCoordinate(w.x - Math.sin(t) * d, w.y + Math.cos(t) * d, 0).toLngLat();
      if (is3d && to.duration) trip = { t: performance.now(), ms: to.duration, h: map.transform.elevation, to: ground(to.center) };
      map.easeTo(to);
    }

    /* ---------- 3D */
    // The land is drawn this many times taller than real, so it looks steep. Buildings and trees are real height. Only the picture: every number stays real.
    var TALL = 1.5, hasDem = false, ground = null, cables = null;
    function tilt(on, quiet) {
      if (on && !hasDem) return;
      is3d = on;
      map.setTerrain(on ? { source: 'dem', exaggeration: TALL } : null);
      if (on && map.terrain) map.terrain.meshSize = innerWidth > 900 ? 232 : 176;          // finer ground than the usual 128. Over 240 does not fit the library's 16-bit counters
      if (on && map.terrain) map.terrain.getElevationForLngLatZoom = ground;          // MapLibre 4.7.1, kept in site/vendor
      map.dragRotate.enable(); map.touchPitch[on ? 'enable' : 'disable']();
      if (!on) map.setMaxPitch(0); else map.setMaxPitch(70);
      // Seen at a slant, names stand up so they can be read and arrows are a bit bigger.
      ['run-names', 'lift-names'].forEach(function (l) { map.setLayoutProperty(l, 'text-pitch-alignment', on ? 'viewport' : 'auto'); });
      map.setLayoutProperty('run-arrows', 'icon-size', ['interpolate', ['linear'], ['zoom'], 12, 0.27, 13, 0.38, 14, 0.54, 16, 0.74]);
      map.setLayoutProperty('lift-arrows', 'icon-size', ['interpolate', ['linear'], ['zoom'], 12, 0.24, 13, 0.32, 14, 0.42, 16, 0.6]);
      // The whole mountain on a phone is a far view: the arrows must still be there.
      ['run-arrows', 'lift-arrows', 'lift-signs', 'ends', 'end-names'].forEach(function (l) { map.setLayerZoomRange(l, 11.5, 24); });
      $('go-3d').querySelector('span').textContent = on ? 'Flat' : '3D';
      $('go-3d').setAttribute('aria-label', on ? 'Switch to the flat map' : 'Switch to the 3D view');
      ['shade', 'trees', 'walls', 'roofs'].forEach(function (l) { map.setLayoutProperty(l, 'visibility', on ? 'visible' : 'none'); });
      cables.show(on);
      ['lifts-case', 'lifts'].forEach(function (l) { map.setPaintProperty(l, 'line-opacity', on ? 0 : 1); });
      map.setFilter('lift-signs', on ? ['==', ['get', 'seats'], null] : null);
      mark('flat', on ? null : '1');
      if (!quiet) map.easeTo(on ? { pitch: 60, duration: calm ? 0 : 900 } : { pitch: 0, bearing: 0, duration: calm ? 0 : 500 });
    }
    get('dem').then(function (have) { return heights(o.base, have); }).then(function (g) {
      ground = function (p) { return g(p) * TALL; };
      map.addSource('dem', { type: 'raster-dem', tiles: ['dem://{z}/{x}/{y}'], tileSize: 512, encoding: 'terrarium', minzoom: 9, maxzoom: 14 });
      // Light and shadow on the slopes, under the lines.
      map.addSource('shade', { type: 'raster-dem', tiles: ['dem://{z}/{x}/{y}'], tileSize: 512, encoding: 'terrarium', minzoom: 9, maxzoom: 14 });
      map.addLayer({ id: 'shade', type: 'hillshade', source: 'shade', paint: { 'hillshade-exaggeration': 0.32, 'hillshade-shadow-color': '#0b1a26', 'hillshade-highlight-color': '#fff6e0', 'hillshade-accent-color': '#16242c', 'hillshade-illumination-anchor': 'map' } }, 'areas');
      map.addLayer(trees(o.base, get('trees'), TALL), 'run-arrows');
      cables = window.SkiCable({ map: map, lifts: o.data.lifts.features, ground: ground, color: W.lift.line, signs: '/ski/app/img/' });
      map.addLayer(cables, 'lift-names');
      map.addSource('built', { type: 'geojson', data: o.base + 'data/buildings.geojson', tolerance: 0, maxzoom: 17 });
      [['walls', 'wall', '#e3bd86'], ['roofs', 'roof', '#7a4a35']].forEach(function (b) {
        map.addLayer({ id: b[0], type: 'fill-extrusion', source: 'built', minzoom: 12.5, filter: ['==', ['get', 'k'], b[1]], paint: { 'fill-extrusion-color': b[2], 'fill-extrusion-base': ['get', 'lo'], 'fill-extrusion-height': ['get', 'hi'], 'fill-extrusion-vertical-gradient': b[1] === 'wall' } }, 'run-arrows');
      });
      map.setSky({ 'sky-color': '#7fb2dd', 'horizon-color': '#e8f0f6', 'fog-color': '#e8f0f6', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.75 });
      hasDem = true;
      if (marked('flat')) { tilt(false, true); return; }
      tilt(true, true);
      if (at && !CAME) look(info[at].way.map(function (id) { return byId[id]; })); else if (!CAME) home(0); else if (map.getPitch() < 5) map.jumpTo({ pitch: 58 });
    }).catch(function (e) { console.error(e); o.toast('The 3D view could not load. The flat map still works.'); });
    function home(ms) {
      var c = map.cameraForBounds(o.boundsOf(o.data.runs.features.concat(o.data.lifts.features)), { padding: 24 }), turn = is3d ? +$('map').dataset.turn || 0 : 0;
      // Seen at an angle a wide ski area needs more room from side to side.
      var fit = Math.min(c.zoom, map.cameraForBounds(o.boundsOf(o.data.runs.features.concat(o.data.lifts.features)), { padding: 24, bearing: turn }).zoom + 0.35);
      fly({ center: c.center, zoom: is3d ? fit - 0.08 : c.zoom, pitch: is3d ? 58 : 0, bearing: turn, duration: calm ? 0 : ms }, (is3d ? 45 : 0) + (innerWidth > 900 ? 35 : 0));          // clear of the tools at the bottom
    }
    $('go-3d').addEventListener('click', function () { if (!hasDem) { o.toast('The 3D view is still loading.'); return; } tilt(!is3d); });
    $('home').addEventListener('click', function () { home(700); });

    /* ---------- colors: the resort's rating, or how steep it is. Arrows always keep the rating color. */
    function paint(kind) {
      color = kind;
      [['by-rating', 'rating'], ['by-steep', 'steep']].forEach(function (b) { $(b[0]).setAttribute('aria-pressed', String(b[1] === kind)); });
      $('key-rating').hidden = kind !== 'rating'; $('key-steep').hidden = $('mini').hidden = kind !== 'steep';
      if (map.getLayer('steep')) { map.setLayoutProperty('steep', 'visibility', kind === 'steep' ? 'visible' : 'none'); map.setPaintProperty('runs-case', 'line-color', kind === 'steep' ? '#2a1408' : ['match', ['get', 'color'], 'expert', '#111111', 'route', '#ffd600', '#ffffff']); }
    }
    $('by-rating').addEventListener('click', function () { paint('rating'); });
    $('by-steep').addEventListener('click', function () { if (map.getLayer('steep')) paint('steep'); else o.toast('The steepness colors are still loading.'); });
    // Finer lines than the flat map site: in 3D the runs sit close together.
    var wide = function (k) { return ['interpolate', ['linear'], ['zoom'], 12, 0.95 * k, 14, 1.9 * k, 17, 4.2 * k]; }, round = { 'line-cap': 'round', 'line-join': 'round' };
    [['runs-case', 1.75], ['runs', 1], ['runs-dash', 1], ['runs-route', 1], ['way-edge', 4.6], ['way', 3.7]].forEach(function (x) { if (map.getLayer(x[0])) map.setPaintProperty(x[0], 'line-width', wide(x[1])); });
    map.addSource('pick', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'pick-edge', type: 'line', source: 'pick', layout: round, paint: { 'line-color': '#003b46', 'line-width': wide(4.4) } }, 'runs-case');
    map.addLayer({ id: 'pick', type: 'line', source: 'pick', layout: round, paint: { 'line-color': '#19e3ff', 'line-width': wide(3.5) } }, 'runs-case');
    get('steep').then(function (g) {
      map.addSource('steep', { type: 'geojson', data: g });
      map.addLayer({ id: 'steep', type: 'line', source: 'steep', layout: { 'line-join': 'round', visibility: 'none' }, paint: { 'line-color': ['match', ['get', 's'], 0, SLOPE[0], 1, SLOPE[1], 2, SLOPE[2], SLOPE[3]], 'line-width': wide(1.15) } }, 'lifts-case');
    }).catch(function (e) { console.error(e); });

    get('peaks').then(function (g) {
      map.addSource('peaks', { type: 'geojson', data: g });
      map.addLayer({ id: 'peaks', type: 'symbol', source: 'peaks', layout: { 'text-field': ['concat', ['get', 'name'], '\n', ['number-format', ['get', W.eu ? 'm' : 'ft'], { locale: 'en-US' }], W.eu ? ' m' : ' ft'], 'text-font': ['Noto Sans Regular'], 'text-size': 13, 'text-anchor': 'bottom', 'text-offset': [0, -1.6] }, paint: { 'text-color': '#0d2233', 'text-halo-color': '#fff', 'text-halo-width': 2 } });
    }).catch(function (e) { console.error(e); });

    /* ---------- lists */
    var TABS = ['runs', 'ways', 'lifts', 'places'], want = { c: {}, s: null, star: false };
    function tab(t) { TABS.forEach(function (x) { $('tab-' + x).setAttribute('aria-pressed', String(x === t)); $('pane-' + x).hidden = x !== t; }); }
    TABS.forEach(function (t) { $('tab-' + t).addEventListener('click', function () { tab(t); }); });
    $('q').addEventListener('input', function () { $('lists').hidden = !!$('q').value.trim(); });
    function row(icon, title, sub, side, act) {
      var li = el('li'), b = el('button', '', 'row'), t = el('span');
      b.type = 'button'; if (icon) b.appendChild(icon);
      t.appendChild(el('strong', title)); t.appendChild(el('small', sub)); b.appendChild(t);
      if (side) b.appendChild(side);
      b.addEventListener('click', act); li.appendChild(b); return li;
    }
    function slope(r) { return r.long < 10 ? 0 : r.long < 20 ? 1 : r.long < 30 ? 2 : 3; }          // the same four groups as the steepness colors
    function sorted() {
      var by = $('sort').value, L = names.filter(function (n) {
        var r = info[n], any = Object.keys(want.c).length;
        return (!any || want.c[r.c]) && (want.s === null || slope(r) === want.s) && (!want.star || stars[n]);
      });
      return L.sort(function (a, b) { return by === 'name' ? a.localeCompare(b) : info[b][by] - info[a][by] || a.localeCompare(b); });
    }
    function list() {
      var ul = $('runs-list'), L = sorted(); ul.textContent = '';
      $('count').textContent = L.length + ' of ' + names.length + ' named runs';
      L.forEach(function (n) {
        var r = info[n], side = el('span', '', 'side'); side.appendChild(el('b', r.max + '°')); side.appendChild(el('small', 'steepest'));
        ul.appendChild(row(el('i', '', 'dot ' + r.c), (stars[n] ? '★ ' : '') + n, W.high(r.drop) + ' drop, ' + far(r.ft) + (r.off ? ". Not on the resort's map" : ''), side, function () { run(n); }));
      });
      if (!L.length) ul.appendChild(el('li', want.star ? 'No saved runs yet. Open a run and tap Save run.' : 'No runs match.'));
      document.querySelectorAll('#steeps button').forEach(function (b) { b.setAttribute('aria-pressed', String(+b.dataset.s === want.s)); });
    }
    function setup() {
      names = Object.keys(info);
      ['Under 10°', '10 to 20°', '20 to 30°', '30° +'].forEach(function (t, s) {
        var k = names.filter(function (n) { return slope(info[n]) === s; }).length, b = el('button'); b.type = 'button'; b.dataset.s = s; b.disabled = !k; b.setAttribute('aria-label', t + ', ' + k + ' runs');
        b.appendChild(el('i', '', 'sl s' + s)); b.appendChild(el('b', t)); b.appendChild(el('small', k + (k === 1 ? ' run' : ' runs')));
        b.addEventListener('click', function () { want.s = want.s === s ? null : s; list(); }); $('steeps').appendChild(b);
      });
      W.order.forEach(function (c) {
        var k = names.filter(function (n) { return info[n].c === c; }).length; if (!k) return;
        var b = el('button', '', 'chip'); b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', WORD[c] + ', ' + k + ' runs'); b.appendChild(el('i', '', 'dot ' + c)); b.appendChild(el('span', String(k)));
        b.addEventListener('click', function () { if (want.c[c]) delete want.c[c]; else want.c[c] = true; b.setAttribute('aria-pressed', String(!!want.c[c])); list(); }); $('chips').appendChild(b);
      });
      var s = el('button', '★ Saved', 'chip'); s.type = 'button'; s.setAttribute('aria-pressed', 'false');
      s.addEventListener('click', function () { want.star = !want.star; s.setAttribute('aria-pressed', String(want.star)); list(); }); $('chips').appendChild(s);
      $('sort').addEventListener('change', list); list();
      var first = marked('run'); if (first) run(first);
    }

    /* ---------- one run */
    var at = null;
    function sunText(s) {
      if (!s) return 'Mostly in shade from ' + clock(8) + ' to ' + clock(16.5) + '.';
      if (s[0] <= 8 && s[1] >= 16.5) return 'Mostly in the sun all ski day.';
      return 'Mostly in the sun from ' + (s[0] <= 8 ? 'opening' : 'about ' + clock(s[0])) + (s[1] >= 16.5 ? ' until at least ' + clock(16.5) + '.' : ' to about ' + clock(s[1]) + '.');
    }
    function stat(k, v) { var d = el('div'); d.appendChild(el('dt', k)); d.appendChild(el('dd', v)); return d; }
    function pick(ids) { map.getSource('pick').setData({ type: 'FeatureCollection', features: ids.map(function (i) { return byId[i]; }) }); }
    function run(n) {
      var r = info && info[n]; if (!r) return false;
      at = n; o.closePopup(); mark('run', n);
      var box = $('run-body'), L = sorted(), i = L.indexOf(n), NS = 'http://www.w3.org/2000/svg'; box.textContent = '';
      var h = el('h2'); h.appendChild(el('i', '', 'dot ' + r.c)); h.appendChild(el('span', n)); box.appendChild(h);
      var harder = r.ids.some(function (id) { return byId[id].properties.harder; });
      box.appendChild(el('p', WORD[r.c] + (r.mixed ? '. Parts of it are easier.' : '') + (harder ? ". The resort's own sources disagree, so the harder rating is shown." : '')));
      if (r.c === 'route') box.appendChild(el('p', 'Ski route: marked, but not groomed. Expect moguls, deep snow and uneven ground, and do not count on it being patrolled. For experienced skiers only. Check that it is open. Directions never use ski routes.', 'warn'));
      if (r.off) box.appendChild(el('p', "Not on the resort's map. It may not be marked, open or patrolled. Ask ski patrol first.", 'warn'));
      var g = document.createElementNS(NS, 'svg'), q = document.createElementNS(NS, 'path'), hi = Math.max.apply(null, r.h), d = 'M0 74';
      r.h.forEach(function (v, k) { d += 'L' + (k / (r.h.length - 1) * 320).toFixed(1) + ' ' + (70 - v / Math.max(30, hi) * 64).toFixed(1); });
      g.setAttribute('viewBox', '0 0 320 74'); g.setAttribute('class', 'profile big ' + r.c); g.setAttribute('preserveAspectRatio', 'none'); g.setAttribute('aria-hidden', 'true'); q.setAttribute('d', d + 'L320 74Z'); g.appendChild(q); box.appendChild(g);
      var ends = el('p', '', 'ends2'); ends.appendChild(el('span', 'Top ' + W.high(r.top))); ends.appendChild(el('span', 'Bottom ' + W.high(r.low))); box.appendChild(ends);
      var dl = el('dl', '', 'facts three');
      [['Drop', W.high(r.drop)], ['Length', far(r.ft)], ['Average', r.avg + '°'], ['Steepest ' + (W.eu ? '30 m' : '100 ft'), r.max + '°'], ['Steepest ' + (W.eu ? '90 m' : '300 ft'), r.long + '°'], ['Faces', r.face ? FACE[r.face].charAt(0).toUpperCase() + FACE[r.face].slice(1) : 'Mixed']].forEach(function (x) { dl.appendChild(stat(x[0], x[1])); }); box.appendChild(dl);
      if (r.ids.length > r.way.length) box.appendChild(el('p', 'This run is mapped in ' + r.ids.length + ' pieces. Drop and length are for the longest way down.', 'fine'));
      box.appendChild(el('h3', 'Sun'));
      var lab = el('label', 'Month '), sel = el('select'), out = el('p'), now = new Date().getMonth(); lab.appendChild(sel);
      MONTH.forEach(function (m, k) { sel.appendChild(new Option(m, k)); }); sel.value = now === 0 ? 1 : now === 1 ? 2 : now >= 2 && now <= 4 ? 3 : 0;
      var say = function () { out.textContent = sunText(r.sun[+sel.value]); }; sel.addEventListener('change', say); say(); box.appendChild(lab); box.appendChild(out);
      box.appendChild(el('p', 'Around the 20th of the month, on a clear day. Counts hills within about ' + (W.eu ? '12 km' : '7 miles') + ', not trees.', 'fine'));
      var acts = el('div', '', 'btns'), f = byId[r.way[0]];
      if (r.c !== 'park' && o.extras.canReach('runs', f)) { var b = el('button', 'Directions here', 'btn main'); b.type = 'button'; b.addEventListener('click', function () { o.extras.goTo('runs', f); }); acts.appendChild(b); }
      var st = el('button', '', 'btn'); st.type = 'button';
      var name = function () { st.textContent = stars[n] ? '★ Saved' : '☆ Save run'; st.setAttribute('aria-pressed', String(!!stars[n])); }; name();
      st.addEventListener('click', function () { if (stars[n]) delete stars[n]; else stars[n] = true; try { localStorage.setItem(STARS, JSON.stringify(Object.keys(stars))); } catch (e) { o.toast('This browser would not keep it.'); } name(); list(); }); acts.appendChild(st);
      box.appendChild(acts);
      if (i >= 0 && L.length > 1) {
        var nav = el('div', '', 'pager');
        [['‹ Previous', -1], ['Next ›', 1]].forEach(function (x) { var y = el('button', x[0], 'btn'); y.type = 'button'; y.addEventListener('click', function () { run(L[(i + x[1] + L.length) % L.length]); }); nav.appendChild(y); });
        nav.insertBefore(el('span', (i + 1) + ' of ' + L.length), nav.lastChild); box.appendChild(nav);
      }
      box.appendChild(el('p', 'Steepness is measured along the line of the run from ' + W.heights + ' elevation. It does not know about bumps, ice or trees. It is our own number, not a rating by the resort.', 'fine'));
      pick(r.ids); o.sheet('run', true); $('run').scrollTop = 0; look(r.way.map(function (id) { return byId[id]; }));
      return true;
    }
    // Look up at the run from below, with room for the panel on a phone.
    function look(F) {
      var a = F[0].geometry.coordinates[0], l = F[F.length - 1].geometry.coordinates, b = l[l.length - 1], phone = innerWidth <= 900;
      var turn = Math.atan2((a[0] - b[0]) * Math.cos(a[1] * Math.PI / 180), a[1] - b[1]) * 180 / Math.PI;
      if (!is3d) turn = map.getBearing();
      var B = o.boundsOf(F), hid = 0, id = ['run', 'list'].filter(function (x) { return !$(x).hidden; })[0];
      if (phone && id) hid = Math.max(0, $('stage').getBoundingClientRect().bottom - $(id).getBoundingClientRect().top);
      var c = map.cameraForBounds(B, { bearing: turn, padding: { top: 60, left: 40, right: 60, bottom: 40 + hid }, maxZoom: 16 });
      if (!c) return;
      fly({ center: B.getCenter(), zoom: Math.max(12.3, c.zoom - (is3d ? (hid ? 0.4 : phone ? 0.55 : 0.68) : 0)), pitch: is3d ? (hid ? 50 : 58) : 0, bearing: turn, duration: calm ? 0 : 1000 }, (hid - 20) / 2 - (is3d ? (hid ? 35 : 5) : 0) + (phone ? 0 : 35));
    }
    function gone() { at = null; pick([]); mark('run', null); }
    // Any other panel can take the place of this one, so let go of the run when that happens.
    $('back').addEventListener('click', function () { gone(); o.sheet('list'); });
    $('run').querySelector('.close').addEventListener('click', gone);

    /* ---------- lifts, food and the best ways down */
    function byName(s, f) { return { source: s, name: f.properties.name, features: [f] }; }
    function show(s, f) { if (innerWidth <= 900) o.sheet(null, true); gone(); o.go(byName(s, f)); }
    o.data.lifts.features.forEach(function (f) {
      var p = f.properties, im = el('img'); im.src = '/ski/app/img/' + p.sign + '.svg'; im.alt = ''; im.width = im.height = 30;
      $('lifts-list').appendChild(row(im, p.name, p.type + '. Bottom ' + W.high(p.bottom_ft) + ', top ' + W.high(p.top_ft) + (p.both_ways ? '. Ridden both ways' : ''), null, function () { show('lifts', f); }));
    });
    o.data.places.features.forEach(function (f) {
      var p = f.properties, i = el('span', '', 'icons'), what = [];
      [['food', p.food, 'Food'], ['restroom', p.restrooms, 'restrooms'], ['patrol', p.patrol, W.patrol]].forEach(function (x) { if (!x[1]) return; var im = el('img'); im.src = '/ski/app/img/' + x[0] + '.svg'; im.alt = ''; im.width = im.height = 26; i.appendChild(im); what.push(x[2]); });
      var t = what.join(' and '); t = t.charAt(0).toUpperCase() + t.slice(1);
      $('places-list').appendChild(row(i, p.name, t + (p.approximate ? '. This spot is approximate' : ''), null, function () { show('places', f); }));
    });
    setTimeout(function () {
      var net = R.build(o.data), ul = $('ways-list'), seen = {};
      var LV = W.level, lastDrop = 0;
      [['Longest found on ' + LV[1] + ' runs', R.longestDown(net, 1), 1], ['Longest found up to ' + LV[2], R.longestDown(net, 2), 2], ['Longest found up to black', R.longestDown(net, 3), 3], ['Biggest drop, ' + LV[2] + ' or easier', R.biggestDrop(net, 2), 2], ['Biggest drop, any run', R.biggestDrop(net, net.top), net.top]].forEach(function (x) {
        var r = x[1]; if (!r) return;
        var m = 0, hard = 0, steps = r.steps.filter(function (s) { return s.kind === 'run' && s.show; }), key = r.path.map(function (p) { return p.to; }).join();
        r.steps.forEach(function (s) { if (s.kind === 'run') { m += s.m; hard = Math.max(hard, net.RANK[s.color]); } });
        if (!m || seen[key]) return; seen[key] = true;
        var side = el('span', '', 'side'), drop = net.nodes[r.path[0].from][2] - net.nodes[r.end][2], round = Math.round(drop * 3.28084 / 10) * 10, big = /drop/.test(x[0]);
        if (big && round <= lastDrop) return;
        if (big) lastDrop = round;
        side.appendChild(el('b', big ? W.ten(drop) : far(Math.round(m * 3.28084)))); side.appendChild(el('small', big ? far(Math.round(m * 3.28084)) : W.ten(drop) + ' drop'));
        var via = steps.map(function (s) { return s.f.properties.name; }).filter(Boolean).filter(function (n, i, a) { return n !== a[i - 1]; });
        ul.appendChild(row(el('i', '', 'dot ' + LV[hard]), x[0], 'From the top of ' + r.lift.f.properties.name + ': ' + via.join(', then '), side, function () {
          gone(); $('clear').click();          // directions asked for earlier must not stay on the map
          var F = r.steps.filter(function (s) { return s.coords.length > 1; }).map(function (s) { return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: s.coords } }; });
          map.getSource('way').setData({ type: 'FeatureCollection', features: F });
          if (innerWidth <= 900) o.sheet(null, true);
          look(F); o.toast('The pink line is the way down. Check that it is open first.');
        }));
      });
    }, 300);

    get('info').then(function (d) { info = d; setup(); }).catch(function (e) { console.error(e); $('count').textContent = 'The run list could not load.'; });
    var under = function () { document.body.style.setProperty('--under', $('stage').getBoundingClientRect().top + 'px'); };
    under(); addEventListener('resize', under);
    paint('rating'); tab('runs');
    if (innerWidth > 900) o.sheet('list', true);
    return { run: run, cable: function (p, at) { return is3d && cables ? cables.hit(p, at) : null; } };
  };
})();
