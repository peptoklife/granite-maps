/* Granite, Oregon map. Static site: no build step, no keys, no tracking.
   Privacy rules (see CLAUDE.md): the map centers on the TOWN of Granite, and the
   visitor's location never leaves the device. */
(function () {
  'use strict';

  var TOWN = [-118.4175, 44.8097];            // town of Granite (USGS place name point)
  var AREA = [[-119.95, 43.7], [-116.9, 45.9]]; // a little beyond 50 miles each way

  var TOPO = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}';
  // Oregon 2024, 1 ft. Asked for in small pieces: big requests come back partly black.
  var OSIP = 'https://imagery.oregonexplorer.info/arcgis/rest/services/OSIP_2024/OSIP_2024_WM/ImageServer/exportImage' +
    '?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=jpg&f=image';
  var USGS_SAT = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}';

  var FONT = ['Noto Sans Regular'];
  var HALO = { 'text-color': '#1b1b1b', 'text-halo-color': 'rgba(255,255,255,0.92)', 'text-halo-width': 1.6 };

  // ---- Layer groups. Each one is a switch in the panel, and its samples are the legend.
  var GROUPS = [
    {
      id: 'roads', label: 'Roads', on: true, file: 'roads_added',
      samples: [
        { c: '#ffffff', t: 'Forest road, listed open' },
        { c: '#ff291f', dash: true, t: 'Closed road (Forest Service level 1)' },
        { c: '#ffed26', dash: true, t: 'High-clearance road, public access not confirmed' },
        { c: '#edd19e', t: 'Other road or street (county, town, private), status unknown' }
      ]
    },
    {
      id: 'mvum', label: 'Motor vehicle routes (MVUM)', on: true, file: ['mvum_roads', 'mvum_trails'],
      note: 'Umatilla National Forest side only. Dashed means seasonal: tap the route for dates.',
      samples: [
        { c: '#ff8000', t: 'Road: all vehicles' },
        { c: '#4080ff', t: 'Road: highway-legal vehicles only' },
        { c: '#bf66ff', t: 'Trail: 50 inches wide or less' },
        { c: '#ff40b3', t: 'Trail: motorcycles only' },
        { c: '#00b8ae', t: 'Trail: special designation' },
        { c: '#ff8000', dash: true, t: 'Any color, dashed: seasonal' }
      ]
    },
    {
      id: 'trails', label: 'Hiking trails', on: true, file: 'trails',
      samples: [
        { c: '#0f9d2c', w: 4, t: 'In wilderness: foot and horse only' },
        { c: '#35c152', dash: true, t: 'Other trail: motor use not confirmed' }
      ]
    },
    {
      id: 'wilderness', label: 'Wilderness', on: true, file: 'wilderness',
      samples: [{ c: '#2e9e44', dash: true, fill: 'rgba(46,158,68,0.10)', t: 'North Fork John Day Wilderness: no motor vehicles' }]
    },
    {
      id: 'lots', label: 'Property lines', on: true, file: 'tax_lots',
      note: 'Approximate, not a survey. Shown when zoomed in.',
      samples: [
        { c: '#1d6fa5', w: 1.5, fill: 'rgba(255,196,0,0.18)', t: 'Private lot' },
        { c: '#1d6fa5', w: 1.5, fill: 'transparent', t: 'Public lot' }
      ]
    }
  ];

  var store = {
    get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  };
  GROUPS.forEach(function (g) {
    var saved = store.get('layer:' + g.id);
    if (saved === '1') g.on = true;
    if (saved === '0') g.on = false;
  });
  var base = store.get('base') === 'sat' ? 'sat' : 'topo';

  function $(id) { return document.getElementById(id); }

  if (!window.maplibregl) {
    showToast('The map could not load. Check your signal and reload the page.', true);
    return;
  }

  var map = new maplibregl.Map({
    container: 'map',
    center: TOWN,
    zoom: 13,
    minZoom: 8,
    maxZoom: 19,
    maxBounds: AREA,
    hash: true,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
    style: {
      version: 8,
      glyphs: new URL('vendor/fonts/', window.location.href).href + '{fontstack}/{range}.pbf',
      sources: {
        topo: {
          type: 'raster', tiles: [TOPO], tileSize: 256, maxzoom: 16,
          attribution: 'Topo: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a>'
        },
        sat: {
          type: 'raster', tiles: [OSIP], tileSize: 512, maxzoom: 18,
          attribution: 'Imagery: <a href="https://imagery.oregonexplorer.info/">Oregon Statewide Imagery Program 2024</a>'
        }
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#dfe6da' } },
        { id: 'topo', type: 'raster', source: 'topo', layout: { visibility: base === 'topo' ? 'visible' : 'none' } },
        { id: 'sat', type: 'raster', source: 'sat', layout: { visibility: base === 'sat' ? 'visible' : 'none' } }
      ]
    }
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({
    compact: true,
    customAttribution: 'USFS, BLM, ODFW, Grant and Baker counties, © OpenStreetMap contributors'
  }), 'bottom-right');
  // Start with the credits folded away on small screens; the full list is in the panel.
  map.once('load', function () {
    var a = document.querySelector('.maplibregl-ctrl-attrib');
    if (a && window.innerWidth < 800) { a.classList.remove('maplibregl-compact-show'); a.removeAttribute('open'); }
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'imperial', maxWidth: 110 }), 'bottom-left');

  // ---- Overlay layers --------------------------------------------------------
  var groupLayers = { roads: [], mvum: [], trails: [], wilderness: [], lots: [] };
  var loaded = {};

  function add(group, layer) {
    layer.layout = layer.layout || {};
    map.addLayer(layer);
    groupLayers[group].push(layer.id);
  }
  function src(name) {
    if (!map.getSource(name)) {
      map.addSource(name, { type: 'geojson', data: 'layers/' + name + '.json', tolerance: 0.5 });
    }
  }
  function label(extra) {
    var out = { 'text-font': FONT, 'text-size': 11, 'symbol-placement': 'line', 'text-offset': [0, 0.9],
      'text-max-angle': 35, 'symbol-spacing': 320, 'text-letter-spacing': 0.02 };
    Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
    return out;
  }
  var ROUND = { 'line-cap': 'round', 'line-join': 'round' };

  var builders = {
    lots: function () {
      src('tax_lots');
      add('lots', { id: 'lots-fill', type: 'fill', source: 'tax_lots', minzoom: 12,
        paint: { 'fill-color': '#ffc400', 'fill-opacity': ['case', ['==', ['get', 'private'], true], 0.07, 0] } });
      add('lots', { id: 'lots-line', type: 'line', source: 'tax_lots', minzoom: 12,
        paint: { 'line-color': '#1d6fa5', 'line-opacity': 0.75,
          'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.3, 15, 0.8, 18, 1.4] } });
    },
    wilderness: function () {
      src('wilderness');
      add('wilderness', { id: 'wild-fill', type: 'fill', source: 'wilderness',
        paint: { 'fill-color': '#2e9e44', 'fill-opacity': 0.06 } });
      add('wilderness', { id: 'wild-line', type: 'line', source: 'wilderness', layout: ROUND,
        paint: { 'line-color': '#2e9e44', 'line-width': 2.5, 'line-dasharray': [5, 2, 1, 2] } });
    },
    roads: function () {
      src('roads_added');
      var color = ['match', ['get', 'kind'], 'closed', '#ff291f', 'unclear', '#ffed26', 'open', '#ffffff', '#edd19e'];
      var width = ['interpolate', ['linear'], ['zoom'], 9, 0.5, 12, 1.2, 15, 2.6, 18, 5];
      add('roads', { id: 'roads-case', type: 'line', source: 'roads_added', minzoom: 11, layout: ROUND,
        paint: { 'line-color': '#2b2118', 'line-opacity': 0.7,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.8, 15, 4.2, 18, 7] } });
      add('roads', { id: 'roads-solid', type: 'line', source: 'roads_added', layout: ROUND,
        filter: ['in', ['get', 'kind'], ['literal', ['open', 'other']]],
        paint: { 'line-color': color, 'line-width': width } });
      add('roads', { id: 'roads-dash', type: 'line', source: 'roads_added',
        filter: ['in', ['get', 'kind'], ['literal', ['closed', 'unclear']]],
        paint: { 'line-color': color, 'line-width': width, 'line-dasharray': [3, 1.5] } });
      add('roads', { id: 'roads-label', type: 'symbol', source: 'roads_added', minzoom: 13.5,
        filter: ['has', 'id'], layout: label({ 'text-field': ['get', 'id'], 'text-size': 10 }), paint: HALO });
    },
    mvum: function () {
      src('mvum_roads'); src('mvum_trails');
      var rc = ['match', ['get', 'symbol'], '3', '#4080ff', '#ff8000'];
      var tc = ['match', ['get', 'symbol'], ['7', '8'], '#bf66ff', ['9', '10'], '#ff40b3', '#00b8ae'];
      var w = ['interpolate', ['linear'], ['zoom'], 9, 1.2, 12, 2.4, 15, 4, 18, 7];
      var yes = ['==', ['get', 'seasonal'], true], no = ['!=', ['get', 'seasonal'], true];
      [['mvum_roads', rc, 'mvr'], ['mvum_trails', tc, 'mvt']].forEach(function (d) {
        add('mvum', { id: d[2] + '-case', type: 'line', source: d[0], layout: ROUND,
          paint: { 'line-color': '#241a10', 'line-opacity': 0.65, 'line-gap-width': w, 'line-width': 0.8 } });
        add('mvum', { id: d[2] + '-solid', type: 'line', source: d[0], layout: ROUND, filter: no,
          paint: { 'line-color': d[1], 'line-width': w } });
        add('mvum', { id: d[2] + '-dash', type: 'line', source: d[0], filter: yes,
          paint: { 'line-color': d[1], 'line-width': w, 'line-dasharray': [2.5, 1.5] } });
        add('mvum', { id: d[2] + '-label', type: 'symbol', source: d[0], minzoom: 12,
          layout: label({ 'text-field': ['case', ['has', 'season'],
            ['concat', ['coalesce', ['get', 'name'], ['get', 'id']], '  ', ['get', 'season']],
            ['coalesce', ['get', 'name'], ['get', 'id']]] }),
          paint: HALO });
      });
    },
    trails: function () {
      src('trails');
      var wild = ['==', ['get', 'wilderness'], true];
      add('trails', { id: 'trails-case', type: 'line', source: 'trails', layout: ROUND,
        paint: { 'line-color': '#ffffff', 'line-opacity': 0.8,
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.6, 13, 3.6, 17, 6.5] } });
      add('trails', { id: 'trails-other', type: 'line', source: 'trails', filter: ['!', wild],
        paint: { 'line-color': '#35c152', 'line-dasharray': [3, 1.6],
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 13, 1.8, 17, 3.2] } });
      add('trails', { id: 'trails-wild', type: 'line', source: 'trails', filter: wild, layout: ROUND,
        paint: { 'line-color': '#0f9d2c',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.3, 13, 2.8, 17, 4.6] } });
      add('trails', { id: 'trails-label', type: 'symbol', source: 'trails', minzoom: 12,
        filter: ['has', 'name'], layout: label({ 'text-field': ['get', 'name'] }),
        paint: { 'text-color': '#0b5c1c', 'text-halo-color': 'rgba(255,255,255,0.92)', 'text-halo-width': 1.6 } });
    }
  };
  // Drawing order, bottom to top.
  var ORDER = ['lots', 'wilderness', 'roads', 'mvum', 'trails'];

  function setGroup(id, on) {
    if (on && !loaded[id]) {
      // Keep the drawing order even when a layer is switched on late.
      var before;
      for (var i = ORDER.indexOf(id) + 1; i < ORDER.length && !before; i++) {
        if (loaded[ORDER[i]]) before = groupLayers[ORDER[i]][0];
      }
      var addLayer = map.addLayer;
      map.addLayer = function (l) { return addLayer.call(map, l, before); };
      try { builders[id](); } finally { map.addLayer = addLayer; }
      loaded[id] = true;
    }
    (groupLayers[id] || []).forEach(function (lid) {
      map.setLayoutProperty(lid, 'visibility', on ? 'visible' : 'none');
    });
  }

  map.on('load', function () {
    ORDER.forEach(function (id) {
      var g = GROUPS.filter(function (x) { return x.id === id; })[0];
      if (g.on) setGroup(id, true);
    });
  });

  // ---- Base map switch -------------------------------------------------------
  var satErrors = 0, satFallback = false;
  function setBase(which) {
    base = which;
    store.set('base', which);
    map.setLayoutProperty('topo', 'visibility', which === 'topo' ? 'visible' : 'none');
    map.setLayoutProperty('sat', 'visibility', which === 'sat' ? 'visible' : 'none');
    $('base-topo').setAttribute('aria-pressed', String(which === 'topo'));
    $('base-sat').setAttribute('aria-pressed', String(which === 'sat'));
  }
  $('base-topo').addEventListener('click', function () { setBase('topo'); });
  $('base-sat').addEventListener('click', function () { setBase('sat'); });
  $('base-topo').setAttribute('aria-pressed', String(base === 'topo'));
  $('base-sat').setAttribute('aria-pressed', String(base === 'sat'));

  map.on('error', function (e) {
    // If the Oregon imagery server keeps failing, fall back to USGS imagery.
    if (e && e.sourceId === 'sat' && !satFallback && ++satErrors >= 6) {
      satFallback = true;
      var s = map.getSource('sat');
      if (s && s.setTiles) {
        s.tileSize = 256; s.maxzoom = 16;
        s.setTiles([USGS_SAT]);
        showToast('Oregon 2024 imagery is not answering. Showing lower-detail USGS imagery instead.');
      }
    }
  });

  // ---- Show my location ------------------------------------------------------
  var geo = new maplibregl.GeolocateControl({
    positionOptions: { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 },
    trackUserLocation: true,
    showAccuracyCircle: true,
    fitBoundsOptions: { maxZoom: 15 }
  });
  map.addControl(geo, 'top-right');
  var locateBtn = $('locate'), locateText = $('locate-text'), locateTimer;
  function locateState(text, busy) {
    locateText.textContent = text;
    locateBtn.classList.toggle('busy', !!busy);
  }
  locateBtn.addEventListener('click', function () {
    if (!('geolocation' in navigator)) {
      showToast('This browser cannot share a location.', true);
      return;
    }
    locateState('Finding you…', true);
    clearTimeout(locateTimer);
    locateTimer = setTimeout(function () {
      // No answer at all (for example, location is switched off for the browser).
      locateState('Show my location', false);
      showToast('No location yet. Check that location is switched on for your browser, then try again.', true);
    }, 30000);
    geo.trigger();
  });
  geo.on('geolocate', function () { clearTimeout(locateTimer); locateState('Following my location', false); });
  geo.on('trackuserlocationend', function () { clearTimeout(locateTimer); locateState('Show my location', false); });
  geo.on('outofmaxbounds', function () {
    clearTimeout(locateTimer);
    locateState('Show my location', false);
    showToast('You are outside the area this map covers.');
  });
  geo.on('error', function (err) {
    clearTimeout(locateTimer);
    locateState('Show my location', false);
    var denied = err && err.code === 1;
    showToast(denied
      ? 'Location is blocked. Allow location for this site in your browser settings, then try again.'
      : 'Could not find your location. Try again where you have a clear view of the sky.', true);
  });

  // ---- Tap for details -------------------------------------------------------
  function row(parent, k, v) {
    if (v === undefined || v === null || v === '') return;
    var p = document.createElement('p');
    var b = document.createElement('strong');
    b.textContent = k + ': ';
    p.appendChild(b);
    p.appendChild(document.createTextNode(String(v)));
    parent.appendChild(p);
  }
  function dates(d) { return d === '01/01-12/31' ? 'all year' : d ? d.replace('-', ' to ') : 'not allowed'; }
  var ROAD_KIND = {
    open: 'Forest road, listed open',
    closed: 'Closed road (Forest Service level 1)',
    unclear: 'High-clearance road, public access not confirmed',
    other: 'Other road or street, status unknown'
  };
  function describe(f) {
    var p = f.properties || {}, el = document.createElement('div');
    el.className = 'pop';
    var h = document.createElement('h3');
    el.appendChild(h);
    var s = f.layer.source;
    if (s === 'mvum_roads' || s === 'mvum_trails') {
      h.textContent = (s === 'mvum_roads' ? 'MVUM road ' : 'MVUM trail ') + (p.name || p.id || '');
      row(el, 'Number', p.name ? p.id : '');
      row(el, 'Rule', p.rule);
      row(el, 'Cars and trucks', dates(p.car));
      row(el, 'Motorcycles', dates(p.motorcycle));
      row(el, 'ATVs', dates(p.atv));
      row(el, 'Note', 'The printed Forest Service motor vehicle use map is the legal authority.');
    } else if (s === 'trails') {
      h.textContent = p.name || 'Trail';
      row(el, 'Use', p.wilderness ? 'In wilderness: foot and horse only' : 'Motor use not confirmed');
    } else if (s === 'roads_added') {
      h.textContent = p.id ? 'Road ' + p.id : 'Road';
      row(el, 'Status', ROAD_KIND[p.kind] || ROAD_KIND.other);
    } else if (s === 'tax_lots') {
      h.textContent = p.private ? 'Private property' : 'Public lot';
      row(el, 'Note', 'Lines are approximate, not a survey.');
    } else if (s === 'wilderness') {
      h.textContent = p.name || 'Wilderness';
      row(el, 'Rule', 'No motor vehicles or bicycles.');
    } else { return null; }
    return el;
  }
  var TAP = ['mvr-solid', 'mvr-dash', 'mvt-solid', 'mvt-dash', 'trails-wild', 'trails-other',
    'roads-solid', 'roads-dash', 'lots-fill', 'wild-fill'];
  map.on('click', function (e) {
    var pad = 9;
    var box = [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]];
    var ids = TAP.filter(function (id) { return map.getLayer(id); });
    if (!ids.length) return;
    var hits = map.queryRenderedFeatures(box, { layers: ids });
    if (!hits.length) return;
    hits.sort(function (a, b) { return TAP.indexOf(a.layer.id) - TAP.indexOf(b.layer.id); });
    var node = describe(hits[0]);
    if (node) new maplibregl.Popup({ maxWidth: '260px' }).setLngLat(e.lngLat).setDOMContent(node).addTo(map);
  });

  // ---- Layers and legend panel -----------------------------------------------
  var list = $('layer-list');
  GROUPS.forEach(function (g) {
    var sec = document.createElement('section');
    sec.className = 'layer';
    var lab = document.createElement('label');
    lab.className = 'switch';
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = g.on;
    cb.addEventListener('change', function () {
      g.on = cb.checked;
      store.set('layer:' + g.id, g.on ? '1' : '0');
      if (map.isStyleLoaded() || map.loaded()) setGroup(g.id, g.on);
      else map.once('load', function () { setGroup(g.id, g.on); });
    });
    var name = document.createElement('span');
    name.textContent = g.label;
    lab.appendChild(cb); lab.appendChild(name);
    sec.appendChild(lab);
    if (g.note) {
      var n = document.createElement('p');
      n.className = 'layer-note';
      n.textContent = g.note;
      sec.appendChild(n);
    }
    var ul = document.createElement('ul');
    ul.className = 'samples';
    g.samples.forEach(function (s) {
      var li = document.createElement('li');
      var sw = document.createElement('span');
      sw.className = 'swatch' + (s.fill ? ' box' : '');
      if (s.fill) {
        sw.style.background = s.fill;
        sw.style.border = (s.w || 2) + 'px ' + (s.dash ? 'dashed ' : 'solid ') + s.c;
      } else {
        sw.style.borderTop = (s.w || 3) + 'px ' + (s.dash ? 'dashed ' : 'solid ') + s.c;
      }
      var t = document.createElement('span');
      t.textContent = s.t;
      li.appendChild(sw); li.appendChild(t);
      ul.appendChild(li);
    });
    sec.appendChild(ul);
    list.appendChild(sec);
  });

  var panel = $('panel'), opener = $('panel-open');
  function showPanel(on) {
    panel.hidden = !on;
    opener.setAttribute('aria-expanded', String(on));
    document.body.classList.toggle('panel-on', on);
    if (on) $('panel-close').focus(); else opener.focus();
  }
  opener.addEventListener('click', function () { showPanel(panel.hidden); });
  $('panel-close').addEventListener('click', function () { showPanel(false); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !panel.hidden) showPanel(false);
  });

  // ---- Small messages --------------------------------------------------------
  var toastTimer;
  function showToast(text, warn) {
    var t = document.getElementById('toast');
    if (!t) return;
    t.textContent = text;
    t.classList.toggle('warn', !!warn);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 8000);
  }
})();
