/* Trailcheat map. Static site: no build step, no keys, no tracking.
   Privacy rules (see CLAUDE.md): the map centers on the TOWN of Granite, and the
   visitor's location never leaves the device. */
(function () {
  'use strict';

  // Inside the front page's window: links open in the whole tab, and the page shows the site name itself.
  var EMBED = window.self !== window.top && /[?&]embed=1/.test(window.location.search);
  if (EMBED) {
    document.documentElement.classList.add('embed', 'embed-idle');   // idle until the front page says it was tapped
    var baseTag = document.createElement('base');
    baseTag.target = '_top';
    document.head.appendChild(baseTag);
  }

  var TOWN = [-118.4175, 44.8097];            // town of Granite (USGS place name point)
  var AREA = [[-125.2, 40.3], [-110.65, 49.25]]; // every area in layers/areas.json, and a little beyond

  var TOPO = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}';
  // Oregon 2024, 1 ft. Asked for in small pieces: big requests come back partly black.
  // jpgpng: see-through where Oregon has no photo (Idaho), so the USGS photo under it shows instead of black.
  var OSIP = 'https://imagery.oregonexplorer.info/arcgis/rest/services/OSIP_2024/OSIP_2024_WM/ImageServer/exportImage' +
    '?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=jpgpng&f=image';
  // Idaho has no state photo on the Oregon server. USGS NAIP Plus, about 2 ft (0.6 m), fills it in when zoomed in.
  var NAIP = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage' +
    '?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=jpgpng&f=image';
  // A plain box, not the state's outline: nothing is asked for west of Idaho's westmost point.
  var IDAHO = [-117.25, 40.0, -110.65, 49.01];     // and Nevada and Montana beside it
  var NEVADA = [-120.1, 40.0, -117.25, 42.0];       // Nevada west of that box, south of the Oregon line
  var WASHINGTON = [-124.9, 45.5, -117.25, 49.01];  // 2023, 2 ft; Oregon's own photo lies over it south of the state line
  var OREGON = [-124.8, 41.9, -116.35, 46.35];      // the state's photo stops there: nothing is asked of its server elsewhere
  var naipNumber = '', NAIPS = 'naip://{z}/{x}/{y}/{bbox-epsg-3857}', SHARP = 'https://planetarycomputer.microsoft.com/api/data/v1/mosaic/';
  // Ada County's 2025 photo, 3 inches a pixel, from the Ada County Highway District: only when zoomed far in. See-through outside the county.
  var ADA = 'https://gis.achdidaho.org/imagery/rest/services/Imagery/Ada_County_Imagery_2025/ImageServer/exportImage' +
    '?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=jpgpng&interpolation=RSP_BilinearInterpolation&f=image';
  // Some of these servers now and then drop a request and answer the next: "again://" asks up to three times, a little apart.
  function again(url, stop) {
    function gone() { var e = new Error('no longer wanted'); e.name = 'AbortError'; return e; }
    return (function ask(left) {
      // One try may take 20 seconds; a server that hangs must not keep the backup photo from showing.
      var one = new AbortController(), timer = setTimeout(function () { one.abort(); }, 20000), off = function () { one.abort(); };
      stop.signal.addEventListener('abort', off);
      function done() { clearTimeout(timer); stop.signal.removeEventListener('abort', off); }
      return fetch(url, { credentials: 'omit', signal: one.signal }).then(function (r) {
        if (r.ok) return r.arrayBuffer().then(function (b) { return { data: b, cacheControl: r.headers.get('Cache-Control'), expires: r.headers.get('Expires') }; });
        var e = new Error('picture ' + r.status); e.status = r.status; throw e;
      }).then(function (d) { done(); return d; }, function (e) {
        done();
        if (stop.signal.aborted) throw gone();
        if (e.name === 'AbortError') throw new Error('picture took too long');
        if (left < 2 || e.status === 404) throw e;
        return new Promise(function (ok) { setTimeout(ok, 700 * (4 - left)); }).then(function () { if (stop.signal.aborted) throw gone(); return ask(left - 1); });
      });
    })(3);
  }
  if (window.maplibregl) {
    maplibregl.addProtocol('again', function (q, stop) { return again(q.url.slice(8), stop); });
    // naip://z/x/y/box: which server is asked is decided piece by piece, see askNaip()
    maplibregl.addProtocol('naip', function (q, stop) {
      var a = q.url.slice(7).split('/');
      return again(naipNumber ? SHARP + naipNumber + '/tiles/WebMercatorQuad/' + a.slice(0, 3).join('/') + '@2x?collection=naip&assets=image&asset_bidx=image%7C1%2C2%2C3&format=jpg' : NAIP.replace('{bbox-epsg-3857}', a[3]), stop);
    });
  }
  var USGS_SAT = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}';

  // Snow on the ground, NOAA's daily analysis. A square is about half a mile, so nothing finer than zoom 10 is asked for.
  var SNOWDEPTH = 'https://mapservices.weather.noaa.gov/raster/rest/services/snow/NOHRSC_Snow_Analysis/MapServer/export' +
    '?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&layers=show:3&transparent=true&format=png32&f=image';

  // How steep the ground is, worked out by the USGS elevation server. Under 15 degrees it is see-through.
  // Checked 25 Dec 2026 against slopes computed from the elevations: 98.7% of the ground agrees, no ZFactor needed.
  var STEEP = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage' +
    '?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png32&f=image&renderingRule=' +
    encodeURIComponent(JSON.stringify({ rasterFunction: 'Colormap', rasterFunctionArguments: {
      Colormap: [[1, 255, 235, 59], [2, 255, 152, 0], [3, 229, 57, 53], [4, 106, 27, 154]],
      Raster: { rasterFunction: 'Remap', rasterFunctionArguments: {
        InputRanges: [15, 25, 25, 35, 35, 45, 45, 91], OutputValues: [1, 2, 3, 4], NoDataRanges: [0, 15],
        Raster: { rasterFunction: 'Slope', rasterFunctionArguments: { DEM: '$$', ZFactor: 1, SlopeType: 1 } } } } } }));

  var FONT = ['Noto Sans Regular'];
  var HALO = { 'text-color': '#1b1b1b', 'text-halo-color': 'rgba(255,255,255,0.92)', 'text-halo-width': 1.6 };

  // ---- Layer groups. Each one is a switch in the panel, and its samples are the legend.
  var LEGEND = window.LEGEND || {};
  var L = {};                                   // key -> color, from js/legend.js
  Object.keys(LEGEND).forEach(function (k) { L[k] = LEGEND[k].color; });
  var SITES = Object.keys(LEGEND).filter(function (k) { return LEGEND[k].icon && k.indexOf('site') === 0; });
  // A site's badge: a colored disc with a white picture, from js/legend.js. The map, the panel and the PDFs draw the same one.
  function badge(key, px) {
    var e = LEGEND[key], c = document.createElement('canvas'), g = c.getContext('2d'), u = px / 14;
    c.width = c.height = px;
    g.beginPath(); g.arc(px / 2, px / 2, px / 2 - u * 0.4, 0, 7); g.fillStyle = '#fff'; g.fill();
    g.beginPath(); g.arc(px / 2, px / 2, px / 2 - u * 1.2, 0, 7); g.fillStyle = e.color; g.fill();
    g.fillStyle = '#fff';
    e.icon.forEach(function (poly) {
      g.beginPath();
      poly.forEach(function (p, i) { g[i ? 'lineTo' : 'moveTo']((p[0] * 0.92 + 2.4) * u, (p[1] * 0.92 + 2.4) * u); });
      g.closePath(); g.fill();
    });
    return c;
  }
  function S(key) {                             // legend sample for the panel
    var e = LEGEND[key];
    // edge: how the map backs the line. Roads and routes have thin dark edges, trails a white backing.
    return { c: e.color, dash: e.dash, w: e.width, fill: e.fill, t: e.label, key: key, icon: !!e.icon,
      edge: /^(trail|ski)/.test(key) && key !== 'skiExpert' ? 'white' : 'dark' };
  }
  // A sample drawn the way the line is drawn on the map, on a patch the color of forest in the photo.
  function sampleLine(s) {
    var NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    function put(tag, at) {
      var n = document.createElementNS(NS, tag);
      Object.keys(at).forEach(function (k) { n.setAttribute(k, at[k]); });
      svg.appendChild(n);
    }
    var w = s.key === 'roadMain' ? 7 : s.edge === 'white' ? (s.dash ? 2.6 : 3.6) : 4.5;
    put('rect', { width: 44, height: 18, rx: 3, fill: '#4f5f3c' });
    if (s.edge === 'white') {
      put('line', { x1: 3, x2: 41, y1: 9, y2: 9, stroke: '#fff', 'stroke-opacity': 0.8, 'stroke-width': w * 2, 'stroke-linecap': 'round' });
    } else {
      [-1, 1].forEach(function (side) {
        var y = 9 + side * (w / 2 + 0.4);
        put('line', { x1: 3, x2: 41, y1: y, y2: y, stroke: '#2b2118', 'stroke-opacity': 0.75, 'stroke-width': 0.9 });
      });
    }
    var line = { x1: 3, x2: 41, y1: 9, y2: 9, stroke: s.c, 'stroke-width': w, 'stroke-opacity': s.edge === 'white' ? 1 : 0.8 };
    if (s.dash) line['stroke-dasharray'] = (w * 2.6) + ' ' + (w * 1.5);
    put('line', line);
    if (s.key === 'skiLift') {             // the chair on it, with its riders
      put('rect', { x: 11, y: 2, width: 22, height: 14, rx: 2.5, fill: '#fff', stroke: s.c, 'stroke-width': 1.6 });
      [16, 22, 28].forEach(function (x) { put('circle', { cx: x, cy: 6.5, r: 1.8, fill: '#18222b' }); put('rect', { x: x - 2, y: 9, width: 4, height: 4.5, rx: 1.2, fill: '#18222b' }); });
    }
    if (/^ski(Easy|More|Most|Expert)$/.test(s.key)) put('path', { d: 'M28 9 18 4l3 5-3 5z', fill: s.key === 'skiExpert' ? '#2b2118' : '#fff' });
    svg.setAttribute('viewBox', '0 0 44 18');
    svg.setAttribute('class', 'swatch-line');
    svg.setAttribute('aria-hidden', 'true');
    return svg;
  }
  var GROUPS = [
    { id: 'roads', label: 'Roads', on: true,
      samples: [S('roadMain'), S('roadOpen'), S('roadClosed'), S('roadUnclear'), S('roadOther')] },
    { id: 'mvum', label: 'Motor vehicle routes (MVUM)', on: true,
      note: 'Oregon: Umatilla National Forest side only. Elsewhere: the national forests, but almost none for the Beaverhead-Deerlodge (Butte, Anaconda, Philipsburg, Dillon, Lima), and almost no roads for the Okanogan-Wenatchee (Winthrop, Chelan, Leavenworth, Cle Elum, Naches). Dashed means seasonal: tap the route for dates. No route shown does not mean open or closed.',
      samples: [S('mvumAll'), S('mvumHighway'), S('mvumTrail50'), S('mvumMoto'), S('mvumSpecial'), S('mvumSeasonal')] },
    { id: 'trails', label: 'Trails', on: true, samples: [S('trailWilderness'), S('trailMotor'), S('trailOther')] },
    { id: 'land', label: 'Public land', on: true,
      note: 'Who manages the land, from BLM records, in Montana the State Library, in Washington the Department of Natural Resources. Boundaries are approximate. No shading means private or not recorded: tap to check. Tribal land: you may need the tribe’s permission to be there. Tapped military land: access is limited, stay out unless the installation says it is open.',
      samples: [S('landForest'), S('landBLM'), S('landState'), S('landTribal'), S('landOther')] },
    { id: 'wilderness', label: 'Wilderness', on: true, samples: [S('wilderness')] },
    { id: 'water', label: 'Rivers, creeks and lakes', on: true, samples: [S('creek'), S('lake')] },
    { id: 'sites', label: 'Camping, OHV parking, boats and services', on: true,
      note: 'Forest Service, BLM, Oregon State Marine Board and Idaho Fish and Game sites. Fuel, clinics, lookouts, hot springs and some camps, ramps and parking are from OpenStreetMap volunteers. Check it is open before you go.',
      samples: SITES.map(S) },
    { id: 'ski', label: 'Ski areas', on: true,
      note: 'Only the ski areas that have a 3D map here. Unofficial. Runs and lifts open and close daily: follow ski patrol, ropes and signs. Tap the ski area to open its 3D map.',
      samples: [S('skiArea'), S('skiEasy'), S('skiMore'), S('skiMost'), S('skiExpert'), S('skiLift')] },
    { id: 'lots', label: 'Property lines', on: true,
      note: 'Approximate, not a survey. Shown when zoomed in. In Idaho, Montana and Washington: only parcels of about 10 acres or more, and in Idaho only Ada, Bear Lake, Boise, Camas, Gooding, Jerome, Lincoln, Minidoka, Nez Perce, Oneida, Teton, Valley and Washington counties. None for the rest of Idaho or for Nevada: there a tap tells who manages the land in general, not where the boundary is.',
      samples: [S('lotPrivate'), S('lotPublic')] },
    { id: 'buildings', label: 'Buildings in 3D', on: true,
      note: 'Granite only so far, and only in the 3D and standing views. Shapes and heights are approximate, measured from the air in 2020. Buildings are private property: do not go in without permission.',
      samples: [S('building')] },
    // Reference layers: off until switched on, so the map stays uncluttered.
    { id: 'hunting', label: 'Hunting units and access areas', on: false,
      note: 'For reference only: the state regulations decide (Oregon Department of Fish and Wildlife, Idaho Fish and Game, Montana Fish, Wildlife & Parks, Nevada Department of Wildlife, Washington Department of Fish and Wildlife). In Montana (deer and elk districts) and Nevada only the units are shown. Tap inside an area for its name.',
      samples: [S('huntUnit'), S('huntTravel'), S('huntAccess')] },
    { id: 'burns', label: 'Past wildfires', on: false,
      note: 'Tap a burn for its name and year. Burned forest has dead trees that fall: take care in wind.',
      samples: [S('burn')] },
    { id: 'mines', label: 'Old mines and prospects', on: false,
      note: 'Old mines are dangerous: stay out. From USGS records; a spot can be hundreds of feet off, and many are on private claims.',
      samples: [S('mine')] },
    { id: 'steep', label: 'Steep ground', on: false,
      note: 'Approximate, from USGS elevations; needs signal, shown when zoomed in. It can miss cliffs, banks and gullies: ground with no color is not always safe. Not an avalanche forecast.',
      samples: [S('steep15'), S('steep25'), S('steep35'), S('steep45')] },
    { id: 'snowdepth', label: 'Snow depth today', on: false,
      note: 'A daily estimate by NOAA from stations, satellites and a snow model, in squares of about half a mile; needs signal. Wind, sun and shade change it from slope to slope. Not an avalanche forecast, and it does not say a road is passable. Tap a spot and choose “Weather and snow” for its depth.',
      samples: [S('snow1'), S('snow2'), S('snow3'), S('snow4'), S('snow5'), S('snow6')] },
    { id: 'radar', label: 'Weather radar', on: false,
      note: 'Rain and snow falling now, from the National Weather Service; needs signal. Mountains block radar beams, and light snow often does not show: no color does not mean it is dry. The pictures run several minutes late.',
      samples: [S('radar1'), S('radar2'), S('radar3'), S('radar4')] },
    { id: 'cell', label: 'Cell coverage', on: false,
      note: 'What the carriers report to the FCC for 4G data (June 2026), in blocks of about half a mile that are almost all covered. It is not measured: canyons, trees and your phone can leave you with nothing where the map has color. No data yet for Washington: no color there means not known. Do not count on it for help.',
      pick: { key: 'cell-who', label: 'Carrier', of: [['any', 'Any'], ['v', 'Verizon'], ['a', 'AT&T'], ['t', 'T-Mobile']], run: function () { cellShow(); } },
      samples: [S('cell2'), S('cell1')] },
    { id: 'gates', label: 'Gates and cattle guards', on: false,
      note: 'Mapped by volunteers, so many are missing: no gate shown does not mean the road is open.',
      samples: [S('gate')] },
    { id: 'springs', label: 'Springs', on: false,
      note: 'From USGS records. A spring can be dry, and the water is not tested: treat it before drinking.',
      samples: [S('spring')] },
    { id: 'plss', label: 'Township and section grid', on: false,
      note: 'The survey grid used in land descriptions. Shown when zoomed in; tap a spot and open “Location details” for its section.',
      samples: [S('section')] },
    { id: 'snow', label: 'Snowmobile trails', on: false,
      note: 'Forest Service snow trails. Grooming, snow depth and closures are not shown.',
      samples: [S('trailSnow')] }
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
  // In the front page's window the map starts on topo, wider out: it loads fast and shows what the site covers.
  var base = !EMBED && store.get('base') === 'sat' ? 'sat' : 'topo';

  function $(id) { return document.getElementById(id); }

  if (!window.maplibregl) {
    showToast('The map could not load. Check your signal and reload the page.', true);
    return;
  }

  var map = new maplibregl.Map({
    container: 'map',
    center: TOWN,
    zoom: EMBED ? 11 : 13,
    minZoom: 8,
    maxZoom: 19,
    maxBounds: AREA,
    hash: false,   // a position in the address bar could give away the visitor's location in a shared link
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
        // The state's 1 ft photo takes several seconds a piece; this quick, softer one shows until it arrives.
        satquick: { type: 'raster', tiles: [USGS_SAT], tileSize: 256, maxzoom: 16, attribution: 'USGS The National Map' },
        naip: { type: 'raster', tiles: [NAIPS], tileSize: 512, minzoom: 12, maxzoom: 18, bounds: IDAHO,
          attribution: 'Idaho, Montana and Nevada imagery: USDA NAIP' },
        naip2: { type: 'raster', tiles: [NAIPS], tileSize: 512, minzoom: 12, maxzoom: 18, bounds: NEVADA,
          attribution: 'Idaho, Montana and Nevada imagery: USDA NAIP' },
        naip3: { type: 'raster', tiles: [NAIPS], tileSize: 512, minzoom: 12, maxzoom: 18, bounds: WASHINGTON,
          attribution: 'Washington imagery: USDA NAIP' },
        ada: { type: 'raster', tiles: ['again://' + ADA], tileSize: 512, minzoom: 17, maxzoom: 20, bounds: [-116.52, 42.99, -115.97, 43.82],
          attribution: 'Ada County 2025, ACHD' },
        sat: {
          type: 'raster', tiles: [OSIP], tileSize: 512, maxzoom: 18, bounds: OREGON,
          attribution: 'Imagery: <a href="https://imagery.oregonexplorer.info/">Oregon Statewide Imagery Program 2024</a>'
        }
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#dfe6da' } },
        { id: 'topo', type: 'raster', source: 'topo', layout: { visibility: base === 'topo' ? 'visible' : 'none' } },
        { id: 'satquick', type: 'raster', source: 'satquick', layout: { visibility: base === 'sat' ? 'visible' : 'none' } },
        { id: 'naip', type: 'raster', source: 'naip', minzoom: 12, layout: { visibility: 'none' } },          // shown by askNaip()
        { id: 'naip2', type: 'raster', source: 'naip2', minzoom: 12, layout: { visibility: 'none' } },
        { id: 'naip3', type: 'raster', source: 'naip3', minzoom: 12, layout: { visibility: 'none' } },
        { id: 'ada', type: 'raster', source: 'ada', minzoom: 17, layout: { visibility: base === 'sat' ? 'visible' : 'none' } },
        { id: 'sat', type: 'raster', source: 'sat', layout: { visibility: base === 'sat' ? 'visible' : 'none' } }
      ]
    }
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({
    compact: true,
    customAttribution: 'USFS, BLM, ODFW, Idaho Fish and Game, Montana Fish, Wildlife & Parks, Montana State Library, Nevada Department of Wildlife, Oregon and Idaho counties, © OpenStreetMap contributors'
  }), 'bottom-right');
  // Start with the credits folded away on small screens; the full list is in the panel.
  if (EMBED) map.once('idle', function () { window.parent.postMessage('mapwin-ready', window.location.origin); });
  function foldCredits() {
    var a = document.querySelector('.maplibregl-ctrl-attrib');
    if (a && window.innerWidth < 800) { a.classList.remove('maplibregl-compact-show'); a.removeAttribute('open'); }
  }
  ['styledata', 'load'].forEach(function (n) { map.once(n, foldCredits); });     // slow pictures must not leave them open
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'imperial', maxWidth: 110 }), 'bottom-left');

  // ---- Overlay layers --------------------------------------------------------
  var groupLayers = {};
  GROUPS.forEach(function (g) { groupLayers[g.id] = []; });   // one list per switch, so a new layer cannot be forgotten
  var loaded = {}, failed = {};
  var SOURCES = { roads: ['roads_added'], mvum: ['mvum_roads', 'mvum_trails'], trails: ['trails'],
    land: ['land'], wilderness: ['wilderness'], water: ['creeks', 'lakes'], sites: ['sites'], lots: ['tax_lots'],
    hunting: ['hunt_units', 'hunt_areas'], burns: ['burns'], mines: ['mines'], snow: ['snow_trails'], ski: ['ski_runs', 'ski_lifts'],
    gates: ['gates'], springs: ['springs'], plss: ['plss', 'plss_towns'], steep: [], snowdepth: [], radar: [], cell: ['cell'], buildings: ['buildings'] };
  function markFailed(id, on) {
    var n = $('failed-' + id);
    if (n) n.hidden = !on;
  }

  var insertBefore;
  function add(group, layer) {
    layer.layout = layer.layout || {};
    map.addLayer(layer, insertBefore);
    groupLayers[group].push(layer.id);
  }
  // ---- Areas. The site covers several areas; each has its own layer files (layers/<area>/, listed in
  // layers/areas.json). A phone loads an area's files only when that area is on screen.
  var AREAS = null, held = {}, got = {}, wanted = {};
  function src(name, tolerance) {
    if (!map.getSource(name)) {
      held[name] = { type: 'FeatureCollection', features: [] };
      map.addSource(name, { type: 'geojson', data: held[name], tolerance: tolerance || 0.5 });
    }
    wanted[name] = true;
    fill();
  }
  function groupOf(name) {
    return GROUPS.filter(function (g) { return SOURCES[g.id].indexOf(name) >= 0; })[0];
  }
  // An area that leans on a neighbour ("beside") leaves out what the neighbour draws, so the two load together.
  function inView(a) {
    return onScreen(a) || AREAS.some(function (o) { return o.beside === a.id && onScreen(o); });
  }
  function flatBounds() {
    var c = map.getCenter(), el = map.getContainer(), world = 512 * Math.pow(2, map.getZoom());
    var r = map.getBearing() * Math.PI / 180, cos = Math.abs(Math.cos(r)), sin = Math.abs(Math.sin(r)), w = el.clientWidth, h = el.clientHeight;
    var lng = (w * cos + h * sin) / 2 / world * 360, lat = (w * sin + h * cos) / 2 / world * 360 * Math.cos(c.lat * Math.PI / 180);
    return new maplibregl.LngLatBounds([c.lng - lng, c.lat - lat], [c.lng + lng, c.lat + lat]);
  }
  function onScreen(a) {
    var b = map.getBounds(), c = map.getCenter(), x = a.box;
    // Tilted (3D), the view reaches far toward the horizon: count only the ground a flat map would show here,
    // so 3D never loads more areas than the flat map does.
    if (map.getPitch() > 0 || map.getBearing()) b = flatBounds();
    var pad = 0.05, hit = x[0] < b.getEast() + pad && x[2] > b.getWest() - pad && x[1] < b.getNorth() + pad && x[3] > b.getSouth() - pad;
    // zoomed far out, only the area under the middle of the screen loads
    return hit && (map.getZoom() >= 8.5 || under(a, c));
  }
  // Each area owns its west and south edge, so a point on a line between areas, or on a corner, is in one of them.
  function under(a, c) { return c.lng >= a.box[0] && c.lng < a.box[2] && c.lat >= a.box[1] && c.lat < a.box[3]; }
  function away(a, c) {                      // how far an area is from a spot, in degrees of latitude; 0 inside it
    var k = Math.cos(c.lat * Math.PI / 180);
    return Math.hypot(Math.max(a.box[0] - c.lng, 0, c.lng - a.box[2]) * k, Math.max(a.box[1] - c.lat, 0, c.lat - a.box[3]));
  }
  // A big screen zoomed out can touch more areas than it can hold: the nearest ones win (and a "beside" pair stays together).
  var AT_MOST = 16, seen = [];
  function inReach(c) {
    var all = AREAS.filter(inView).sort(function (a, b) { return away(a, c) - away(b, c); }), first = all.slice(0, AT_MOST);
    return all.filter(function (a, i) { return i < AT_MOST || first.some(function (o) { return o.beside === a.id || a.beside === o.id; }); });
  }
  var parts = {}, redraw = {};      // parts[name][area] = features; a source shows the areas now held
  // Each area's file holds the whole of a shape that crosses its edge, so neighbours bring the same wilderness, and see-through
  // shades would add up. This tells whether two are the same: same properties, same shape. Worked out once a feature.
  var twins = new WeakMap();
  function twin(f) {
    var k = twins.get(f), n = 0, x = 0, y = 0;
    if (k) return k;
    (function walk(c) {
      if (typeof c[0] === 'number') { n++; x += c[0]; y += c[1]; return; }
      for (var i = 0; i < c.length; i++) walk(c[i]);
    })(f.geometry.coordinates);
    var at = f.geometry.coordinates;
    while (typeof at[0] !== 'number') at = at[0];
    k = f.geometry.type + n + '/' + at[0] + ',' + at[1] + '/' + x.toFixed(5) + ',' + y.toFixed(5) + JSON.stringify(f.properties);
    twins.set(f, k);
    return k;
  }
  function show(name) {
    if (redraw[name]) return;
    redraw[name] = setTimeout(function () {
      redraw[name] = 0;
      var all = [];
      var ids = Object.keys(parts[name] || {}), first = new Map();
      ids.forEach(function (id) {
        all = all.concat(ids.length < 2 ? parts[name][id] : parts[name][id].filter(function (f) {
          var k = twin(f);
          if (!first.has(k)) first.set(k, id);
          return first.get(k) === id;
        }));
      });
      held[name] = { type: 'FeatureCollection', features: all };
      if (map.getSource(name)) map.getSource(name).setData(held[name]);
    }, 60);
  }
  function fill() {
    if (!AREAS) return;
    var c = map.getCenter(), tag = document.querySelector('.bar .area');
    var here = AREAS.filter(function (a) { return under(a, c); })[0];
    if (tag && here) {
      // Use the lead destination in the phone header. The directory keeps the full name.
      var compact = here.name.split(/, | and | \(/)[0].replace(/^The /, '');
      if (here.id === 'winom') compact = 'Winom-Frazier';
      if (compact === 'upper St. Joe') compact = 'Upper St. Joe';
      if (compact === 'Selway-Bitterroot Wilderness') compact = 'Selway-Bitterroot';
      tag.textContent = window.matchMedia('(max-width: 699px)').matches ? compact : here.name;
      tag.parentElement.title = here.name;
      tag.parentElement.setAttribute('aria-label', 'Go to a place. Current area: ' + here.name);
    }
    seen = inReach(c);
    // A phone cannot hold every area at once: an area that has left the screen is let go.
    AREAS.forEach(function (a) {
      if (seen.indexOf(a) >= 0) return;
      Object.keys(parts).forEach(function (name) {
        if (!parts[name][a.id]) return;
        delete parts[name][a.id];
        delete got[a.id + '/' + name];
        show(name);
      });
    });
    seen.forEach(function (a) {
      Object.keys(wanted).forEach(function (name) {
        var key = a.id + '/' + name;
        if (got[key] || a.files.indexOf(name) < 0) return;
        if (name === 'tax_lots' && map.getZoom() < 11.5) return;   // the biggest file, and drawn only close in
        if (name === 'buildings' && !(window.BCM.view3d && window.BCM.view3d.on())) return;   // not needed on the flat map
        got[key] = 'asked';
        fresh('layers/' + key + '.json').then(function (r) { if (!r.ok) throw new Error(key); return r.json(); })
          .then(function (d) {
            if (!wanted[name] || !inView(a) || seen.indexOf(a) < 0) { delete got[key]; return; }   // switched off or left while loading
            got[key] = 'here';
            (parts[name] = parts[name] || {})[a.id] = d.features;
            show(name);
          })
          .catch(function () {
            got[key] = 'failed';            // not asked for again until the switch is turned off and on
            var g = groupOf(name);
            if (!g || failed[g.id]) return;
            failed[g.id] = true;
            markFailed(g.id, true);
            showToast('"' + g.label + '" did not load, so the map is missing it. Open Layers, switch it off and on to try again.', true);
          });
      });
    });
  }
  // Ask whether the file changed (a tiny answer when it has not); with no signal, use the copy the phone kept.
  function fresh(url) {
    return fetch(url, { cache: 'no-cache' }).catch(function () { return fetch(url, { cache: 'force-cache' }); });
  }
  var areasAsked = false;                    // the start of the map and Search can both ask: one answer only
  function loadAreas() {
    if (areasAsked) return;
    areasAsked = true;
    fresh('layers/areas.json').then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (d) {
        AREAS = d;
        if (!find.hidden) { loadNames(); search(); }            // Search was opened first: its list of areas can show now
        GROUPS.forEach(function (g) {        // no area has this layer yet: no switch for it
          if (!SOURCES[g.id].length) return;
          var some = SOURCES[g.id].some(function (n) { return d.some(function (a) { return a.files.indexOf(n) >= 0; }); });
          var sec = $('sec-' + g.id);
          if (sec) sec.hidden = !some;
        });
        fill();
        var go = /^#go=([a-z0-9-]+)$/.exec(window.location.hash);      // a link straight to a place (front page, ski maps)
        if (go) {
          SKI.forEach(function (s) { if (s.id === go[1]) goSki(s); });
          d.forEach(function (a) { if (a.id === go[1]) goArea(a); });
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      })
      .catch(function () { areasAsked = false; showToast('The map layers did not load. Check your signal and reload the page.', true); });
  }
  function label(extra) {
    var out = { 'text-font': FONT, 'text-size': 11, 'symbol-placement': 'line', 'text-offset': [0, 0.9],
      'text-max-angle': 35, 'symbol-spacing': 320, 'text-letter-spacing': 0.02 };
    Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
    return out;
  }
  var ROUND = { 'line-cap': 'round', 'line-join': 'round' };

  // Roads turn see-through up close, so the road in the photo shows under the line.
  var SEE = ['interpolate', ['linear'], ['zoom'], 13, 1, 15, 0.45];
  var SEE_DASH = ['interpolate', ['linear'], ['zoom'], 13, 1, 15, 0.65];

  var builders = {
    lots: function () {
      src('tax_lots');
      add('lots', { id: 'lots-fill', type: 'fill', source: 'tax_lots', minzoom: 12,
        paint: { 'fill-color': '#ffc400', 'fill-opacity': ['case', ['==', ['get', 'private'], true], 0.07, 0] } });
      // a thin line on a pale edge, so it shows on dark forest and on pale ground alike
      add('lots', { id: 'lots-edge', type: 'line', source: 'tax_lots', minzoom: 13,
        paint: { 'line-color': '#fff', 'line-opacity': 0.7,
          'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1, 15, 2.2, 18, 3.4] } });
      add('lots', { id: 'lots-line', type: 'line', source: 'tax_lots', minzoom: 12,
        paint: { 'line-color': L.lotPrivate,
          'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.4, 15, 0.9, 18, 1.6] } });
    },
    water: function () {
      src('creeks'); src('lakes');
      var blue = { 'text-color': '#0b4f7a', 'text-halo-color': 'rgba(255,255,255,0.92)', 'text-halo-width': 1.6 };
      add('water', { id: 'lakes-fill', type: 'fill', source: 'lakes',
        paint: { 'fill-color': L.creek, 'fill-opacity': 0.3, 'fill-outline-color': L.lake } });
      add('water', { id: 'creeks-line', type: 'line', source: 'creeks', layout: ROUND, minzoom: 10,
        paint: { 'line-color': L.creek, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 14, 1.8, 18, 3] } });
      add('water', { id: 'creeks-label', type: 'symbol', source: 'creeks', minzoom: 12.5, filter: ['has', 'name'],
        layout: label({ 'text-field': ['get', 'name'], 'text-font': FONT, 'symbol-spacing': 420 }), paint: blue });
      add('water', { id: 'lakes-label', type: 'symbol', source: 'lakes', minzoom: 10.5, filter: ['has', 'name'],
        layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12 }, paint: blue });
    },
    sites: function () {
      src('sites');
      SITES.forEach(function (k) {
        if (map.hasImage(k)) return;
        var c = badge(k, 52);
        map.addImage(k, c.getContext('2d').getImageData(0, 0, 52, 52), { pixelRatio: 2 });
      });
      add('sites', { id: 'sites-icon', type: 'symbol', source: 'sites', minzoom: 8,
        layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.6, 12, 1],
          'text-field': ['step', ['zoom'], '', 11.5, ['get', 'name']], 'text-font': FONT, 'text-size': 11.5,
          'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 9 },
        paint: { 'text-color': '#1c1917', 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 1.6 } });
    },
    land: function () {
      // forest, BLM, state, anything else federal: one color each, light enough for the photo to show
      var by = function (forest, blm, state, tribal, other) {
        return ['match', ['get', 'kind'], 'National forest', forest, 'BLM land', blm,
          'State land', state, 'State park', state, 'State wildlife area', state, 'Local government land', state, 'Tribal land', tribal, other];
      };
      // BLM Idaho's records also say where land is private: kept so a tap can say so, never shaded
      var shown = function (v) { return ['case', ['==', ['get', 'kind'], 'Private land'], 0, v]; };
      add('land', { id: 'pub-fill', type: 'fill', source: 'land',
        paint: { 'fill-color': by(L.landForest, L.landBLM, L.landState, L.landTribal, L.landOther),
          'fill-opacity': shown(by(0.16, 0.24, 0.24, 0.3, 0.24)),
          'fill-antialias': false } });      // the records come in square-mile pieces: no outlines, or they draw a grid
    },
    hunting: function () {
      src('hunt_units', 2); src('hunt_areas');
      var kind = function (travel, access) { return ['match', ['get', 'kind'], 'travel', travel, access]; };
      // not drawn: it tells a tap which unit the spot is in
      add('hunting', { id: 'hunt-fill', type: 'fill', source: 'hunt_units', paint: { 'fill-opacity': 0 } });
      add('hunting', { id: 'hunt-areas-fill', type: 'fill', source: 'hunt_areas',
        paint: { 'fill-color': kind(L.huntTravel, L.huntAccess), 'fill-opacity': kind(0.2, 0.24) } });
      add('hunting', { id: 'hunt-areas-line', type: 'line', source: 'hunt_areas', layout: ROUND,
        paint: { 'line-color': kind(L.huntTravel, L.huntAccess), 'line-width': 1.5 } });
      add('hunting', { id: 'hunt-case', type: 'line', source: 'hunt_units', layout: ROUND,
        paint: { 'line-color': '#2b2118', 'line-opacity': 0.75, 'line-width': 5 } });
      add('hunting', { id: 'hunt-line', type: 'line', source: 'hunt_units', layout: ROUND,
        paint: { 'line-color': L.huntUnit, 'line-width': 3, 'line-dasharray': [2.6, 1.5] } });
      add('hunting', { id: 'hunt-label', type: 'symbol', source: 'hunt_units', minzoom: 8,
        layout: label({ 'text-field': ['case', ['in', ' elk management unit', ['get', 'name']],      // Montana: hunting districts
          ['concat', ['slice', ['get', 'name'], 0, ['index-of', ' elk management unit', ['get', 'name']]], ' hunting district ', ['to-string', ['get', 'num']]],
          ['concat', ['get', 'name'], ' unit ', ['to-string', ['get', 'num']]]],
          'text-size': 12.5, 'symbol-spacing': 520, 'text-offset': [0, 1.1] }),
        paint: { 'text-color': '#4a044e', 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 1.8 } });
    },
    burns: function () {
      src('burns');
      add('burns', { id: 'burns-fill', type: 'fill', source: 'burns',
        paint: { 'fill-color': L.burn, 'fill-opacity': 0.3 } });
      add('burns', { id: 'burns-line', type: 'line', source: 'burns', layout: ROUND,
        paint: { 'line-color': L.burn, 'line-width': 1.5 } });
      add('burns', { id: 'burns-label', type: 'symbol', source: 'burns', minzoom: 9.5,
        layout: { 'text-field': ['concat', ['get', 'name'], ' fire ', ['to-string', ['get', 'year']]], 'text-font': FONT,
          'text-size': 11.5, 'text-max-width': 8 },
        paint: { 'text-color': '#431407', 'text-halo-color': 'rgba(255,255,255,0.92)', 'text-halo-width': 1.6 } });
    },
    mines: function () {
      src('mines');
      if (!map.hasImage('mine')) {
        var c = badge('mine', 52);
        map.addImage('mine', c.getContext('2d').getImageData(0, 0, 52, 52), { pixelRatio: 2 });
      }
      add('mines', { id: 'mines-icon', type: 'symbol', source: 'mines', minzoom: 9.5,
        layout: { 'icon-image': 'mine', 'icon-allow-overlap': true,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 9.5, 0.35, 13, 0.7],
          'text-field': ['step', ['zoom'], '', 13, ['coalesce', ['get', 'name'], '']], 'text-font': FONT, 'text-size': 10.5,
          'text-offset': [0, 1], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 8 },
        paint: { 'text-color': '#1c1917', 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 1.6 } });
    },
    steep: function () {
      if (!map.getSource('steep')) {
        map.addSource('steep', { type: 'raster', tiles: [STEEP], tileSize: 512, minzoom: 11, maxzoom: 16, attribution: 'Steepness: USGS 3DEP' });
      }
      add('steep', { id: 'steep-pic', type: 'raster', source: 'steep', minzoom: 11, paint: { 'raster-opacity': 0.5 } });
    },
    snowdepth: function () {
      if (!map.getSource('snowdepth')) {
        map.addSource('snowdepth', { type: 'raster', tiles: ['again://' + SNOWDEPTH], tileSize: 512, maxzoom: 10, attribution: 'Snow depth: NOAA' });
      }
      add('snowdepth', { id: 'snowdepth-pic', type: 'raster', source: 'snowdepth', paint: { 'raster-opacity': 0.6 } });
    },
    // Only a place in the drawing order: js/radar.js puts the pictures, one layer for each moment, right under it.
    radar: function () { add('radar', { id: 'radar-anchor', type: 'background', paint: { 'background-opacity': 0 } }); },
    cell: function () {
      src('cell', 0.2);
      add('cell', { id: 'cell-fill', type: 'fill', source: 'cell', paint: { 'fill-antialias': false } });
      cellShow();
    },
    // Drawn only in 3D: js/map3d.js opens and shuts the zoom range (seen from straight above they would hide the photo).
    // The slabs of a roof must keep their common middle, so nothing may be simplified away: tolerance near zero.
    buildings: function () {
      src('buildings', 0.01);
      var on3d = !!(window.BCM.view3d && window.BCM.view3d.on());
      add('buildings', { id: 'buildings-3d', type: 'fill-extrusion', source: 'buildings', minzoom: on3d ? 13 : 24, paint: {
        'fill-extrusion-color': ['case', ['==', ['get', 'c'], 'wall'], L.building, ['get', 'c']],
        'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-vertical-gradient': false } });
      map.setLight({ anchor: 'map', position: [1.5, 200, 35], intensity: 0.14 });      // soft, or the steps of a pitched roof show as stripes
    },
    gates: function () { points('gates', 'gate', 11.5); },
    springs: function () { points('springs', 'spring', 11); },
    plss: function () {
      src('plss'); src('plss_towns');
      var ink = { 'text-color': '#4a2511', 'text-halo-color': 'rgba(255,255,255,0.9)', 'text-halo-width': 1.6 };
      add('plss', { id: 'plss-fill', type: 'fill', source: 'plss', minzoom: 10.5, paint: { 'fill-opacity': 0 } });   // answers taps
      add('plss', { id: 'plss-case', type: 'line', source: 'plss', minzoom: 10.5, paint: { 'line-color': '#4a2511', 'line-opacity': 0.7, 'line-width': 2.6 } });
      add('plss', { id: 'plss-line', type: 'line', source: 'plss', minzoom: 10.5, paint: { 'line-color': L.section, 'line-width': 1.2 } });
      add('plss', { id: 'town-case', type: 'line', source: 'plss_towns', paint: { 'line-color': '#4a2511', 'line-opacity': 0.8, 'line-width': 4 } });
      add('plss', { id: 'town-line', type: 'line', source: 'plss_towns', paint: { 'line-color': L.section, 'line-width': 2.2 } });
      add('plss', { id: 'plss-label', type: 'symbol', source: 'plss', minzoom: 11.5,
        layout: { 'text-field': ['step', ['zoom'], ['get', 'label'], 13, ['concat', ['get', 'label'], '\n', ['get', 'town']]],
          'text-font': FONT, 'text-size': 11.5 }, paint: ink });
      add('plss', { id: 'town-label', type: 'symbol', source: 'plss_towns', maxzoom: 11.5,
        layout: { 'text-field': ['get', 'label'], 'text-font': FONT, 'text-size': 12 }, paint: ink });
    },
    snow: function () {
      src('snow_trails');
      var w = ['interpolate', ['linear'], ['zoom'], 9, 1.4, 13, 2.8, 17, 4.4];
      add('snow', { id: 'snow-back', type: 'line', source: 'snow_trails', layout: ROUND,
        paint: { 'line-color': '#fff', 'line-opacity': 0.8, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 3, 13, 5.6, 17, 8.8] } });
      add('snow', { id: 'snow-line', type: 'line', source: 'snow_trails', layout: ROUND,
        paint: { 'line-color': L.trailSnow, 'line-width': w, 'line-dasharray': [2.6, 1.5] } });
      add('snow', { id: 'snow-label', type: 'symbol', source: 'snow_trails', minzoom: 11.5, filter: ['has', 'name'],
        layout: label({ 'text-field': ['get', 'name'] }),
        paint: { 'text-color': '#1e3a8a', 'text-halo-color': 'rgba(255,255,255,0.92)', 'text-halo-width': 1.6 } });
    },
    ski: function () {
      src('ski_runs'); src('ski_lifts');
      var w = function (k) { return ['interpolate', ['linear'], ['zoom'], 10, 0.8 * k, 13, 2.2 * k, 17, 4.4 * k]; };
      add('ski', { id: 'ski-case', type: 'line', source: 'ski_runs', minzoom: 10, layout: ROUND,
        paint: { 'line-color': ['match', ['get', 'color'], 'expert', '#2b2118', '#ffffff'], 'line-opacity': 0.85, 'line-width': w(1.8) } });
      add('ski', { id: 'ski-runs', type: 'line', source: 'ski_runs', minzoom: 10, layout: ROUND,
        paint: { 'line-color': ['match', ['get', 'color'], 'green', L.skiEasy, 'blue', L.skiMore, 'expert', L.skiExpert, L.skiMost], 'line-width': w(1) } });
      add('ski', { id: 'ski-lift-case', type: 'line', source: 'ski_lifts', minzoom: 10, paint: { 'line-color': '#fff', 'line-opacity': 0.9, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3.5, 12, 7] } });
      add('ski', { id: 'ski-lifts', type: 'line', source: 'ski_lifts', minzoom: 10, paint: { 'line-color': L.skiLift, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2, 12, 4] } });          // a lift: a plain red line of one width, with chairs on it; a run has arrows that point downhill
      ['light', 'dark'].forEach(function (k) {
        if (map.hasImage('run-' + k)) return;
        var c = document.createElement('canvas'), g = c.getContext('2d');
        c.width = c.height = 40;
        g.beginPath(); g.moveTo(35, 20); g.lineTo(8, 6); g.lineTo(15, 20); g.lineTo(8, 34); g.closePath(); g.lineJoin = 'round';
        g.strokeStyle = k === 'light' ? '#1c1917' : '#fff'; g.lineWidth = 5; g.stroke();
        g.fillStyle = k === 'light' ? '#fff' : '#1c1917'; g.fill();
        map.addImage('run-' + k, g.getImageData(0, 0, 40, 40), { pixelRatio: 2 });
      });
      add('ski', { id: 'ski-arrows', type: 'symbol', source: 'ski_runs', minzoom: 12.5, filter: ['>=', ['coalesce', ['get', 'drop_ft'], 0], 20],
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 220, 'icon-image': ['match', ['get', 'color'], 'expert', 'run-dark', 'run-light'],
          'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 12.5, 0.5, 15, 0.85, 17, 1.1] } });
      // along each chairlift: a chair with as many riders on it as it carries (tools/import_ski.py draws the same one for the 3D ski map)
      [1, 2, 3, 4, 6, 8].forEach(function (n) {
        if (map.hasImage('chair-' + n)) return;
        var c = document.createElement('canvas'), g = c.getContext('2d'), wide = 13 * n + 11, i;
        c.width = wide * 2; c.height = 80; g.scale(2, 2);
        g.beginPath(); g.roundRect(1.25, 1.25, wide - 2.5, 37.5, 6); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = L.skiLift.color || L.skiLift; g.lineWidth = 2.5; g.stroke();
        g.lineWidth = 2.4; g.beginPath(); g.moveTo(wide / 2, 2); g.lineTo(wide / 2, 9); g.rect(5, 9, wide - 10, 23); g.stroke();
        g.fillStyle = '#18222b'; g.beginPath();
        for (i = 0; i < n; i++) { g.moveTo(15.9 + 13 * i, 16); g.arc(12 + 13 * i, 16, 3.9, 0, 7); g.roundRect(7.5 + 13 * i, 20.8, 9, 10, 3); }
        g.fill();
        map.addImage('chair-' + n, g.getImageData(0, 0, wide * 2, 80), { pixelRatio: 2 });
      });
      add('ski', { id: 'ski-chairs', type: 'symbol', source: 'ski_lifts', minzoom: 11.5, filter: ['in', '-person chair', ['get', 'type']],
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 150, 'icon-allow-overlap': true, 'icon-padding': 0, 'icon-rotation-alignment': 'viewport',
          'icon-image': ['concat', 'chair-', ['slice', ['get', 'type'], ['-', ['index-of', '-person chair', ['get', 'type']], 1], ['index-of', '-person chair', ['get', 'type']]]],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 11.5, 0.36, 13, 0.55, 15, 0.8, 17, 1] } });
      add('ski', { id: 'ski-lift-label', type: 'symbol', source: 'ski_lifts', minzoom: 12.8, filter: ['has', 'name'],
        layout: label({ 'text-field': ['concat', 'Lift: ', ['get', 'name']], 'text-size': 12, 'text-offset': [0, -1.1], 'symbol-spacing': 420 }),
        paint: { 'text-color': '#a30d18', 'text-halo-color': 'rgba(255,255,255,0.97)', 'text-halo-width': 2 } });
      add('ski', { id: 'ski-label', type: 'symbol', source: 'ski_runs', minzoom: 13.5, filter: ['has', 'name'],
        layout: label({ 'text-field': ['get', 'name'] }),
        paint: { 'text-color': '#111827', 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 1.6 } });
      if (!map.getSource('ski_areas')) {        // the badge shows from far out, before the area's files load
        map.addSource('ski_areas', { type: 'geojson', data: { type: 'FeatureCollection', features: SKI.map(function (s) {
          return { type: 'Feature', properties: { name: s.name + ' ski area', id: s.id },
            geometry: { type: 'Point', coordinates: [(s.box[0] + s.box[2]) / 2, (s.box[1] + s.box[3]) / 2] } };
        }) } });
        var c = badge('skiArea', 52);
        map.addImage('skiArea', c.getContext('2d').getImageData(0, 0, 52, 52), { pixelRatio: 2 });
      }
      add('ski', { id: 'ski-icon', type: 'symbol', source: 'ski_areas',
        layout: { 'icon-image': 'skiArea', 'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.8, 12, 1.2],
          'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12.5, 'text-offset': [0, 1.4], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 9 },
        paint: { 'text-color': L.skiArea, 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 1.8 } });
    },
    wilderness: function () {
      src('wilderness');
      add('wilderness', { id: 'wild-fill', type: 'fill', source: 'wilderness',
        paint: { 'fill-color': L.wilderness, 'fill-opacity': 0.28 } });
      add('wilderness', { id: 'wild-line', type: 'line', source: 'wilderness', layout: ROUND,
        paint: { 'line-color': L.wilderness, 'line-width': 2.5, 'line-dasharray': [5, 2, 1, 2] } });
    },
    roads: function () {
      src('roads_added');
      var color = ['match', ['get', 'kind'], 'closed', L.roadClosed, 'unclear', L.roadUnclear, 'open', L.roadOpen, 'main', L.roadMain, L.roadOther];
      var width = ['interpolate', ['linear'], ['zoom'], 9, 0.5, 12, 1.2, 15, 2.6, 18, 5];
      var mainWidth = ['interpolate', ['linear'], ['zoom'], 8, 1.2, 12, 2.8, 15, 5, 18, 9];
      add('roads', { id: 'roads-case', type: 'line', source: 'roads_added', minzoom: 11, layout: ROUND,
        filter: ['!=', ['get', 'kind'], 'main'], paint: { 'line-color': '#2b2118',
          // Dark edges only: nothing dark lies under the road itself.
          'line-opacity': 0.7, 'line-gap-width': width, 'line-width': 0.8 } });
      add('roads', { id: 'roads-solid', type: 'line', source: 'roads_added', layout: ROUND,
        filter: ['in', ['get', 'kind'], ['literal', ['open', 'other']]],
        paint: { 'line-color': color, 'line-width': width, 'line-opacity': SEE } });
      add('roads', { id: 'roads-main-case', type: 'line', source: 'roads_added', layout: ROUND,
        filter: ['==', ['get', 'kind'], 'main'], paint: { 'line-color': '#2b2118',
          'line-opacity': 0.8, 'line-width': 1, 'line-gap-width': mainWidth } });
      add('roads', { id: 'roads-main', type: 'line', source: 'roads_added', layout: ROUND,
        filter: ['==', ['get', 'kind'], 'main'], paint: { 'line-color': L.roadMain,
          'line-opacity': SEE, 'line-width': mainWidth } });
      add('roads', { id: 'roads-dash', type: 'line', source: 'roads_added',
        filter: ['in', ['get', 'kind'], ['literal', ['closed', 'unclear']]],
        paint: { 'line-color': color, 'line-width': width, 'line-opacity': SEE_DASH, 'line-dasharray': [3, 1.5] } });
      add('roads', { id: 'roads-label', type: 'symbol', source: 'roads_added', minzoom: 13.5,
        filter: ['has', 'id'], layout: label({ 'text-field': ['get', 'id'], 'text-size': 10 }), paint: HALO });
      add('roads', { id: 'streets-label', type: 'symbol', source: 'roads_added', minzoom: 14.5,
        filter: ['has', 'name'],
        layout: label({ 'text-field': ['get', 'name'], 'text-size': 10, 'text-offset': [0, 0] }), paint: HALO });
    },
    mvum: function () {
      src('mvum_roads'); src('mvum_trails');
      var rc = ['match', ['get', 'symbol'], ['3', '4'], L.mvumHighway, ['11', '12'], L.mvumSpecial, L.mvumAll];
      var tc = ['match', ['get', 'symbol'], ['5', '6'], L.mvumAll, ['7', '8', '16', '17'], L.mvumTrail50, ['9', '10'], L.mvumMoto, L.mvumSpecial];
      var w = ['interpolate', ['linear'], ['zoom'], 9, 1.2, 12, 2.4, 15, 4, 18, 7];
      var yes = ['==', ['get', 'seasonal'], true], no = ['!=', ['get', 'seasonal'], true];
      [['mvum_roads', rc, 'mvr'], ['mvum_trails', tc, 'mvt']].forEach(function (d) {
        add('mvum', { id: d[2] + '-case', type: 'line', source: d[0], layout: ROUND,
          paint: { 'line-color': '#241a10', 'line-opacity': 0.65, 'line-gap-width': w, 'line-width': 0.8 } });
        add('mvum', { id: d[2] + '-solid', type: 'line', source: d[0], layout: ROUND, filter: no,
          paint: { 'line-color': d[1], 'line-width': w, 'line-opacity': SEE } });
        add('mvum', { id: d[2] + '-dash', type: 'line', source: d[0], filter: yes,
          paint: { 'line-color': d[1], 'line-width': w, 'line-opacity': SEE_DASH, 'line-dasharray': [2.5, 1.5] } });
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
      var motor = ['all', ['==', ['get', 'motor'], true], ['!', wild]];
      add('trails', { id: 'trails-case', type: 'line', source: 'trails', layout: ROUND,
        paint: { 'line-color': '#ffffff', 'line-opacity': 0.8,
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.6, 13, 3.6, 17, 6.5] } });
      add('trails', { id: 'trails-other', type: 'line', source: 'trails', filter: ['all', ['!', wild], ['!', motor]],
        paint: { 'line-color': L.trailOther, 'line-dasharray': [3, 1.6],
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 13, 1.8, 17, 3.2] } });
      add('trails', { id: 'trails-motor', type: 'line', source: 'trails', filter: motor, layout: ROUND,
        paint: { 'line-color': L.trailMotor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.1, 13, 2.4, 17, 4] } });
      add('trails', { id: 'trails-wild', type: 'line', source: 'trails', filter: wild, layout: ROUND,
        paint: { 'line-color': L.trailWilderness,
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.3, 13, 2.8, 17, 4.6] } });
      add('trails', { id: 'trails-label', type: 'symbol', source: 'trails', minzoom: 12,
        filter: ['has', 'name'], layout: label({ 'text-field': ['get', 'name'] }),
        paint: { 'text-color': '#0b5c1c', 'text-halo-color': 'rgba(255,255,255,0.92)', 'text-halo-width': 1.6 } });
    }
  };
  // Small badges from OpenStreetMap: gates and springs.
  function points(name, icon, from) {
    src(name);
    if (!map.hasImage(icon)) {
      var c = badge(icon, 52);
      map.addImage(icon, c.getContext('2d').getImageData(0, 0, 52, 52), { pixelRatio: 2 });
    }
    add(name, { id: name + '-icon', type: 'symbol', source: name, minzoom: from,
      layout: { 'icon-image': icon, 'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], from, 0.4, 15, 0.75],
        'text-field': ['step', ['zoom'], '', 13, ['coalesce', ['get', 'name'], '']], 'text-font': FONT, 'text-size': 10.5,
        'text-offset': [0, 1], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 8 },
      paint: { 'text-color': '#1c1917', 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 1.6 } });
  }

  // Drawing order, bottom to top.
  var ORDER = ['snowdepth', 'steep', 'land', 'burns', 'cell', 'radar', 'plss', 'lots', 'wilderness', 'hunting', 'water', 'roads', 'mvum', 'snow', 'ski', 'trails', 'springs', 'gates', 'buildings', 'mines', 'sites'];

  // Cell coverage: for each carrier 2 = also in a moving vehicle, 1 = outdoors only, absent = nothing reported (tools/build_cell.py).
  var CELL = { v: 'Verizon', a: 'AT&T', t: 'T-Mobile' };
  function cellLevel() {
    var who = store.get('cell-who'), of = function (c) { return ['coalesce', ['get', c], 0]; };
    return CELL[who] ? of(who) : ['max', of('v'), of('a'), of('t')];
  }
  function cellShow() {
    if (!map.getLayer('cell-fill')) return;
    var level = cellLevel();
    window.BCM.limit('cell', 'cell-fill', ['>', level, 0]);
    if (window.BCM.layers) { window.BCM.layers.apply(); window.BCM.layers.changed(); }
    map.setPaintProperty('cell-fill', 'fill-color', ['case', ['>=', level, 2], LEGEND.cell2.color, LEGEND.cell1.color]);
    map.setPaintProperty('cell-fill', 'fill-opacity', 0.38);
  }
  function inside(rings, x, y) {
    var is = false;
    rings.forEach(function (r) {
      for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
        if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) is = !is;
      }
    });
    return is;
  }
  // States no coverage file was loaded for: there an empty map means "no data", never "no signal". Border areas count for both their states.
  function cellGap(list) {
    var have = {};
    AREAS.forEach(function (a) { if (a.files.indexOf('cell') >= 0) have[(a.states || [])[0]] = 1; });
    var out = {};
    list.forEach(function (a) { (a.states || []).forEach(function (c) { if (!have[c]) out[stateNames[c] || c] = 1; }); });
    return Object.keys(out).sort().join(', ');
  }
  function cellWords() {
    var el = $('cell-source');
    if (!el || !AREAS) return;
    var b = map.getBounds(), seen = AREAS.filter(function (a) { return b.getEast() > a.box[0] && b.getWest() < a.box[2] && b.getNorth() > a.box[1] && b.getSouth() < a.box[3]; });
    var gap = cellGap(seen), some = seen.some(function (a) { return a.files.indexOf('cell') >= 0 && got[a.id + '/cell'] !== 'here'; });
    el.textContent = 'What carriers report · 4G data' + (gap ? ' · No data yet for ' + gap : '') + (some ? ' · Not all loaded: zoom in' : '');
  }
  map.on('moveend', cellWords);
  map.on('idle', cellWords);                    // files that came in since
  document.addEventListener('bcm:layers', cellWords);
  // What the carriers report at a spot, in words. "Not loaded" and "none reported" must never look the same.
  function cellAt(at) {
    var g = GROUPS.filter(function (x) { return x.id === 'cell'; })[0];
    if (!g.on || !AREAS) return '';
    var here = AREAS.filter(function (a) { return a.files.indexOf('cell') >= 0 && at.lng >= a.box[0] && at.lng <= a.box[2] && at.lat >= a.box[1] && at.lat <= a.box[3]; });
    if (!here.length) return 'no data for this place yet, so unknown';
    if (!here.some(function (a) { return got[a.id + '/cell'] === 'here'; })) return 'not loaded yet, so unknown';
    var f = ((held.cell && held.cell.features) || []).filter(function (x) { return x.geometry.coordinates.some(function (p) { return inside(p, at.lng, at.lat); }); })[0];
    var p = f ? f.properties : {};
    var has = Object.keys(CELL).filter(function (c) { return p[c]; });
    var gap = cellGap(here);
    if (!has.length) return gap ? 'unknown here: no data yet for ' + gap : 'none reported';
    return has.map(function (c) { return CELL[c] + (p[c] === 2 ? '' : ' (outdoors only)'); }).join(', ') + '. Reported by the carriers, not measured.';
  }

  function setGroup(id, on) {
    if (on && failed[id]) {
      failed[id] = false;
      markFailed(id, false);
      Object.keys(got).forEach(function (k) { if (got[k] === 'failed') delete got[k]; });
      if (AREAS) fill(); else loadAreas();
    }
    if (on && !loaded[id]) {
      // Keep the drawing order even when a layer is switched on late.
      var before;
      for (var i = ORDER.indexOf(id) + 1; i < ORDER.length && !before; i++) {
        if (loaded[ORDER[i]]) before = groupLayers[ORDER[i]][0];
      }
      insertBefore = before;
      builders[id]();
      insertBefore = undefined;
      loaded[id] = true;
      if (window.BCM && window.BCM.layers) window.BCM.layers.apply();      // js/layers.js: parts that are switched off
    }
    (groupLayers[id] || []).forEach(function (lid) {
      map.setLayoutProperty(lid, 'visibility', on ? 'visible' : 'none');
    });
    if (id === 'radar' && window.BCM && window.BCM.radar) window.BCM.radar.turn(on);
    // A layer that is switched off stops loading for new areas; 'land' stays, because it answers taps.
    SOURCES[id].forEach(function (n) { if (on || n === 'land') wanted[n] = true; else delete wanted[n]; });
    if (on) fill();
  }

  var ready = false;   // true once the style is in; switches used before that are applied then
  map.once('style.load', function () {
    // style.load, not load: slow map pictures must not hold up the layers or switches.
    ready = true;
    applyBase();
    if (satErrors >= 6) useBackupImagery();
    // Who manages the public land. This copy is not drawn: it answers a tap even when the shading is off.
    loadAreas();
    map.on('moveend', fill);
    src('land', 2);
    map.addLayer({ id: 'land-fill', type: 'fill', source: 'land', paint: { 'fill-opacity': 0 } });
    ORDER.forEach(function (id) {
      var g = GROUPS.filter(function (x) { return x.id === id; })[0];
      if (g.on) setGroup(id, true);
    });
  });

  // ---- Base map switch -------------------------------------------------------
  var satErrors = 0, satFallback = false, backupErrors = 0;
  // The map library hides "not found" answers, so ask for one small picture of the town first.
  var satChecked = false;
  function checkImagery() {
    if (satChecked || satFallback) return;
    satChecked = true;
    probeImagery(1);
  }
  function probeImagery(triesLeft) {
    var probe = new Image(), settled = false;
    function done(ok) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ok) return;
      if (navigator.onLine === false) { satChecked = false; return; }   // no signal says nothing about the server
      if (triesLeft > 0) probeImagery(triesLeft - 1); else useBackupImagery();
    }
    var timer = setTimeout(function () { done(false); }, 15000);
    probe.crossOrigin = 'anonymous';
    probe.onload = function () { done(true); };
    probe.onerror = function () { done(false); };
    probe.src = OSIP.replace('{bbox-epsg-3857}', '-13182000,5592600,-13181500,5593100').replace('512,512', '64,64');
  }
  function applyBase() {
    if (base === 'sat') checkImagery();
    map.setLayoutProperty('topo', 'visibility', base === 'topo' ? 'visible' : 'none');
    ['satquick', 'naip', 'naip2', 'naip3', 'ada', 'sat'].forEach(function (id) {
      map.setLayoutProperty(id, 'visibility', base === 'sat' && (!/^naip/.test(id) || /sharp|backup/.test(naipState)) ? 'visible' : 'none');
    });
    askNaip();
  }
  function setBase(which) {
    base = which;
    store.set('base', which);
    if (ready) applyBase();
    $('base-topo').setAttribute('aria-pressed', String(which === 'topo'));
    $('base-sat').setAttribute('aria-pressed', String(which === 'sat'));
  }
  $('base-topo').addEventListener('click', function () { setBase('topo'); });
  $('base-sat').addEventListener('click', function () { setBase('sat'); });
  $('base-topo').setAttribute('aria-pressed', String(base === 'topo'));
  $('base-sat').setAttribute('aria-pressed', String(base === 'sat'));

  function firstOverlay() {
    for (var i = 0; i < ORDER.length; i++) if (loaded[ORDER[i]]) return groupLayers[ORDER[i]][0];
  }
  function useBackupImagery() {
    if (satFallback) return;
    satFallback = true;
    map.removeLayer('sat');
    map.removeSource('sat');
    map.addSource('sat', { type: 'raster', tiles: [USGS_SAT], tileSize: 256, maxzoom: 16,
      attribution: 'Imagery: USGS The National Map' });
    map.addLayer({ id: 'sat', type: 'raster', source: 'sat',
      layout: { visibility: base === 'sat' ? 'visible' : 'none' } }, 'naip');   // under the Idaho photo
    showToast('Oregon 2024 imagery is not answering. Showing lower-detail USGS imagery instead.');
  }
  // Idaho's sharp photo: the 2025 federal one, 1 ft a pixel, from Microsoft's Planetary Computer (open, no key, no account).
  // Its server first hands out a number for "the newest photo everywhere"; the pieces are then asked for with that number.
  // Asked only when Idaho is on screen and zoomed in. No number, or pieces that keep failing: the USGS copy, about 2 ft.
  var naipState = '', naipAsked = 0, naipErrors = 0;
  function naipInView() {
    if (base !== 'sat' || map.getZoom() < 12) return false;
    var b = map.getBounds();
    return [IDAHO, NEVADA, WASHINGTON].some(function (r) { return b.getEast() > r[0] && b.getWest() < r[2] && b.getNorth() > r[1] && b.getSouth() < r[3]; });
  }
  function showNaip(state, number) {
    var again = !!naipNumber || naipState === 'backup';
    naipState = state; naipNumber = number; naipErrors = 0;
    if (again) ['naip', 'naip2', 'naip3'].forEach(function (id) { map.getSource(id).setTiles([NAIPS]); });       // pieces asked for before are asked for again
    applyBase();
  }
  function askNaip() {
    if (!ready || naipState === 'asking' || naipState === 'sharp' || Date.now() - naipAsked < 60000 || !naipInView()) return;
    var had = naipState;
    naipState = 'asking'; naipAsked = Date.now();
    var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 12000);
    fetch(SHARP + 'register', { method: 'POST', credentials: 'omit', signal: stop.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ collections: ['naip'], 'filter-lang': 'cql2-json', sortby: [{ field: 'datetime', direction: 'desc' }],
        filter: { op: '>=', args: [{ property: 'datetime' }, '2023-01-01T00:00:00Z'] } })
    }).then(function (r) { if (!r.ok) throw new Error('photo ' + r.status); return r.json(); }).then(function (d) {
      clearTimeout(timer);
      if (!/^[\w.-]+$/.test(d.searchid || '')) throw new Error('photo: no number');
      if (had === 'backup') naipState = had;
      showNaip('sharp', d.searchid);
    }).catch(function () {
      clearTimeout(timer);
      if (had === 'backup') naipState = had; else showNaip('backup', '');
    });
  }
  map.on('moveend', askNaip);
  var steepErrors = 0, snowErrors = 0;
  map.on('error', function (e) {
    var id = e && e.sourceId;
    if (/^naip/.test(id)) { if (++naipErrors === 3 && naipState === 'sharp') { naipAsked = Date.now(); showNaip('backup', ''); } return; }
    if (id === 'ada') return;                 // the 1 ft photo under it stays
    if (id === 'steep') { if (++steepErrors === 6) showToast('The steepness shading is not loading right now. Check your signal, or try again later.', true); return; }
    if (id === 'snowdepth') { if (++snowErrors === 1) showToast('The snow depth is not loading right now: no color does not mean no snow. Check your signal, or try again later.', true); return; }
    if (id === 'sat') {
      // If the Oregon imagery server keeps failing, fall back to USGS imagery.
      if (!satFallback) { if (++satErrors >= 6 && ready) useBackupImagery(); }
      else if (++backupErrors === 6) showToast('Satellite pictures are not loading. Try Topo, or check your signal.', true);
      return;
    }
    GROUPS.forEach(function (g) {
      if (SOURCES[g.id].indexOf(id) < 0) return;
      failed[g.id] = true;
      markFailed(g.id, true);
      showToast('"' + g.label + '" did not load, so the map is missing it. Open Layers, switch it off and on to try again.', true);
    });
    if (window.console && e && e.error) console.warn(e.error);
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
  var hasFix = false, following = false;
  var opening = false;                        // looking by ourselves as the map opens: a no, or no signal, is not worth a message
  function locateState(text, busy) {
    locateText.textContent = text;
    locateBtn.classList.toggle('busy', !!busy);
    locateBtn.setAttribute('aria-pressed', String(following));
  }
  // Panning away and stopping send the same event. Only the control's own state (MapLibre is pinned) tells them apart.
  function trackingOff() { return geo._watchState === 'OFF'; }
  function stopTracking() {
    for (var i = 0; i < 3 && !trackingOff(); i++) geo.trigger();
    locateOff();
  }
  function locateOff() {
    clearTimeout(locateTimer);
    hasFix = false; following = false;
    locateState('My location', false);
  }
  locateBtn.addEventListener('click', function () {
    if (opening && following && !hasFix) { opening = false; return; }      // already looking: now it was asked for, so say how it goes
    opening = false;
    if (!('geolocation' in navigator)) {
      showToast('This browser cannot share a location.', true);
      return;
    }
    // trigger() switches between off, following, and re-centering; the events below report which.
    if (!geo.trigger()) showToast('Location is not ready yet. Wait a moment and tap again.', true);
    else if (trackingOff()) locateOff();   // a full stop: the next start needs a fresh fix
  });
  geo.on('trackuserlocationstart', function () {
    following = true;
    if (hasFix) { locateState('Following me', false); return; }
    locateState('Finding you…', true);
    clearTimeout(locateTimer);
    locateTimer = setTimeout(function () {
      if (hasFix || !following) return;
      geo.trigger();   // stop waiting, so the next tap starts fresh
      locateOff();
      if (opening) { opening = false; return; }
      showToast('No location yet. Check that location is switched on for your browser, then try again.', true);
    }, 30000);
  });
  geo.on('geolocate', function () {
    clearTimeout(locateTimer);
    hasFix = true;
    opening = false;
    if (following) locateState('Following me', false);
  });
  // Fires when the visitor pans away (still tracking) and when tracking is switched off.
  geo.on('trackuserlocationend', function () {
    clearTimeout(locateTimer);
    following = false;
    locateState('My location', false);
  });
  geo.on('outofmaxbounds', function () {
    setTimeout(stopTracking, 0);   // after the control has finished handling this position
    if (!opening) showToast('You are outside the area this map covers.');
    else if (!EMBED) showToast('You are outside the area this map covers. Tap the place name at the top to pick a place.');
    opening = false;
  });
  geo.on('error', function (err) {
    if (opening && !hasFix) {
      if (following && !(err && err.code === 1)) geo.trigger();
      opening = false;
      locateOff();
      return;
    }
    if (err && err.code === 1) {
      locateOff();
      showToast('Location is blocked. Allow location for this site in your browser settings, then try again.', true);
    } else if (hasFix) {
      // Lost the signal for a moment: the phone keeps trying by itself.
      if (!document.getElementById('trip-bar') || document.getElementById('trip-bar').hidden) showToast('Lost your location for a moment. Still looking.', true);     // on a trip its card says how old the position is
    } else {
      if (following) geo.trigger();   // leave the error state, so the next tap starts fresh
      locateOff();
      showToast('Could not find your location. Try again where you have a clear view of the sky.', true);
    }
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
  var NO = 'not allowed', WIDTH50 = ['7', '8', '16', '17'];       // the MVUM's route types for vehicles 50 inches wide or less
  function dates(d) { return d === '01/01-12/31' ? 'all year' : d ? d.replace(/-/g, ' to ').replace(/,/g, ' and ') : NO; }
  function machine(parent, icon, k, v) {     // a line with the machine's picture, the same one as in "What are you driving?"
    row(parent, k, v);
    var p = parent.lastChild, words = document.createElement('span');
    while (p.firstChild) words.appendChild(p.firstChild);
    p.appendChild(words);
    p.className = v.indexOf('not ') === 0 ? 'machine machine-no' : 'machine';
    p.dataset.icon = icon;
  }
  var ROAD_KIND = { main: LEGEND.roadMain.label, open: LEGEND.roadOpen.label, closed: LEGEND.roadClosed.label,
    unclear: LEGEND.roadUnclear.label, other: LEGEND.roadOther.label };
  function describe(f, land) {
    var p = f.properties || {}, el = document.createElement('div');
    el.className = 'pop';
    var h = document.createElement('h3');
    el.appendChild(h);
    var s = f.layer.source;
    if (s === 'mvum_roads' || s === 'mvum_trails') {
      h.textContent = (s === 'mvum_roads' ? 'MVUM road ' : 'MVUM trail ') + (p.name || p.id || '');
      row(el, 'Number', p.name ? p.id : '');
      row(el, 'Rule', p.rule);
      machine(el, 'jeep', 'Jeeps, cars and trucks', dates(p.car));
      // The records have no word for UTVs. The owner's rule: a 50 inch limit holds for them too; with no width given they go where ATVs go.
      machine(el, 'utv', 'UTVs', !p.atv ? NO : WIDTH50.indexOf(p.symbol) >= 0 ? (p.atv === '01/01-12/31' ? '' : dates(p.atv) + ', ') + 'only 50 inches wide or less' : dates(p.atv));
      machine(el, 'atv', 'ATVs', dates(p.atv));
      machine(el, 'moto', 'Motorcycles', dates(p.motorcycle));
      row(el, 'Note', 'The printed Forest Service motor vehicle use map is the legal authority.');
    } else if (s === 'trails') {
      h.textContent = p.name || 'Trail';
      row(el, 'Use', LEGEND[p.wilderness ? 'trailWilderness' : p.motor ? 'trailMotor' : 'trailOther'].label);
      if (p.rating) row(el, 'BLM rating', p.rating);
      row(el, (p.by ? 'State' : 'BLM') + ' lists it as', p.use);
      if (p.motor && p.use) {
        machine(el, 'utv', 'UTVs', p.use === 'UTV trail' ? 'listed' : p.use === 'ATV trail' ? 'not listed, ask about width' : 'not listed');
        machine(el, 'atv', 'ATVs', p.use === 'UTV trail' || p.use === 'ATV trail' ? 'listed' : 'not listed');
        machine(el, 'moto', 'Motorcycles', 'listed');
      }
      row(el, 'Limit', p.note);
      if (p.by) row(el, 'Source', p.by + '. For information only: it does not prove the trail is open.');
      if (p.motor) row(el, 'Note', 'Ask the ' + (p.by ? 'land manager' : 'BLM office') + ' for current rules, seasons and vehicle width.');
    } else if (s === 'roads_added') {
      h.textContent = p.name || (p.id ? 'Road ' + p.id : 'Road');
      row(el, 'Status', ROAD_KIND[p.kind] || ROAD_KIND.other);
      row(el, 'Limit', p.note);
    } else if (s === 'tax_lots') {
      h.textContent = 'Private property';
      row(el, 'Note', 'Lines are approximate, not a survey.');
    } else if (s === 'wilderness') {
      h.textContent = p.name || 'Wilderness';
      row(el, 'Land', land && land.properties.name);
      row(el, 'Rule', 'No motor vehicles or bicycles.');
    } else if (s === 'creeks' || s === 'lakes') {
      h.textContent = p.name || (s === 'lakes' ? 'Lake or pond' : 'Creek');
      row(el, 'Water', s === 'lakes' ? 'Lake, pond or reservoir' : 'Creek or river');
    } else if (s === 'sites') {
      h.textContent = p.name;
      row(el, 'What', LEGEND[p.icon] && LEGEND[p.icon].label);
      row(el, 'Status', p.status);
      row(el, 'Boats', p.boat);
      row(el, 'On', p.on);
      row(el, 'Season', p.season);
      row(el, 'Nearest motor trail', p.motor && p.motor + '. That does not mean you may ride from here: ask first.');
      row(el, 'Fee', p.fee);
      row(el, 'Toilets', p.toilets);
      row(el, 'Water', p.water);
      [['url', /^https:\/\/www\.blm\.gov\//.test(p.url || '') ? 'BLM page' : 'Forest Service page'], ['reserve', 'Reserve at recreation.gov']].forEach(function (d) {
        if (!p[d[0]] || !/^https:\/\/www\.(fs\.usda|recreation|blm)\.gov\//.test(p[d[0]])) return;
        var a = document.createElement('a');
        a.href = p[d[0]]; a.textContent = d[1]; a.rel = 'noopener'; a.target = '_blank'; a.className = 'site-link';
        el.appendChild(a);
      });
      row(el, 'Note', p.note || 'From Forest Service records. Seasons, fees and closures change: check before you go.');
    } else if (s === 'burns') {
      h.textContent = (p.name || 'Unnamed') + ' fire, ' + p.year;
      row(el, 'Burned', p.acres ? Number(p.acres).toLocaleString('en-US') + ' acres in all' : '');
      row(el, 'Note', 'From the interagency fire history. Burned forest has dead trees that fall: take care in wind.');
    } else if (s === 'hunt_areas') {
      h.textContent = p.name || 'Hunting area';
      row(el, 'What', /motorized hunting rule/.test(p.name) ? 'In these dates big game hunters may use motor vehicles only on open, established roads fit for full-sized cars. There are exceptions. It is not a road closure.' : LEGEND[p.kind === 'travel' ? 'huntTravel' : 'huntAccess'].label);
      row(el, 'Area number', p.num);
      row(el, 'Note', 'For reference only. Dates and rules are in the state regulations: Oregon Department of Fish and Wildlife, Idaho Fish and Game, Montana Fish, Wildlife & Parks, Nevada Department of Wildlife, or Washington Department of Fish and Wildlife.');
    } else if (s === 'gates') {
      h.textContent = p.name || p.kind;
      row(el, 'What', p.name ? p.kind : '');
      row(el, 'Access', p.state);
      row(el, 'Note', 'From OpenStreetMap volunteers. It may be open, locked or gone: obey what is posted.');
    } else if (s === 'springs') {
      h.textContent = p.name || 'Spring';
      row(el, 'Note', 'From USGS records. It can be dry, and the water is not tested: treat it before drinking.');
    } else if (s === 'mines') {
      h.textContent = p.name || p.kind;
      row(el, 'What', p.name ? p.kind : '');
      row(el, 'Mined for', p.ore);
      if (p.url && /^https:\/\/mrdata\.usgs\.gov\//.test(p.url)) {
        var m = document.createElement('a');
        m.href = p.url; m.textContent = 'USGS record'; m.rel = 'noopener'; m.target = '_blank'; m.className = 'site-link';
        el.appendChild(m);
      }
      row(el, 'Warning', 'Old mines are dangerous: stay out of shafts, tunnels and buildings. The spot can be hundreds of feet off, and it may be a private claim.');
    } else if (s === 'ski_areas') {
      h.textContent = p.name;
      el.setAttribute('data-ski', p.id);
      row(el, 'Note', 'Unofficial. Runs and lifts open and close daily: follow ski patrol, ropes and signs.');
    } else if (s === 'ski_runs' || s === 'ski_lifts') {
      h.textContent = p.name || (s === 'ski_runs' ? 'Ski run' : 'Ski lift');
      row(el, 'What', s === 'ski_lifts' ? p.type : LEGEND[{ green: 'skiEasy', blue: 'skiMore', expert: 'skiExpert' }[p.color] || 'skiMost'].label);
      row(el, 'Drop', p.drop_ft ? Number(p.drop_ft).toLocaleString('en-US') + ' ft over ' + (p.length_ft / 5280).toFixed(1) + ' miles' : '');
      row(el, 'Note', p.resort + ', unofficial. Follow ski patrol, ropes and signs.');
    } else if (s === 'snow_trails') {
      h.textContent = p.name || 'Snowmobile trail';
      row(el, 'Number', p.id);
      row(el, 'Use', LEGEND.trailSnow.label);
      row(el, 'Note', 'Grooming, snow depth and closures are not shown. Ask the ranger district.');
    } else if (s === 'land') {
      h.textContent = p.name || p.kind;
      if (p.name && String(p.name).toLowerCase().indexOf(String(p.kind).toLowerCase()) < 0) row(el, 'Land', p.kind);
      if (p.kind === 'Military land') row(el, 'Warning', 'Access is limited and can be dangerous (live firing). Stay out unless the installation says it is open, and obey what is posted.');
      if (p.kind === 'Tribal land') row(el, 'Access', 'The tribe’s rules apply here, and a state license may not be enough. Get the tribe’s permission before you enter, camp, hunt, fish or ride: ask the tribal office.');
      var source = document.createElement('p');
      source.textContent = 'BLM records or, in Montana, the State Library and, in Washington, the Department of Natural Resources · Boundaries are approximate';
      el.appendChild(source);
    } else if (s === 'none') {
      h.textContent = 'Public land';
      row(el, 'Note', 'The county lists this lot as public. The records here do not say who manages it.');
    } else { return null; }
    return el;
  }
  var TAP = ['ski-icon', 'sites-icon', 'mines-icon', 'gates-icon', 'springs-icon', 'ride-roads', 'ride-trails', 'ride-blm', 'ride-unsure', 'mvr-solid', 'mvr-dash', 'mvt-solid', 'mvt-dash', 'trails-motor', 'trails-wild', 'trails-other', 'snow-line', 'ski-lifts', 'ski-runs',
    'roads-main', 'roads-solid', 'roads-dash', 'creeks-line', 'lakes-fill', 'hunt-areas-fill', 'burns-fill', 'lots-fill', 'wild-fill', 'land-fill'];
  // Keyboard: with the map focused, Enter shows what is at the center of the map.
  map.getCanvas().addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter') return;
    var c = map.getCenter();
    inspect({ point: map.project(c), lngLat: c });
  });
  map.on('click', function (e) {
    var t = e.originalEvent && e.originalEvent.target;
    if (t && t.closest && t.closest('.maplibregl-marker')) return;      // a marker opens its own popup
    if (Date.now() - heldAt > 700) inspect(e);
  });

  // ---- Coordinates of any spot: right-click, or press and hold on a phone -----
  // Worked out on this device from the map itself. Nothing is sent anywhere.
  var spot = null, hold = null, holdAt = null, heldAt = 0;
  // The maps on downloads.html and the area each one covers (west, south, east, north).
  // Keep in step with downloads.html when a sheet is published.
  var RELEASE = 'https://github.com/peptoklife/trailcheat/releases/download/';
  // Ski areas with their own 3D map (ski/<name>/, made by tools/import_ski.py), and the ground each one covers.
  var SKI = [{ id: 'bogus-basin', name: 'Bogus Basin', at: 'ski/bogus-basin/', box: [-116.12489, 43.74995, -116.05449, 43.78823],
    snotel: '978:ID:SNTL', zone: -8, report: 'https://bogusbasin.org/your-mountain/conditions-webcams/' },
    { id: 'brundage', name: 'Brundage Mountain', at: 'ski/brundage/', box: [-116.1735, 44.9829, -116.1185, 45.0199],
      snotel: '370:ID:SNTL', zone: -8, station: 'Brundage Reservoir, 3 miles north', report: 'https://brundage.com/' },
    { id: 'anthony-lakes', name: 'Anthony Lakes', at: 'ski/anthony-lakes/', box: [-118.24674, 44.95149, -118.23235, 44.96725], report: 'https://anthonylakes.com/berts-daily-report/' },
    { id: 'chipmunk-hill', name: 'Chipmunk Ski Hill', at: 'ski/chipmunk-hill/', box: [-114.32457, 44.46617, -114.31848, 44.47255] },
    { id: 'discovery', name: 'Discovery Ski Area', at: 'ski/discovery/', box: [-113.28549, 46.2457, -113.21887, 46.28203],
      snotel: '850:MT:SNTL', zone: -8, station: 'Warm Springs, 4 miles away, near the height of the top', report: 'https://skidiscovery.com/trail-report/' },
    { id: 'ferguson-ridge', name: 'Ferguson Ridge', at: 'ski/ferguson-ridge/', box: [-117.11819, 45.27343, -117.10614, 45.28344], report: 'https://www.skifergi.com/' },
    { id: 'little-ski-hill', name: 'Little Ski Hill', at: 'ski/little-ski-hill/', box: [-116.16601, 44.92514, -116.15616, 44.93155],
      snotel: '319:ID:SNTL', zone: -8, station: 'Bear Basin, 2 miles away', report: 'https://payettelakesskiclub.org/pages/little-ski-hill' },
    { id: 'lost-trail', name: 'Lost Trail', at: 'ski/lost-trail/', box: [-113.97345, 45.67841, -113.94153, 45.71044],
      snotel: '727:MT:SNTL', zone: -8, station: 'Saddle Mountain, half a mile away', report: 'https://losttrail.com/' },
    { id: 'montana-snowbowl', name: 'Montana Snowbowl', at: 'ski/montana-snowbowl/', box: [-114.03087, 47.0061, -113.9814, 47.03979],
      snotel: '901:MT:SNTL', zone: -8, station: 'Stuart Mountain, 4 miles away, near the height of the top', report: 'https://www.montanasnowbowl.com/trails-report/index.php' },
    { id: 'rotarun', name: 'Rotarun', at: 'ski/rotarun/', box: [-114.36852, 43.49116, -114.36217, 43.4986], report: 'https://www.rotarun.org/' },
    { id: 'soldier-mountain', name: 'Soldier Mountain', at: 'ski/soldier-mountain/', box: [-114.85503, 43.48094, -114.8271, 43.49775],
      snotel: '769:ID:SNTL', zone: -8, station: 'Soldier Ranger Station, at the foot of the mountain', report: 'https://soldiermountain.com/' },
    { id: 'sun-valley-bald-mountain', name: 'Sun Valley, Bald Mountain', at: 'ski/sun-valley-bald-mountain/', box: [-114.41254, 43.64203, -114.36637, 43.68468], report: 'https://www.sunvalley.com/mountain-report' },
    { id: 'sun-valley-dollar-mountain', name: 'Sun Valley, Dollar Mountain', at: 'ski/sun-valley-dollar-mountain/', box: [-114.35396, 43.67323, -114.33354, 43.69183], report: 'https://www.sunvalley.com/mountain-report' },
    { id: 'tamarack', name: 'Tamarack Resort', at: 'ski/tamarack/', box: [-116.16536, 44.6657, -116.11925, 44.70076], report: 'https://tamarackidaho.com/snow-report' }];
  var SHEETS = [
    { name: 'Granite 3 x 3 miles, satellite (1 ft detail)', file: 'Granite_3x3_Satellite.pdf', mb: 94, set: 'maps-v4', box: [-118.4475, 44.7876, -118.3875, 44.8318] },
    { name: 'Granite 6 x 6 miles, satellite (2 ft detail)', file: 'Granite_6x6_Satellite.pdf', mb: 115, set: 'maps-v4', box: [-118.4774, 44.7655, -118.3575, 44.8539] },
    { name: 'Granite 6 x 6 miles, topo', file: 'Granite_6x6_Topo.pdf', mb: 10, set: 'maps-v4', box: [-118.4774, 44.7655, -118.3575, 44.8539] },
    { name: 'Granite 12 x 12 miles, satellite (4 ft detail)', file: 'Granite_12x12_Satellite.pdf', mb: 127, set: 'maps-v4', box: [-118.5373, 44.7212, -118.2974, 44.8981] },
    { name: 'Granite 12 x 12 miles, topo', file: 'Granite_12x12_Topo.pdf', mb: 19, set: 'maps-v4', box: [-118.5373, 44.7212, -118.2974, 44.8981] },
    { name: 'Danskin Mountains 6 x 6 miles, satellite (2 ft detail)', file: 'Danskin_6x6_Satellite.pdf', mb: 70, set: 'maps-v4', box: [-115.8605, 43.4551, -115.7394, 43.5408] },
    { name: 'Danskin Mountains 6 x 6 miles, topo', file: 'Danskin_6x6_Topo.pdf', mb: 10, set: 'maps-v4', box: [-115.8605, 43.4551, -115.7394, 43.5408] },
    { name: 'Danskin Mountains 12 x 12 miles, satellite (4 ft detail)', file: 'Danskin_12x12_Satellite.pdf', mb: 69, set: 'maps-v4', box: [-115.9310, 43.4142, -115.6887, 43.5856] },
    { name: 'Danskin Mountains 12 x 12 miles, topo', file: 'Danskin_12x12_Topo.pdf', mb: 13, set: 'maps-v4', box: [-115.9310, 43.4142, -115.6887, 43.5856] },
    { name: 'Idaho City 6 x 6 miles, satellite (2 ft detail)', file: 'Idaho_City_6x6_Satellite.pdf', mb: 92, set: 'maps-v4', box: [-115.7939, 43.7582, -115.6720, 43.8438] },
    { name: 'Idaho City 6 x 6 miles, topo', file: 'Idaho_City_6x6_Topo.pdf', mb: 10, set: 'maps-v4', box: [-115.7939, 43.7582, -115.6720, 43.8438] },
    { name: 'Idaho City 12 x 12 miles, satellite (4 ft detail)', file: 'Idaho_City_12x12_Satellite.pdf', mb: 104, set: 'maps-v4', box: [-115.8617, 43.7243, -115.6180, 43.8955] },
    { name: 'Idaho City 12 x 12 miles, topo', file: 'Idaho_City_12x12_Topo.pdf', mb: 14, set: 'maps-v4', box: [-115.8617, 43.7243, -115.6180, 43.8955] },
    { name: 'Silver Creek and Middle Fork Payette 6 x 6 miles, satellite (2 ft detail)', file: 'Silver_Creek_6x6_Satellite.pdf', mb: 93, set: 'maps-v4', box: [-115.9453, 44.2811, -115.8226, 44.3668] },
    { name: 'Silver Creek and Middle Fork Payette 6 x 6 miles, topo', file: 'Silver_Creek_6x6_Topo.pdf', mb: 10, set: 'maps-v4', box: [-115.9453, 44.2811, -115.8226, 44.3668] },
    { name: 'Silver Creek and Middle Fork Payette 12 x 12 miles, satellite (4 ft detail)', file: 'Silver_Creek_12x12_Satellite.pdf', mb: 106, set: 'maps-v4', box: [-115.9826, 44.2642, -115.7370, 44.4356] },
    { name: 'Silver Creek and Middle Fork Payette 12 x 12 miles, topo', file: 'Silver_Creek_12x12_Topo.pdf', mb: 14, set: 'maps-v4', box: [-115.9826, 44.2642, -115.7370, 44.4356] },
    { name: 'Featherville 6 x 6 miles, satellite (2 ft detail)', file: 'Featherville_6x6_Satellite.pdf', mb: 87, set: 'maps-v4', box: [-115.2810, 43.5575, -115.1589, 43.6425] },
    { name: 'Featherville 6 x 6 miles, topo', file: 'Featherville_6x6_Topo.pdf', mb: 10, set: 'maps-v4', box: [-115.2810, 43.5575, -115.1589, 43.6425] },
    { name: 'Featherville 12 x 12 miles, satellite (4 ft detail)', file: 'Featherville_12x12_Satellite.pdf', mb: 95, set: 'maps-v4', box: [-115.3420, 43.5149, -115.0977, 43.6850] },
    { name: 'Featherville 12 x 12 miles, topo', file: 'Featherville_12x12_Topo.pdf', mb: 14, set: 'maps-v4', box: [-115.3420, 43.5149, -115.0977, 43.6850] },
    { name: 'Silver City 6 x 6 miles, satellite (2 ft detail)', file: 'Silver_City_6x6_Satellite.pdf', mb: 87, set: 'maps-v4', box: [-116.7894, 42.9766, -116.6705, 43.0633] },
    { name: 'Silver City 6 x 6 miles, topo', file: 'Silver_City_6x6_Topo.pdf', mb: 9, set: 'maps-v4', box: [-116.7894, 42.9766, -116.6705, 43.0633] },
    { name: 'Silver City 12 x 12 miles, satellite (4 ft detail)', file: 'Silver_City_12x12_Satellite.pdf', mb: 86, set: 'maps-v4', box: [-116.8487, 42.9333, -116.6109, 43.1066] },
    { name: 'Silver City 12 x 12 miles, topo', file: 'Silver_City_12x12_Topo.pdf', mb: 12, set: 'maps-v4', box: [-116.8487, 42.9333, -116.6109, 43.1066] },
    { name: 'Owyhee Front 6 x 6 miles, satellite (2 ft detail)', file: 'Owyhee_Front_6x6_Satellite.pdf', mb: 63, set: 'maps-v4', box: [-116.6567, 43.2017, -116.5372, 43.2882] },
    { name: 'Owyhee Front 6 x 6 miles, topo', file: 'Owyhee_Front_6x6_Topo.pdf', mb: 7, set: 'maps-v4', box: [-116.6567, 43.2017, -116.5372, 43.2882] },
    { name: 'Owyhee Front 12 x 12 miles, satellite (4 ft detail)', file: 'Owyhee_Front_12x12_Satellite.pdf', mb: 55, set: 'maps-v4', box: [-116.7194, 43.1834, -116.4803, 43.3565] },
    { name: 'Owyhee Front 12 x 12 miles, topo', file: 'Owyhee_Front_12x12_Topo.pdf', mb: 10, set: 'maps-v4', box: [-116.7194, 43.1834, -116.4803, 43.3565] },
    { name: 'Southwest of Grand View 6 x 6 miles, satellite (2 ft detail)', file: 'Southwest_of_Grand_View_6x6_Satellite.pdf', mb: 75, set: 'maps-v4', box: [-116.3046, 42.8499, -116.1853, 42.9361] },
    { name: 'Southwest of Grand View 6 x 6 miles, topo', file: 'Southwest_of_Grand_View_6x6_Topo.pdf', mb: 5, set: 'maps-v4', box: [-116.3046, 42.8499, -116.1853, 42.9361] },
    { name: 'Southwest of Grand View 12 x 12 miles, satellite (4 ft detail)', file: 'Southwest_of_Grand_View_12x12_Satellite.pdf', mb: 60, set: 'maps-v4', box: [-116.3642, 42.8208, -116.1255, 42.9931] },
    { name: 'Southwest of Grand View 12 x 12 miles, topo', file: 'Southwest_of_Grand_View_12x12_Topo.pdf', mb: 8, set: 'maps-v4', box: [-116.3642, 42.8208, -116.1255, 42.9931] },
    { name: 'Weiser Sand Dunes 3 x 3 miles, satellite (1 ft detail)', file: 'Weiser_Sand_Dunes_3x3_Satellite.pdf', mb: 55, set: 'maps-v4', box: [-117.2382, 44.2762, -117.1778, 44.3198] },
    { name: 'Weiser Sand Dunes 6 x 6 miles, satellite (2 ft detail)', file: 'Weiser_Sand_Dunes_6x6_Satellite.pdf', mb: 50, set: 'maps-v4', box: [-117.2683, 44.2544, -117.1476, 44.3416] },
    { name: 'Weiser Sand Dunes 6 x 6 miles, topo', file: 'Weiser_Sand_Dunes_6x6_Topo.pdf', mb: 8, set: 'maps-v4', box: [-117.2683, 44.2544, -117.1476, 44.3416] },
    { name: 'Hemingway Butte 3 x 3 miles, satellite (1 ft detail)', file: 'Hemingway_Butte_3x3_Satellite.pdf', mb: 57, set: 'maps-v4', box: [-116.6729, 43.3034, -116.6131, 43.3466] },
    { name: 'Little Gem Cycle Park 3 x 3 miles, satellite (1 ft detail)', file: 'Little_Gem_3x3_Satellite.pdf', mb: 67, set: 'maps-v4', box: [-116.4662, 43.8294, -116.4058, 43.8726] },
    { name: 'Clay Peak Motorcycle Park 3 x 3 miles, satellite (1 ft detail)', file: 'Clay_Peak_3x3_Satellite.pdf', mb: 55, set: 'maps-v4', box: [-116.9192, 44.0303, -116.8588, 44.0737] },
    { name: 'Granite to Sumpter, topo', file: 'Granite_to_Sumpter_Topo.pdf', mb: 76, box: [-118.4631, 44.6683, -118.1532, 44.889] },
    { name: 'Granite to Sumpter, satellite', file: 'Granite_to_Sumpter_Satellite.pdf', mb: 180, box: [-118.4631, 44.6683, -118.1532, 44.889] },
    { name: 'Granite to Olive Lake, topo', file: 'Granite_to_Olive_Lake_Topo.pdf', mb: 60, box: [-118.6306, 44.7066, -118.382, 44.8837] },
    { name: 'Granite to Olive Lake, satellite', file: 'Granite_to_Olive_Lake_Satellite.pdf', mb: 190, box: [-118.6306, 44.7066, -118.382, 44.8837] },
    { name: 'Bogus Basin ski map', file: 'Bogus_Basin_Map.pdf', mb: 19, set: 'ski-v1', box: [-116.12489, 43.74995, -116.05449, 43.78823] },
    { name: 'Brundage Mountain ski map', file: 'Brundage_Mountain_Map.pdf', mb: 23, set: 'ski-v1', box: [-116.1735, 44.9829, -116.1185, 45.0199] }
  ];
  function copyButton(text, shown) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'copy';
    b.textContent = 'Copy';
    b.addEventListener('click', function () {
      var done = function (ok) { b.textContent = ok ? 'Copied' : 'Select the numbers to copy'; };
      var oldWay = function () {            // for browsers that refuse the newer way
        var range = document.createRange(), sel = window.getSelection(), ok = false;
        range.selectNodeContents(shown);
        sel.removeAllRanges(); sel.addRange(range);
        try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
        done(ok);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { done(true); }, oldWay);
      } else { oldWay(); }
    });
    return b;
  }

  // ---- A visitor's own markers: kept on this device only, never sent anywhere -----
  var marks = [];
  try { marks = JSON.parse(store.get('markers') || '[]').filter(function (m) { return isFinite(m.lat) && isFinite(m.lng); }); } catch (e) { marks = []; }
  function saveMarks() {
    store.set('markers', JSON.stringify(marks.map(function (m) { return { lat: m.lat, lng: m.lng, name: m.name }; })));
  }
  // Buttons that other scripts add to every popup (js/trip.js, js/sun.js)
  function actionButtons(box, about, close) {
    (window.BCM ? window.BCM.actions : []).forEach(function (a) {
      if (a.show && !a.show(about())) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'copy';
      b.textContent = a.label;
      b.dataset.icon = a.icon;
      b.addEventListener('click', function () { var c = about(); close(); a.run(c); });
      box.appendChild(b);
    });
  }
  function coordinateStrip(text) {
    var gps = document.createElement('div'), p = document.createElement('p');
    gps.className = 'spot-gps';
    p.className = 'coords';
    p.textContent = text;
    var b = copyButton(text, p);
    b.dataset.icon = 'copy';
    gps.appendChild(p); gps.appendChild(b);
    return gps;
  }
  function drawMark(m, open) {
    var text = m.lat.toFixed(6) + ', ' + m.lng.toFixed(6);
    var el = document.createElement('div');
    el.className = 'pop';
    var name = document.createElement('input');
    name.type = 'text';
    name.className = 'mark-name';
    name.maxLength = 60;
    name.value = m.name || '';
    name.placeholder = 'Name this marker';
    name.setAttribute('aria-label', 'Marker name');
    name.addEventListener('input', function () { m.name = name.value; saveMarks(); });
    var gone = document.createElement('button');
    gone.type = 'button';
    gone.className = 'copy plain';
    gone.dataset.icon = 'remove';
    gone.textContent = 'Remove marker';
    gone.addEventListener('click', function () {
      m.pin.remove();
      marks.splice(marks.indexOf(m), 1);
      saveMarks();
    });
    el.appendChild(name); el.appendChild(coordinateStrip(text));
    var acts = document.createElement('div'), pop = new maplibregl.Popup({ maxWidth: 'min(304px, 94vw)', className: 'marker-menu', offset: 30 }).setDOMContent(el);
    acts.className = 'acts';
    el.appendChild(acts);
    pop.on('open', function () {              // filled when opened: the other scripts load after the markers are drawn
      acts.textContent = '';
      actionButtons(acts, function () { return { lngLat: new maplibregl.LngLat(m.lng, m.lat), name: m.name }; }, function () { pop.remove(); });
      acts.appendChild(gone);
    });
    m.pin = new maplibregl.Marker({ color: '#c85019' }).setLngLat([m.lng, m.lat]).setPopup(pop).addTo(map);
    m.pin.getElement().setAttribute('aria-label', 'Your marker');
    if (open) m.pin.togglePopup();
  }
  marks.forEach(function (m) { drawMark(m, false); });
  function addMark(lngLat, name, quiet) {
    if (marks.length >= 200) { showToast('200 markers is the most this map keeps. Remove one first.', true); return null; }
    var m = { lat: +lngLat.lat.toFixed(6), lng: +lngLat.lng.toFixed(6), name: name || '' };
    marks.push(m);
    saveMarks();
    drawMark(m, !quiet);
    return m;
  }

  // One popup for a tap, a right-click or a press and hold: what is here, its GPS coordinates
  // with Copy, a marker button, and the maps to download that cover the spot.
  // UTM (WGS84), the grid search and rescue and paper maps use. Good to about a foot.
  function utm(lat, lng) {
    var zone = Math.floor((lng + 180) / 6) + 1, r = Math.PI / 180, a = 6378137, e2 = 0.00669437999014, k = 0.9996;
    var f = lat * r, d = (lng - (zone * 6 - 183)) * r, ep = e2 / (1 - e2), s = Math.sin(f), c = Math.cos(f), t = Math.tan(f);
    var N = a / Math.sqrt(1 - e2 * s * s), T = t * t, C = ep * c * c, A = d * c, e4 = e2 * e2, e6 = e4 * e2;
    var M = a * ((1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * f - (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * f) +
      (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * f) - (35 * e6 / 3072) * Math.sin(6 * f));
    var x = k * N * (A + (1 - T + C) * Math.pow(A, 3) / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep) * Math.pow(A, 5) / 120) + 500000;
    var y = k * (M + N * t * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4) / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep) * Math.pow(A, 6) / 720));
    return zone + ' N  ' + Math.round(x) + ' E  ' + Math.round(y) + ' N';
  }
  function moreHere(lngLat, point) {
    var d = document.createElement('details'), t = document.createElement('summary');
    t.dataset.icon = 'info';
    t.textContent = 'Location details';
    d.appendChild(t);
    row(d, 'UTM (WGS84)', utm(lngLat.lat, lngLat.lng));
    if (map.getLayer('plss-fill') && map.getLayoutProperty('plss-fill', 'visibility') !== 'none') {
      var sec = map.queryRenderedFeatures(point, { layers: ['plss-fill'] })[0];
      if (sec) row(d, 'Survey grid', 'Section ' + sec.properties.label + ', ' + sec.properties.town);
    }
    // After the #, so the spot is never sent to this site's server when the link is opened.
    var link = window.location.origin + window.location.pathname + '#at=' + lngLat.lat.toFixed(5) + ',' + lngLat.lng.toFixed(5);
    var p = document.createElement('p');
    p.className = 'share-link';
    p.textContent = link;
    var b = copyButton(link, p);
    b.textContent = 'Copy a link to this spot';
    d.appendChild(p); d.appendChild(b);
    return d;
  }
  function standing() { return !!(window.BCM && window.BCM.stand && window.BCM.stand.on()); }     // js/stand.js
  function coords(lngLat, point) {
    if (window.BCM && (window.BCM.measuring || window.BCM.busy)) return;      // the measuring line, or sun and shade, has the taps
    if (standing() && window.BCM.stand.skyAt(point || map.project(lngLat))) return;
    var text = lngLat.lat.toFixed(6) + ', ' + lngLat.lng.toFixed(6);
    var el = whatIs({ lngLat: lngLat, point: point || map.project(lngLat) });
    var cell = cellAt(lngLat);
    var h = document.createElement(el ? 'h4' : 'h3');
    h.textContent = el ? 'GPS coordinates' : 'Selected location';
    if (el) h.className = 'sr-only';
    if (!el) { el = document.createElement('div'); el.className = 'pop'; }
    var acts = document.createElement('div');
    acts.className = 'acts';
    row(el, 'Hidden', hiddenHere(lngLat, el._source));
    if (cell) row(el, 'Cell coverage', cell);
    el.appendChild(h); el.appendChild(coordinateStrip(text)); el.appendChild(acts);
    var drop = document.createElement('button');
    drop.type = 'button';
    drop.dataset.icon = 'pin';
    drop.className = 'copy';
    drop.textContent = 'Drop a marker';
    drop.addEventListener('click', function () { if (spot) spot.remove(); addMark(lngLat); });
    acts.appendChild(drop);
    if (window.BCM && window.BCM.stand) {
      var look = document.createElement('button');
      look.type = 'button';
      look.dataset.icon = 'eye';
      look.className = 'copy';
      look.textContent = 'Look around';
      look.addEventListener('click', function () { if (spot) spot.remove(); window.BCM.stand.here(lngLat); });
      acts.appendChild(look);
    }
    actionButtons(acts, function () { return { lngLat: lngLat, name: '', source: el._source, props: el._props || {} }; }, function () { if (spot) spot.remove(); });
    SKI.forEach(function (s) {
      if (el.getAttribute('data-ski') !== s.id && (lngLat.lng < s.box[0] || lngLat.lng > s.box[2] || lngLat.lat < s.box[1] || lngLat.lat > s.box[3])) return;
      var a = document.createElement('a');
      a.className = 'copy ski';
      a.href = s.at;
      a.target = '_top';                  // out of the front page's window
      a.textContent = 'Open the 3D ski map';
      el.insertBefore(a, h);
    });
    var here = SHEETS.filter(function (s) {
      return lngLat.lng >= s.box[0] && lngLat.lng <= s.box[2] && lngLat.lat >= s.box[1] && lngLat.lat <= s.box[3];
    });
    var box = document.createElement('details'), t = document.createElement('summary');
    t.dataset.icon = 'map';
    t.textContent = here.length ? 'Offline maps' : 'No offline maps here yet';
    if (here.length) {
      var count = document.createElement('span');
      count.textContent = here.length;
      t.appendChild(count);
    }
    box.appendChild(t);
    el.appendChild(box);
    el.insertBefore(moreHere(lngLat, point || map.project(lngLat)), box);
    Array.prototype.forEach.call(el.querySelectorAll('details'), function (d) {   // make room on a small screen
      d.addEventListener('toggle', function () {
        if (!d.open) return;
        el.scrollTop += d.getBoundingClientRect().top - el.getBoundingClientRect().top;
        fitMenu();
      });
    });
    here.forEach(function (s) {
      var a = document.createElement('a');
      a.className = 'sheet';
      a.href = RELEASE + (s.set || 'maps-v1') + '/' + s.file;
      a.setAttribute('download', '');
      a.textContent = s.name + ' (' + s.mb + ' MB)';
      box.appendChild(a);
    });
    var all = document.createElement('a');
    all.className = 'sheet';
    all.href = 'downloads.html';
    all.textContent = 'All maps';
    box.appendChild(all);
    if (spot) spot.remove();
    var room = map.getContainer();
    var side = map.project(lngLat).x > room.clientWidth / 2 + 1 ? 'right' : 'left';
    var pin = document.createElement('div');
    pin.className = 'spot-pin';
    pin.setAttribute('aria-hidden', 'true');
    var marker = new maplibregl.Marker({ element: pin, anchor: 'bottom' }).setLngLat(lngLat).addTo(map);
    var sheet = document.createElement('div');
    sheet.className = 'spot-sheet';
    var heading = el.querySelector('h3');
    if (heading) sheet.appendChild(heading);
    sheet.appendChild(el);
    spot = new maplibregl.Popup({
      className: 'spot-menu', maxWidth: '326px', anchor: side, offset: 34, focusAfterOpen: false
    }).setLngLat(lngLat).setDOMContent(sheet).addTo(map);
    var selected = spot, menu = spot.getElement();
    menu.setAttribute('role', 'region');
    menu.setAttribute('aria-label', 'Selected location');
    menu.querySelector('.maplibregl-popup-close-button').focus({ preventScroll: true });
    function fitMenu() {
      if (!menu.isConnected) return;
      if (standing()) { menu.classList.add('in-view'); return; }
      var pt = map.project(lngLat), w = room.clientWidth, h = room.clientHeight;
      var dx = 0, dy = 0;
      if (window.matchMedia('(max-width: 700px)').matches) {
        dx = pt.x - w / 2;
        dy = pt.y - (h - menu.offsetHeight) / 2 - 12;
      } else {
        var left = pt.x + (side === 'left' ? 34 : -34 - menu.offsetWidth);
        var top = pt.y - menu.offsetHeight / 2;
        dx = left - Math.max(12, Math.min(left, w - menu.offsetWidth - 66));
        dy = top - Math.max(10, Math.min(top, h - menu.offsetHeight - 92));
      }
      if (Math.abs(dx) + Math.abs(dy) > 1) map.panBy([dx, dy], { duration: 200 });
    }
    function dismiss(e) { if (e.key === 'Escape') selected.remove(); }
    map.on('resize', fitMenu);
    document.addEventListener('keydown', dismiss);
    spot.on('close', function () {
      marker.remove();
      map.off('resize', fitMenu);
      document.removeEventListener('keydown', dismiss);
    });
    fitMenu();
  }
  map.on('contextmenu', function (e) {
    e.preventDefault();
    heldAt = Date.now();
    coords(e.lngLat, e.point);
  });
  function letGo() { clearTimeout(hold); hold = null; }
  map.on('touchstart', function (e) {
    letGo();
    if (e.points.length !== 1) return;
    var where = e.lngLat;
    holdAt = e.point;
    hold = setTimeout(function () { hold = null; heldAt = Date.now(); coords(where, holdAt); }, 600);
  });
  map.on('touchmove', function (e) {
    if (hold && (e.points.length !== 1 || Math.abs(e.point.x - holdAt.x) + Math.abs(e.point.y - holdAt.y) > 10)) letGo();
  });
  ['touchend', 'touchcancel', 'movestart'].forEach(function (n) { map.on(n, letGo); });

  // MapLibre 4.7.1 can lose track of a source when two areas arrive close together, and then throws for its layers ("feature index
  // out of bounds"). One such layer must not leave a tap without any answer: then each is asked by itself.
  function ask(where, ids) {
    try { return map.queryRenderedFeatures(where, { layers: ids }); }
    catch (err) {
      return [].concat.apply([], ids.map(function (id) {
        try { return map.queryRenderedFeatures(where, { layers: [id] }); } catch (e) { return []; }
      }));
    }
  }
  // A road, route or trail whose part is switched off (js/layers.js) is not drawn, but a tap must still say it is there: a closed road
  // must not look like open ground, and another record must not stand in for a motor route's rule and dates.
  function hiddenHere(at, source) {
    var off = window.BCM.layers ? window.BCM.layers.hiddenAt(at) : [];
    function any(test) { return off.some(function (x) { return test(x.source, x.properties); }); }
    var closed = any(function (s, p) { return s === 'roads_added' && p.kind === 'closed'; });
    var said = [];
    if ((source || '').indexOf('mvum') < 0 && any(function (s) { return s.indexOf('mvum') === 0; })) said.push('A motor vehicle route (MVUM) here is switched off in Layers. Its rule and dates decide, not any other record shown here.');
    if (closed) said.push('A road listed as closed here is switched off in Layers.');
    if (!said.length && any(function (s) { return /^(roads_added|trails|mvum_)/.test(s); })) said.push('A road or trail here is switched off in Layers.');
    return said.join(' ');
  }
  function whatIs(e) {
    var pad = standing() ? 0 : 9;       // from the ground, a few dots can be a mile
    var box = [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]];
    var ids = TAP.filter(function (id) { return map.getLayer(id); });
    if (!ids.length) return null;
    var hits = ask(box, ids);
    if (!hits.length) return null;
    hits.sort(function (a, b) { return TAP.indexOf(a.layer.id) - TAP.indexOf(b.layer.id); });
    // Land is judged at the very spot tapped, not in the wider box used for thin lines.
    var spotHits = ask(e.point, ids);
    var has = function (id) { return spotHits.filter(function (f) { return f.layer.id === id; })[0]; };
    var lot = has('lots-fill'), land = has('land-fill'), top = hits[0];
    if (top.layer.id === 'lots-fill' || top.layer.id === 'wild-fill' || top.layer.id === 'land-fill') {
      // private lot first, then wilderness, then whoever manages the land
      top = (lot && lot.properties.private && lot) || has('wild-fill') || land ||
        (lot && { layer: { source: 'none' }, properties: {} });
      if (!top) return null;
    }
    var node = describe(top, land);
    var src = top.layer.source;
    if (node) { node._source = src; node._props = top.properties; }
    if (node && src !== 'tax_lots' && src !== 'wilderness' && src !== 'land' && src !== 'none') {
      // a road, trail or creek: also say whose land it crosses at this spot
      var wild = has('wild-fill');
      row(node, 'Land here', lot && lot.properties.private ? 'Private property'
        : wild ? (wild.properties.name || 'Wilderness') : land ? (land.properties.name || land.properties.kind) : '');
    }
    if (node && map.getLayer('hunt-fill') && map.getLayoutProperty('hunt-fill', 'visibility') !== 'none') {
      var unit = ask(e.point, ['hunt-fill'])[0];
      if (unit) {
        var emu = / elk management unit$/.test(unit.properties.name);
        row(node, emu ? 'Hunting district' : 'Hunting unit', unit.properties.name + (emu ? ' (district ' : ' (unit ') + unit.properties.num + ')');
      }
    }
    return node;
  }
  function inspect(e) { coords(e.lngLat, e.point); }

  // ---- Layers and legend panel -----------------------------------------------
  var list = $('layer-list');
  GROUPS.forEach(function (g) {
    var sec = document.createElement('section');
    sec.className = 'layer';
    var lab = document.createElement('label');
    lab.className = 'switch';
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.id = 'sw-' + g.id;
    cb.checked = g.on;
    cb.addEventListener('change', function () {
      window.BCM.setGroup(g.id, cb.checked);
    });
    var name = document.createElement('span');
    name.textContent = g.label;
    lab.appendChild(cb); lab.appendChild(name);
    sec.appendChild(lab);
    var bad = document.createElement('p');
    bad.id = 'failed-' + g.id;
    bad.className = 'layer-note layer-failed';
    bad.textContent = 'Did not load. Switch off and on to try again.';
    bad.hidden = true;
    sec.appendChild(bad);
    if (g.note) {
      var n = document.createElement('p');
      n.className = 'layer-note';
      n.textContent = g.note;
      sec.appendChild(n);
    }
    if (g.pick) {
      var picks = document.createElement('div');
      picks.className = 'ski-show layer-pick';
      picks.setAttribute('role', 'group');
      picks.setAttribute('aria-label', g.pick.label);
      g.pick.of.forEach(function (o) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = o[1];
        b.setAttribute('aria-pressed', String(o[0] === (store.get(g.pick.key) || g.pick.of[0][0])));
        b.addEventListener('click', function () {
          store.set(g.pick.key, o[0]);
          Array.prototype.forEach.call(picks.children, function (x) { x.setAttribute('aria-pressed', String(x === b)); });
          g.pick.run();
          if (!g.on) cb.click();             // picking a carrier means wanting to see it
        });
        picks.appendChild(b);
      });
      sec.appendChild(picks);
    }
    var ul = document.createElement('ul');
    ul.className = 'samples';
    g.samples.forEach(function (s) {
      var li = document.createElement('li');
      li.dataset.key = s.key;
      var sw;
      if (s.icon) {
        sw = badge(s.key, 44);
        sw.className = 'swatch-icon';
        sw.setAttribute('aria-hidden', 'true');
      } else if (s.fill) {
        sw = document.createElement('span');
        sw.className = 'swatch box';
        sw.style.background = s.fill;
        sw.style.border = (s.w || 2) + 'px ' + (s.dash ? 'dashed ' : 'solid ') + s.c;
      } else {
        sw = sampleLine(s);
      }
      var t = document.createElement('span');
      t.textContent = s.t;
      li.appendChild(sw); li.appendChild(t);
      ul.appendChild(li);
    });
    sec.appendChild(ul);
    sec.id = 'sec-' + g.id;
    list.appendChild(sec);
  });

  var panel = $('panel'), opener = $('panel-open');
  function showPanel(on) {
    if (on && spot) spot.remove();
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

  // ---- Search: names already on the map, and GPS coordinates -------------------
  // Everything is looked up on the visitor's device. Nothing typed is sent anywhere, and which files are asked for never
  // depends on it. Two kinds of lists: layers/names.json, small, with the towns, lakes, summits and other landmarks of every
  // area, and layers/<area>/places.json with every name, only for the areas nearest the middle of the map ("Look farther out"
  // fetches the next ones).
  var find = $('find'), findBox = $('find-box'), findList = $('find-list'), findNote = $('find-note'), findOpen = $('find-open');
  var pin = null, landmarks = null, tried = {}, lists = {}, waiting = 0, missed = '';
  var NEAREST = 9, FARTHER = 12;
  var RANK = { 'Town or place': 0, 'Wilderness': 1, 'Lake': 2, 'Summit': 2, 'Road or street': 3, 'Creek or river': 3 };
  var HELP = 'Search by name, road number or GPS.';

  function readCoords(text) {
    // 44.8097, -118.4175   44.8097 N 118.4175 W   44 48.58 N 118 25.05 W   44°48'35"N 118°25'03"W
    if (!/^[\s\d.,;:+\-°º'"′″nsewNSEW]+$/.test(text) || !/\d/.test(text)) return null;
    var letters = text.toUpperCase().match(/[NSEW]/g) || [];
    var nums = text.match(/[+-]?\d+(?:\.\d+)?/g) || [];
    if (letters.length > 2 || (nums.length !== 2 && nums.length !== 4 && nums.length !== 6)) return null;
    var per = nums.length / 2, vals = [];
    for (var i = 0; i < 2; i++) {
      var part = nums.slice(i * per, i * per + per).map(Number);
      var v = Math.abs(part[0]) + (part[1] || 0) / 60 + (part[2] || 0) / 3600;
      if ((part[1] || 0) >= 60 || (part[2] || 0) >= 60) return null;
      vals.push(part[0] < 0 || /^-/.test(nums[i * per]) ? -v : v);
    }
    var lat = vals[0], lng = vals[1];
    if (letters.length === 2 && /[EW]/.test(letters[0])) { lat = vals[1]; lng = vals[0]; }
    else if (!letters.length && Math.abs(lat) > 90) { lat = vals[1]; lng = vals[0]; }
    if (letters.indexOf('S') >= 0) lat = -Math.abs(lat);
    if (letters.indexOf('W') >= 0) lng = -Math.abs(lng);
    else if (letters.indexOf('E') < 0 && lng > 0) lng = -lng;      // this map is all west of Greenwich
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat: lat, lng: lng };
  }
  function inArea(c) { return c.lng >= AREA[0][0] && c.lng <= AREA[1][0] && c.lat >= AREA[0][1] && c.lat <= AREA[1][1]; }

  function loadNames(farther) {
    if (!AREAS) return;
    var c = map.getCenter(), all = AREAS.filter(function (a) { return a.files.indexOf('places') >= 0; })
      .sort(function (a, b) { return away(a, c) - away(b, c); });
    if (!farther) all = all.slice(0, NEAREST);
    all = all.filter(function (a) { return !lists[a.id]; });
    if (farther) all = all.filter(function (a) { return !tried[a.id]; }).concat(all.filter(function (a) { return tried[a.id]; })).slice(0, FARTHER);
    missed = '';
    function get(url, keep) {
      waiting++;
      fresh(url).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(keep).then(done, function () { keep(null); done(); });
    }
    function done() {
      if (--waiting || find.hidden) return;
      if (findBox.value.trim()) search();
      else if (missed) findNote.textContent = missed;          // the list of places stays as the visitor left it
    }
    if (!landmarks) {
      landmarks = {};
      get('layers/names.json', function (d) { landmarks = d && !d.features ? d : null; });      // an extra: without it Search knows the areas below
    }
    all.forEach(function (a) {
      lists[a.id] = 'asked';
      get('layers/' + a.id + '/places.json', function (d) {
        if (Array.isArray(d)) { lists[a.id] = d; return; }
        delete lists[a.id];                  // asked for again when Search is opened again
        tried[a.id] = true;                  // but "Look farther out" goes past it first: with no signal, saved areas may lie beyond
        missed = d ? 'No signal: Search knows every name only in the areas you saved.'       // sw.js hands out an empty layer
          : 'Some lists of names did not load. Coordinates still work. Close and reopen to try again.';
      });
    });
  }
  function matches(text) {
    var words = text.toLowerCase().split(/\s+/).filter(Boolean), out = [], q = words.join(' '), c = map.getCenter(), k = Math.cos(c.lat * Math.PI / 180);
    if (!AREAS || !words.length) return out;
    AREAS.forEach(function (a) {
      var rows = Array.isArray(lists[a.id]) ? lists[a.id] : (landmarks || {})[a.id] || [];
      for (var i = 0; i < rows.length; i++) {
        var p = rows[i], name = p[0].toLowerCase(), hay = name + ' ' + p[1].toLowerCase(), ok = true;
        for (var w = 0; w < words.length && ok; w++) ok = hay.indexOf(words[w]) >= 0;
        if (!ok) continue;
        var score = name === q ? 0 : name.indexOf(q) === 0 ? 1 : (' ' + name).indexOf(' ' + words[0]) >= 0 ? 2 : 3;
        out.push({ p: p, a: a, s: score * 10 + (RANK[p[1]] === undefined ? 5 : RANK[p[1]]), d: Math.hypot((p[2] - c.lng) * k, p[3] - c.lat) });
      }
    });
    // Many creeks share a name: the one nearest the middle of the map comes first
    out.sort(function (a, b) { return a.s - b.s || a.p[0].length - b.p[0].length || a.d - b.d; });
    return out.slice(0, 40);
  }

  function mark(lngLat, name, kind) {
    if (pin) pin.remove();
    if (spot) spot.remove();
    var el = document.createElement('div');
    el.className = 'pop';
    var h = document.createElement('h3');
    h.textContent = name;
    el.appendChild(h);
    if (kind) row(el, 'What', kind);
    row(el, 'GPS', lngLat.lat.toFixed(6) + ', ' + lngLat.lng.toFixed(6));
    var marker = new maplibregl.Marker({ color: '#e96929' }).setLngLat(lngLat)
      .setPopup(new maplibregl.Popup({ maxWidth: '260px', offset: 30 }).setDOMContent(el)).addTo(map);
    marker.togglePopup();
    pin = marker;
  }
  function go(p) {
    var pick = window.BCM.pick;
    if (pick) { window.BCM.pick = null; showFind(false); pick(p.length === 4 ? { lng: p[2], lat: p[3] } : { lng: (p[2] + p[4]) / 2, lat: (p[3] + p[5]) / 2 }, p[0]); return; }      // js/plan.js
    showFind(false);
    if (p.length === 4) {
      map.flyTo({ center: [p[2], p[3]], zoom: Math.max(map.getZoom(), 14) });
      mark(new maplibregl.LngLat(p[2], p[3]), p[0], p[1]);
    } else {
      map.fitBounds([[p[2], p[3]], [p[4], p[5]]], { padding: 70, maxZoom: 16 });
      mark(new maplibregl.LngLat((p[2] + p[4]) / 2, (p[3] + p[5]) / 2), p[0], p[1] + ' (the pin is near its middle)');
    }
  }
  function goCoords(c) {
    var pick = window.BCM.pick;
    if (pick) { window.BCM.pick = null; showFind(false); pick(c, ''); return; }
    showFind(false);
    map.flyTo({ center: [c.lng, c.lat], zoom: Math.max(map.getZoom(), 15) });
    mark(new maplibregl.LngLat(c.lng, c.lat), 'Coordinates', '');
  }
  function entry(title, sub, act) {
    var li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('small');
    b.type = 'button';
    b.textContent = title;
    if (sub) { s.textContent = sub; b.appendChild(s); }
    b.addEventListener('click', act);
    li.appendChild(b);
    findList.appendChild(li);
    return b;
  }
  function goArea(a) {
    showFind(false);
    map.fitBounds([[a.box[0], a.box[1]], [a.box[2], a.box[3]]], { padding: 10, maxZoom: 11 });
  }
  function goSki(s) {                         // to the ski area on this map, with the way into its 3D map open
    showFind(false);
    if (spot) spot.remove();
    var mid = new maplibregl.LngLat((s.box[0] + s.box[2]) / 2, (s.box[1] + s.box[3]) / 2);
    map.fitBounds([[s.box[0], s.box[1]], [s.box[2], s.box[3]]], { padding: 10 });
    var told = false, tell = function () { if (!told && !spot && $('ski-bar').hidden && map.getBounds().contains(mid)) coords(mid); told = true; };
    map.once('idle', tell);
    setTimeout(tell, 6000);
  }
  function skiEntry(s) { entry(s.name + ' ski area', 'Ski runs and lifts, and the way into its 3D map', function () { goSki(s); }); }
  // The manifest puts the primary state first for areas crossing a border.
  var stateNames = { ID: 'Idaho', MT: 'Montana', NV: 'Nevada', OR: 'Oregon', WA: 'Washington' };
  var browseHead = $('browse-head'), browseBack = $('browse-back'), jumps = $('browse-jumps');
  function browse(group) {
    var lists = {}, names = Object.assign({}, stateNames, { other: 'Other areas', ski: 'Ski areas' });
    (AREAS || []).forEach(function (a) {
      if (a.beside) return;
      var code = a.states && a.states[0];
      if (!Object.prototype.hasOwnProperty.call(stateNames, code)) code = 'other';
      (lists[code] || (lists[code] = [])).push(a);
    });
    lists.ski = SKI.slice();
    browseHead.hidden = false;
    browseBack.hidden = !group;
    browseBack.dataset.group = group || '';
    $('browse-title').textContent = names[group] || 'Browse by state';
    jumps.textContent = '';
    findList.textContent = '';
    findList.scrollTop = 0;
    // Saved maps from before state tags still get one alphabetical list.
    if (!group && lists.other && Object.keys(lists).length === 2) {
      browseHead.hidden = true;
      lists.other.sort(function (a, b) { return a.name.localeCompare(b.name, 'en'); });
      lists.other.forEach(function (a) { entry(a.name, '', function () { goArea(a); }); });
      lists.ski.forEach(skiEntry);
      return;
    }
    if (!group) {
      Object.keys(names).forEach(function (code) {
        if (!lists[code] || !lists[code].length) return;
        var row = entry(names[code], String(lists[code].length), function () {
          browse(code);
          browseBack.focus();
        });
        row.className = 'browse-group';
        row.dataset.group = code;
      });
      return;
    }
    var items = lists[group], lastRange;
    items.sort(function (a, b) { return a.name.localeCompare(b.name, 'en'); });
    items.forEach(function (item) {
      var row = group === 'ski' ? entry(item.name, 'Ski runs, lifts and 3D map', function () { goSki(item); })
        : entry(item.name, '', function () { goArea(item); });
      if (items.length <= 16) return;
      var first = item.name[0].toUpperCase();
      var range = first < 'G' ? 'A–F' : first < 'M' ? 'G–L' : first < 'S' ? 'M–R' : 'S–Z';
      if (range === lastRange) return;
      lastRange = range;
      var jump = document.createElement('button');
      jump.type = 'button';
      jump.textContent = range;
      jump.addEventListener('click', function () {
        row.focus({ preventScroll: true });
        findList.scrollTop += row.getBoundingClientRect().top - findList.getBoundingClientRect().top;
      });
      jumps.appendChild(jump);
    });
  }
  browseBack.addEventListener('click', function () {
    var code = browseBack.dataset.group;
    browse();
    var row = findList.querySelector('[data-group="' + code + '"]');
    if (row) row.focus();
  });
  function search() {
    var text = findBox.value.trim();
    findList.textContent = '';
    browseHead.hidden = true;
    if (!text) {
      findNote.textContent = AREAS && AREAS.length ? 'Search by name, road number or GPS.' : HELP;
      browse();
      return;
    }
    var c = readCoords(text), n = 0;
    if (c && inArea(c)) {
      entry(c.lat.toFixed(6) + ', ' + c.lng.toFixed(6), 'GPS coordinates: go there', function () { goCoords(c); });
      n++;
    }
    SKI.forEach(function (s) {
      var hay = (s.name + ' ski area resort lift skiing').toLowerCase();
      if (text.toLowerCase().split(/\s+/).every(function (t) { return hay.indexOf(t) >= 0; })) { skiEntry(s); n++; }
    });
    var found = matches(text);
    found.forEach(function (o) { entry(o.p[0], o.p[1] + ' (' + o.a.name.split(/,| \(/)[0] + ')', function () { go(o.p); }); });
    n += found.length;
    var known = AREAS ? AREAS.filter(function (a) { return Array.isArray(lists[a.id]); }).length : 0, rest = AREAS && known < AREAS.length;
    if (!c && rest && !waiting) {
      var farther = entry('Look farther out', 'Search more areas for roads, trails and creeks. ' + known + ' of ' + AREAS.length + ' areas loaded.', function () {
        loadNames(true);
        search();
        $('find-close').focus();            // the button just pressed is gone; not the box, or a phone's keyboard comes up
      });
      farther.className = 'find-farther';
      farther.dataset.icon = 'search';
    }
    findNote.textContent = n ? n + (n === 1 ? ' result' : n >= 40 ? ' results or more: keep typing to narrow it' : ' results')
      : c ? 'Those coordinates are outside this map.'
      : waiting || !AREAS ? 'Loading the lists of names…'
      : missed ? missed
      : rest ? 'Nothing by that name in the areas looked through so far. Try part of the name, or look farther out.'
      : 'Nothing by that name on this map. Try part of the name, or a road number.';
  }
  function showFind(on, listFirst) {
    if (on && spot) spot.remove();
    find.hidden = !on;
    $('area-open').setAttribute('aria-expanded', String(on));
    findOpen.setAttribute('aria-expanded', String(on));
    if (!on) return;
    if (AREAS) loadNames(); else if (ready) loadAreas();
    search();
    if (listFirst) {                          // the list, not a phone's keyboard over it
      var first = findList.querySelector('button');
      (first || $('find-close')).focus();
      return;
    }
    findBox.focus();
    findBox.select();
  }
  findOpen.addEventListener('click', function () { showFind(find.hidden); });
  $('area-open').addEventListener('click', function () { findBox.value = ''; showFind(find.hidden, true); });
  $('find-close').addEventListener('click', function () { showFind(false); findOpen.focus(); });
  findBox.addEventListener('input', search);
  findBox.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.isComposing || !findBox.value.trim()) return;
    var first = findList.querySelector('button:not(.find-farther)');
    if (first) first.click();
  });
  find.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { showFind(false); findOpen.focus(); }
  });

  // ---- For js/tools.js (measure, GPX, presets) -------------------------------
  var limits = {};
  window.BCM = {
    ski: SKI.map(function (s) {
      var p = SHEETS.filter(function (x) { return x.set === 'ski-v1' && x.name.indexOf(s.name) === 0; })[0];
      return { id: s.id, name: s.name, at: s.at, box: s.box, snotel: s.snotel, zone: s.zone, station: s.station, report: s.report, pdf: p && RELEASE + p.set + '/' + p.file, mb: p && p.mb };
    }),
    width50: WIDTH50, drawn: groupLayers, cellLevel: cellLevel, ask: ask, sample: function (key) { return sampleLine(S(key)); },
    embed: EMBED, busy: false, actions: [], bars: {}, lines: {}, addMark: addMark, flatBounds: flatBounds, firstOverlay: firstOverlay,
    src: src, held: function (name) { return held[name] && held[name].features; },
    letGo: function (name) { var g = groupOf(name); if (g && !g.on) delete wanted[name]; },
    // Several tools may thin out the same layer (the ski card, "What are you driving?"): each keeps its own condition, and all of them hold.
    limit: function (who, id, extra) {
      if (!map.getLayer(id)) return;
      var l = limits[id] || (limits[id] = { base: map.getFilter(id) || null, by: {} });
      l.by[who] = extra;
      var parts = [l.base].concat(Object.keys(l.by).map(function (k) { return l.by[k]; })).filter(Boolean);
      var want = parts.length > 1 ? ['all'].concat(parts) : parts[0] || null;
      if (JSON.stringify(want) !== JSON.stringify(map.getFilter(id) || null)) map.setFilter(id, want);
    },
    find: showFind, pick: null,               // js/plan.js: a place found by Search goes to the trip
    // One bar at the bottom at a time. The way back and a trip being planned are only put aside, and come back when the other bar closes.
    only: function (id) {
      var bars = this.bars;
      Object.keys(bars).forEach(function (k) { if (k !== id) bars[k].hide(); });
      if (!id) Object.keys(bars).forEach(function (k) { if (bars[k].back) bars[k].back(); });
    },
    map: map, geo: geo, groups: GROUPS, font: FONT, toast: showToast, measuring: false,
    marks: function () { return marks.slice(); },
    fill: fill, inArea: inArea, closeSpot: function () { if (spot) spot.remove(); },
    spotAt: function () { return spot && spot.isOpen() ? spot.getLngLat() : null; },
    setGroup: function (id, on) {
      var g = GROUPS.filter(function (x) { return x.id === id; })[0];
      if (!g) return;
      g.on = on;
      store.set('layer:' + id, on ? '1' : '0');
      $('sw-' + id).checked = on;
      if (ready) setGroup(id, on);         // otherwise the load handler applies it
    }
  };

  // A link someone shared: open the map at that spot and say what is there.
  var at = /^#at=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(window.location.hash);
  if (at && +at[1] > AREA[0][1] && +at[1] < AREA[1][1] && +at[2] > AREA[0][0] && +at[2] < AREA[1][0]) {
    var shared = new maplibregl.LngLat(+at[2], +at[1]);
    map.jumpTo({ center: shared, zoom: 14 });
    var told = false, tell = function () { if (!told && !spot) coords(shared); told = true; };
    map.once('idle', tell);
    setTimeout(tell, 6000);                    // slow map pictures must not hold it up
  }

  // The map opens where the visitor is (the owner's ask, 25 Dec 2026): the browser asks them first, and the position stays on
  // the device. A link to a spot or a place wins. Without a position it stays on Granite, and it never pulls the map away
  // from someone who has started to look around.
  if (!/^#(at|go|trip)=/.test(window.location.hash) && 'geolocation' in navigator) {
    var from = map.getCenter(), tries = 0;
    var zoomed = map.getZoom();
    map.on('moveend', function (e) {
      if (e.geolocateSource || !opening || hasFix) return;
      if (map.getCenter().distanceTo(from) > 1 || Math.abs(map.getZoom() - zoomed) > 0.05) { opening = false; stopTracking(); }
    });
    (function start() {
      if (map.getCenter().distanceTo(from) > 1 || following) return;       // moved already, or asked for by hand
      if (!geo._setup) { if (tries++ < 50) setTimeout(start, 200); return; }      // the control asks the browser first (MapLibre is pinned)
      opening = true;
      geo.trigger();
    })();
  }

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
