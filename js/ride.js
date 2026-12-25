/* Trail Cheat: what can I ride today? Pick a machine and a day: the map shows only the motor routes that the Forest Service and
   BLM records list as open to it on that day. Roads they say nothing about keep their own colors. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B || !B.map) return;
  var map = B.map, OPEN = '#00a651', UNSURE = '#e8b500';
  function $(id) { return document.getElementById(id); }
  var bar = $('ride-bar'), day = $('ride-day'), out = $('ride-out'), pick = $('ride-pick'), on = false, kind = null, hid = [], notes = '';
  var WORDS = { motorcycle: 'Dirt bike', atv: 'ATV, 50 inches or less', utv: 'Side-by-side, over 50 inches', car: 'Jeep, truck or car' };
  var MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  function today() { var d = new Date(), t = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + t(d.getMonth() + 1) + '-' + t(d.getDate()); }
  function dayNumber() { var p = (day.value || today()).split('-'); return +p[1] * 100 + +p[2]; }

  // "06/16-09/14" in the data, or two seasons, "01/01-04/30,06/16-12/31": is the day in one? Dates may run over New Year.
  function open(field, d) {
    var v = ['coalesce', ['get', field], ''];
    function season(at) {
      var n = function (a) { return ['to-number', ['slice', v, at + a, at + a + 2], 0]; };
      var from = ['+', ['*', 100, n(0)], n(3)], to = ['+', ['*', 100, n(6)], n(9)];
      return ['case', ['<=', from, to], ['all', ['>=', d, from], ['<=', d, to]], ['any', ['>=', d, from], ['<=', d, to]]];
    }
    return ['any', ['all', ['in', ['length', v], ['literal', [11, 23]]], season(0)], ['all', ['==', ['length', v], 23], season(12)]];
  }
  // BLM words like "Closed March 1 - June 15". A closure for part of the day counts as closed: better left out than wrong.
  function closedNote(note, d) {
    var m = /Closed (\w+) (\d+) - (\w+) (\d+)/i.exec(note);
    if (!m) return !/motorcycles only/i.test(note);          // a limit these lines cannot read: left out, not guessed
    var a = (MONTHS.indexOf(m[1].toLowerCase()) + 1) * 100 + +m[2], b = (MONTHS.indexOf(m[3].toLowerCase()) + 1) * 100 + +m[4];
    if (a < 100 || b < 100) return true;
    return a <= b ? d >= a && d <= b : d >= a || d <= b;
  }
  function filters() {
    var d = dayNumber(), seen = {}, shut = [];
    (B.held('trails') || []).forEach(function (f) { var p = f.properties; if (p.motor && p.note) seen[p.note] = 1; });
    Object.keys(seen).forEach(function (n) { if (closedNote(n, d) || (kind !== 'motorcycle' && /motorcycles only/i.test(n))) shut.push(n); });
    notes = Object.keys(seen).sort().join('|');
    var agency = kind === 'utv' ? ['all', ['in', ['get', 'symbol'], ['literal', ['1', '2', '5', '6']]], open('car', d), open('atv', d)] : open(kind, d);
    var uses = { motorcycle: ['Motorcycle single track', 'ATV trail', 'UTV trail'], atv: ['ATV trail', 'UTV trail'], utv: ['UTV trail'], car: [] }[kind];
    var motor = ['all', ['==', ['get', 'motor'], true], ['!=', ['get', 'wilderness'], true], ['!', ['in', ['coalesce', ['get', 'note'], ''], ['literal', shut]]]];
    return { agency: agency, blm: motor.concat([['in', ['coalesce', ['get', 'use'], ''], ['literal', uses]]]),
      unsure: kind === 'car' ? false : motor.concat([['!', ['has', 'use']]]) };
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
    layers();
    var f = filters();
    ['', '-case', '-name'].forEach(function (e) {
      map.setFilter('ride-roads' + e, f.agency); map.setFilter('ride-trails' + e, f.agency); map.setFilter('ride-blm' + e, f.blm);
    });
    map.setFilter('ride-unsure', f.unsure); map.setFilter('ride-unsure-case', f.unsure);
    map.getLayersOrder().forEach(function (id) {
      if (id.indexOf('ride-') === 0) map.setLayoutProperty(id, 'visibility', 'visible');
      else if (/^(mvr|mvt|trails)-/.test(id) && map.getLayoutProperty(id, 'visibility') !== 'none') { hid.push(id); map.setLayoutProperty(id, 'visibility', 'none'); }
    });
    var p = (day.value || today()).split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
    out.textContent = WORDS[kind] + ', ' + d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
    Array.prototype.forEach.call(pick.querySelectorAll('[data-ride]'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-ride') === kind)); });
    $('ride-legend').hidden = false;
    $('ride-unsure-key').hidden = kind === 'car';
  }
  function folded(yes) {                     // once chosen, a small card at the top leaves the map and its buttons free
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
    if (kind) apply(); else out.textContent = 'What are you riding?';
  }
  function stop() {
    if (!on) return;
    on = false;
    bar.hidden = true;
    map.getLayersOrder().forEach(function (id) { if (id.indexOf('ride-') === 0) map.setLayoutProperty(id, 'visibility', 'none'); });
    hid.forEach(function (id) {               // only what is still switched on in Layers
      var g = B.groups.filter(function (g) { return g.id === (id.indexOf('trails') === 0 ? 'trails' : 'mvum'); })[0];
      if (map.getLayer(id) && g.on) map.setLayoutProperty(id, 'visibility', 'visible');
    });
    hid = [];
    ['mvum_roads', 'mvum_trails', 'trails'].forEach(function (s) { B.letGo(s); });
  }
  B.bars.ride = { hide: stop };
  $('tool-ride').addEventListener('click', function () { B.tools(false); start(); });
  pick.addEventListener('click', function (e) {
    var b = e.target.closest('[data-ride]');
    if (!b) return;
    kind = b.getAttribute('data-ride');
    try { apply(); folded(true); $('ride-change').focus(); } catch (err) { stop(); B.toast('The map is still loading. Try again in a moment.', true); }
  });
  day.addEventListener('change', apply);
  $('ride-change').addEventListener('click', function () { folded(false); });
  $('ride-close').addEventListener('click', function () { B.only(); });
  // Another area came in with BLM limits not seen before: work the list out again.
  map.on('idle', function () {
    if (!on || !kind) return;
    var seen = {};
    (B.held('trails') || []).forEach(function (f) { var p = f.properties; if (p.motor && p.note) seen[p.note] = 1; });
    if (Object.keys(seen).sort().join('|') !== notes) apply();
  });
})();
