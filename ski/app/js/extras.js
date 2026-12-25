/* Directions, compass, saving for no signal, and sharing. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var W = window.SkiWords, LEVEL = W.level, far = W.way;
  function el(tag, text, cls) { var e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }
  function word(c) { return c === 'expert' ? 'expert only' : c; }
  var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  window.SkiExtras = function (o) {
    var map = o.map, R = window.SkiRoute, net = R.build(o.data), avoid = {}, avoidNames = {}, me = null;

    /* ---------- where you are, and which way you face */
    var facing = null, following = false, cone = null;
    o.geo.on('geolocate', function (p) { me = { c: [p.coords.longitude, p.coords.latitude], acc: p.coords.accuracy, t: Date.now() }; drawCone(); });
    o.geo.on('trackuserlocationend', function () { setTimeout(function () { if (!document.querySelector('.maplibregl-user-location-dot') && cone) { cone.remove(); cone = null; } }, 0); });
    function drawCone() {
      if (!me || facing === null) return;
      if (!cone) { cone = new maplibregl.Marker({ element: el('div', '', 'cone'), rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(me.c).addTo(map); }
      cone.setLngLat(me.c).setRotation(facing);
    }
    var dial = el('button', '', 'dial'), box = el('div', '', 'maplibregl-ctrl maplibregl-ctrl-group'), pill = el('div', '', 'heading');
    dial.type = 'button';
    dial.innerHTML = '<svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19" fill="#18222b"/><g class="needle"><path d="M22 5l5 17H17z" fill="#ff3b30"/><path d="M22 39l5-17H17z" fill="#fff"/><text x="22" y="20.500" text-anchor="middle" font-size="8" font-weight="700" fill="#fff">N</text></g></svg>';
    pill.hidden = true; box.appendChild(dial); box.appendChild(pill);
    map.addControl({ onAdd: function () { return box; }, onRemove: function () { box.remove(); } }, 'top-right');
    function needle() { dial.querySelector('.needle').style.transform = 'rotate(' + -map.getBearing() + 'deg)'; }
    map.on('rotate', needle); needle();
    function names(deg) { return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((deg % 360) + 360) % 360 / 45) % 8]; }
    function setFollow(on) {
      following = on; dial.classList.toggle('on', on); pill.hidden = !on;
      dial.setAttribute('aria-label', on ? 'Compass is on. Tap to put north up' : 'Compass. Tap to turn the map the way you face');
    }
    setFollow(false);
    var heard = false, lastTurn = 0;
    function sensor(ev) {
      var h = null;
      if (typeof ev.webkitCompassHeading === 'number' && ev.webkitCompassHeading >= 0) h = ev.webkitCompassHeading;
      else if ((ev.absolute || ev.type === 'deviceorientationabsolute') && ev.alpha !== null) h = 360 - ev.alpha;
      if (h === null) return;
      h += (screen.orientation && screen.orientation.angle) || window.orientation || 0;
      heard = true;
      var d = facing === null ? 0 : ((h - facing + 540) % 360) - 180;
      facing = facing === null ? h : (facing + d * 0.25 + 360) % 360;             // smooth out the shaking
      drawCone();
      pill.textContent = names(facing);
      var now = Date.now();
      if (following && now - lastTurn > 90 && !map.isMoving() && Math.abs(((facing - map.getBearing() + 540) % 360) - 180) > 1.5) { lastTurn = now; map.jumpTo({ bearing: facing }, { geolocateSource: true }); }     // the mark keeps the map following your dot
    }
    var listening = false;
    function listen() {
      if (listening) return; listening = true;
      window.addEventListener('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation', sensor);
    }
    function northUp() { map.easeTo({ bearing: 0, duration: calm ? 0 : 300 }); }
    function needsYes() { return typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function'; }
    dial.addEventListener('click', function () {
      if (following) { setFollow(false); northUp(); return; }
      if (Math.abs(map.getBearing()) > 1) { northUp(); return; }
      var ask = needsYes() ? DeviceOrientationEvent.requestPermission() : Promise.resolve('granted');
      ask.then(function (a) {
        if (a !== 'granted') { o.toast('The compass is turned off for this site.'); return; }
        listen(); setFollow(true);
        setTimeout(function () { if (!heard && following) { setFollow(false); o.toast('This device did not give a compass reading. You can still turn the map with two fingers.'); } }, 2500);
      }).catch(function () { o.toast('The compass could not start.'); });
    });
    map.on('rotatestart', function (ev) { if (ev.originalEvent && following) setFollow(false); });
    // Android gives the direction without asking, so the dot can show which way you face.
    o.geo.on('trackuserlocationstart', function () { if (!needsYes()) listen(); });

    /* ---------- directions */
    var from = $('from'), to = $('to'), level = $('level'), out = $('steps'), pins = [], goals = {}, starts = {}, ticket = 0;
    var reached = {}, LEVELKEY = W.eu ? 'level-eu' : 'level';          // the same number is a different color elsewhere
    (function () {              // everything that can be reached from some lift or lodge
      var todo = net.lifts.map(function (L) { return L.bottom; });
      while (todo.length) { var u = todo.pop(); if (reached[u]) continue; reached[u] = true; net.edges[u].forEach(function (e) { todo.push(e.to); }); }
    })();
    function group(sel, label, list) {
      if (!list.length) return;
      var g = document.createElement('optgroup'); g.label = label;
      list.forEach(function (x) { var p = document.createElement('option'); p.value = x[0]; p.textContent = x[1]; g.appendChild(p); });
      sel.appendChild(g);
    }
    var byName = function (a, b) { return a[1].localeCompare(b[1]); };
    (function () {
      var food = [], rest = [], pl = [], pf = [], lb = [], lt = [], runs = {}, rl = [];
      net.places.forEach(function (P, i) {
        var p = P.f.properties;
        if (p.patrol && !p.food && !p.restrooms) return;             // in an emergency you call, you do not ski there
        if (net.edges[P.at].length) { starts['p' + i] = [P.at]; pf.push(['p' + i, p.name]); }
        if (!reached[P.at]) return;
        goals['p' + i] = [P.at]; pl.push(['p' + i, p.name]);
        if (p.food) food.push(P.at);
        if (p.restrooms) rest.push(P.at);
      });
      net.lifts.forEach(function (L, i) {
        var n = L.f.properties.name;
        starts['b' + i] = [L.bottom]; starts['t' + i] = [L.top];
        lt.push(['t' + i, 'Top of ' + n]); lb.push(['b' + i, 'Bottom of ' + n]);
        if (reached[L.bottom]) goals['b' + i] = [L.bottom];
      });
      net.runs.forEach(function (r) {
        var n = r.f.properties.name; if (!n) return;
        if (!runs[n]) runs[n] = [];
        runs[n].push(r);
      });
      Object.keys(runs).forEach(function (n) {
        runs[n].sort(function (a, b) { return net.nodes[b.first][2] - net.nodes[a.first][2]; });
        starts['r' + n] = [runs[n][0].first];
        var ok = runs[n].filter(function (r) { return reached[r.first]; });
        if (ok.length) goals['r' + n] = [ok[0].first];
        rl.push(['r' + n, n]);
      });
      rl.sort(byName);
      if (food.length) goals.food = food;
      if (rest.length) goals.rest = rest;
      from.appendChild(new Option('Choose a start', ''));
      if (navigator.geolocation) from.appendChild(new Option('My location', 'me'));
      group(from, 'Lift tops', lt); group(from, 'Lift bottoms', lb); group(from, 'Lodges and food', pf); group(from, 'Top of a run', rl);
      to.appendChild(new Option('Choose where to go', ''));
      group(to, 'Closest', [['food', 'Closest food'], ['rest', 'Closest restrooms']].filter(function (x) { return goals[x[0]]; }));
      group(to, 'Lodges and food', pl); group(to, 'Lifts', lb.filter(function (x) { return goals[x[0]]; }));
      group(to, 'Runs', rl.filter(function (x) { return goals[x[0]]; }));
      var has = {}; net.runs.forEach(function (r) { has[r.f.properties.color] = true; });
      (W.eu ? [['1', 'Blue only'], ['2', 'Up to red'], ['3', 'Up to black']] : [['1', 'Green only'], ['2', 'Up to blue'], ['3', 'Up to black'], ['4', 'Any run']]).forEach(function (x) { if (x[0] === '4' || has[LEVEL[x[0]]]) level.appendChild(new Option(x[1], x[0])); });
      var keep; try { keep = localStorage.getItem(LEVELKEY); } catch (e) { /* private mode */ }
      level.value = keep || (W.eu ? '1' : '2'); if (!level.value) level.selectedIndex = level.options.length - 1;
    })();

    function key(source, f) {
      if (source === 'places') return 'p' + net.places.map(function (P) { return P.f; }).indexOf(f);
      if (source === 'lifts') return 'b' + net.lifts.map(function (L) { return L.f; }).indexOf(f);
      return 'r' + f.properties.name;
    }
    function here() {
      if (me && Date.now() - me.t < 15000) return Promise.resolve(me);
      return new Promise(function (ok, bad) {
        navigator.geolocation.getCurrentPosition(function (p) { me = { c: [p.coords.longitude, p.coords.latitude], acc: p.coords.accuracy, t: Date.now() }; ok(me); }, bad, { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
      });
    }
    function clear() { map.getSource('way').setData({ type: 'FeatureCollection', features: [] }); pins.forEach(function (p) { p.remove(); }); pins = []; }
    function say(text) { clear(); out.textContent = ''; out.appendChild(el('p', text)); }
    function pin(c, t) { pins.push(new maplibregl.Marker({ element: el('div', t, 'pin') }).setLngLat([c[0], c[1]]).addTo(map)); }

    function plan() {
      var mine = ++ticket;
      try { localStorage.setItem(LEVELKEY, level.value); } catch (e) { /* private mode */ }
      if (!from.value || !to.value) { say(to.value ? 'Now choose where you are starting.' : 'Choose a start and where to go.'); return; }
      if (from.value !== 'me') { draw(starts[from.value].map(function (i) { return { i: i, cost: 0 }; })); return; }
      say('Finding you…');
      here().then(function (m) {
        if (mine !== ticket) return;
        if (m.acc > 75) { say('Your phone only knows roughly where you are. Step into the open and try again, or choose a start.'); return; }
        var s = R.startsAt(net, m.c);
        if (!s.length) { say('You are not close to a run or lift on this map. Choose a start instead.'); return; }
        draw(s, m.c);
      }, function (e) {
        if (mine === ticket) say(e.code === 1 ? 'Location is turned off for this site. Choose a start instead.' : 'Your location could not be found. Choose a start instead.');
      });
    }
    function draw(s, mine, harder) {
      var max = +level.value, r = R.best(net, s, goals[to.value], max, avoid);
      clear(); out.textContent = '';
      undo();
      if (!r) {
        out.appendChild(el('p', Object.keys(avoid).length ? 'No other way was found. Put back something you left out, or ask a lift operator.' : 'This map shows no marked way between these. Ask a lift operator or ski patrol.'));
        return;
      }
      if (!r.path.length) { out.appendChild(el('p', 'You are already there.')); return; }
      var skis = 0, lifts = 0, hard = 0;
      r.steps.forEach(function (x) { if (x.kind === 'run') { skis += x.m; hard = Math.max(hard, net.RANK[x.color]); } if (x.kind === 'lift') lifts++; });
      if (hard > max) {
        out.appendChild(el('p', 'There is no way on ' + (max === 1 ? LEVEL[1] + ' runs' : LEVEL[max] + ' or easier runs') + ' alone. ' + (harder ? 'This one has' : 'The easiest one has') + ' ' + (hard === 4 ? 'an expert' : 'a ' + LEVEL[hard]) + ' run.', 'warn'));
        if (!harder) {                 // never lead anyone onto a harder run than they asked for without a yes
          var yes = el('button', 'Show the harder way'); yes.type = 'button';
          yes.addEventListener('click', function () { draw(s, mine, true); }); out.appendChild(yes);
          out.appendChild(el('p', 'Or ask a lift operator. Some lifts can take you back down.', 'fine')); return;
        }
      }
      out.appendChild(el('p', [skis ? far(skis) + ' of skiing' : '', lifts ? lifts + (lifts === 1 ? ' lift' : ' lifts') : '', hard ? 'hardest part: ' + word(LEVEL[hard]) : ''].filter(Boolean).join(', '), 'sum'));
      var ol = el('ol', '', 'way');
      var first = mine && s.filter(function (q) { return q.i === r.start; })[0];
      if (first && first.m > 25) { var l0 = el('li'), t0 = el('span'); l0.appendChild(el('i', '', 'dot walk')); t0.appendChild(el('strong', 'Get to the start of the pink line')); t0.appendChild(el('small', 'about ' + far(first.m) + ' from you')); l0.appendChild(t0); ol.appendChild(l0); }
      r.steps.filter(function (x) { return x.show; }).forEach(function (x) {
        var li = el('li'), p = x.f && x.f.properties, t = el('span');
        if (x.kind === 'lift') {
          var im = el('img'); im.src = '/ski/app/img/' + p.sign + '.svg'; im.alt = ''; im.width = im.height = 28; li.appendChild(im);
          t.appendChild(el('strong', 'Ride ' + p.name + (x.down > 5 ? ' down' : ''))); t.appendChild(el('small', p.type));
        } else if (x.kind === 'walk') {
          li.appendChild(el('i', '', 'dot walk')); t.appendChild(el('strong', 'Skate or walk about ' + far(x.m))); if (x.m > 40) t.appendChild(el('small', 'not a marked run: look for the way across'));
        } else {
          li.appendChild(el('i', '', 'dot ' + x.color)); t.appendChild(el('strong', p.name ? 'Ski ' + p.name : 'Ski the joining run'));
          t.appendChild(el('small', word(x.color) + ', ' + far(x.m) + (x.down > 3 ? ', drops ' + W.ten(x.down) : ', nearly flat')));
        }
        li.appendChild(t);
        if (x.f) {
          var b = el('button', 'Closed?'); b.type = 'button'; b.setAttribute('aria-label', (p.name || 'This run') + ' is closed: find another way');
          b.addEventListener('click', function () { avoid[x.id] = true; avoidNames[x.id] = p.name || 'an unnamed run'; plan(); }); li.appendChild(b);
        }
        ol.appendChild(li);
      });
      out.appendChild(ol);
      out.appendChild(el('p', 'This map does not know what is open today. Check signs and ropes, and follow ski patrol.', 'fine'));
      var F = r.steps.filter(function (x) { return x.coords.length > 1; }).map(function (x) { return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: x.coords } }; });
      map.getSource('way').setData({ type: 'FeatureCollection', features: F });
      pin(mine || net.nodes[r.start], 'A'); pin(net.nodes[r.end], 'B');
      var sh = $('dir').getBoundingClientRect(), phone = sh.width > innerWidth * 0.8;
      if (F.length) map.fitBounds(o.boundsOf(F), { padding: { top: 60, left: 40, right: phone || sh.left < innerWidth / 3 ? 60 : Math.max(0, $('map').getBoundingClientRect().right - sh.left) + 60, bottom: phone ? sh.height + 20 : 60 }, maxZoom: 16, bearing: map.getBearing(), duration: calm ? 0 : 700 });
    }
    function undo() {
      var ks = Object.keys(avoid); if (!ks.length) return;
      var p = el('p', 'Leaving out ' + ks.map(function (k) { return avoidNames[k]; }).join(', ') + '. '), b = el('button', 'Put back'); b.type = 'button';
      b.addEventListener('click', function () { avoid = {}; avoidNames = {}; plan(); }); p.appendChild(b); out.appendChild(p);
    }
    [from, to, level].forEach(function (s) { s.addEventListener('change', plan); });
    $('clear').addEventListener('click', function () { from.value = ''; to.value = ''; avoid = {}; avoidNames = {}; plan(); });

    /* ---------- saving for no signal */
    var slug = o.base.replace(/\//g, ''), state = $('save-state'), act = $('save-now'), drop = $('save-drop'), pack = null, busy = false;
    var MARK = o.base + 'saved.json', PRE = 'map-' + slug + '-';
    var ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var home = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
    function mb(b) { return Math.max(1, Math.round(b / 1e6)) + ' MB'; }
    function savedVersion() {
      return caches.match(MARK).then(function (r) { return r ? r.json() : null; });
    }
    function look() {
      if (!('caches' in window) || !('serviceWorker' in navigator)) { state.textContent = 'This browser cannot save maps. Try Safari on iPhone or Chrome on Android.'; act.hidden = true; return Promise.resolve(); }
      return Promise.all([savedVersion(), fetch(o.base + 'pack.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })]).then(function (a) {
        pack = a[1];
        var old = a[0] && pack && a[0].v !== pack.v;
        document.body.classList.toggle('is-saved', !!a[0]);
        $('go-save').querySelector('span').textContent = a[0] ? 'Saved' : 'Save';
        drop.hidden = !a[0];
        act.hidden = !pack || !!(a[0] && !old);
        act.textContent = old ? 'Update the saved map (' + mb(pack.bytes) + ')' : pack ? 'Save this map (' + mb(pack.bytes) + ')' : '';
        state.textContent = a[0] ? (old ? 'Saved on this phone. A newer map is ready.' : 'Saved. The photo, topo map, runs, lifts and directions all work with no signal.') : pack ? 'Save it at home or in the lodge, then use it on the hill with no signal.' : 'You need a signal to save this map.';
        $('ios').hidden = !(ios && !home);
      });
    }
    function save() {
      if (busy || !pack) return;
      busy = true; act.disabled = true;
      var bar = $('save-bar'), done = 0, bad = 0, name = PRE + pack.v, list = pack.files.slice(), cache;
      bar.hidden = false; bar.value = 0; state.textContent = 'Saving. Keep this page open.';
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
      function one() {
        var u = list.shift(); if (!u) return Promise.resolve();
        return cache.match(u).then(function (hit) {
          if (hit) return;
          return fetch(u, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(u + ' ' + r.status); return cache.put(u, r); });
        }).catch(function (e) { bad++; console.error(e); if (e && e.name === 'QuotaExceededError') list = []; })
          .then(function () { done++; bar.value = done / pack.files.length; return one(); });
      }
      // The page itself is kept by the service worker, so wait for that too.
      Promise.race([navigator.serviceWorker.ready, new Promise(function (ok, no) { setTimeout(function () { no(new Error('offline part did not start')); }, 60000); })]).then(function () { return caches.open(name); }).then(function (c) {
        cache = c; return Promise.all([1, 2, 3, 4, 5, 6].map(one));
      }).then(function () {
        if (bad || done < pack.files.length) throw new Error('some files');
        return cache.put(MARK, new Response(JSON.stringify({ v: pack.v }), { headers: { 'Content-Type': 'application/json' } }));
      }).then(function () { return caches.keys(); }).then(function (ks) {
        return Promise.all(ks.filter(function (k) { return k.indexOf(PRE) === 0 && k !== name; }).map(function (k) { return caches.delete(k); }));
      }).then(look, function () { state.textContent = 'Not everything was saved. Check your signal and free space, then tap again to finish.'; act.textContent = 'Finish saving'; })
        .then(function () { busy = false; act.disabled = false; bar.hidden = true; });
    }
    act.addEventListener('click', save);
    drop.addEventListener('click', function () {
      if (busy) return;
      caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf(PRE) === 0; }).map(function (k) { return caches.delete(k); })); }).then(look);
    });
    $('go-save').addEventListener('click', function () { if (!busy) look(); });
    look();

    /* ---------- sharing the view on screen */
    $('share').addEventListener('click', function () {
      var d = { title: document.title, url: location.href };
      if (navigator.share) navigator.share(d).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(d.url).then(function () { o.toast('Link copied. It opens the map at this spot.'); }, function () { o.toast('Copy the address from the top of your browser.'); });
      else o.toast('Copy the address from the top of your browser.');
    });

    return {
      canReach: function (source, f) { return !!goals[key(source, f)]; },
      goTo: function (source, f) { to.value = key(source, f); o.sheet('dir'); plan(); }
    };
  };
})();
