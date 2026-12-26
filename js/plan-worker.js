/* Trailcheat: finds the way for "Plan a trip" (js/plan.js), in a worker so the map never stands still. It reads the road
   network of each area (layers/<area>/routes.json, made by tools/build_routes.py from OpenStreetMap, ODbL) from this site
   and works on the device: no point, route or question goes anywhere.
   What a road's records say decides: a road marked private, closed or not for this vehicle is left out; a road with no
   record is used, but said to be one. Nothing here ever says that a road is open or legal. */
'use strict';

var REACH = 1600;                    // metres: a point farther than this from any road or trail it could use has no route
var WIDTH50 = ['7', '8', '16', '17'];         // the MVUM's route types for vehicles 50 inches wide or less, as in js/map.js
var RAD = Math.PI / 180, MY = 111132, ROUND = 1e5;

// ---- The file: see tools/build_routes.py
function unpack(d) {
  function reader(text) {
    var s = atob(text), i = 0;
    function number() { var v = 0, k = 1, b; do { b = s.charCodeAt(i++); v += (b & 127) * k; k *= 128; } while (b > 127); return v; }
    return { number: number, signed: function () { var v = number(); return v % 2 ? -(v + 1) / 2 : v / 2; }, byte: function () { return s.charCodeAt(i++); } };
  }
  var N = d.count[0], E = d.count[1], x = Math.round(d.box[0] * ROUND), y = Math.round(d.box[1] * ROUND), r = reader(d.nodes), i, j;
  var a = { n: N, e: E, nx: new Int32Array(N), ny: new Int32Array(N), u: new Int32Array(E), v: new Int32Array(E), row: new Uint16Array(E), name: new Uint16Array(E),
    rec: new Uint16Array(E), flag: new Uint8Array(E), len: new Float32Array(E), at: new Int32Array(E + 1), tags: d.tags, names: d.names, recs: d.recs, stops: d.stops, box: d.box, from: d.from };
  for (i = 0; i < N; i++) { x += r.signed(); y += r.signed(); a.nx[i] = x; a.ny[i] = y; }
  r = reader(d.edges);
  var pts = [], last = 0;
  for (i = 0; i < E; i++) {
    last += r.number();
    a.u[i] = last; a.v[i] = last + r.signed();
    a.row[i] = r.number(); a.name[i] = r.number(); a.rec[i] = r.number(); a.flag[i] = r.byte(); a.len[i] = r.number();
    a.at[i] = pts.length / 2;
    x = a.nx[last]; y = a.ny[last];
    pts.push(x, y);
    for (j = r.number(); j > 0; j--) { x += r.signed(); y += r.signed(); pts.push(x, y); }
    pts.push(a.nx[a.v[i]], a.ny[a.v[i]]);
  }
  a.at[E] = pts.length / 2;
  a.pts = Int32Array.from(pts);
  return a;
}

// ---- What the records say
var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function within(a, b, d) { return a <= b ? d >= a && d <= b : d >= a || d <= b; }
// "06/16-09/14", or two seasons with a comma between them: is the day (month * 100 + day) in one? As in js/ride.js.
function openOn(dates, d) {
  return (dates || '').split(',').some(function (s) {
    return s.length === 11 && within(+s.slice(0, 2) * 100 + +s.slice(3, 5), +s.slice(6, 8) * 100 + +s.slice(9, 11), d);
  });
}
function closedNote(note, d) {       // BLM's words, as in js/ride.js: a limit that cannot be read counts as closed
  var m = /Closed (\w+) (\d+) - (\w+) (\d+)/i.exec(note);
  if (!m) return !/motorcycles only/i.test(note);
  var a = (MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1) * 100 + +m[2], b = (MONTHS.indexOf(m[3].slice(0, 3).toLowerCase()) + 1) * 100 + +m[4];
  return a < 100 || b < 100 || within(a, b, d);
}
var KEYS = { car: ['motorcar', 'motor_vehicle', 'vehicle', 'access'], utv: ['ohv', 'motor_vehicle', 'vehicle', 'access'], atv: ['atv', 'ohv', 'motor_vehicle', 'vehicle', 'access'],
  motorcycle: ['motorcycle', 'ohv', 'motor_vehicle', 'vehicle', 'access'], bicycle: ['bicycle', 'vehicle', 'access'], foot: ['foot', 'access'] };
var OWN = { car: ['motorcar'], utv: ['ohv', 'motor_vehicle'], atv: ['atv', 'ohv', 'motor_vehicle'], motorcycle: ['motorcycle', 'ohv', 'motor_vehicle'], bicycle: ['bicycle'], foot: ['foot'] };
var YES = /^(yes|designated|desginated|permissive|official|destination|public|permit|dismount|50.*)$/;
// 1 yes, -1 no, 0 nothing recorded; own: the tag names this kind of vehicle; odd: a limit by date or hour these lines cannot read
function access(t, kind, d) {
  var out = { say: 0, own: false, odd: '', permit: false };
  KEYS[kind].some(function (k) {
    var v = t[k], c = t[k + ':conditional'];
    if (c) c.split(/;\s*(?![^(]*\))/).forEach(function (part) {
      var m = /^\s*(\w+)\s*@\s*\(?\s*([A-Za-z]{3})\w*(?:\s+(\d+))?\s*-\s*([A-Za-z]{3})\w*(?:\s+(\d+))?\s*\)?\s*$/.exec(part);
      var a = m && MONTHS.indexOf(m[2].toLowerCase()), b = m && MONTHS.indexOf(m[4].toLowerCase());
      if (!m || a < 0 || b < 0) { out.odd = c; return; }
      if (within((a + 1) * 100 + (+m[3] || 1), (b + 1) * 100 + (+m[5] || 31), d)) v = m[1].toLowerCase();
    });
    if (!v || v === 'unknown') return false;
    var some = v.split(/[;,|]\s*/).filter(function (w) { return YES.test(w); });
    out.say = some.length ? 1 : -1;
    out.permit = v === 'permit'; out.ends = v === 'destination';
    out.own = OWN[kind].indexOf(k) >= 0;
    return true;
  });
  return out;
}
var PATH = /^(path|footway|bridleway|cycleway|steps)$/, BIG = /^(motorway|trunk|primary|secondary|tertiary)/, MOTOR = { car: 1, utv: 1, atv: 1, motorcycle: 1 };
// What a stretch is said to be. The words for each are in js/plan.js.
var F = { norec: 1, highway: 2, ground: 4, near: 8, season: 16, permit: 32, fourwd: 64, rough: 128, width: 256, tribal: 512, military: 1024, listed: 2048 };

// Speeds in km/h, for a car or truck: the published table of OSRM, a widely used open route finder (profiles/car.lua, read
// 25 Dec 2026), by road class, surface, track grade and smoothness; the slowest of the four holds. It has no figure for a
// track without a grade: 20, that of its worst grade.
var SPEED = { motorway: 90, motorway_link: 45, trunk: 85, trunk_link: 40, primary: 65, primary_link: 30, secondary: 55, secondary_link: 25, tertiary: 40, tertiary_link: 20,
  unclassified: 25, residential: 25, living_street: 10, service: 15, road: 20, track: 20 };
var SLOWEST = { surface: { gravel: 40, dirt: 40, rough: 20 }, tracktype: { grade1: 60, grade2: 40, grade3: 30, grade4: 25, grade5: 20 },
  smoothness: { intermediate: 80, bad: 40, very_bad: 20, horrible: 10, very_horrible: 5 } };
function speed(cls, t) {
  var s = cls === 'track' && t.tracktype ? 60 : SPEED[cls] || 10;
  Object.keys(SLOWEST).forEach(function (k) { s = Math.min(s, SLOWEST[k][t[k]] || 999); });
  return s;
}
// How much longer than it is a road may feel, so that a rider is sent along tracks and not the highway, and a walker along trails
function weight(cls, t, kind) {
  var big = /^trunk/.test(cls) ? 4 : /^primary/.test(cls) ? 3 : /^secondary/.test(cls) ? 2.2 : /^tertiary/.test(cls) ? 1.6 : /^motorway/.test(cls) ? 6 : 0;
  if (kind === 'foot') return big ? 1 + big / 2 : PATH.test(cls) ? 1 : cls === 'track' ? 1.1 : 1.3;
  if (kind === 'bicycle') return big ? 0.8 + big / 4 : cls === 'path' ? 1.3 : /steps|footway/.test(cls) ? 2 : t.surface === 'rough' ? 1.5 : 1;
  return big || (cls === 'track' || PATH.test(cls) ? 1 : t.surface === 'paved' ? 1.4 : 1.15);
}
function judge(row, rec, flag, kind, d) {          // null: leave it out. Else what a metre costs, how fast, and what to say about it
  var cls = row[0], t = row[1], path = PATH.test(cls), motor = MOTOR[kind], ohv = motor && kind !== 'car', a = access(t, kind, d), say = 0, sure = !(flag & 16), listed = false, land = flag & 3;
  if (a.say < 0) return null;
  if (/^motorway/.test(cls) && kind !== 'car' && !a.own) return null;
  if (motor && rec && !/^(motorway|trunk|primary|secondary)/.test(cls)) {
    var shut = false;
    if (rec[0] === 'X') shut = cls !== 'tertiary';
    else if (rec[0] === 'B') {
      var uses = { motorcycle: ['Motorcycle single track', 'ATV trail', 'UTV trail'], atv: ['ATV trail', 'UTV trail'], utv: ['UTV trail'], car: [] }[kind];
      shut = !!rec[3] && (closedNote(rec[3], d) || (kind !== 'motorcycle' && /motorcycles only/i.test(rec[3])));
      listed = !shut && uses.indexOf(rec[2]) >= 0;
    } else {
      listed = kind === 'utv' ? WIDTH50.indexOf(rec[2]) < 0 && openOn(rec[5], d) : openOn(rec[{ car: 3, motorcycle: 4, atv: 5 }[kind]], d);
      shut = !listed;
    }
    if (shut && sure) return null;
    if (shut) say |= F.near;
    if (!sure) listed = false;
  }
  if (kind === 'car' && path && !(a.say > 0 && a.own)) return null;
  if (ohv && path && !(a.say > 0 && a.own) && !listed) return null;
  if (kind === 'bicycle' && /^(footway|steps|bridleway)$/.test(cls) && !a.own) return null;
  if (kind !== 'foot' && flag & 4 && (path || cls === 'track')) return null;            // wilderness: no motors and no bicycles
  if (motor && t.inches) {
    if (kind === 'car' && t.inches < 70 || kind === 'utv' && t.inches < 56 || kind === 'atv' && t.inches < 40 && !a.own) return null;
  } else if (kind === 'utv' && path && !listed) say |= F.width;
  if (kind !== 'foot' && t.smoothness === 'impassable') return null;
  if (kind === 'car' && /horrible/.test(t.smoothness || '')) say |= F.rough;
  if (kind === 'car' && t['4wd_only']) say |= F.fourwd;
  if (a.odd || t.seasonal) say |= F.season;
  if (a.permit) say |= F.permit;
  if (land === 2) say |= F.tribal;
  if (land === 3) say |= F.military;
  var minor = path || /^(track|service|road)$/.test(cls), dirt = /^(unclassified|residential)$/.test(cls) && t.surface !== 'paved';
  if (listed) say |= F.listed;
  else if (a.say <= 0) {
    if (ohv ? minor || dirt : kind === 'car' ? minor || dirt && land === 1 : kind === 'bicycle' && cls === 'path') say |= F.norec;
  }
  if (ohv && !listed && !(minor || dirt) && !(a.say > 0 && a.own)) say |= F.highway;
  if (!land && minor && !(a.say > 0)) say |= F.ground;
  var kmh = speed(cls, t), cost = kind === 'car' ? 20 / kmh : weight(cls, t, kind);
  if (say & F.near) cost *= 6;                   // perhaps closed: only where nothing else gets there
  if (a.ends) cost *= 4;                         // for people going to a place on it, not for passing through
  if (say & F.ground) cost *= 1.6;
  if (say & F.norec) cost *= 1.25;
  if (say & (F.rough | F.military)) cost *= 1.6;
  if (t.oneway && kind !== 'foot' && !(kind === 'bicycle' && t.bikes_both_ways)) return { cost: cost, kmh: kmh, say: say, only: t.oneway === '-1' ? -1 : 1 };
  return { cost: cost, kmh: kmh, say: say, only: 0 };
}
var WALLS = /^(block|chain|jersey_barrier|log|debris|fence|wall|guard_rail|boulder|ditch|berm|tank_trap)$/;
function stopped(s, kind, d) {        // a gate or barrier that this vehicle cannot pass, by its record
  var a = access(s[2], kind, d);
  if (s[1] === 'ford') return false;
  if (a.say < 0) return true;
  if (a.say > 0 && a.own) return false;
  if (MOTOR[kind]) return s[2].locked === 'yes' || WALLS.test(s[1]) || /^(stile|turnstile|kissing_gate|cycle_barrier|horse_stile)$/.test(s[1]) || (kind !== 'motorcycle' && s[1] === 'bollard');
  return kind === 'bicycle' && /stile/.test(s[1]);
}

// ---- One network from the areas a trip touches. A road that crosses a border is in both files as far as its first point
// past it, so the points beyond an area's own box are the same points in its neighbour's.
function join(list) {
  var N = 0, E = 0, P = 0, outer = new Map(), g = { areas: list, rows: [], recs: [null], names: [], stops: new Map() };
  list.forEach(function (a) { N += a.n; E += a.e; P += a.pts.length; });
  g.nx = new Int32Array(N); g.ny = new Int32Array(N); g.u = new Int32Array(E); g.v = new Int32Array(E); g.row = new Uint32Array(E); g.name = new Uint32Array(E); g.rec = new Uint32Array(E);
  g.flag = new Uint8Array(E); g.len = new Float32Array(E); g.at = new Int32Array(E + 1); g.pts = new Int32Array(P);
  function key(x, y) { return (x + 18e6) * 1e7 + y; }
  list.forEach(function (a) {
    for (var i = 0; i < a.n; i++) {
      var x = a.nx[i] / ROUND, y = a.ny[i] / ROUND;
      if (x < a.box[0] || x > a.box[2] || y < a.box[1] || y > a.box[3]) outer.set(key(a.nx[i], a.ny[i]), -1);
    }
  });
  var n0 = 0, e0 = 0, p0 = 0;
  list.forEach(function (a) {
    var to = new Int32Array(a.n), i, had, k, r0 = g.rows.length, c0 = g.recs.length - 1, m0 = g.names.length;
    for (i = 0; i < a.n; i++) {
      g.nx[n0 + i] = a.nx[i]; g.ny[n0 + i] = a.ny[i];
      to[i] = n0 + i;
      k = key(a.nx[i], a.ny[i]);
      had = outer.get(k);
      if (had === -1) outer.set(k, n0 + i); else if (had !== undefined) to[i] = had;
    }
    for (i = 0; i < a.e; i++) {
      var j = e0 + i;
      g.u[j] = to[a.u[i]]; g.v[j] = to[a.v[i]]; g.row[j] = r0 + a.row[i]; g.name[j] = m0 + a.name[i]; g.rec[j] = a.rec[i] ? c0 + a.rec[i] : 0;
      g.flag[j] = a.flag[i]; g.len[j] = a.len[i]; g.at[j] = p0 + a.at[i];
    }
    g.pts.set(a.pts, p0 * 2);
    a.tags.forEach(function (t) { g.rows.push(t); });
    a.recs.forEach(function (r) { g.recs.push(r); });
    a.names.forEach(function (n) { g.names.push(n); });
    a.stops.forEach(function (s) { g.stops.set(to[s[0]], s); });
    n0 += a.n; e0 += a.e; p0 += a.pts.length / 2;
  });
  g.at[E] = p0; g.n = N; g.e = E;
  // the roads at each junction, one after the other
  g.head = new Int32Array(N + 1);
  var i;
  for (i = 0; i < E; i++) { g.head[g.u[i] + 1]++; g.head[g.v[i] + 1]++; }
  for (i = 0; i < N; i++) g.head[i + 1] += g.head[i];
  var fill = g.head.slice(); g.touch = new Int32Array(2 * E);
  for (i = 0; i < E; i++) { g.touch[fill[g.u[i]]++] = i; g.touch[fill[g.v[i]]++] = i; }
  return g;
}
function groups(g, use, block) {        // which roads hang together, for this vehicle
  var up = new Int32Array(g.n), i, out = new Int32Array(g.e);
  for (i = 0; i < g.n; i++) up[i] = i;
  function top(x) { while (up[x] !== x) { up[x] = up[up[x]]; x = up[x]; } return x; }
  for (i = 0; i < g.e; i++) if (use(i) && !block[g.u[i]] && !block[g.v[i]]) up[top(g.u[i])] = top(g.v[i]);
  for (i = 0; i < g.e; i++) out[i] = !use(i) ? -1 : !block[g.u[i]] ? top(g.u[i]) : !block[g.v[i]] ? top(g.v[i]) : g.n + i;
  return out;
}
function dress(g, kind, d) {           // the network as this vehicle meets it on this day
  var w = { kind: kind, d: d, there: new Float32Array(g.e), back: new Float32Array(g.e), kmh: new Float32Array(g.e), say: new Uint16Array(g.e), block: new Uint8Array(g.n), least: 1e9 }, seen = new Map();
  g.stops.forEach(function (s, n) { if (stopped(s, kind, d)) w.block[n] = 1; });
  for (var i = 0; i < g.e; i++) {
    var k = (g.row[i] * 65536 + g.rec[i]) * 32 + (g.flag[i] & 31), j = seen.get(k);
    if (j === undefined) seen.set(k, j = judge(g.rows[g.row[i]], g.recs[g.rec[i]], g.flag[i], kind, d));
    w.there[i] = j && j.only >= 0 ? j.cost : Infinity;
    w.back[i] = j && j.only <= 0 ? j.cost : Infinity;
    if (j) { w.kmh[i] = j.kmh; w.say[i] = j.say; if (j.cost < w.least) w.least = j.cost; }
  }
  w.group = groups(g, function (i) { return w.there[i] < Infinity || w.back[i] < Infinity; }, w.block);
  w.any = groups(g, function () { return true; }, new Uint8Array(g.n));
  return w;
}

// ---- From a point to the nearest road, in each group of roads that hang together
function snaps(g, group, p) {
  var px = p[0] * ROUND, py = p[1] * ROUND, mx = Math.cos(p[1] * RAD) * 111320 / ROUND, my = MY / ROUND, best = new Map(), rx = REACH / mx, ry = REACH / my;
  for (var e = 0; e < g.e; e++) {
    if (group[e] < 0) continue;
    var had = best.get(group[e]), lim = had ? had.far : REACH;
    for (var i = g.at[e]; i < g.at[e + 1] - 1; i++) {
      var ax = g.pts[2 * i] - px, ay = g.pts[2 * i + 1] - py, bx = g.pts[2 * i + 2] - px, by = g.pts[2 * i + 3] - py;
      if (ax > rx && bx > rx || ax < -rx && bx < -rx || ay > ry && by > ry || ay < -ry && by < -ry) continue;
      ax *= mx; bx *= mx; ay *= my; by *= my;
      var vx = bx - ax, vy = by - ay, t = Math.max(0, Math.min(1, -(ax * vx + ay * vy) / (vx * vx + vy * vy || 1))), off = Math.hypot(ax + t * vx, ay + t * vy);
      if (off < lim) { lim = off; had = { e: e, i: i, t: t, far: off, group: group[e] }; best.set(group[e], had); }
    }
  }
  best.forEach(function (s) {
    s.at = [(g.pts[2 * s.i] + (g.pts[2 * s.i + 2] - g.pts[2 * s.i]) * s.t) / ROUND, (g.pts[2 * s.i + 1] + (g.pts[2 * s.i + 3] - g.pts[2 * s.i + 1]) * s.t) / ROUND];
    var before = 0, all = 0;
    for (var i = g.at[s.e]; i < g.at[s.e + 1] - 1; i++) {
      var l = Math.hypot((g.pts[2 * i + 2] - g.pts[2 * i]) * mx, (g.pts[2 * i + 3] - g.pts[2 * i + 1]) * my);
      all += l;
      before += i < s.i ? l : i === s.i ? l * s.t : 0;
    }
    s.part = all ? before / all : 0;           // how far along the road the point is, 0 to 1
  });
  return best;
}
// One place on the network for each point. Points that can be joined should be: the group of roads that reaches the most of
// them wins, and among those the nearest. A lone scrap of road beside the point must not spoil the trip.
function place(all) {
  var tally = new Map();
  all.forEach(function (m) { m.forEach(function (s, id) { var t = tally.get(id) || { n: 0, far: 0 }; t.n++; t.far += s.far; tally.set(id, t); }); });
  var order = Array.from(tally.entries()).sort(function (a, b) { return b[1].n - a[1].n || a[1].far - b[1].far; });
  return all.map(function (m) {
    var near = null;
    m.forEach(function (s) { if (!near || s.far < near.far) near = s; });
    for (var i = 0; i < order.length && order[i][1].n > 1; i++) if (m.has(order[i][0])) return m.get(order[i][0]);
    return near;
  });
}

// ---- A*: the cheapest way from one place on the network to another
function Heap() { this.k = []; this.v = []; }
Heap.prototype.push = function (key, val) {
  var k = this.k, v = this.v, i = k.length;
  while (i > 0) { var p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
  k[i] = key; v[i] = val;
};
Heap.prototype.pop = function () {
  var k = this.k, v = this.v, out = v[0], key = k.pop(), val = v.pop(), n = k.length, i = 0;
  if (n) {
    for (;;) { var c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= key) break; k[i] = k[c]; v[i] = v[c]; i = c; }
    k[i] = key; v[i] = val;
  }
  return out;
};
function search(g, w, a, b) {
  var cost = new Float64Array(g.n).fill(Infinity), came = new Int32Array(g.n).fill(-1), done = new Uint8Array(g.n), heap = new Heap();
  var gx = b.at[0] * ROUND, gy = b.at[1] * ROUND, mx = Math.cos(b.at[1] * RAD) * 111320 / ROUND * 0.985, my = MY / ROUND * 0.985, least = w.least * 0.98;
  function left(n) { return Math.hypot((g.nx[n] - gx) * mx, (g.ny[n] - gy) * my) * least; }
  var best = Infinity, end = -1, L = g.len, direct = false;
  if (a.e === b.e) {
    var run = b.part - a.part, c = (run >= 0 ? w.there : w.back)[a.e];
    if (c < Infinity) { best = Math.abs(run) * L[a.e] * c; direct = true; }
  }
  function first(n, c) { if (c < cost[n]) { cost[n] = c; heap.push(c + left(n), n); } }
  if (w.back[a.e] < Infinity) first(g.u[a.e], a.part * L[a.e] * w.back[a.e]);
  if (w.there[a.e] < Infinity) first(g.v[a.e], (1 - a.part) * L[a.e] * w.there[a.e]);
  while (heap.k.length) {
    if (heap.k[0] >= best) break;
    var n = heap.pop();
    if (done[n]) continue;
    done[n] = 1;
    if (w.block[n]) continue;
    if (n === g.u[b.e] && w.there[b.e] < Infinity) { var c1 = cost[n] + b.part * L[b.e] * w.there[b.e]; if (c1 < best) { best = c1; end = 0; direct = false; } }
    if (n === g.v[b.e] && w.back[b.e] < Infinity) { var c2 = cost[n] + (1 - b.part) * L[b.e] * w.back[b.e]; if (c2 < best) { best = c2; end = 1; direct = false; } }
    for (var i = g.head[n]; i < g.head[n + 1]; i++) {
      var e = g.touch[i], fwd = g.u[e] === n, to = fwd ? g.v[e] : g.u[e], c3 = cost[n] + L[e] * (fwd ? w.there[e] : w.back[e]);
      if (c3 < cost[to]) { cost[to] = c3; came[to] = e; heap.push(c3 + left(to), to); }
    }
  }
  if (best === Infinity) return null;
  if (direct) return [[a.e, a.part, b.part]];
  var way = [], at = end ? g.v[b.e] : g.u[b.e];
  way.push([b.e, end ? 1 : 0, b.part]);
  while (came[at] >= 0) { var q = came[at], f = g.u[q] !== at; way.push([q, f ? 0 : 1, f ? 1 : 0]); at = f ? g.u[q] : g.v[q]; }
  way.push([a.e, a.part, at === g.v[a.e] && (at !== g.u[a.e] || w.there[a.e] < Infinity && 1 - a.part < a.part) ? 1 : 0]);
  return way.reverse();
}
// The line of a road from one part of it (0 to 1) to another, either way round
function piece(g, e, from, to) {
  var pts = [], i, mx = Math.cos(g.pts[2 * g.at[e] + 1] / ROUND * RAD), dist = [0], back = from > to, a = Math.min(from, to), b = Math.max(from, to);
  for (i = g.at[e]; i < g.at[e + 1]; i++) {
    pts.push([g.pts[2 * i] / ROUND, g.pts[2 * i + 1] / ROUND]);
    if (pts.length > 1) { var p = pts[pts.length - 2], q = pts[pts.length - 1]; dist.push(dist[dist.length - 1] + Math.hypot((q[0] - p[0]) * mx, q[1] - p[1])); }
  }
  var all = dist[dist.length - 1] || 1, out = [];
  function on(f) {
    for (var j = 1; j < pts.length; j++) if (dist[j] >= f * all || j === pts.length - 1) {
      var t = Math.max(0, Math.min(1, (f * all - dist[j - 1]) / (dist[j] - dist[j - 1] || 1)));
      return [pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * t, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * t];
    }
  }
  out.push(on(a));
  for (i = 0; i < pts.length; i++) if (dist[i] > a * all + 1e-9 && dist[i] < b * all - 1e-9) out.push(pts[i]);
  out.push(on(b));
  return back ? out.reverse() : out;
}
function tell(g, w, way, a, b) {           // a found way, as the page needs it
  var out = { ok: true, metres: 0, secs: 0, parts: [], sums: {}, gates: 0, fords: 0, seasons: [], via: [], off: [a.far, b.far], ends: [a.at, b.at] }, names = new Map(), seen = {};
  Object.keys(F).forEach(function (k) { out.sums[k] = 0; });
  way.forEach(function (s, n) {
    var e = s[0], m = Math.abs(s[2] - s[1]) * g.len[e], say = w.say[e], line = piece(g, e, s[1], s[2]);
    if (m < 0.5 && way.length > 1) return;
    out.metres += m;
    out.secs += m / (w.kmh[e] / 3.6);
    Object.keys(F).forEach(function (k) { if (say & F[k]) out.sums[k] += m; });
    if (say & F.season) { var t = g.rows[g.row[e]][1]; Object.keys(t).forEach(function (k) { if ((/conditional$/.test(k) || k === 'seasonal') && out.seasons.indexOf(t[k]) < 0 && out.seasons.length < 3) out.seasons.push(t[k]); }); }
    var bare = !!(say & (F.norec | F.near)), last = out.parts[out.parts.length - 1];
    if (last && last.bare === bare) last.line = last.line.concat(line.slice(1)); else out.parts.push({ bare: bare, line: line });
    if (g.flag[e] & 8) out.fords++;
    if (n < way.length - 1) {
      var node = s[2] > s[1] ? g.v[e] : g.u[e], stop = g.stops.get(node);
      if (stop && !seen[node]) { seen[node] = 1; if (stop[1] === 'ford') out.fords++; else out.gates++; }
    }
    var name = g.names[g.name[e]];
    if (name) names.set(name, (names.get(name) || 0) + m);
  });
  var most = Array.from(names.entries()).sort(function (x, y) { return y[1] - x[1]; }).slice(0, 3).filter(function (x) { return x[1] > out.metres * 0.08; }).map(function (x) { return x[0]; });
  names.forEach(function (m, n) { if (most.indexOf(n) >= 0) out.via.push(n); });           // in the order they are reached
  return out;
}
function solve(g, kind, d, pts, straight) {
  if (!g.worn || g.worn.kind !== kind || g.worn.d !== d) g.worn = dress(g, kind, d);
  var w = g.worn, at = place(pts.map(function (p) { return snaps(g, w.group, p); })), legs = [];
  for (var i = 1; i < pts.length; i++) {
    if (straight[i]) { legs.push({ straight: true }); continue; }
    var a = at[i - 1], b = at[i], way = a && b && a.group === b.group ? search(g, w, a, b) : null;
    if (way) { legs.push(tell(g, w, way, a, b)); continue; }
    // Why not: too far from any road, a road there that its record shuts to this vehicle, or no road at all
    var all = [pts[i - 1], pts[i]].map(function (p) { return snaps(g, w.any, p); }), meets = false;
    all[0].forEach(function (s, id) { if (all[1].has(id)) meets = true; });
    legs.push({ ok: false, why: !a || !b ? (all[a ? 1 : 0].size ? 'shut' : 'far') : meets ? 'shut' : 'apart', end: !a ? 0 : !b ? 1 : -1 });
  }
  return legs;
}

// ---- Which areas a trip needs, and the talk with the page
function areasFor(list, pts, pad) {
  return list.filter(function (a) {
    return pts.some(function (p, i) {
      var q = pts[i + 1] || p, wx = pad + 0.2 * Math.abs(p[0] - q[0]), wy = pad + 0.2 * Math.abs(p[1] - q[1]);
      return a.box[0] < Math.max(p[0], q[0]) + wx && a.box[2] > Math.min(p[0], q[0]) - wx && a.box[1] < Math.max(p[1], q[1]) + wy && a.box[3] > Math.min(p[1], q[1]) - wy;
    });
  });
}
if (typeof module !== 'undefined') module.exports = { unpack: unpack, join: join, solve: solve, areasFor: areasFor, judge: judge, access: access, openOn: openOn };
else (function () {
  var held = {}, net = null, had = '', MOST = 9;
  function load(a) {
    if (held[a.id]) return held[a.id];
    var url = '../layers/' + a.id + '/routes.json';
    held[a.id] = fetch(url, { cache: 'no-cache' }).catch(function () { return fetch(url, { cache: 'force-cache' }); }).then(function (r) {
      if (!r.ok) throw new Error(a.id);
      return r.json();
    }).then(function (d) {
      if (!d.nodes) throw new Error(a.id);              // with no signal the offline worker hands out an empty layer for an area not saved
      return unpack(d);
    });
    held[a.id].catch(function () { delete held[a.id]; });
    return held[a.id];
  }
  function get(list) {
    return Promise.all(list.map(function (a) { return load(a).catch(function () { return null; }); })).then(function (got) {
      var ok = got.filter(Boolean), id = list.filter(function (a, i) { return got[i]; }).map(function (a) { return a.id; }).join();
      if (id !== had) { net = ok.length ? join(ok) : null; had = id; }
      Object.keys(held).forEach(function (k) { if (!list.some(function (a) { return a.id === k; })) delete held[k]; });
      return { missing: list.filter(function (a, i) { return !got[i]; }).map(function (a) { return a.name; }), date: ok.map(function (a) { return a.from; }).sort()[0] };
    });
  }
  self.onmessage = function (m) {
    var q = m.data, first = areasFor(q.areas, q.pts, 0.12), start = Date.now();
    function answer(list) {
      return get(list).then(function (r) { return { legs: net ? solve(net, q.kind, q.day, q.pts, q.straight) : null, missing: r.missing, date: r.date, list: list }; });
    }
    (first.length > MOST ? Promise.reject(new Error('long')) : answer(first)).then(function (r) {
      // No way inside those areas: a way round through the next ones may exist
      var more = areasFor(q.areas, q.pts, 0.6);
      if (r.legs && r.legs.some(function (l) { return l.ok === false && l.why !== 'far'; }) && more.length > r.list.length && more.length <= MOST) return answer(more);
      return r;
    }).then(function (r) { self.postMessage({ id: q.id, legs: r.legs, missing: r.missing, date: r.date, ms: Date.now() - start, areas: r.list.map(function (a) { return a.id; }) }); })
      .catch(function (e) { self.postMessage({ id: q.id, error: e.message === 'long' ? 'long' : 'failed' }); });
  };
})();
