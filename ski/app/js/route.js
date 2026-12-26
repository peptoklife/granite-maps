/* Directions over the mapped runs and lifts. Runs are only used downhill, lifts only uphill. No page code here, so it can be tested on its own. */
(function (root) {
  'use strict';
  var RANK = { green: 1, blue: 2, black: 3, expert: 4 };
  var SPEED = { green: 5, blue: 5.5, black: 4, expert: 2.5 };           // metres a second, only used to compare ways
  var EXTRA = { green: 1, blue: 1.1, black: 1.4, expert: 2 };            // lean to the easier of two similar ways
  // European ratings. A ski route is not in the list: it is not groomed, so nobody is ever sent there.
  var EU = { RANK: { blue: 1, red: 2, black: 3 }, SPEED: { blue: 5, red: 5.5, black: 4 }, EXTRA: { blue: 1, red: 1.1, black: 1.4 } };
  var STEP = 20;                                                        // metres between points where a run can be joined

  var STEEP = 0.45;                                                     // no short cut off the runs is steeper than about 24 degrees

  function metres(a, b) {
    var k = Math.PI / 180 * 6371000, x = (b[0] - a[0]) * k * Math.cos((a[1] + b[1]) / 2 * Math.PI / 180), y = (b[1] - a[1]) * k;
    return Math.sqrt(x * x + y * y);
  }
  function lengthOf(c) { var s = 0; for (var i = 1; i < c.length; i++) s += metres(c[i - 1], c[i]); return s; }
  function liftSpeed(type) {
    var t = type.toLowerCase();
    return /high-speed|gondola|tram/.test(t) ? 5 : /carpet/.test(t) ? 0.7 : /rope|t-bar|platter|poma/.test(t) ? 2 : 2.3;
  }

  function build(data) {
    var eu = data.runs.rating === 'eu', rank = eu ? EU.RANK : RANK, speed = eu ? EU.SPEED : SPEED, extra = eu ? EU.EXTRA : EXTRA;
    var nodes = [], edges = [], back = [], index = {}, runNodes = [], lifts = [], runs = [], places = [];
    function node(c) {
      var k = c[0].toFixed(6) + ',' + c[1].toFixed(6);
      if (index[k] === undefined) { index[k] = nodes.length; nodes.push(c); edges.push([]); back.push(0); }
      return index[k];
    }
    function alone(c) { nodes.push(c); edges.push([]); back.push(0); return nodes.length - 1; }   // a lift station or a place, joined only by the links below
    function link(a, b, e) { edges[a].push({ to: b, m: e.m, cost: e.cost, kind: e.kind, f: e.f }); back[b]++; }

    data.runs.features.forEach(function (f) {
      var p = f.properties, c = f.geometry.coordinates;
      if (!p.on_resort_map || !rank[p.color]) return;                   // off the resort's map, or a terrain park: never sent there
      var ids = [node(c[0])], flat = p.drop_ft < 16 && p.length_ft < 650;
      for (var i = 1; i < c.length; i++) {
        var a = c[i - 1], b = c[i], n = Math.ceil(metres(a, b) / STEP);
        for (var j = 1; j <= n; j++) {
          var t = j / n;
          ids.push(j === n ? node(b) : node([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]));
        }
      }
      for (i = 1; i < ids.length; i++) {
        var m = metres(nodes[ids[i - 1]], nodes[ids[i]]), e = { m: m, cost: m / speed[p.color] * extra[p.color], kind: 'run', f: f };
        link(ids[i - 1], ids[i], e);
        if (flat) link(ids[i], ids[i - 1], { m: m, cost: m, kind: 'run', f: f });
      }
      runs.push({ f: f, first: ids[0], last: ids[ids.length - 1], ids: ids });
    });
    runs.forEach(function (r) { r.ids.forEach(function (i) { if (!runNodes[i]) runNodes[i] = true; }); });
    var onRun = Object.keys(runNodes).map(Number);

    // A short push on the snow. It never climbs more than `up` metres.
    function near(c, max, up, into) {
      var out = [];
      onRun.forEach(function (i) {
        var d = metres(c, nodes[i]), climb = into ? c[2] - nodes[i][2] : nodes[i][2] - c[2];
        if (d <= max && climb <= up && -climb <= Math.max(6, d * STEEP)) out.push({ i: i, m: d, cost: d / 0.8 + Math.max(0, climb) * 6 });
      });
      return out;
    }
    // Run ends that the map draws a little short of the next run.
    runs.forEach(function (r) {
      if (!edges[r.last].length) near(nodes[r.last], 30, 2, false).forEach(function (q) { if (r.ids.indexOf(q.i) < 0) link(r.last, q.i, { m: q.m, cost: q.cost, kind: 'walk' }); });
      if (!back[r.first]) near(nodes[r.first], 30, 2, true).forEach(function (q) { if (r.ids.indexOf(q.i) < 0) link(q.i, r.first, { m: q.m, cost: q.cost, kind: 'walk' }); });
    });
    data.lifts.features.forEach(function (f) {
      if (/tub/i.test(f.properties.type)) return;                       // tubing only
      var c = f.geometry.coordinates, L = { f: f, bottom: alone(c[0]), top: alone(c[c.length - 1]) }, m = lengthOf(c);
      link(L.bottom, L.top, { m: m, cost: m / liftSpeed(f.properties.type) + 150, kind: 'lift', f: f });
      near(c[0], 90, 8, true).forEach(function (q) { link(q.i, L.bottom, { m: q.m, cost: q.cost, kind: 'walk' }); });
      near(c[c.length - 1], 90, 4, false).forEach(function (q) { link(L.top, q.i, { m: q.m, cost: q.cost, kind: 'walk' }); });
      if (f.properties.both_ways) {                                     // a gondola that joins two areas, ridden down as well
        link(L.top, L.bottom, { m: m, cost: m / liftSpeed(f.properties.type) + 150, kind: 'lift', f: f });
        near(c[c.length - 1], 90, 8, true).forEach(function (q) { link(q.i, L.top, { m: q.m, cost: q.cost, kind: 'walk' }); });
        near(c[0], 90, 4, false).forEach(function (q) { link(L.bottom, q.i, { m: q.m, cost: q.cost, kind: 'walk' }); });
      }
      lifts.push(L);
    });
    lifts.forEach(function (a) {
      lifts.forEach(function (b) {
        [a.top, a.bottom].forEach(function (from) {
          var d = metres(nodes[from], nodes[b.bottom]), climb = nodes[b.bottom][2] - nodes[from][2];
          if (a !== b && d <= 150 && climb <= 8 && -climb <= Math.max(6, d * STEEP)) link(from, b.bottom, { m: d, cost: d / 0.8 + Math.max(0, climb) * 6, kind: 'walk' });
        });
      });
    });
    data.places.features.forEach(function (f) {
      var c = f.geometry.coordinates, i = alone(c), P = { f: f, at: i };
      near(c, 200, 10, true).forEach(function (q) { link(q.i, i, { m: q.m, cost: q.cost, kind: 'walk' }); });
      near(c, 200, 10, false).forEach(function (q) { link(i, q.i, { m: q.m, cost: q.cost, kind: 'walk' }); });
      lifts.forEach(function (L) {
        [L.bottom, L.top].forEach(function (s) {
          var d = metres(c, nodes[s]), h = nodes[s][2] - c[2];
          if (d <= 200 && h >= -10 && h <= Math.max(6, d * STEEP)) link(s, i, { m: d, cost: d / 0.8 + Math.max(0, -h) * 6, kind: 'walk' });
          if (d <= 200 && h <= 10 && -h <= Math.max(6, d * STEEP) && s === L.bottom) link(i, s, { m: d, cost: d / 0.8 + Math.max(0, h) * 6, kind: 'walk' });
        });
      });
      places.push(P);
    });
    return { nodes: nodes, edges: edges, runs: runs, lifts: lifts, places: places, onRun: onRun, RANK: rank, top: eu ? 3 : 4 };
  }

  /* where a person can start from: points close by that are not uphill */
  function startsAt(net, c) {
    var best = [];
    net.onRun.forEach(function (i) { var d = metres(c, net.nodes[i]); if (d <= 120) best.push({ i: i, m: d }); });
    net.lifts.forEach(function (L) { var d = metres(c, net.nodes[L.bottom]); if (d <= 120) best.push({ i: L.bottom, m: d }); });
    best.sort(function (a, b) { return a.m - b.m; });
    if (!best.length) return [];
    // Phone GPS has no good height, so take the closest points and let the search pick between them.
    var lim = Math.max(40, best[0].m + 25);
    return best.filter(function (q) { return q.m <= lim; }).map(function (q) { return { i: q.i, cost: q.m / 0.8, m: q.m }; });
  }

  function find(net, starts, goals, max, avoid) {
    var dist = {}, prev = {}, done = {}, heap = [], goal = {}, hit = null;
    goals.forEach(function (g) { goal[g] = true; });
    function push(d, n) {
      var i = heap.length; heap.push([d, n]);
      while (i > 0) { var p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; var t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p; }
    }
    function pop() {
      var topp = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last; var i = 0;
        for (;;) {
          var l = 2 * i + 1, r = l + 1, s = i;
          if (l < heap.length && heap[l][0] < heap[s][0]) s = l;
          if (r < heap.length && heap[r][0] < heap[s][0]) s = r;
          if (s === i) break;
          var t = heap[s]; heap[s] = heap[i]; heap[i] = t; i = s;
        }
      }
      return topp;
    }
    starts.forEach(function (s) { if (dist[s.i] === undefined || s.cost < dist[s.i]) { dist[s.i] = s.cost; push(s.cost, s.i); } });
    while (heap.length) {
      var q = pop(), u = q[1];
      if (done[u]) continue;
      done[u] = true;
      if (goal[u]) { hit = u; break; }
      net.edges[u].forEach(function (e) {
        if (e.f && avoid && avoid[keyOf(e.f)]) return;
        if (e.kind === 'run' && net.RANK[e.f.properties.color] > max) return;
        var d = q[0] + e.cost;
        if (dist[e.to] === undefined || d < dist[e.to]) { dist[e.to] = d; prev[e.to] = { from: u, e: e }; push(d, e.to); }
      });
    }
    if (hit === null) return null;
    var path = [], n = hit;
    while (prev[n]) { path.unshift({ from: prev[n].from, to: n, e: prev[n].e }); n = prev[n].from; }
    return { start: n, end: hit, path: path, steps: stepsOf(net, path) };
  }
  function keyOf(f) { var p = f.properties; return p.name ? (p.type ? 'L' : 'R') + p.name : 'R#' + p.osm_id; }

  function liftLine(f, from) { var c = f.geometry.coordinates; return (metres(from, c[0]) <= metres(from, c[c.length - 1]) ? c : c.slice().reverse()).slice(1); }
  function stepsOf(net, path) {
    var out = [];
    path.forEach(function (x) {
      var last = out[out.length - 1], id = x.e.f ? keyOf(x.e.f) : 'walk', a = net.nodes[x.from], b = net.nodes[x.to];
      if (!last || last.id !== id || x.e.kind === 'lift') {
        last = { id: id, kind: x.e.kind, f: x.e.f || null, m: 0, down: 0, color: null, coords: [a] };
        out.push(last);
      }
      last.m += x.e.m; last.down += a[2] - b[2]; 
      last.coords = last.coords.concat(x.e.kind === 'lift' ? liftLine(x.e.f, a) : [b]);
      if (x.e.kind === 'run' && net.RANK[x.e.f.properties.color] > (net.RANK[last.color] || 0)) last.color = x.e.f.properties.color;
    });
    // A few metres of an unnamed joining piece is not worth a line of its own.
    return out.filter(function (s) { s.show = s.kind === 'lift' || s.m >= (s.kind === 'walk' ? 25 : s.f.properties.name ? 25 : 60); return true; });
  }

  /* the asked-for way, or else the easiest way that exists */
  function best(net, starts, goals, max, avoid) {
    for (var k = max; k <= net.top; k++) { var r = find(net, starts, goals, k, avoid); if (r) { r.max = k; return r; } }
    return null;
  }
  /* The longest way from a lift top down to a lift, without riding or walking. max: hardest color allowed. */
  function longestDown(net, max) {
    var best = {}, busy = {}, ends = {}, tops = {}, top = null;
    net.lifts.forEach(function (L) { ends[L.bottom] = true; tops[L.top] = L; });
    // Places with no way down to a lift are left out first: without this, many dead ends side by side took forever
    function down(u, e) { return !(e.kind === 'lift' || e.kind === 'run' && (net.RANK[e.f.properties.color] > max || net.nodes[e.to][2] > net.nodes[u][2] + 2) || e.kind === 'walk' && !ends[e.to] && e.m > 30); }
    var into = {}, live = {}, todo = Object.keys(ends).map(Number);
    net.edges.forEach(function (es, u) { es.forEach(function (e) { if (down(u, e)) (into[e.to] = into[e.to] || []).push(u); }); });
    todo.forEach(function (u) { live[u] = true; });
    while (todo.length) (into[todo.pop()] || []).forEach(function (u) { if (!live[u]) { live[u] = true; todo.push(u); } });
    var steps = 0;
    function from(u) {
      if (best[u]) return best[u];
      if (busy[u]) return null;
      if (!live[u] || ++steps > 200000) return null;
      busy[u] = true;
      var b = null;
      net.edges[u].forEach(function (e) {
        if (e.kind === 'lift') return;
        if (e.kind === 'run' && (net.RANK[e.f.properties.color] > max || net.nodes[e.to][2] > net.nodes[u][2] + 2)) return;
        if (e.kind === 'walk') {
          if (ends[e.to]) { if (!b) b = { m: 0, e: e }; return; }
          if (e.m > 30) return;
        }
        var n = from(e.to);
        if (n && (!b || n.m + e.m > b.m)) b = { m: n.m + e.m, e: e };
      });
      busy[u] = false;
      return (best[u] = b);
    }
    Object.keys(tops).forEach(function (t) {
      t = +t;
      net.edges[t].forEach(function (e) {
        if (e.kind !== 'walk' || ends[e.to] || net.edges[e.to].length === 0) return;
        var n = from(e.to);
        if (n && (!top || n.m > top.m)) top = { m: n.m, t: t, first: e };
      });
    });
    if (!top || steps > 200000) return null;                          // the search was cut short: better none than a wrong one
    var path = [{ from: top.t, to: top.first.to, e: top.first }], u = top.first.to, seen = {};
    while (best[u] && !seen[u]) { seen[u] = true; path.push({ from: u, to: best[u].e.to, e: best[u].e }); if (ends[best[u].e.to]) return { lift: tops[top.t], path: path, end: best[u].e.to, steps: stepsOf(net, path) }; u = best[u].e.to; }
    return null;                                                      // it came back on itself: better none than a wrong one
  }
  /* The biggest drop from a lift top to a lift on runs alone. */
  function biggestDrop(net, max) {
    var out = null;
    net.lifts.forEach(function (A) {
      net.lifts.forEach(function (B) {
        var d = net.nodes[A.top][2] - net.nodes[B.bottom][2];
        if (d <= (out ? out.d : 0)) return;
        var shut = {}; net.lifts.forEach(function (L) { shut[keyOf(L.f)] = true; });
        var r = find(net, [{ i: A.top, cost: 0 }], [B.bottom], max, shut);
        if (r && r.path.every(function (x) { return x.e.kind !== 'walk' || x.e.m <= 90; })) { r.d = d; r.lift = A; out = r; }
      });
    });
    return out;
  }
  var api = { longestDown: longestDown, biggestDrop: biggestDrop,  build: build, find: find, best: best, startsAt: startsAt, metres: metres, keyOf: keyOf, RANK: RANK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SkiRoute = api;
})(this);
