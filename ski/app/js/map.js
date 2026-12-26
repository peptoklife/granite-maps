(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var box = $('map'), base = box.dataset.base;
  var FONT = ['Noto Sans Regular'];
  var COLOR = { green: '#13a04a', blue: '#1f5fe0', black: '#111111', expert: '#f2c400', park: '#f08a0c', red: '#d5101f', route: '#d5101f', lift: window.SkiWords.lift.line };
  var W = window.SkiWords;
  var TILES = 'https://basemap.nationalmap.gov/arcgis/rest/services/';
  var CREDIT = box.dataset.credit || '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>, USGS / USDA NAIP';
  var toastTimer;

  function toast(text, stay) {
    clearTimeout(toastTimer);
    $('toast').textContent = text;
    $('toast').hidden = false;
    if (!stay) toastTimer = setTimeout(function () { $('toast').hidden = true; }, 6000);
  }
  // One sheet at a time: find, directions or save.
  var SHEETS = ['find', 'dir', 'save', 'list', 'run', 'about'].filter($), shown = null, threeD = document.body.classList.contains('x3d');
  function sheet(id, quiet) {
    var was = shown;
    if (!id && threeD && innerWidth > 900) id = 'list';          // beside the map there is always something to read
    shown = id;
    SHEETS.forEach(function (s) { $(s).hidden = s !== id; if ($('go-' + s)) $('go-' + s).setAttribute('aria-expanded', String(s === id)); });
    document.body.classList.toggle('sheeted', !!id);
    if (quiet) return;
    if (id) $(id).querySelector('.close').focus(); else if (was && $('go-' + was)) $('go-' + was).focus();
  }
  SHEETS.forEach(function (s) {
    if ($('go-' + s)) $('go-' + s).addEventListener('click', function () { sheet(shown === s ? null : s); });
    $(s).querySelector('.close').addEventListener('click', function () { sheet(null); });
  });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && shown) sheet(null); });

  function getJSON(name) {
    return fetch(base + 'data/' + name + '.geojson').then(function (r) {
      if (!r.ok) throw new Error(name + ' ' + r.status);
      return r.json();
    });
  }
  function getIcon(name) {
    return new Promise(function (ok, bad) {
      var im = new Image();
      im.onload = function () { ok(im); };
      im.onerror = function () { bad(new Error('icon ' + name)); };
      im.src = '/ski/app/img/' + name + '.svg';
    });
  }
  if (!window.maplibregl) { toast('The map could not load. Check your signal and reload.', true); return; }

  Promise.all(['runs', 'areas', 'lifts', 'places', 'tiles'].map(getJSON))
    .then(function (a) {
      var names = ['food', 'restroom', 'patrol'];
      a[2].features.forEach(function (f) { if (names.indexOf(f.properties.sign) < 0) names.push(f.properties.sign); });
      return Promise.all(names.map(getIcon)).then(function (im) {
        var icons = {};
        names.forEach(function (n, i) { icons[n] = im[i]; });
        start({ runs: a[0], areas: a[1], lifts: a[2], places: a[3] }, icons, a[4]);
      });
    })
    .catch(function (err) { console.error(err); toast('The map could not load. Check your signal and reload.', true); });

  function boundsOf(features) {
    var b = new maplibregl.LngLatBounds();
    (function walk(c) { if (typeof c[0] === 'number') b.extend(c); else c.forEach(walk); })(features.map(function (f) { return f.geometry.coordinates; }));
    return b;
  }
  function canvas(w, h, draw) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var g = c.getContext('2d'); draw(g);
    return g.getImageData(0, 0, w, h);
  }
  function arrow(fill, edge) {
    return canvas(88, 88, function (g) {
      g.beginPath(); g.moveTo(76, 44); g.lineTo(16, 15); g.lineTo(30, 44); g.lineTo(16, 73); g.closePath(); g.lineJoin = 'round';
      [['#111', 22]].concat(edge === '#111' ? [] : [[edge, 14]]).forEach(function (r) { g.strokeStyle = r[0]; g.lineWidth = r[1]; g.stroke(); });
      g.fillStyle = fill; g.fill();
    });
  }
  function kinds(p) { return ['food', 'restroom', 'patrol'].filter(function (k) { return p[k === 'restroom' ? 'restrooms' : k]; }); }

  function start(data, icons, tiles) {
    var ends = [];
    data.lifts.features.forEach(function (f) {
      var c = f.geometry.coordinates;
      [['B', c[0]], ['T', c[c.length - 1]]].forEach(function (x) {
        ends.push({ type: 'Feature', geometry: { type: 'Point', coordinates: x[1] }, properties: { end: x[0], chair: f.properties.seats !== null } });
      });
    });
    data.places.features.forEach(function (f) {
      f.properties.icon = kinds(f.properties).join('-');
      f.properties.sort = f.properties.food && f.properties.restrooms ? 0 : f.properties.patrol ? 1 : 2;
    });
    var all = boundsOf(data.runs.features.concat(data.lifts.features));
    var sw = all.getSouthWest(), ne = all.getNorthEast();
    var src = function (d) { return { type: 'geojson', data: d }; };
    // Our own pictures. They are 512 px, so a sharp screen gets the next closer one.
    var own = function (name) {
      return { type: 'raster', tiles: [location.origin + base + name + '/{z}/{x}/{y}.webp'], tileSize: devicePixelRatio > 1.4 || threeD ? 256 : 512, minzoom: tiles[name][0], maxzoom: tiles[name][1], bounds: tiles.bounds };
    };
    var bg = 'photo';
    try { if (localStorage.getItem('bg') === 'topo') bg = 'topo'; } catch (e) { /* private mode */ }
    var show = function (id) { return { visibility: id === bg ? 'visible' : 'none' }; };

    var map = window.skiMap = new maplibregl.Map({
      container: 'map', hash: 'v', bounds: all, fitBoundsOptions: { padding: 24 }, minZoom: 11, maxZoom: 18.5,
      maxBounds: [[sw.lng - 0.05, sw.lat - 0.04], [ne.lng + 0.05, ne.lat + 0.04]],
      pitchWithRotate: threeD, maxPitch: threeD ? 70 : 0, touchPitch: threeD, attributionControl: false,
      style: {
        version: 8, glyphs: location.origin + '/ski/app/fonts/{fontstack}/{range}.pbf',
        sources: { far: tiles.far ? Object.assign(own('far'), { bounds: tiles.farBounds }) : { type: 'raster', tiles: [TILES + 'USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 16 }, photo: own('photo'), topo: own('topo'), ground: src({ type: 'FeatureCollection', features: [] }), runs: src(data.runs), areas: src(data.areas),
          lifts: src(data.lifts), places: src(data.places), ends: src({ type: 'FeatureCollection', features: ends }) },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#f2f5f6' } },
          { id: 'far', type: 'raster', source: 'far', layout: show('photo'), paint: tiles.far ? {} : { 'raster-saturation': 0.1, 'raster-brightness-min': 0.48, 'raster-contrast': 0.1 } },
          { id: 'photo', type: 'raster', source: 'photo', layout: show('photo') },
          { id: 'topo', type: 'raster', source: 'topo', layout: show('topo') }
        ]
      }
    });
    map.addControl(new maplibregl.AttributionControl({ compact: false, customAttribution: CREDIT }), 'bottom-right');
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    var geo = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true });
    geo.on('error', function (e) { toast(e.code === 1 ? 'Location is turned off for this site.' : 'Your location could not be found.'); });
    geo.on('outofmaxbounds', function () { toast('You are outside this map.'); });
    map.addControl(geo, 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: W.eu ? 'metric' : 'imperial', maxWidth: 100 }), 'bottom-left');

    var tileWarned = false;
    map.on('error', function (e) {
      if (e.sourceId === 'far') return;                 // only the picture outside our own map: it needs a signal
      console.error(e.error || e);
      if (!tileWarned && (e.sourceId === 'photo' || e.sourceId === 'topo')) { tileWarned = true; toast('No signal, so the background is missing. Runs and lifts still show. Tap Save before your next trip.'); }
    });

    // style.load, not load: load waits for the photo, and on a weak signal the runs must not wait for it.
    map.once('style.load', function () {
      Object.keys(COLOR).forEach(function (k) { map.addImage('arrow-' + k, arrow(COLOR[k], k === 'expert' ? '#111' : k === 'route' ? '#ffd600' : '#fff'), { pixelRatio: 2 }); });
      data.places.features.forEach(function (f) {
        var id = f.properties.icon, ks = id.split('-');
        if (!map.hasImage(id)) map.addImage(id, canvas(48 * ks.length + 4 * (ks.length - 1), 48, function (g) {
          ks.forEach(function (k, i) { g.drawImage(icons[k], i * 52, 0, 48, 48); });
        }), { pixelRatio: 2 });
      });

      Object.keys(icons).filter(function (k) { return k.indexOf('lift-') === 0; }).forEach(function (k) {
        var w = icons[k].naturalWidth || 48, h = icons[k].naturalHeight || 48, z = h === 48 ? 1 : 2;
        map.addImage(k, canvas(w * z, h * z, function (g) { g.drawImage(icons[k], 0, 0, w * z, h * z); }), { pixelRatio: 2 });
      });
      var round = { 'line-cap': 'round', 'line-join': 'round' };
      var color = ['match', ['get', 'color'], 'green', COLOR.green, 'blue', COLOR.blue, 'expert', COLOR.expert, 'park', COLOR.park, 'red', COLOR.red, 'route', COLOR.route, COLOR.black];
      var wide = function (k) { return ['interpolate', ['linear'], ['zoom'], 12, 1.4 * k, 14, 3 * k, 17, 6 * k]; };
      var on = ['all', ['==', ['get', 'on_resort_map'], true], ['!=', ['get', 'color'], 'route']], off = ['!=', ['get', 'on_resort_map'], true];
      // Names sit beside the line with a thin outline: no boxes over runs.
      var name = function (field, size, away) {
        return { 'symbol-placement': 'line', 'text-field': field, 'text-font': FONT, 'text-size': size, 'text-offset': [0, away],
          'text-max-angle': 35, 'symbol-spacing': 350, 'text-padding': 4 };
      };
      var halo = { 'text-halo-color': '#fff', 'text-halo-width': 1.6 };

      var TOPO = ['roads-case', 'roads', 'buildings', 'contours', 'contours-major', 'contour-names'];
      var isK = function (k) { return ['==', ['get', 'k'], k]; };
      map.addLayer({ id: 'contours', type: 'line', source: 'ground', minzoom: 13, filter: isK('minor'), layout: show('topo'), paint: { 'line-color': '#9a7b58', 'line-opacity': 0.35, 'line-width': 0.7 } });
      map.addLayer({ id: 'contours-major', type: 'line', source: 'ground', filter: isK('major'), layout: show('topo'), paint: { 'line-color': '#8a6a45', 'line-opacity': 0.6, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.6, 16, 1.4] } });
      map.addLayer({ id: 'roads-case', type: 'line', source: 'ground', filter: isK('road'), layout: Object.assign({}, round, show('topo')), paint: { 'line-color': '#8d959b', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.6, 17, 9] } });
      map.addLayer({ id: 'roads', type: 'line', source: 'ground', filter: isK('road'), layout: Object.assign({}, round, show('topo')), paint: { 'line-color': '#e3e6e8', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.7, 17, 6.5] } });
      map.addLayer({ id: 'buildings', type: 'fill', source: 'ground', minzoom: 13, filter: isK('building'), layout: show('topo'), paint: { 'fill-color': '#e0b85a', 'fill-outline-color': '#6b4a14' } });
      map.addLayer({ id: 'contour-names', type: 'symbol', source: 'ground', minzoom: 13.5, filter: isK('major'),
        layout: Object.assign({ 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': ['concat', ['number-format', ['get', W.eu ? 'm' : 'ft'], { locale: 'en-US' }], W.eu ? ' m' : ' ft'], 'text-font': FONT, 'text-size': 11 }, show('topo')), paint: { 'text-color': '#7a5a36', 'text-halo-color': '#fff', 'text-halo-width': 1.4 } });
      map.addSource('way', src({ type: 'FeatureCollection', features: [] }));
      map.addLayer({ id: 'areas', type: 'fill', source: 'areas', paint: { 'fill-color': ['match', ['get', 'color'], 'park', '#ffb347', '#5980bf'], 'fill-opacity': 0.14 } });
      map.addLayer({ id: 'areas-line', type: 'line', source: 'areas', paint: { 'line-color': ['match', ['get', 'color'], 'park', '#e88410', '#4d6ba6'], 'line-width': 1.2, 'line-dasharray': [3, 2] } });
      map.addLayer({ id: 'way-edge', type: 'line', source: 'way', layout: round, paint: { 'line-color': '#5b0f7a', 'line-width': wide(4.6) } });
      map.addLayer({ id: 'way', type: 'line', source: 'way', layout: round, paint: { 'line-color': '#ff5cf4', 'line-width': wide(3.7) } });
      map.addLayer({ id: 'runs-case', type: 'line', source: 'runs', layout: round, paint: { 'line-color': ['match', ['get', 'color'], 'expert', '#111111', 'route', '#ffd600', '#ffffff'], 'line-width': wide(1.7) } });
      map.addLayer({ id: 'runs', type: 'line', source: 'runs', filter: on, layout: round, paint: { 'line-color': color, 'line-width': wide(1) } });
      map.addLayer({ id: 'runs-dash', type: 'line', source: 'runs', filter: off, paint: { 'line-color': color, 'line-width': wide(1), 'line-dasharray': [2, 1.5] } });
      if (W.eu) map.addLayer({ id: 'runs-route', type: 'line', source: 'runs', filter: ['all', ['==', ['get', 'on_resort_map'], true], ['==', ['get', 'color'], 'route']], paint: { 'line-color': color, 'line-width': wide(1), 'line-dasharray': [3, 1.6] } });
      map.addLayer({ id: 'lifts-case', type: 'line', source: 'lifts', layout: round, paint: { 'line-color': '#fff', 'line-width': 7 } });
      map.addLayer({ id: 'lifts', type: 'line', source: 'lifts', layout: round, paint: { 'line-color': COLOR.lift, 'line-width': 4 } });
      map.addLayer({ id: 'hit', type: 'line', source: 'runs', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 26 } });
      map.addLayer({ id: 'hit-lifts', type: 'line', source: 'lifts', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 26 } });

      var arrows = { 'symbol-placement': 'line', 'symbol-spacing': 300, 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'viewport', 'icon-allow-overlap': true, 'icon-ignore-placement': true };
      map.addLayer({ id: 'run-arrows', type: 'symbol', source: 'runs', minzoom: 13, filter: ['==', ['get', 'arrow'], true],
        layout: Object.assign({ 'icon-image': ['step', ['zoom'], ['case', ['>=', ['coalesce', ['get', 'length_ft'], 0], 1500], ['concat', 'arrow-', ['get', 'color']], ''], 14, ['concat', 'arrow-', ['get', 'color']]], 'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.55, 16, 0.95] }, arrows) });
      map.addLayer({ id: 'lift-arrows', type: 'symbol', source: 'lifts', minzoom: 12.5,
        layout: Object.assign({ visibility: 'none', 'icon-image': 'arrow-lift', 'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.7, 16, 1.2] }, arrows) });
      // Later layers get label room first, so the order below is areas, runs, lifts, places.
      map.addLayer({ id: 'area-names', type: 'symbol', source: 'areas', minzoom: 15, layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12 }, paint: Object.assign({ 'text-color': '#5b3a00' }, halo) });
      map.addLayer({ id: 'run-names', type: 'symbol', source: 'runs', minzoom: 13.5, filter: ['!=', ['get', 'name'], null],
        layout: name(W.eu ? ['coalesce', ['get', 'label'], ['get', 'name']] : ['get', 'name'], ['interpolate', ['linear'], ['zoom'], 13.5, 10, 17, 14], 1.1), paint: Object.assign({ 'text-color': '#111' }, halo) });
      map.addLayer({ id: 'lift-names', type: 'symbol', source: 'lifts', minzoom: 12,
        layout: name(['concat', ['get', 'name'], ', ', ['get', 'short']], ['interpolate', ['linear'], ['zoom'], 12, 10, 17, 15], -1.2), paint: Object.assign({ 'text-color': W.lift.text }, halo) });
      map.addLayer({ id: 'lift-signs', type: 'symbol', source: 'lifts', minzoom: 12.5,
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 130, 'icon-padding': 0, 'icon-image': ['step', ['zoom'], ['case', ['!=', ['get', 'seats'], null], ['get', 'sign'], ''], 15.5, ['get', 'sign']], 'icon-rotation-alignment': 'viewport', 'icon-size': ['interpolate', ['linear'], ['zoom'], 11.5, 0.36, 12.5, 0.48, 14, 0.7, 16, 0.95], 'icon-allow-overlap': ['step', ['zoom'], false, 13.5, true] } });
      map.addLayer({ id: 'ends', type: 'circle', source: 'ends', minzoom: 13,
        paint: { 'circle-radius': 8, 'circle-color': ['match', ['get', 'end'], 'B', '#fff', COLOR.lift], 'circle-stroke-width': 2, 'circle-stroke-color': ['match', ['get', 'end'], 'B', COLOR.lift, '#fff'],
          'circle-opacity': ['step', ['zoom'], ['case', ['get', 'chair'], 1, 0], 15.5, 1], 'circle-stroke-opacity': ['step', ['zoom'], ['case', ['get', 'chair'], 1, 0], 15.5, 1] } });
      map.addLayer({ id: 'end-names', type: 'symbol', source: 'ends', minzoom: 13,
        layout: { 'text-field': ['step', ['zoom'], ['case', ['get', 'chair'], ['get', 'end'], ''], 15.5, ['get', 'end']], 'text-font': FONT, 'text-size': 11, 'text-allow-overlap': true, 'text-ignore-placement': true },
        paint: { 'text-color': ['match', ['get', 'end'], 'B', COLOR.lift, '#fff'] } });
      map.addLayer({ id: 'places', type: 'symbol', source: 'places',
        layout: { 'icon-image': ['get', 'icon'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.6, 16, 1], 'symbol-sort-key': ['get', 'sort'], 'icon-padding': 0,
          'text-field': ['step', ['zoom'], '', 14.5, ['get', 'name']], 'text-font': FONT, 'text-size': 12, 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 2.4, 'text-max-width': 12, 'text-optional': true },
        paint: Object.assign({ 'text-color': '#12306b' }, halo) });

      var TAP = ['places', 'hit-lifts', 'hit', 'areas'];
      map.on('click', function (ev) {
        var p = ev.point, hit;
        TAP.some(function (id) {
          var pad = id === 'places' ? 8 : 0;
          hit = map.queryRenderedFeatures([[p.x - pad, p.y - pad], [p.x + pad, p.y + pad]], { layers: [id] })[0];
          return hit;
        });
        var lift = (!hit || hit.source !== 'places') && explore && explore.cable && explore.cable(p, ev.lngLat);
        if (lift) show1(ev.lngLat, 'lifts', lift); else if (hit) show1(ev.lngLat, hit.source, whole(hit));
      });
      TAP.forEach(function (id) {
        map.on('mouseenter', id, function () { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', id, function () { map.getCanvas().style.cursor = ''; });
      });
      search();
      var haveGround = false;
      function background(id) {
        bg = id;
        try { localStorage.setItem('bg', id); } catch (e) { /* private mode */ }
        ['photo', 'far', 'topo'].concat(TOPO).forEach(function (l) { map.setLayoutProperty(l, 'visibility', (l === 'photo' || l === 'far') === (id === 'photo') ? 'visible' : 'none'); });
        $('bg').querySelector('span').textContent = id === 'photo' ? 'Topo' : 'Photo';
        $('bg').setAttribute('aria-label', id === 'photo' ? 'Switch to the topo map' : 'Switch to the photo');
        if (id === 'topo' && !haveGround) {
          haveGround = true;
          getJSON('ground').then(function (g) { map.getSource('ground').setData(g); }).catch(function (e) { haveGround = false; console.error(e); });
        }
      }
      background(bg);
      $('bg').addEventListener('click', function () { background(bg === 'photo' ? 'topo' : 'photo'); });
      extras = window.SkiExtras({ map: map, data: data, base: base, geo: geo, toast: toast, sheet: sheet, boundsOf: boundsOf });
      if (window.SkiExplore) explore = window.SkiExplore({ map: map, data: data, base: base, toast: toast, sheet: sheet, boundsOf: boundsOf, extras: extras, go: go, closePopup: function () { if (open) open.remove(); } });
      box.dataset.ready = 'true';
    });

    var open, extras, explore;
    // A named run has a page of its own in the list, anything else gets a small bubble.
    function show1(at, source, f) { if (!(explore && source === 'runs' && explore.run(f.properties.name))) popup(at, source, f); }
    function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
    function lines(source, p) {
      if (source === 'lifts') return [p.type, 'Bottom ' + W.high(p.bottom_ft) + ', top ' + W.high(p.top_ft)];
      if (source === 'places') {
        var t = [[p.food && 'Food', p.restrooms && 'restrooms'].filter(Boolean).join(' and ')].filter(Boolean).map(cap);
        if (p.approximate) t.push('This spot is approximate.');
        if (p.food) t.push('Days and hours change.');
        return t;
      }
      var out = [cap(p.difficulty)];
      if (source === 'runs') {
        out.push('This piece: ' + W.high(p.length_ft) + ' long, drops ' + W.high(p.drop_ft));
        if (p.color === 'route') out.push('Not groomed. For experienced skiers only.');
        if (!p.on_resort_map) out.push("Not on the resort's map.");
      }
      if (p.harder) out.push("The resort's own sources disagree. The harder rating is shown.");
      return out;
    }
    // A tapped line is cut at the edge of the screen and loses its heights, so look up the full one.
    function whole(hit) {
      if (hit.source === 'places') return data.places.features.filter(function (f) { return f.properties.name === hit.properties.name; })[0];
      return data[hit.source].features.filter(function (f) { return f.properties.osm_id === hit.properties.osm_id; })[0];
    }
    /* height along a run, and how steep it is over any 100 ft */
    function profile(f) {
      var c = f.geometry.coordinates, d = [0], i, j, M = window.SkiRoute.metres, top = -1e9, low = 1e9, max = 0;
      for (i = 1; i < c.length; i++) d.push(d[i - 1] + M(c[i - 1], c[i]));
      var L = d[d.length - 1], at = function (x) { for (j = 1; j < d.length - 1 && d[j] < x; j++); return c[j - 1][2] + (c[j][2] - c[j - 1][2]) * (d[j] > d[j - 1] ? (x - d[j - 1]) / (d[j] - d[j - 1]) : 0); };
      if (L < 60) return null;
      for (i = 0; i + 30 <= L; i += 10) max = Math.max(max, (at(i) - at(i + 30)) / 30);
      c.forEach(function (p) { top = Math.max(top, p[2]); low = Math.min(low, p[2]); });
      var W = 230, H = 54, x = function (v) { return (v / L * W).toFixed(1); }, y = function (v) { return (4 + (top - v) / Math.max(30, top - low) * (H - 8)).toFixed(1); }, s = 'M0 ' + H;
      for (i = 0; i <= 40; i++) s += 'L' + x(L * i / 40) + ' ' + y(at(L * i / 40));
      return { path: s + 'L' + W + ' ' + H + 'Z', deg: Math.round(Math.atan(max) * 180 / Math.PI), avg: Math.round(Math.atan((c[0][2] - c[c.length - 1][2]) / L) * 180 / Math.PI), w: W, h: H };
    }
    function popup(at, source, f) {
      var p = f.properties;
      if (open) open.remove();
      var d = document.createElement('div'), h = document.createElement('strong');
      h.textContent = p.name || (source === 'runs' ? 'Unnamed run' : 'Unnamed area'); d.appendChild(h);
      lines(source, p).forEach(function (t) { var e = document.createElement('p'); e.textContent = t; d.appendChild(e); });
      var pr = source === 'runs' && profile(f);
      if (pr) {
        var NS = 'http://www.w3.org/2000/svg', g = document.createElementNS(NS, 'svg'), q = document.createElementNS(NS, 'path'), e = document.createElement('p');
        g.setAttribute('viewBox', '0 0 ' + pr.w + ' ' + pr.h); g.setAttribute('class', 'profile ' + p.color); g.setAttribute('aria-hidden', 'true'); g.setAttribute('preserveAspectRatio', 'none');
        q.setAttribute('d', pr.path); g.appendChild(q); d.appendChild(g);
        e.textContent = 'Average slope ' + pr.avg + '°, steepest part about ' + pr.deg + '°'; d.appendChild(e);
      }
      if (source !== 'areas' && extras.canReach(source, f)) {
        var b = document.createElement('button'); b.type = 'button'; b.className = 'btn main'; b.textContent = 'Directions here';
        b.addEventListener('click', function () { open.remove(); extras.goTo(source, f); }); d.appendChild(b);
      }
      open = new maplibregl.Popup({ maxWidth: '280px' }).setLngLat(at).setDOMContent(d).addTo(map);
    }

    function search() {
      var byKey = {}, items = [];
      ['lifts', 'runs', 'places', 'areas'].forEach(function (s) {
        data[s].features.forEach(function (f) {
          if (!f.properties.name) return;
          var k = s + f.properties.name;
          if (!byKey[k]) { byKey[k] = { source: s, name: f.properties.name, features: [] }; items.push(byKey[k]); }
          byKey[k].features.push(f);
        });
      });
      var plain = function (s) { return (W.eu ? s.replace(/ß/g, 'ss').normalize('NFD') : s).toLowerCase().replace(/[^a-z0-9]/g, ''); };
      $('q').addEventListener('input', function () {
        var q = plain($('q').value), ul = $('hits');
        ul.textContent = '';
        if (!q) return;
        var found = items.filter(function (i) { return plain(i.name).indexOf(q) >= 0; }).slice(0, 8);
        if (!found.length) { var li = document.createElement('li'); li.textContent = 'Nothing found.'; ul.appendChild(li); }
        found.forEach(function (i) {
          var li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('small'), p = i.features[0].properties;
          b.type = 'button'; b.textContent = i.name + ' ';
          s.textContent = i.source === 'lifts' ? p.type : i.source === 'places' ? lines('places', p)[0] || W.patrol : cap(p.difficulty);
          b.appendChild(s); li.appendChild(b); ul.appendChild(li);
          b.addEventListener('click', function () { sheet(null, true); go(i); });
        });
      });
    }
    function go(i) {
      if (explore && i.source === 'runs' && explore.run(i.name)) return;
      var longest = i.features.reduce(function (a, b) { return (b.properties.length_ft || 0) > (a.properties.length_ft || 0) ? b : a; });
      var c = longest.geometry.coordinates, t = longest.geometry.type;
      var at = t === 'Point' ? c : t === 'Polygon' ? boundsOf([longest]).getCenter() : c[Math.floor(c.length / 2)];
      var cam = map.cameraForBounds(boundsOf(i.features), { padding: 40, maxZoom: 16.5 });
      // Centre on the bubble itself so it is never cut off on a phone.
      map.easeTo({ center: at, zoom: cam ? cam.zoom : 15, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900 });
      popup(at, i.source, longest);
    }

  }
})();
