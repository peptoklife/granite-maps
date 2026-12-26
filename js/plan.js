/* Trailcheat: plan a trip ahead, and follow it. A start, an end and points on the way become one route along real roads and
   trails. The way is found on this device (js/plan-worker.js) in road files that come from this site: no point, route or
   position is sent anywhere. Trips are kept in this browser only; a shared link holds them after the #, which no server sees.
   It never says that a road is open or legal: it says what the records say, and what they do not. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B || !B.map || !document.getElementById('plan-bar')) return;
  var map = B.map, MI = 1609.344, MOST = 25, TRIPS = 30;
  function $(id) { return document.getElementById(id); }
  var bar = $('plan-bar'), out = $('plan-out'), sub = $('plan-sub'), list = $('plan-list'), notes = $('plan-notes'), title = $('plan-name');
  var KINDS = { car: ['Jeep, truck or car', 'jeep'], atv: ['ATV, 50 in or less', 'atv'], utv: ['UTV, over 50 in', 'utv'], motorcycle: ['Dirt bike', 'moto'], bicycle: ['Bicycle', 'bike'], foot: ['On foot', 'hiker'] };
  var WORDS = 'Planned from OpenStreetMap records, not checked on the ground. Gates, snow, washouts, seasons and closures are not known. ' +
    'Signs and the Forest Service motor vehicle use map decide. Carry the offline map.';
  var WIDER = { granite: [-118.8321, 44.5136, -117.9, 45.103], eaglecap: [-117.9, 44.485, -116.45, 45.65] };      // as in tools/build_routes.py
  var trips = [], cur = null, view = 'main', adding = false, legs = null, state = '', quiet = false, pins = [], gone = null, again = false;

  function el(tag, text, cls, parent) {
    var n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    if (parent) parent.appendChild(n);
    return n;
  }
  function button(text, icon, act, parent) {
    var b = el('button', text, '', parent);
    b.type = 'button';
    if (icon) b.dataset.icon = icon;
    b.addEventListener('click', act);
    return b;
  }
  function miles(m) { var v = m / MI; return v < 0.095 ? Math.max(10, Math.round(m * 3.28084 / 10) * 10) + ' ft' : v.toFixed(1) + ' mi'; }
  function hours(s) {
    var m = Math.max(5, Math.round(s / 300) * 5), h = Math.floor(m / 60);
    return (h ? h + ' h' : '') + (h && m % 60 ? ' ' : '') + (m % 60 ? m % 60 + ' min' : '');
  }
  function letter(i) { return String.fromCharCode(65 + i); }
  function today() { var d = new Date(), t = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + t(d.getMonth() + 1) + '-' + t(d.getDate()); }
  function dayOf(t) { return t.day && t.day >= today() ? t.day : today(); }                // a day that has passed means today
  function clean(s, most) { return String(s == null ? '' : s).replace(/[\u0000-\u001f~]+/g, ' ').trim().slice(0, most); }
  function spot(p) { return p.lat.toFixed(4) + ', ' + p.lng.toFixed(4); }

  // ---- Kept on this device
  function read(p) {                     // from storage or a link: only what is sound
    if (!p || !Array.isArray(p.pts)) return null;
    var pts = p.pts.filter(function (q) { return q && isFinite(q.lat) && isFinite(q.lng) && B.inArea(q); }).slice(0, MOST).map(function (q) {
      return { lat: +(+q.lat).toFixed(5), lng: +(+q.lng).toFixed(5), name: clean(q.name, 60), straight: !!q.straight };
    });
    return { id: clean(p.id, 20) || Date.now().toString(36), name: clean(p.name, 60), kind: KINDS[p.kind] ? p.kind : 'car', day: /^\d{4}-\d\d-\d\d$/.test(p.day) ? p.day : '', pts: pts };
  }
  function keep() {
    if (!cur) return;
    if (!cur.loose) {
      var i = trips.map(function (t) { return t.id; }).indexOf(cur.id);
      if (cur.pts.length && i < 0) trips.unshift(cur);
      if (!cur.pts.length && i >= 0 && !cur.name) trips.splice(i, 1);
    }
    try { window.localStorage.setItem('trips', JSON.stringify({ now: cur.id, list: trips })); }
    catch (e) { B.toast('This browser could not save the trip. Save it as a GPX file before you close the page.', true); }
  }
  try {
    var had = JSON.parse(window.localStorage.getItem('trips') || 'null');
    if (had && Array.isArray(had.list)) trips = had.list.map(read).filter(function (t) { return t && t.pts.length; }).slice(0, TRIPS);
    if (had) cur = trips.filter(function (t) { return t.id === had.now; })[0] || null;
  } catch (e) { trips = []; }
  function fresh() {
    var ride = B.ride && B.ride();
    return { id: Date.now().toString(36), name: '', kind: ride && KINDS[ride.kind] ? ride.kind : cur ? cur.kind : 'car', day: ride && ride.day > today() ? ride.day : '', pts: [] };
  }

  // ---- Finding the way
  var worker = null, asked = 0, areas = null, timer = null;
  function loadAreas() {
    if (!areas) {
      areas = fetch('layers/areas.json', { cache: 'no-cache' }).catch(function () { return fetch('layers/areas.json', { cache: 'force-cache' }); })
        .then(function (r) { if (!r.ok) throw new Error('areas'); return r.json(); })
        .then(function (d) { return d.filter(function (a) { return a.files.indexOf('routes') >= 0; }).map(function (a) { return { id: a.id, name: a.name, box: WIDER[a.id] || a.box }; }); });
      areas.catch(function () { areas = null; });
    }
    return areas;
  }
  function failed(text) { state = 'failed'; legs = null; gone = text; show(); draw(); }
  function find() {
    clearTimeout(timer);
    legs = null; gone = null;
    var id = ++asked;
    if (!cur || cur.pts.length < 2) { state = ''; show(); draw(); return; }
    state = 'busy';
    show(); draw();
    timer = setTimeout(function () {
      loadAreas().then(function (as) {
        if (id !== asked) return;
        if (!worker) {
          worker = new Worker('js/plan-worker.js');
          worker.onerror = function () { worker = null; failed('The route finder did not start. Check your signal and try again.'); };
          worker.onmessage = answer;
        }
        var d = dayOf(cur).split('-');
        worker.postMessage({ id: id, areas: as, kind: cur.kind, day: +d[1] * 100 + +d[2], pts: cur.pts.map(function (p) { return [p.lng, p.lat]; }), straight: cur.pts.map(function (p) { return p.straight; }) });
      }).catch(function () { if (id === asked) failed('The road files did not load. Check your signal and try again.'); });
    }, 120);
  }
  function answer(m) {
    var r = m.data;
    if (r.id !== asked || !cur) return;
    if (r.error === 'long') { failed('That is too far for one leg of a trip. Add points on the way, or split the trip.'); return; }
    if (r.error || !r.legs) { failed(r.missing && r.missing.length ? 'The road files did not load. Check your signal and try again.' : 'There are no road records for planning here yet. A straight line is all this map can draw.'); if (!r.error) legs = cur.pts.slice(1).map(function (p) { return p.straight ? { straight: true } : { ok: false, why: 'none' }; }); show(); draw(); return; }
    legs = r.legs;
    gone = r.missing.length ? 'The road files for ' + r.missing.join(' and ') + ' did not load: a way through there is missing.' : null;
    state = 'done';
    B.planned = { ms: r.ms, areas: r.areas, legs: legs };       // for the tests
    show(); draw();
    if (again && !bar.hidden) look();
  }

  // ---- The whole trip as one line, with where each point is along it
  function metres(a, b) { return B.math.metres(a, b); }
  function xy(p) { return [p.lng, p.lat]; }
  function whole() {
    if (!legs || legs.length !== cur.pts.length - 1) return null;
    var t = { road: 0, straight: 0, off: 0, secs: 0, open: 0, line: [], marks: [0], feats: [], roads: [], lines: [], sums: {}, gates: 0, fords: 0, seasons: [] }, long = 0;
    function add(line, kind) {
      line.forEach(function (p) {
        var last = t.line[t.line.length - 1];
        if (last) long += metres(last, p);
        if (!last || last[0] !== p[0] || last[1] !== p[1]) t.line.push(p);
      });
      t.feats.push({ type: 'Feature', properties: { kind: kind }, geometry: { type: 'LineString', coordinates: line } });
    }
    legs.forEach(function (l, i) {
      var a = xy(cur.pts[i]), b = xy(cur.pts[i + 1]);
      if (l.straight) { add([a, b], 'straight'); t.straight += metres(a, b); t.lines.push([a, b]); }
      else if (l.ok) {
        var road = [];
        if (l.off[0] > 15) { add([a, l.ends[0]], 'straight'); t.off += l.off[0]; t.lines.push([a, l.ends[0]]); }
        l.parts.forEach(function (p) { add(p.line, p.bare ? 'bare' : 'road'); road = road.concat(road.length ? p.line.slice(1) : p.line); });
        if (l.off[1] > 15) { add([l.ends[1], b], 'straight'); t.off += l.off[1]; t.lines.push([l.ends[1], b]); }
        t.roads.push(road);
        t.road += l.metres; t.secs += l.secs; t.gates += l.gates; t.fords += l.fords;
        Object.keys(l.sums).forEach(function (k) { t.sums[k] = (t.sums[k] || 0) + l.sums[k]; });
        l.seasons.forEach(function (s) { if (t.seasons.indexOf(s) < 0) t.seasons.push(s); });
      } else t.open++;
      t.marks.push(long);
    });
    t.long = long;
    return t;
  }
  var NONE = { type: 'FeatureCollection', features: [] };
  function draw() {
    var alone = going && bar.hidden && !quiet, t = alone ? going : cur && whole(), pts = alone ? going.pts : cur ? cur.pts : [];      // out on the trip: that one, not the one in the card
    var data = t ? { type: 'FeatureCollection', features: t.feats } : NONE, shown = !bar.hidden || quiet || going;
    if (!shown) data = NONE;
    if (map.getSource('plan')) map.getSource('plan').setData(data);
    else if (data.features.length) try {
      var round = { 'line-cap': 'round', 'line-join': 'round' }, W = ['interpolate', ['linear'], ['zoom'], 9, 3.6, 14, 5.5, 18, 8], C = ['interpolate', ['linear'], ['zoom'], 9, 7.5, 14, 11, 18, 14];
      map.addSource('plan', { type: 'geojson', data: data });
      map.addLayer({ id: 'plan-case', type: 'line', source: 'plan', filter: ['!=', ['get', 'kind'], 'bare'], layout: round, paint: { 'line-color': '#ffffff', 'line-width': ['match', ['get', 'kind'], 'straight', 6, 9] } });
      map.setPaintProperty('plan-case', 'line-width', ['interpolate', ['linear'], ['zoom'], 9, ['match', ['get', 'kind'], 'straight', 5, 7.5], 14, ['match', ['get', 'kind'], 'straight', 6, 11], 18, ['match', ['get', 'kind'], 'straight', 7, 14]]);
      map.addLayer({ id: 'plan-road', type: 'line', source: 'plan', filter: ['==', ['get', 'kind'], 'road'], layout: round, paint: { 'line-color': '#123c33', 'line-width': W } });
      map.addLayer({ id: 'plan-bare-case', type: 'line', source: 'plan', filter: ['==', ['get', 'kind'], 'bare'], layout: round, paint: { 'line-color': '#123c33', 'line-width': C } });
      map.addLayer({ id: 'plan-bare', type: 'line', source: 'plan', filter: ['==', ['get', 'kind'], 'bare'], paint: { 'line-color': '#ffd24a', 'line-width': W, 'line-dasharray': [2, 1.2] } });
      map.addLayer({ id: 'plan-straight', type: 'line', source: 'plan', filter: ['==', ['get', 'kind'], 'straight'], paint: { 'line-color': '#d7263d', 'line-width': 3, 'line-dasharray': [2, 1.4] } });
    } catch (e) { map.once('style.load', draw); }
    pins.forEach(function (p) { p.remove(); });
    pins = !shown ? [] : pts.map(function (p, i) {
      var n = el('div', letter(i), 'plan-pin');
      n.setAttribute('aria-hidden', 'true');
      return new window.maplibregl.Marker({ element: n }).setLngLat([p.lng, p.lat]).addTo(map);
    });
  }
  function look() {                     // the whole trip, in the part of the map the card leaves free
    if (!cur || !cur.pts.length) return;
    again = state === 'busy';           // once more when the way is found: the card and the route take more room then
    var x0 = 180, y0 = 90, x1 = -180, y1 = -90, t = whole();
    (t ? t.line : []).concat(cur.pts.map(xy)).forEach(function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
    var room = map.getContainer(), low = bar.hidden ? 90 : Math.min(room.clientHeight * 0.68, bar.offsetHeight + 34), wide = room.clientWidth > 1100 && !bar.hidden, dock = !bar.hidden && room.clientWidth >= 700 && bar.getBoundingClientRect().left > room.clientWidth * 0.4;     // tablets: the card is at the right
    map.fitBounds([[x0, y0], [x1, y1]], { padding: dock ? { top: 60, left: 50, right: bar.offsetWidth + 90, bottom: 150 } : wide ? { top: 60, left: bar.offsetWidth + 50, right: 80, bottom: 80 } : { top: 46, left: 40, right: 66, bottom: low }, maxZoom: 15 });
  }

  // ---- The card
  function leg(l, i) {                  // the row between two points
    var li = el('li', '', 'plan-leg', list), text = el('p', '', '', li), a = cur.pts[i], b = cur.pts[i + 1], direct = metres(xy(a), xy(b));
    if (!l) { text.textContent = state === 'busy' ? 'Finding the way…' : ''; return; }
    if (l.straight) {
      text.textContent = 'Straight line, ' + miles(direct) + '. Not a road or trail.';
      button('Find a road route', 'trip', function () { b.straight = false; changed(); }, li);
    } else if (l.ok) {
      text.textContent = miles(l.metres) + (l.via.length ? ' by ' + l.via.join(', ') : '');
      var bare = l.sums.norec + l.sums.near, off = l.off.filter(function (o) { return o > 15; });
      if (bare > 30) el('p', miles(bare) + ' with no clear record for your vehicle', 'plan-warn', li);
      if (off.length) el('p', off.map(miles).join(' and ') + ' off the road, drawn as a straight line', '', li);
    } else {
      var who = l.end === 0 ? letter(i) : letter(i + 1);
      el('p', l.why === 'far' ? 'No connected route. ' + who + ' is over a mile from any road or trail in the records that ' + (cur.kind === 'foot' ? 'you can walk.' : 'your vehicle could use.')
        : l.why === 'shut' ? 'No connected route for you. There are roads, but the records mark part of the way private or closed to your vehicle, or do not list it.'
        : l.why === 'none' ? 'No road records here.' : 'No connected route. No road or trail in the records joins these two points.', 'plan-warn', li);
      text.remove();
      button('Use a straight line, ' + miles(direct), 'straight', function () { b.straight = true; changed(); }, li);
    }
  }
  function note(text, warn) { el('li', text, warn ? 'plan-warn' : '', notes); }
  function show() {
    if (bar.hidden || !cur) return;
    ['main', 'trips', 'marks', 'kind'].forEach(function (v) { $('plan-' + v).hidden = view !== v || adding; });
    $('plan-tap').hidden = !adding;
    var n = cur.pts.length, t = whole();
    if (adding) {
      $('plan-tap-out').textContent = !n ? 'Tap the map where the trip starts.' : 'Tap the map for the next point. ' + (n === 1 ? 'A is set.' : letter(0) + ' to ' + letter(n - 1) + ' are set.');
      $('plan-undo').disabled = !n;
      return;
    }
    if (view !== 'main') return;
    if (document.activeElement !== title) title.value = cur.name;
    title.hidden = !n;
    $('plan-title').hidden = !!n;
    var at = document.activeElement, row = at && at.closest && at.closest('#plan-list li'), held = row && [Array.prototype.indexOf.call(list.children, row), Array.prototype.indexOf.call(row.children, at)];
    list.textContent = ''; notes.textContent = '';
    cur.pts.forEach(function (p, i) {
      if (i) leg(legs && legs[i - 1], i - 1);
      var li = el('li', '', 'plan-point', list), mark = el('span', letter(i), 'plan-letter', li);
      mark.setAttribute('aria-hidden', 'true');
      var name = el('span', p.name || spot(p), 'plan-where', li), called = letter(i) + ', ' + name.textContent;
      [['up', 'Move ' + called + ' earlier', i > 0, function () { swap(i, i - 1); }], ['down', 'Move ' + called + ' later', i < n - 1, function () { swap(i, i + 1); }],
        ['remove', 'Remove ' + called, true, function () { cur.pts.splice(i, 1); changed(); var next = list.querySelectorAll('[data-icon=remove]')[Math.min(i, n - 2)]; (next || $('plan-add-tap')).focus(); }]].forEach(function (d) {
        var b = button('', d[0], d[3], li);
        b.setAttribute('aria-label', d[1]);
        b.disabled = !d[2];
      });
    });
    if (held) {                         // the rows are new: the keyboard stays where it was
      var same = list.children[held[0]] && list.children[held[0]].children[held[1]];
      if (same) same.focus({ preventScroll: true });
    }
    $('plan-help').hidden = n > 1;
    $('plan-help').textContent = n ? 'Now add the next place.' : 'Pick a start, then each place on the way. You can also tap any spot on the map and choose “Add to trip”.';
    var ok = t && state === 'done', any = ok && (t.road > 0 || t.straight > 0);
    out.hidden = n < 2; sub.hidden = true; sub.textContent = '';
    if (n > 1) {
      out.textContent = state === 'busy' ? 'Finding the way…' : state === 'failed' ? gone : !t ? '' :
        (any ? miles(t.road + t.straight + t.off) + (legs.length > 1 ? ' in ' + legs.length + ' legs' : '') : 'No connected route') + (any && t.open ? ', ' + (t.open === 1 ? 'one leg' : t.open + ' legs') + ' without a route' : '');
      if (any && cur.kind === 'car' && t.road > 0) {
        sub.hidden = false;
        sub.textContent = 'Roughly ' + hours(t.secs) + ' to ' + hours(t.secs * 1.5) + ' of driving, from typical speeds for each kind of road. Snow, rough ground and stops take longer.';
      }
    }
    if (ok) {
      if (gone) note(gone, true);
      var s = t.sums, mine = cur.kind === 'foot' ? 'you' : 'your vehicle';
      if (s.norec > 30) note(miles(s.norec) + ': no record says whether ' + mine + ' may use it.', true);
      if (s.near > 30) note(miles(s.near) + ': beside or partly on a route listed as closed to your vehicle. Check it before you go.', true);
      if (s.highway > 30) note(miles(s.highway) + ' on highways, streets or main roads. An off-highway vehicle may not be allowed there: check state and county rules.', true);
      if (s.ground > 30) note(miles(s.ground) + ' cross ground not recorded as public. It may be private: ask first.', true);
      if (s.tribal > 30) note(miles(s.tribal) + ' cross tribal land: ask the tribe first.', true);
      if (s.military > 30) note(miles(s.military) + ' cross military land. It can be closed without notice.', true);
      if (s.season > 0) note('Part of it has limits by season or hour' + (t.seasons.length ? ': ' + t.seasons.join('; ') : '') + '.', true);
      if (s.permit > 0) note('Part of it needs a permit.', true);
      if (s.fourwd > 0) note(miles(s.fourwd) + ' are recorded as four-wheel drive only.', true);
      if (s.rough > 0) note(miles(s.rough) + ' are recorded as very rough.', true);
      if (s.width > 30) note(miles(s.width) + ' of trail with no recorded width: a wide machine may not fit.', true);
      if (t.gates) note(t.gates + (t.gates === 1 ? ' gate or barrier is' : ' gates or barriers are') + ' mapped on the way. Others may not be.', true);
      if (t.fords) note(t.fords + (t.fords === 1 ? ' creek crossing without a bridge is' : ' creek crossings without a bridge are') + ' mapped.', true);
      if (s.listed > 30) note(miles(s.listed) + ' follow a route in Forest Service or BLM records that lists your vehicle for that day. Orders and signs can differ.');
    }
    notes.hidden = !notes.childNodes.length;
    $('plan-key').hidden = !any;
    if (any) {
      var has = {};
      t.feats.forEach(function (f) { has[f.properties.kind] = true; });
      Array.prototype.forEach.call($('plan-key').children, function (li) { li.hidden = !has[li.dataset.kind]; });
    }
    $('plan-words').hidden = n < 2;
    var k = $('plan-vehicle');
    k.dataset.icon = KINDS[cur.kind][1];
    k.firstChild.textContent = KINDS[cur.kind][0];
    var d = dayOf(cur).split('-');
    k.lastChild.textContent = d[1] ? new Date(+d[0], +d[1] - 1, +d[2]).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
    $('plan-add-marks').hidden = !B.marks().length;
    ['plan-follow', 'plan-climb', 'plan-gpx'].forEach(function (id) { $(id).disabled = !any; });
    $('plan-follow').disabled = !any || !!t.open;
    $('plan-send').disabled = $('plan-see').disabled = !n;
    $('plan-keep').hidden = !cur.loose;
    $('plan-trips-open').textContent = trips.length ? 'My trips (' + trips.length + ')' : '';
    $('plan-trips-open').hidden = !trips.length;
  }
  function swap(i, j) {
    var p = cur.pts[i];
    cur.pts[i] = cur.pts[j]; cur.pts[j] = p;
    cur.pts.forEach(function (q) { q.straight = false; });            // the legs are other legs now
    changed();
    var row = list.querySelectorAll('.plan-point')[j], b = row && (row.querySelector('[data-icon=' + (j < i ? 'up' : 'down') + ']:not(:disabled)') || row.querySelector('button:not(:disabled)'));
    if (b) b.focus();
  }
  function changed() {
    if (cur.pts[0]) cur.pts[0].straight = false;
    if (trips.length < TRIPS) delete cur.loose;      // a shared trip that was changed is the visitor's own now
    keep(); find();
  }
  function add(p, name) {
    if (!cur) cur = fresh();
    if (cur.pts.length >= MOST) { B.toast(MOST + ' points is the most for one trip.', true); return false; }
    if (!B.inArea(p)) { B.toast('That place is outside this map.', true); return false; }
    cur.pts.push({ lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5), name: clean(name, 60), straight: false });
    changed();
    return true;
  }
  function go(v) {
    if (adding && v !== 'main') tapping(false);
    view = v;
    if (v === 'trips') listTrips();
    if (v === 'marks') listMarks();
    if (v === 'kind') {
      Array.prototype.forEach.call(bar.querySelectorAll('[data-plan]'), function (b) { b.setAttribute('aria-pressed', String(b.dataset.plan === cur.kind)); });
      $('plan-day').value = dayOf(cur); $('plan-day').min = today();
    }
    show();
    bar.scrollTop = 0;
    if (v !== 'main') { var f = $('plan-' + v).querySelector('button'); if (f) f.focus(); }
  }
  function open() {
    if (B.stand && B.stand.on()) { B.toast('Leave the standing view first.', true); return false; }
    B.only('plan');
    if (!cur) cur = fresh();
    bar.hidden = false; quiet = false; adding = false;
    go('main');
    if (!legs && cur.pts.length > 1) find(); else draw();
    return true;
  }
  function close() {
    tapping(false);
    bar.hidden = true; quiet = false;
    if (cur && cur.loose) { cur = null; legs = null; }
    draw();
    B.only();
  }
  function tapping(on) {
    adding = on;
    B.busy = on;                        // map.js leaves taps alone while this is set
    bar.classList.toggle('plan-small', on);
    map.getCanvas().style.cursor = on ? 'crosshair' : '';
  }
  B.bars.plan = {
    hide: function () { if (bar.hidden) return; quiet = true; if (adding) tapping(false); bar.hidden = true; },
    back: function () { if (quiet) { quiet = false; bar.hidden = false; show(); } }
  };

  // ---- Ways to add a point
  var NAMED = { sites: '', lakes: '', trails: 'On ', roads_added: 'On ' }, TOP = ['sites', 'trails', 'roads_added', 'lakes'];
  map.on('click', function (e) {
    if (!adding) return;
    var drawn = [];
    try { drawn = map.queryRenderedFeatures([[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]]); } catch (err) { /* names being drawn anew: the point goes without one */ }
    var near = drawn.concat(B.layers.hiddenAt(e.lngLat, 11))
      .filter(function (f) { return f.source in NAMED && f.properties.name; })
      .sort(function (a, b) { return TOP.indexOf(a.source) - TOP.indexOf(b.source); })[0];      // a part switched off in Layers still gives its name
    if (add(e.lngLat, near ? NAMED[near.source] + near.properties.name : '')) show();
  });
  $('plan-add-tap').addEventListener('click', function () { tapping(true); show(); $('plan-tap-done').focus(); });
  $('plan-tap-done').addEventListener('click', function () { tapping(false); show(); look(); $('plan-add-tap').focus(); });
  $('plan-undo').addEventListener('click', function () { cur.pts.pop(); changed(); });
  $('plan-add-search').addEventListener('click', function () {
    var box = $('find');
    bar.hidden = true; quiet = true;
    B.find(true);
    B.pick = function (p, name) { back(); if (add(p, name)) look(); };
    function back() { eye.disconnect(); B.pick = null; if (quiet) { quiet = false; bar.hidden = false; show(); setTimeout(function () { $('plan-add-search').focus({ preventScroll: true }); }, 60); } }      // later: Enter in the box must not press it
    var eye = new MutationObserver(function () { if (box.hidden) setTimeout(function () { if (B.pick) back(); }, 0); });
    eye.observe(box, { attributes: true, attributeFilter: ['hidden'] });
  });
  $('plan-add-me').addEventListener('click', function () { B.whereAmI(function (r) { if (!bar.hidden && add({ lng: r.at[0], lat: r.at[1] }, 'Where I was')) look(); }); });
  $('plan-add-marks').addEventListener('click', function () { go('marks'); });
  function listMarks() {
    var box = $('plan-marks-list');
    box.textContent = '';
    B.marks().forEach(function (m, i) { button(m.name || 'Marker ' + (i + 1) + ', ' + spot(m), 'pin', function () { go('main'); if (add(m, m.name || 'Marker ' + (i + 1))) look(); }, box); });
  }
  B.actions.push({ icon: 'trip', label: 'Add to trip', run: function (c) {
    var name = c.name || (c.source === 'sites' || c.source === 'lakes' ? c.props.name : '');
    if (!open()) return;
    if (add(c.lngLat, name)) { if (cur.pts.length > 1) look(); else B.toast('Added as the start of the trip. Now add the next place.'); }
  } });

  // ---- My trips
  function listTrips() {
    var box = $('plan-trips-list'), sure = null;
    box.textContent = '';
    trips.forEach(function (t) {
      var row = el('div', '', 'plan-trip', box);
      var b = button(t.name || (t.pts[0].name || 'Trip') + (t.pts.length > 1 ? ' to ' + (t.pts[t.pts.length - 1].name || spot(t.pts[t.pts.length - 1])) : ''), 'trip', function () { cur = t; legs = null; keep(); go('main'); find(); look(); }, row);
      if (cur && t.id === cur.id) b.setAttribute('aria-current', 'true');
      el('small', t.pts.length + (t.pts.length === 1 ? ' point' : ' points') + ', ' + KINDS[t.kind][0].replace(/,.*/, ''), '', b);
      var x = button('', 'remove', function () {
        if (sure !== t) { sure = t; x.classList.add('plan-sure'); x.setAttribute('aria-label', 'Tap again to delete this trip'); B.toast('Tap the bin again to delete “' + b.firstChild.textContent + '”.'); return; }
        trips.splice(trips.indexOf(t), 1);
        if (cur && cur.id === t.id) { cur = fresh(); legs = null; draw(); }
        keep();
        if (trips.length) go('trips'); else go('main');
      }, row);
      x.setAttribute('aria-label', 'Delete ' + b.firstChild.textContent);
    });
  }
  $('plan-trips-open').addEventListener('click', function () { go('trips'); });
  $('plan-new').addEventListener('click', function () {
    if (trips.length >= TRIPS) { B.toast(TRIPS + ' trips is the most this map keeps. Delete one first.', true); return; }
    cur = fresh(); legs = null; go('main'); find(); $('plan-add-tap').focus();
  });
  $('plan-keep').addEventListener('click', function () {
    if (trips.length >= TRIPS) { B.toast(TRIPS + ' trips is the most this map keeps. Delete one first.', true); return; }
    delete cur.loose; keep(); show(); B.toast('Kept on this device, under My trips.');
  });
  title.addEventListener('input', function () { cur.name = clean(title.value, 60); keep(); });
  title.addEventListener('keydown', function (e) { if (e.key === 'Enter') title.blur(); });
  Array.prototype.forEach.call(bar.querySelectorAll('.plan-back'), function (b) { b.addEventListener('click', function () { go('main'); }); });

  // ---- Vehicle and day
  $('plan-vehicle').addEventListener('click', function () { go('kind'); });
  bar.addEventListener('click', function (e) {
    var b = e.target.closest('[data-plan]');
    if (!b) return;
    cur.kind = b.dataset.plan;
    go('main'); changed(); $('plan-vehicle').focus();
  });
  $('plan-day').addEventListener('change', function () { cur.day = $('plan-day').value; changed(); });
  bar.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    if (adding) $('plan-tap-done').click(); else if (view !== 'main') { go('main'); $('plan-vehicle').focus(); } else { close(); $('tools-open').focus(); }
  });
  $('plan-close').addEventListener('click', function () { close(); $('tools-open').focus(); });
  $('plan-see').addEventListener('click', look);
  $('tool-plan').addEventListener('click', function () {
    B.tools(false);
    if (open()) { if (cur.pts.length) look(); $(cur.pts.length ? 'plan-vehicle' : 'plan-add-tap').focus({ preventScroll: true }); bar.scrollTop = 0; }
  });

  // ---- Climb, GPX, a link
  function called() { return cur.name || 'Trip'; }
  $('plan-climb').addEventListener('click', function () { var t = whole(); B.climb(t.roads.length ? t.roads : t.lines, called()); });
  $('plan-gpx').addEventListener('click', function () {
    var t = whole(), esc = B.esc, year = new Date().getFullYear();
    function seg(l) { return '    <trkseg>' + l.map(function (p) { return '<trkpt lat="' + p[1].toFixed(6) + '" lon="' + p[0].toFixed(6) + '"/>'; }).join('') + '</trkseg>'; }
    var body = '  <metadata><name>' + esc(called()) + '</name><desc>' + esc(WORDS) + '</desc><copyright author="OpenStreetMap contributors"><year>' + year +
      '</year><license>https://opendatacommons.org/licenses/odbl/1-0/</license></copyright></metadata>\n' +
      cur.pts.map(function (p, i) { return '  <wpt lat="' + p.lat.toFixed(6) + '" lon="' + p.lng.toFixed(6) + '"><name>' + esc(letter(i) + (p.name ? ' ' + p.name : '')) + '</name></wpt>'; }).join('\n') +
      (t.roads.length ? '\n  <trk><name>' + esc(called()) + '</name>\n' + t.roads.map(seg).join('\n') + '\n  </trk>' : '') +
      (t.lines.length ? '\n  <trk><name>Straight lines, not a road or trail</name>\n' + t.lines.map(seg).join('\n') + '\n  </trk>' : '');
    B.saveFile('trailcheat-' + (cur.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'trip') + '.gpx', body);
    B.toast('Saved as a GPX file with your points and the route. ' + (t.open ? 'A leg without a route is not in it. ' : '') + 'Open it in Avenza, Gaia, onX or any GPS app.');
  });
  function link() {                      // after the #: never reaches a server
    return window.location.origin + '/map#trip=1~' + cur.kind + '~' + encodeURIComponent(cur.name) + '~' + cur.pts.map(function (p) {
      return p.lat.toFixed(5) + ',' + p.lng.toFixed(5) + ',' + (p.straight ? 1 : 0) + ',' + encodeURIComponent(p.name);
    }).join('~');
  }
  $('plan-send').addEventListener('click', function () {
    var at = link(), full = called() + ', planned on Trailcheat. Not checked on the ground: signs and the motor vehicle use map decide.\n' + at;
    function copy() {
      if (!navigator.clipboard) { window.prompt('Copy this:', at); return; }
      navigator.clipboard.writeText(full).then(function () { B.toast('Copied: a link that holds every point of this trip. Anyone with the link can see them.'); }, function () { window.prompt('Copy this:', at); });
    }
    if (navigator.share) navigator.share({ text: full }).catch(function (e) { if (!e || e.name !== 'AbortError') copy(); }); else copy();
  });
  function fromLink() {
    var m = /^#trip=1(?:~|%7E)(.+)$/i.exec(window.location.hash);
    if (!m) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    try {
      var f = m[1].replace(/%7E/gi, '~').split('~').map(decodeURIComponent);
      var t = read({ kind: f[0], name: f[1], pts: f.slice(2).map(function (s) { var q = s.split(','); return { lat: parseFloat(q[0]), lng: parseFloat(q[1]), straight: q[2] === '1', name: q.slice(3).join(',') }; }) });
      if (!t || !t.pts.length) throw new Error('empty');
      t.loose = true;
      var lost = f.length - 2 - t.pts.length;
      cur = t; legs = null;
      if (open()) look();
      if (lost > 0) B.toast((lost === 1 ? 'One point' : lost + ' points') + ' of that trip could not be used: damaged, outside this map, or over ' + MOST + '. The trip is not complete.', true);
    } catch (e) { B.toast('That trip link is damaged, or its places are outside this map.', true); }
  }

  // ---- Following a trip: the visitor's own position against the route, on the device
  var goBar = $('trip-bar'), going = null, watch = null, lock = null, me = null, tick = null, along = 0, wasOff = null;
  function begin(t) {
    if (!navigator.geolocation) { B.toast('This device does not share its location with web pages.', true); return; }
    halt();
    going = t; along = 0; me = null; wasOff = null;
    var c = [0];
    for (var i = 1; i < t.line.length; i++) c.push(c[i - 1] + metres(t.line[i - 1], t.line[i]));
    t.far = c;
    try { window.localStorage.setItem('trip-now', JSON.stringify({ name: t.name, names: t.names, line: t.line.map(function (p) { return [+p[0].toFixed(5), +p[1].toFixed(5)]; }), marks: t.marks.map(Math.round), feats: t.feats, pts: t.pts })); } catch (e) { /* no room: it works until the page closes */ }
    $('trip-go').hidden = true;
    goBar.hidden = false;
    watch = navigator.geolocation.watchPosition(function (g) {
      var first = !me;
      me = { at: [g.coords.longitude, g.coords.latitude], within: g.coords.accuracy, when: Date.now() };
      where(); tellWhere(); dot();
      if (first) map.easeTo({ center: me.at, zoom: Math.max(map.getZoom(), 13) });
    }, function (e) {
      if (e.code === 1) { stop(); B.toast('Location is blocked. Allow it for this site in your browser settings, then try again.', true); }
    }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 60000 });
    tick = setInterval(tellWhere, 5000);
    if (B.geo && B.geo._watchState === 'OFF') B.geo.trigger();          // the map's own dot: the visitor's icon (js/me.js), and the map goes along with them
    awake(); tellWhere(); draw(); dot();
  }
  function awake() {
    if (watch === null || !navigator.wakeLock || document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then(function (l) { if (watch !== null) lock = l; else l.release(); }, function () { /* low battery */ });
  }
  document.addEventListener('visibilitychange', awake);
  function halt() {
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = null; me = null;
    if (lock) { lock.release(); lock = null; }
    clearInterval(tick);
  }
  function stop() {
    halt(); going = null; goBar.hidden = true;
    try { window.localStorage.removeItem('trip-now'); } catch (e) { /* private mode */ }
    dot(); draw();
  }
  // Where on the route: the nearest piece, but a route can pass the same place twice, so among pieces about as near the one
  // next after where the visitor last was
  function where() {
    var L = going.line, k = Math.cos(me.at[1] * Math.PI / 180) * 111320, n = 111132, near = Infinity, all = [], i;
    for (i = 1; i < L.length; i++) {
      var ax = (L[i - 1][0] - me.at[0]) * k, ay = (L[i - 1][1] - me.at[1]) * n, vx = (L[i][0] - me.at[0]) * k - ax, vy = (L[i][1] - me.at[1]) * n - ay;
      var t = Math.max(0, Math.min(1, -(ax * vx + ay * vy) / (vx * vx + vy * vy || 1))), d = Math.hypot(ax + t * vx, ay + t * vy);
      all.push([d, going.far[i - 1] + t * (going.far[i] - going.far[i - 1]), i, t]);
      if (d < near) near = d;
    }
    var reach = near + Math.max(15, Math.min(60, me.within)), best = null, least = Infinity;
    all.forEach(function (a) {
      if (a[0] > reach) return;
      var step = a[1] - along, cost = (step < 0 ? -2 * step : step) + a[0];
      if (cost < least) { least = cost; best = a; }
    });
    along = best[1]; going.off = best[0];
    going.on = [L[best[2] - 1][0] + (L[best[2]][0] - L[best[2] - 1][0]) * best[3], L[best[2] - 1][1] + (L[best[2]][1] - L[best[2] - 1][1]) * best[3]];
  }
  var SIDES = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  function tellWhere() {
    if (!going) return;
    var big = $('trip-out'), small = $('trip-sub'), side = $('trip-side');
    if (!me) { big.textContent = 'Finding you…'; small.textContent = going.name; return; }
    var end = going.marks.length - 1, next = 1, off = going.off > Math.max(50, Math.min(200, me.within * 1.5));
    while (next < end && going.marks[next] - along < 30) next++;
    var there = end && going.marks[end] - along < Math.max(30, Math.min(60, me.within)) && !off;
    big.textContent = there ? 'You are at the end of the trip.' : miles(going.marks[next] - along) + ' to ' + letter(next) + (going.names[next] ? ', ' + going.names[next] : '');
    small.textContent = (there || next === end ? '' : miles(going.marks[end] - along) + ' to the end. ') + (Date.now() - me.when > 30000 ? 'Your position is ' + Math.round((Date.now() - me.when) / 1000) + ' seconds old. ' : '') +
      'Not turn-by-turn, and not checked on the ground: signs and the motor vehicle use map decide.';
    var words = off ? 'Off the route: it is ' + miles(going.off) + ' to the ' + SIDES[Math.round(B.math.bearing(me.at, going.on) / 45) % 8] + '.' : 'On the route.';
    if (side.textContent !== words) side.textContent = words;
    side.classList.toggle('plan-warn', off);
    if (off && wasOff === false && navigator.vibrate) navigator.vibrate(200);
    wasOff = off;
  }
  function dot() {
    var data = going && me && !document.querySelector('.maplibregl-user-location-dot') ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: me.at } }] } : NONE;
    if (map.getSource('plan-me')) map.getSource('plan-me').setData(data);
    else if (data.features.length) try {
      map.addSource('plan-me', { type: 'geojson', data: data });
      map.addLayer({ id: 'plan-me', type: 'circle', source: 'plan-me', paint: { 'circle-radius': 8, 'circle-color': '#1da1f2', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } });
    } catch (e) { /* drawn with the next position */ }
  }
  $('plan-follow').addEventListener('click', function () {
    var t = whole();
    tapping(false); bar.hidden = true; quiet = false;
    B.only();
    begin({ name: called(), names: cur.pts.map(function (p) { return p.name; }), line: t.line, marks: t.marks, feats: t.feats, pts: cur.pts.map(function (p) { return { lat: p.lat, lng: p.lng }; }) });
  });
  $('trip-stop').addEventListener('click', stop);
  $('trip-plan').addEventListener('click', function () { if (open()) look(); });

  if (B.embed) return;
  try {                                  // the page was closed or reloaded on the way: offer to go on, with no signal needed
    var was = JSON.parse(window.localStorage.getItem('trip-now') || 'null');
    if (was && Array.isArray(was.line) && was.line.length > 1 && Array.isArray(was.marks) && Array.isArray(was.names) && Array.isArray(was.feats) && Array.isArray(was.pts)) {
      goBar.hidden = false;
      $('trip-out').textContent = 'Carry on with ' + clean(was.name, 60) + '?';
      $('trip-sub').textContent = 'Your trip is still on this device.';
      $('trip-go').hidden = false;
      $('trip-go').addEventListener('click', function () { begin(was); });
    }
  } catch (e) { /* nothing to carry on */ }
  fromLink();
  window.addEventListener('hashchange', fromLink);
})();
