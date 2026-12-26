/* Over a ski area: a card with the way into its 3D map and its PDF, and a choice of what to look at.
   Ski runs, summer trails and roads share the same hillside, so by default only the ones in season are drawn there.
   Only lines that lie inside the ski area are left out; main roads and everything outside it stay as they are.
   Nothing is stored: the choice is forgotten when the page closes. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B || !B.ski) return;
  var map = B.map, $ = function (id) { return document.getElementById(id); };
  var bar = $('ski-bar'), out = $('ski-name'), pdf = $('ski-pdf'), key = $('ski-key'), more = $('ski-more'), fold = $('ski-fold');
  var month = new Date().getMonth(), show = month >= 10 || month <= 3 ? 'ski' : 'summer';       // November to April
  var here = null, was = {}, done = {}, PAD = 0.012;
  var SUMMER = ['roads', 'mvum', 'trails'];

  function covers(s) {
    var c = map.getCenter(), x = s.box;
    return map.getZoom() >= 11.2 && c.lng > x[0] && c.lng < x[2] && c.lat > x[1] && c.lat < x[3];
  }
  function ring(s) {
    var x = s.box, w = x[0] - PAD, a = x[1] - PAD, e = x[2] + PAD, n = x[3] + PAD;
    return { type: 'Polygon', coordinates: [[[w, a], [e, a], [e, n], [w, n], [w, a]]] };
  }
  function both(id, extra) {                       // the layer's own filter, with ours added
    if (!(id in was)) was[id] = map.getFilter(id) || null;
    var want = extra ? (was[id] ? ['all', was[id], extra] : extra) : was[id], mark = JSON.stringify(want);
    if (done[id] === mark || (!extra && !(id in done))) return;
    done[id] = mark;
    map.setFilter(id, want);
  }
  function draw() {
    var inside = here && ring(here), noSummer = here && show === 'ski', noSki = here && show === 'summer';
    SUMMER.forEach(function (g) {
      B.layers[g].forEach(function (id) {
        if (map.getLayer(id)) both(id, noSummer ? ['any', ['==', ['get', 'kind'], 'main'], ['!', ['within', inside]]] : null);
      });
    });
    B.layers.ski.forEach(function (id) {
      if (id !== 'ski-icon' && map.getLayer(id)) both(id, noSki ? ['!=', ['get', 'resort'], here.resort || here.name] : null);
    });
  }
  var asked = {};
  function snow() {                               // the snow station at the resort, asked at most every half hour
    var s = here, p = $('ski-snow');
    p.hidden = true;
    if (!s.snotel || show === 'summer') return;
    var a = asked[s.id];
    if (!a || Date.now() - a.t > 1800000) a = asked[s.id] = { t: Date.now(), get: window.SnowReport(s.snotel, s.zone) };
    a.get.then(function (r) {
      if (here !== s || show === 'summer') return;
      p.textContent = '';
      var b = document.createElement('strong'), l = document.createElement('a');
      b.textContent = r.main; p.appendChild(b); p.appendChild(document.createTextNode('. ' + r.more + '. '));
      l.href = s.report; l.target = '_blank'; l.rel = 'noopener'; l.textContent = 'What is open'; p.appendChild(l);
      p.hidden = false;
    }, function () { delete asked[s.id]; });
  }
  function words() {
    snow();
    out.textContent = here.name;
    $('ski-3d').href = here.at;
    pdf.hidden = !here.pdf;
    if (here.pdf) { pdf.href = here.pdf; pdf.textContent = 'PDF map (' + here.mb + ' MB)'; }
    Array.prototype.forEach.call(bar.querySelectorAll('[data-show]'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-show') === show)); });
    key.textContent = '';
    var L = show === 'summer' ? [] : ['skiLift', 'skiEasy', 'skiMore', 'skiMost', 'skiExpert'];
    if (show !== 'ski') L = L.concat(['trailOther', 'roadOther']);
    L.forEach(function (k) {
      var li = document.createElement('li'), t = document.createElement('span');
      li.appendChild(B.sample(k));
      t.textContent = { skiLift: 'Lift: the chair shows how many ride', skiEasy: 'Easiest run', skiMore: 'More difficult', skiMost: 'Most difficult', skiExpert: 'Experts only', trailOther: 'Summer trail', roadOther: 'Road' }[k];
      li.appendChild(t);
      key.appendChild(li);
    });
    $('ski-note').textContent = show === 'ski' ? 'Arrows point downhill. Most summer trails and small roads are hidden here. Unofficial: follow ski patrol, ropes and signs.' :
      show === 'summer' ? 'Ski runs and lifts are hidden here.' : 'Everything at once: ski runs have arrows, summer trails are green dashes.';
  }
  function look() {
    var now = B.ski.filter(covers)[0] || null;
    if (now !== here) {
      here = now;
      bar.hidden = !here;
      if (here) words();
    }
    draw();
  }
  bar.addEventListener('click', function (e) {
    var b = e.target.closest('[data-show]');
    if (!b) return;
    show = b.getAttribute('data-show');
    if (show !== 'summer') turnOn(['ski']);
    if (show !== 'ski') turnOn(['trails', 'roads']);
    B.closeSpot();
    words(); draw();
  });
  function turnOn(ids) {                           // asked for by name, so it must appear even if its switch was off
    B.groups.forEach(function (g) { if (ids.indexOf(g.id) >= 0 && !g.on) B.setGroup(g.id, true); });
  }
  function folded(yes) {
    more.hidden = yes;
    fold.textContent = yes ? 'Show key' : 'Hide key';
    fold.setAttribute('aria-expanded', String(!yes));
  }
  fold.addEventListener('click', function () { folded(!more.hidden); });
  folded(window.innerWidth < 700 || B.embed);      // on a phone the map keeps the room
  map.on('moveend', look);
  map.on('idle', look);                            // a layer switched on late gets the same treatment
  look();
})();
