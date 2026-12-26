/* Trailcheat: what are you driving? Pick it once, and a day: motor routes the Forest Service and BLM list as open to it that day turn
   green, and those they list as closed to it leave the map. Roads they say nothing about stay, in their own colors: "no record" must
   never look like "closed", nor like "open". The choice stays while other tools are used, until it is closed. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B || !B.map) return;
  var map = B.map, OPEN = '#00a651', UNSURE = '#e8b500';
  function $(id) { return document.getElementById(id); }
  var bar = $('ride-bar'), day = $('ride-day'), out = $('ride-out'), pick = $('ride-pick'), on = false, kind = null, hid = [], notes = '', small = false;
  var WORDS = { motorcycle: 'Dirt bike', atv: 'ATV, 50 in or less', utv: 'UTV, over 50 in', car: 'Jeep, truck or car', bicycle: 'Bicycle' };
  var ROADS = ['roads-case', 'roads-solid', 'roads-main-case', 'roads-main', 'roads-dash', 'roads-label', 'streets-label'];
  var WILD = ['trails-case', 'trails-wild', 'trails-label'], ROUTES = /^(mvr|mvt|trails)-/;
  var MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  function today() { var d = new Date(), t = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + t(d.getMonth() + 1) + '-' + t(d.getDate()); }
  function dayNumber() { var p = (day.value || today()).split('-'); return +p[1] * 100 + +p[2]; }

  // "06/16-09/14" in the data, or two or three seasons, "01/01-04/30,06/16-12/31": is the day in one? Dates may run over New Year.
  function open(field, d) {
    var v = ['coalesce', ['get', field], ''];
    function season(at) {
      var n = function (a) { return ['to-number', ['slice', v, at + a, at + a + 2], 0]; };
      var from = ['+', ['*', 100, n(0)], n(3)], to = ['+', ['*', 100, n(6)], n(9)];
      return ['case', ['<=', from, to], ['all', ['>=', d, from], ['<=', d, to]], ['any', ['>=', d, from], ['<=', d, to]]];
    }
    return ['any', ['all', ['in', ['length', v], ['literal', [11, 23, 35]]], season(0)], ['all', ['in', ['length', v], ['literal', [23, 35]]], season(12)], ['all', ['==', ['length', v], 35], season(24)]];
  }
  // BLM words like "Closed March 1 - June 15". A closure for part of the day counts as closed: better left out than wrong.
  function closedNote(note, d) {
    var m = /Closed (\w+) (\d+) - (\w+) (\d+)/i.exec(note);
    if (!m) return !/motorcycles only/i.test(note);          // a limit these lines cannot read: left out, not guessed
    var a = (MONTHS.indexOf(m[1].toLowerCase()) + 1) * 100 + +m[2], b = (MONTHS.indexOf(m[3].toLowerCase()) + 1) * 100 + +m[4];
    if (a < 100 || b < 100) return true;
    return a <= b ? d >= a && d <= b : d >= a || d <= b;
  }
  function limitsSeen() {                    // every BLM limit on the roads and motor trails now loaded
    var seen = {};
    (B.held('trails') || []).forEach(function (f) { var p = f.properties; if (p.motor && p.note) seen[p.note] = 1; });
    (B.held('roads_added') || []).forEach(function (f) { if (f.properties.note) seen[f.properties.note] = 1; });
    return seen;
  }
  function filters() {
    var d = dayNumber(), seen = limitsSeen(), shut = [];
    Object.keys(seen).forEach(function (n) { if (closedNote(n, d) || (kind !== 'motorcycle' && /motorcycles only/i.test(n))) shut.push(n); });
    notes = Object.keys(seen).sort().join('|');
    var agency = kind === 'utv' ? ['all', ['!', ['in', ['get', 'symbol'], ['literal', B.width50]]], open('atv', d)] : open(kind, d);
    var uses = { motorcycle: ['Motorcycle single track', 'ATV trail', 'UTV trail'], atv: ['ATV trail', 'UTV trail'], utv: ['UTV trail'], car: [] }[kind];
    var motor = ['all', ['==', ['get', 'motor'], true], ['!=', ['get', 'wilderness'], true], ['!', ['in', ['coalesce', ['get', 'note'], ''], ['literal', shut]]]];
    var note = ['coalesce', ['get', 'note'], ''];
    // Dashed: no machine named, or only a state's list has it (by: for information, never "listed open"). Never compare two plain
    // words in a filter (['==', 'atv', 'utv']): the map library then reads the whole filter the old way and hiking trails come through.
    var maybe = ['any', ['!', ['has', 'use']], ['all', ['has', 'by'], ['in', ['coalesce', ['get', 'use'], ''], ['literal', uses]]]];
    if (kind === 'utv') maybe.push(['==', ['get', 'use'], 'ATV trail']);
    return { roads: ['all', ['!=', ['get', 'kind'], 'closed'], ['!', ['in', note, ['literal', shut]]]], agency: agency, blm: motor.concat([['!', ['has', 'by']], ['in', ['coalesce', ['get', 'use'], ''], ['literal', uses]]]),
      unsure: kind === 'car' ? ['literal', false] : motor.concat([maybe]) };
  }
  var W = ['interpolate', ['linear'], ['zoom'], 9, 2, 12, 3.4, 15, 5, 18, 8], CASE = ['interpolate', ['linear'], ['zoom'], 9, 3.6, 12, 6, 15, 8, 18, 12];
  function layers() {
    ['mvum_roads', 'mvum_trails', 'trails'].forEach(function (s) { B.src(s); });
    if (map.getLayer('ride-roads')) return;
    var round = { 'line-cap': 'round', 'line-join': 'round' };
    [['ride-roads', 'mvum_roads'], ['ride-trails', 'mvum_trails'], ['ride-blm', 'trails']].forEach(function (l) {
      map.addLayer({ id: l[0] + '-case', type: 'line', source: l[1], layout: round, paint: { 'line-color': '#ffffff', 'line-width': CASE } });
      map.addLayer({ id: l[0], type: 'line', source: l[1], layout: round, paint: { 'line-color': OPEN, 'line-width': W } });
      map.addLayer({ id: l[0] + '-name', type: 'symbol', source: l[1], minzoom: 12, layout: { 'symbol-placement': 'line', 'text-font': B.font, 'text-size': 11,
        'text-offset': [0, 0.9], 'text-field': ['coalesce', ['get', 'name'], ['get', 'id'], ''] },
        paint: { 'text-color': '#0b3d1e', 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 1.6 } });
    });
    map.addLayer({ id: 'ride-unsure-case', type: 'line', source: 'trails', layout: round, paint: { 'line-color': '#2b2118', 'line-width': CASE } });
    map.addLayer({ id: 'ride-unsure', type: 'line', source: 'trails', paint: { 'line-color': UNSURE, 'line-width': W, 'line-dasharray': [2, 1.2] } });
  }
  function apply() {
    if (!on || !kind) return;
    var bike = kind === 'bicycle';
    if (bike) showRoutes(); else {
    layers();
    var f = filters();
    ['', '-case', '-name'].forEach(function (e) {
      B.limit('ride', 'ride-roads' + e, f.agency); B.limit('ride', 'ride-trails' + e, f.agency); B.limit('ride', 'ride-blm' + e, f.blm);
    });
    B.limit('ride', 'ride-unsure', f.unsure); B.limit('ride', 'ride-unsure-case', f.unsure);
    B.layers.apply();                         // a part switched off in Layers stays off here too
    map.getLayersOrder().forEach(function (id) {
      if (id.indexOf('ride-') === 0) map.setLayoutProperty(id, 'visibility', 'visible');
      else if (ROUTES.test(id) && map.getLayoutProperty(id, 'visibility') !== 'none') { if (hid.indexOf(id) < 0) hid.push(id); map.setLayoutProperty(id, 'visibility', 'none'); }
    });
    }
    ROADS.forEach(function (id) { B.limit('ride', id, bike ? null : f.roads); });
    WILD.forEach(function (id) { B.limit('ride', id, bike ? ['!=', ['get', 'wilderness'], true] : null); });   // no bicycles in wilderness: federal law
    var p = (day.value || today()).split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
    out.textContent = WORDS[kind] + (bike ? '' : ', ' + d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
    out.dataset.icon = { car: 'jeep', utv: 'utv', atv: 'atv', motorcycle: 'moto', bicycle: 'bike' }[kind];
    $('ride-short').textContent = bike ? 'Wilderness trails are hidden: no bicycles there. Check local rules for the rest.' :
      'Routes listed as closed to you are hidden, and so are hiking trails. Other colors: no record, check signs.';
    Array.prototype.forEach.call(pick.querySelectorAll('[data-ride]'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-ride') === kind)); });
    $('ride-legend').hidden = false;
    $('ride-key').hidden = bike;
    $('ride-unsure-key').hidden = kind === 'car';
    B.layers.changed();
  }
  function folded(yes) {                     small = yes;   // once chosen, a small card at the top leaves the map and its buttons free
    if (yes) $('top-bars').appendChild(bar); else document.body.appendChild(bar);
    bar.classList.toggle('top-bar', yes);
    $('ride-words').hidden = yes;
    pick.hidden = yes;
    $('ride-change').hidden = !yes;
  }
  function start() {
    if (B.stand && B.stand.on()) { B.toast('Leave the standing view first.', true); return; }
    B.only('ride');
    on = true;
    if (!day.value) day.value = today();
    bar.hidden = false;
    folded(false);
    $('ride-legend').hidden = !kind;
    if (kind) apply(); else { out.textContent = 'What are you driving?'; delete out.dataset.icon; }
  }
  function stop() {
    if (!on) return;
    on = false; kind = null; small = false;
    bar.hidden = true;
    ROADS.concat(WILD).forEach(function (id) { B.limit('ride', id, null); });
    showRoutes();
    ['mvum_roads', 'mvum_trails', 'trails'].forEach(function (s) { B.letGo(s); });
    B.layers.changed();
  }
  function showRoutes() {                    // our green lines away, the map's own routes back
    map.getLayersOrder().forEach(function (id) { if (id.indexOf('ride-') === 0) map.setLayoutProperty(id, 'visibility', 'none'); });
    hid.forEach(function (id) {               // only what is still switched on in Layers
      var g = B.groups.filter(function (g) { return g.id === (id.indexOf('trails') === 0 ? 'trails' : 'mvum'); })[0];
      if (map.getLayer(id) && g.on) map.setLayoutProperty(id, 'visibility', 'visible');
    });
    hid = [];
  }
  B.ride = function () { return on && kind ? { kind: kind, day: day.value } : null; };
  B.bars.ride = { hide: function () { if (!small || !kind) stop(); } };      // chosen: it stays while another tool is open
  $('panel-ride').addEventListener('click', function () { $('panel-close').click(); start(); });
  $('tool-ride').addEventListener('click', function () { B.tools(false); start(); });
  pick.addEventListener('click', function (e) {
    var b = e.target.closest('[data-ride]');
    if (!b) return;
    kind = b.getAttribute('data-ride');
    try { apply(); folded(true); $('ride-change').focus(); } catch (err) { stop(); B.toast('The map is still loading. Try again in a moment.', true); }
  });
  day.addEventListener('change', apply);
  $('ride-change').addEventListener('click', function () { folded(false); });
  $('ride-close').addEventListener('click', function () { stop(); B.only(); });
  var had = '';
  // Another area came in with BLM limits not seen before, or a layer was switched on: work the list out again.
  map.on('idle', function () {
    if (!on || !kind) return;
    var key = map.getLayersOrder().filter(function (id) { return ROADS.concat(WILD).indexOf(id) >= 0; }).join();
    var back = kind !== 'bicycle' && map.getLayersOrder().some(function (id) { return ROUTES.test(id) && map.getLayoutProperty(id, 'visibility') !== 'none'; });
    if (back || key !== had || (kind !== 'bicycle' && Object.keys(limitsSeen()).sort().join('|') !== notes)) { had = key; apply(); }
  });
})();
