/* The forecast for any spot, from the National Weather Service, with its warnings and the snow depth there (NOAA's daily snow model).
   Nothing is asked for until the visitor taps "Weather and snow". Then the spot, rounded to about 300 feet, goes to those two servers and to nobody else. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B) return;
  var map = B.map, $ = function (id) { return document.getElementById(id); };
  var bar = $('wx-bar'), out = $('wx-out'), sub = $('wx-sub'), list = $('wx-list'), detail = $('wx-detail'), warn = $('wx-warn'), snow = $('wx-snow'), link = $('wx-link');
  var job = 0, pin = null, on = false, last = null;
  var SNOW = 'https://mapservices.weather.noaa.gov/raster/rest/services/snow/NOHRSC_Snow_Analysis/MapServer/identify';

  var asked = [];                                    // requests under way: stopped when another spot is tapped or the bar closes
  function drop() { asked.forEach(function (a) { a.abort(); }); asked = []; }
  function get(url, tries, mine) {                   // their server often fails once and then answers
    mine = mine || job;
    if (mine !== job) return Promise.reject(new Error('another spot'));
    var stop = new AbortController(); asked.push(stop);
    var timer = setTimeout(function () { stop.abort(); }, 15000);
    return fetch(url, { credentials: 'omit', signal: stop.signal }).then(function (r) {
      if (!r.ok) { var e = new Error('weather ' + r.status); e.status = r.status; throw e; }
      return r.json();
    }).then(function (d) { clearTimeout(timer); return d; }, function (e) {
      clearTimeout(timer);
      if (tries > 1 && e.status !== 404) return new Promise(function (ok) { setTimeout(ok, 900); }).then(function () { return get(url, tries - 1, mine); });
      throw e;
    });
  }
  function el(tag, cls, text, to) { var n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; if (to) to.appendChild(n); return n; }
  function rain(p) { var v = p.probabilityOfPrecipitation && p.probabilityOfPrecipitation.value; return v >= 5 ? v + '%' : ''; }

  function choose(p, b) {
    Array.prototype.forEach.call(list.children, function (c) { c.setAttribute('aria-pressed', String(c === b)); });
    detail.textContent = p.name + ': ' + (p.detailedForecast || p.shortForecast);
  }
  function days(periods) {
    list.textContent = '';
    periods.slice(0, 14).forEach(function (p, i) {
      var b = el('button', p.isDaytime ? 'wx-day' : 'wx-day wx-night', '', list);
      b.type = 'button';
      el('strong', '', p.name, b);
      el('span', 'wx-temp', (p.isDaytime ? 'High ' : 'Low ') + p.temperature + '°' + (p.temperatureUnit || 'F'), b);
      el('span', '', p.shortForecast, b);
      el('small', '', [rain(p) && 'Rain or snow ' + rain(p), p.windSpeed && 'Wind ' + p.windSpeed].filter(Boolean).join(' · '), b);
      b.addEventListener('click', function () { choose(p, b); });
      if (!i) choose(p, b);
    });
    list.scrollLeft = 0;
  }
  function depth(at, me) {
    var d = 0.05, q = '?f=json&geometryType=esriGeometryPoint&sr=4326&layers=all:3&tolerance=1&returnGeometry=false&imageDisplay=400,400,96&geometry=' + at.lng + ',' + at.lat +
      '&mapExtent=' + [at.lng - d, at.lat - d, at.lng + d, at.lat + d].map(function (v) { return v.toFixed(3); }).join(',');
    get(SNOW + q, 3).then(function (r) {
      if (me !== job) return;
      var a = r.results && r.results[0] && r.results[0].attributes, m = a ? parseFloat(a['Service Pixel Value']) : NaN;
      if (!isFinite(m) || m < 0 || m > 25) return;           // no answer: say nothing rather than "no snow"
      var inches = m * 39.37;
      snow.textContent = 'Snow on the ground: ' + (inches < 0.4 ? 'none, or a trace' : inches < 1.5 ? 'about 1 in' : 'about ' + Math.round(inches) + ' in') + ' (NOAA daily estimate, averaged over about half a mile)';
      snow.hidden = false;
    }, function () { if (me === job) { snow.textContent = 'Snow depth did not load.'; snow.hidden = false; } });
  }
  function load(at) {
    drop();
    var me = ++job, spot = at.lat.toFixed(3) + ',' + at.lng.toFixed(3);
    last = at;
    out.textContent = 'Getting the forecast…'; sub.textContent = '';
    list.textContent = ''; detail.textContent = ''; warn.textContent = ''; warn.hidden = snow.hidden = true; $('wx-again').hidden = true;
    link.href = 'https://forecast.weather.gov/MapClick.php?lat=' + at.lat.toFixed(3) + '&lon=' + at.lng.toFixed(3);
    depth({ lat: at.lat.toFixed(3) * 1, lng: at.lng.toFixed(3) * 1 }, me);
    get('https://api.weather.gov/points/' + spot.split(',').map(Number).join(','), 3).then(function (p) {
      if (me !== job) return null;
      var url = p.properties && p.properties.forecast;
      if (!url || url.indexOf('https://api.weather.gov/') !== 0) { var e = new Error('no forecast'); e.status = 404; throw e; }
      return get(url, 3);
    }).then(function (f) {
      if (!f || me !== job) return;
      var P = f.properties, up = P.elevation && P.elevation.value, made = new Date(P.updateTime || P.generatedAt);
      if (!P.periods || !P.periods.length) throw new Error('empty forecast');
      out.textContent = 'Weather here';
      sub.textContent = (typeof up === 'number' ? 'For about ' + (Math.round(up * 3.28084 / 50) * 50).toLocaleString('en-US') + ' ft. ' : '') +
        'National Weather Service' + (isFinite(made) ? ', updated ' + made.toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '') + '.';
      days(P.periods);
    }).catch(function (e) {
      if (me !== job) return;
      out.textContent = e.status === 404 ? 'No National Weather Service forecast for this spot.' : 'The forecast did not load.';
      sub.textContent = e.status === 404 ? '' : navigator.onLine === false ? 'It needs signal.' : 'Their server may be busy. Try again.';
      $('wx-again').hidden = e.status === 404;
    });
    get('https://api.weather.gov/alerts/active?point=' + spot, 2).then(function (a) {
      if (me !== job || !a.features) return;
      var RANK = ['Extreme', 'Severe', 'Moderate', 'Minor'], rank = function (f) { var i = RANK.indexOf(f.properties.severity); return i < 0 ? 4 : i; };
      a.features.sort(function (x, y) { return rank(x) - rank(y); }).forEach(function (f) {
        var d = el('details', '', '', warn), P = f.properties;
        el('summary', '', P.event + (P.ends || P.expires ? ', until ' + new Date(P.ends || P.expires).toLocaleString('en-US', { weekday: 'short', hour: 'numeric' }) : ''), d);
        el('p', '', [P.headline, P.instruction].filter(Boolean).join(' '), d);
      });
      warn.hidden = !a.features.length;
    }, function () {
      if (me !== job) return;
      el('p', '', 'Weather warnings did not load: check them before you go.', warn); warn.hidden = false;
    });
  }
  function open(at) {
    if (B.stand && B.stand.on()) { B.toast('Leave the standing view first.', true); return; }
    B.only('wx');
    on = true; bar.hidden = false;
    if (!pin) pin = new window.maplibregl.Marker({ color: '#1f6f8b' });
    pin.setLngLat(at).addTo(map);
    load(at);
  }
  function close() {
    if (!on) return;
    on = false; job++; drop(); bar.hidden = true;
    if (pin) pin.remove();
  }
  B.bars.wx = { hide: close };
  $('wx-close').addEventListener('click', function () { B.only(); });
  $('wx-again').addEventListener('click', function () { if (last) load(last); });
  $('tool-weather').addEventListener('click', function () { B.tools(false); open(B.spotAt() || map.getCenter()); });
  B.actions.unshift({ icon: 'weather', label: 'Weather & snow', run: function (c) { open(c.lngLat); } });
})();
