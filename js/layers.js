/* Trailcheat: every part of a layer has its own switch ("closed roads", "motorcycles only", "fuel"), next to the switch of the
   whole layer. window.BCM.layers is what buttons and menus call:

     get(id), set(id, on)      a whole layer ('roads', 'radar' ...), exactly as its switch in the Layers panel does it
     parts(id)                 [{ key, label, on, count }] in legend order; [] where a layer has only one kind of thing, or is a
                               picture from a server (steepness, snow depth, radar) that cannot be taken apart
     part(key, on)             one part; switching a part on also switches its layer on
     only(key)                 this part and no other of its layer
     all(id)                   every part of the layer on again (the layer's own switch stays as it is)
     hidden(), hidden(id)      how many parts are off, in the layers now on, or in one layer. Show it: a hidden part must never
                               look like "no roads here"
     'bcm:layers'              event on document after a change from anywhere, once for a burst of changes

   A key is the one in js/legend.js. KINDS below says which part a line belongs to, in the same order as the colors in js/map.js:
   change one and the other must follow. Every map layer that draws from a source gets the condition, so a casing, a name or a
   green "What are you driving?" line cannot stay behind.

   Seasonal (dashed) crosses the colors of the motor routes, so it is a second question: a route shows when its color is on AND, if
   it is dashed, "seasonal" is on. only('mvumSeasonal') hides the routes open all year and leaves the colors alone; the part then
   also says only: true, until it is switched or all('mvum') is called.

   Choices are kept on the device ('part:<key>'), like the layer switches. A part never switched is on. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B || !B.map) return;
  var map = B.map, LEGEND = window.LEGEND, SEASON = 'mvumSeasonal';

  // source -> [[property, values, part], ...], then the part of everything else. The first that fits wins. '' is never drawn.
  var KINDS = {
    roads_added: [[['kind', ['main'], 'roadMain'], ['kind', ['open'], 'roadOpen'], ['kind', ['closed'], 'roadClosed'], ['kind', ['unclear'], 'roadUnclear']], 'roadOther'],
    mvum_roads: [[['symbol', ['3', '4'], 'mvumHighway'], ['symbol', ['11', '12'], 'mvumSpecial']], 'mvumAll'],
    mvum_trails: [[['symbol', ['5', '6'], 'mvumAll'], ['symbol', ['7', '8', '16', '17'], 'mvumTrail50'], ['symbol', ['9', '10'], 'mvumMoto']], 'mvumSpecial'],
    trails: [[['wilderness', [true], 'trailWilderness'], ['motor', [true], 'trailMotor']], 'trailOther'],
    land: [[['kind', ['National forest'], 'landForest'], ['kind', ['BLM land'], 'landBLM'],
      ['kind', ['State land', 'State park', 'State wildlife area', 'Local government land'], 'landState'],
      ['kind', ['Tribal land'], 'landTribal'], ['kind', ['Private land'], '']], 'landOther'],
    creeks: [[], 'creek'], lakes: [[], 'lake'],
    sites: [Object.keys(LEGEND).filter(function (k) { return LEGEND[k].icon && k.indexOf('site') === 0; }).map(function (k) { return ['icon', [k], k]; }), ''],
    ski_areas: [[], 'skiArea'], ski_lifts: [[], 'skiLift'],
    ski_runs: [[['color', ['green'], 'skiEasy'], ['color', ['blue'], 'skiMore'], ['color', ['expert'], 'skiExpert']], 'skiMost'],
    tax_lots: [[['private', [true], 'lotPrivate']], 'lotPublic'],
    hunt_units: [[], 'huntUnit'], hunt_areas: [[['kind', ['travel'], 'huntTravel']], 'huntAccess'],
    cell: null                                        // depends on the carrier picked: B.cellLevel in js/map.js
  };
  var MVUM = ['mvum_roads', 'mvum_trails'];
  // Not drawn, or drawn see-through: these answer "whose land is this?" on a tap, whatever shading is switched off.
  var ANSWERS = ['land-fill', 'lots-fill'];

  var GROUP = {}, PARTS = {}, FROM = {}, state = {};      // part -> layer, layer -> parts, layer -> sources, part -> '1', '0' or 'only'
  function keysOf(source) {
    if (source === 'cell') return ['cell2', 'cell1'];
    return KINDS[source][0].map(function (t) { return t[2]; }).concat(KINDS[source][1]).filter(Boolean).concat(MVUM.indexOf(source) < 0 ? [] : SEASON);
  }
  B.groups.forEach(function (g) {
    var mine = g.samples.map(function (s) { return s.key; });
    FROM[g.id] = Object.keys(KINDS).filter(function (s) { return keysOf(s).some(function (k) { return mine.indexOf(k) >= 0; }); });
    PARTS[g.id] = FROM[g.id].length ? mine : [];
    PARTS[g.id].forEach(function (k) {
      GROUP[k] = g;
      try { state[k] = window.localStorage.getItem('part:' + k); } catch (e) { /* private mode */ }
      if (state[k] !== '0' && !(state[k] === 'only' && k === SEASON)) state[k] = '1';
    });
  });
  function group(id) { return B.groups.filter(function (g) { return g.id === id; })[0]; }
  function put(key, v) {
    state[key] = v;
    try { window.localStorage.setItem('part:' + key, v); } catch (e) { /* private mode */ }
  }

  // ---- Which part a line belongs to: once for the map library, once for our own drawing (js/around.js) and counting
  function kindRule(source) {
    if (source === 'cell') return ['case', ['>=', B.cellLevel(), 2], 'cell2', 'cell1'];
    var out = ['case'];
    KINDS[source][0].forEach(function (t) { out.push(['in', ['get', t[0]], ['literal', t[1]]], t[2]); });
    return out.length > 1 ? out.concat(KINDS[source][1]) : KINDS[source][1];
  }
  function kindOf(source, p) {
    var hit = KINDS[source][0].filter(function (t) { return t[1].indexOf(p[t[0]]) >= 0; })[0];
    return hit ? hit[2] : KINDS[source][1];
  }
  function rule(source) {                             // what may show of a source; null = all of it
    var off = keysOf(source).filter(function (k) { return state[k] === '0' && k !== SEASON; }), all = ['all'];
    if (off.length) all.push(['!', ['in', kindRule(source), ['literal', off]]]);
    if (MVUM.indexOf(source) >= 0 && state[SEASON] !== '1') all.push([state[SEASON] === '0' ? '!=' : '==', ['get', 'seasonal'], true]);
    return all.length > 1 ? all : null;
  }
  function shows(source, p) {
    if (!KINDS[source]) return true;
    if (state[kindOf(source, p)] === '0') return false;
    return MVUM.indexOf(source) < 0 || state[SEASON] === '1' || (p.seasonal === true) === (state[SEASON] === 'only');
  }

  var tint = null;
  function apply() {
    var rules = {};
    map.getLayersOrder().forEach(function (id) {
      var source = map.getLayer(id).source;
      if (!(source in KINDS) || ANSWERS.indexOf(id) >= 0) return;
      if (!(source in rules)) rules[source] = rule(source);
      B.limit('parts', id, rules[source]);
    });
    if (map.getLayer('lots-fill')) {
      if (tint === null) tint = map.getPaintProperty('lots-fill', 'fill-opacity');
      var want = state.lotPrivate === '0' ? 0 : tint;
      if (JSON.stringify(want) !== JSON.stringify(map.getPaintProperty('lots-fill', 'fill-opacity'))) map.setPaintProperty('lots-fill', 'fill-opacity', want);
    }
  }

  // ---- How many are on screen. Boxes are worked out once for each set of loaded features.
  var boxes = {};
  function boxed(source) {
    var all = B.held(source), b = boxes[source];
    if (!all || !all.length) return null;
    if (b && b.all === all) return b;
    b = boxes[source] = { all: all, box: new Float64Array(all.length * 4) };
    all.forEach(function (f, n) {
      var w = Infinity, s = Infinity, e = -Infinity, t = -Infinity;
      (function walk(c) {
        if (typeof c[0] !== 'number') { c.forEach(walk); return; }
        if (c[0] < w) w = c[0]; if (c[0] > e) e = c[0]; if (c[1] < s) s = c[1]; if (c[1] > t) t = c[1];
      })((f.geometry && f.geometry.coordinates) || []);
      b.box.set([w, s, e, t], n * 4);
    });
    return b;
  }
  function near(source, box, each) {
    var b = boxed(source);
    if (!b) return false;
    for (var i = 0, n = 0; n < b.all.length; n++, i += 4) {
      if (b.box[i] <= box[2] && b.box[i + 2] >= box[0] && b.box[i + 1] <= box[3] && b.box[i + 3] >= box[1]) each(b.all[n]);
    }
    return true;
  }
  function counts(id) {
    // Land comes in pieces and coverage in one shape for a whole area: a number would say nothing. Nothing loaded is not "none".
    if (!live(group(id)) || id === 'land' || id === 'cell') return null;
    var v = B.flatBounds(), box = [v.getWest(), v.getSouth(), v.getEast(), v.getNorth()], out = {}, some = false;
    FROM[id].forEach(function (s) {
      some = near(s, box, function (f) {
        var p = f.properties, k = kindOf(s, p);
        out[k] = (out[k] || 0) + 1;
        if (MVUM.indexOf(s) >= 0 && p.seasonal === true) out[SEASON] = (out[SEASON] || 0) + 1;
      }) || some;
    });
    return some ? out : null;
  }

  // ---- What is hidden at a spot: a popup and a trip's point must not read as if it were not there.
  // 13 dots reach the corners of the 9 dot box a tap looks in (map.js).
  function hiddenAt(at, px) {
    var m = (px || 13) * 78271.517 * Math.cos(at.lat * Math.PI / 180) / Math.pow(2, map.getZoom());
    var kx = 111320 * Math.cos(at.lat * Math.PI / 180), ky = 111320, out = [];
    function close(c) {
      if (!c.length) return false;
      if (typeof c[0] === 'number') return Math.hypot((c[0] - at.lng) * kx, (c[1] - at.lat) * ky) <= m;
      if (typeof c[0][0] !== 'number') return c.some(close);
      return c.some(function (q, i) {
        var p = c[i ? i - 1 : 0], x = (p[0] - at.lng) * kx, y = (p[1] - at.lat) * ky, dx = (q[0] - p[0]) * kx, dy = (q[1] - p[1]) * ky;
        var t = Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(x + t * dx, y + t * dy) <= m;
      });
    }
    ['sites', 'trails', 'mvum_roads', 'mvum_trails', 'roads_added', 'lakes'].forEach(function (s) {
      if (!rule(s) || !live(GROUP[keysOf(s)[0]])) return;
      near(s, [at.lng - m / kx, at.lat - m / ky, at.lng + m / kx, at.lat + m / ky], function (f) {
        if (!shows(s, f.properties) && close(f.geometry.coordinates)) out.push({ source: s, properties: f.properties });
      });
    });
    return out.reverse();                             // the one drawn last lies on top, as in the map library's own answers
  }

  // ---- The interface
  // "What are you driving?" draws motor routes and trails even with their layers off, and the parts hold there too.
  function live(g) {
    var ride = (g.id === 'mvum' || g.id === 'trails') && B.ride && B.ride();
    return g.on || !!(ride && ride.kind !== 'bicycle');
  }
  function off(id) { return PARTS[id].filter(function (k) { return state[k] !== '1'; }).length; }
  function empty(id) {                                // nothing at all of it can show
    return PARTS[id].length > 0 && PARTS[id].every(function (k) { return k === SEASON || state[k] === '0'; });
  }
  var told = false;
  function changed() {
    if (told) return;
    told = true;
    Promise.resolve().then(function () { told = false; document.dispatchEvent(new CustomEvent('bcm:layers')); });
  }
  function done() { apply(); changed(); }
  var plain = B.setGroup;
  // The one way a layer is switched, whoever asks. Switched on with every part off, it would look broken: its parts come back.
  B.setGroup = function (id, on) {
    var g = group(id);
    if (!g) return;
    if (on && !g.on && empty(id)) PARTS[id].forEach(function (k) { put(k, '1'); });
    plain(id, !!on);
    done();
  };
  B.layers = {
    get: function (id) { var g = group(id); return !!g && g.on; },
    set: function (id, on) { B.setGroup(id, on); },
    parts: function (id) {
      if (!PARTS[id] || !PARTS[id].length) return [];
      var n = counts(id);
      return PARTS[id].map(function (k) {
        var p = { key: k, label: LEGEND[k].label, on: state[k] !== '0', count: n && k !== 'skiArea' ? n[k] || 0 : null };
        if (state[k] === 'only') p.only = true;
        return p;
      });
    },
    part: function (key, on) {
      var g = GROUP[key];
      if (!g) return;
      put(key, on ? '1' : '0');
      if (on && !g.on) B.setGroup(g.id, true); else done();
    },
    only: function (key) {
      var g = GROUP[key];
      if (!g) return;
      PARTS[g.id].forEach(function (k) { put(k, key === SEASON ? (k === SEASON ? 'only' : '1') : k === key || k === SEASON ? '1' : '0'); });
      if (!g.on) B.setGroup(g.id, true); else done();
    },
    all: function (id) {
      if (!PARTS[id]) return;
      PARTS[id].forEach(function (k) { put(k, '1'); });
      done();
    },
    hidden: function (id) {
      if (id) return PARTS[id] ? off(id) : 0;
      return B.groups.reduce(function (n, g) { return n + (live(g) ? off(g.id) : 0); }, 0);
    },
    // For the other scripts, not for buttons
    apply: apply, changed: changed, shows: shows, hiddenAt: hiddenAt
  };

  // ---- Plain switches beside the samples in the Layers panel
  var boxesIn = {}, notes = {};
  B.groups.forEach(function (g) {
    var sec = document.getElementById('sec-' + g.id);
    if (!sec || !PARTS[g.id].length) return;
    var note = notes[g.id] = document.createElement('p');
    note.className = 'layer-note';
    note.setAttribute('role', 'status');
    sec.insertBefore(note, sec.querySelector('.samples'));
    Array.prototype.forEach.call(sec.querySelectorAll('.samples li'), function (li) {
      var key = li.dataset.key, lab = document.createElement('label'), cb = document.createElement('input');
      lab.className = 'switch';
      lab.style.flex = '1';
      while (li.firstChild) lab.appendChild(li.firstChild);
      lab.children[1].style.flex = '1';
      cb.type = 'checkbox';
      cb.addEventListener('change', function () { B.layers.part(key, cb.checked); });
      lab.appendChild(cb);
      li.appendChild(lab);
      boxesIn[key] = cb;
    });
  });
  function panel() {
    Object.keys(boxesIn).forEach(function (k) { boxesIn[k].checked = state[k] !== '0'; boxesIn[k].disabled = !GROUP[k].on; });
    Object.keys(notes).forEach(function (id) {
      var n = off(id);
      notes[id].hidden = !n;
      notes[id].textContent = state[SEASON] === 'only' && id === 'mvum' ? 'Only seasonal routes are shown. The others are hidden, not missing.' :
        n === 1 ? 'One kind is switched off: hidden, not missing.' : n + ' kinds are switched off: hidden, not missing.';
    });
  }
  document.addEventListener('bcm:layers', panel);
  panel();
  if (map.getLayer('land-fill')) apply();             // the map was ready before this file
})();
