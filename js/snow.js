/* Snow at a USDA mountain snow station (SNOTEL), measured every hour. Used by the main map and copied to the ski pages by tools/import_ski.py.
   Only the station's number is asked for, nothing about the visitor. Shows nothing at all when the station does not answer or its numbers are old. */
window.SnowReport = function (id, zone, place) {            // zone: the station's clock, hours from UTC
  'use strict';
  var HOUR = 3600000;
  function stamp(ms) { return new Date(ms + zone * HOUR).toISOString().slice(0, 16).replace('T', ' '); }
  function time(s) { return Date.parse(s.replace(' ', 'T') + ':00Z') - zone * HOUR; }
  var now = Date.now(), url = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets=' + encodeURIComponent(id) +
    '&elements=SNWD,TOBS&duration=HOURLY&beginDate=' + encodeURIComponent(stamp(now - 8 * 24 * HOUR)) + '&endDate=' + encodeURIComponent(stamp(now + HOUR));
  var stop = window.AbortController ? new AbortController() : null, timer = setTimeout(function () { if (stop) stop.abort(); }, 20000);
  return fetch(url, { credentials: 'omit', signal: stop ? stop.signal : undefined }).then(function (r) { if (!r.ok) throw new Error('snow station ' + r.status); return r.json(); }).then(function (d) {
    clearTimeout(timer);
    function values(code, low, high) {
      var e = ((d[0] || {}).data || []).filter(function (x) { return x.stationElement.elementCode === code; })[0];
      return (e ? e.values : []).filter(function (v) { return typeof v.value === 'number' && v.value >= low && v.value <= high; })
        .map(function (v) { return { t: time(v.date), v: v.value }; }).sort(function (x, y) { return x.t - y.t; });
    }
    var snow = values('SNWD', 0, 400), air = values('TOBS', -60, 110), last = snow[snow.length - 1];
    if (!last || now - last.t > 24 * HOUR) throw new Error('no fresh snow reading');
    function before(hours) {                         // the reading nearest that long ago, if there is one within 3 hours
      var want = last.t - hours * HOUR, best = null;
      snow.forEach(function (x) { if (Math.abs(x.t - want) <= 3 * HOUR && (!best || Math.abs(x.t - want) < Math.abs(best.t - want))) best = x; });
      return best ? Math.round(last.v - best.v) : null;
    }
    var a = air.filter(function (x) { return Math.abs(x.t - last.t) <= 3 * HOUR; }).pop();
    var out = { depth: Math.round(last.v), day: before(24), week: before(168), temp: a ? Math.round(a.v) : null, at: new Date(last.t) };
    function change(n, when) { return n === null ? '' : n === 0 ? 'no change ' + when : (n > 0 ? 'up ' : 'down ') + Math.abs(n) + (Math.abs(n) === 1 ? ' inch ' : ' inches ') + when; }
    var parts = [change(out.day, 'since yesterday'), change(out.week, 'in a week')].filter(Boolean).join(', ');
    out.main = out.depth + ' in of snow' + (out.temp === null ? '' : ', ' + out.temp + '°F');
    out.more = (parts ? parts.charAt(0).toUpperCase() + parts.slice(1) + '. ' : '') + 'Snow station' + (place ? ' at ' + place : '') + ', ' + out.at.toLocaleString('en-US', { weekday: 'short', hour: 'numeric', timeZoneName: 'short' });
    return out;
  }).catch(function (e) { clearTimeout(timer); throw e; });
};
// On a ski page: a line that fills itself in, <p data-snotel="978:ID:SNTL" data-zone="-8" hidden>.
document.addEventListener('DOMContentLoaded', function () {
  'use strict';
  Array.prototype.forEach.call(document.querySelectorAll('[data-snotel]'), function (p) {
    window.SnowReport(p.getAttribute('data-snotel'), +p.getAttribute('data-zone'), p.getAttribute('data-place')).then(function (r) {
      var b = document.createElement('strong'); b.textContent = 'Now: ' + r.main;
      p.textContent = ''; p.appendChild(b); p.appendChild(document.createTextNode('. ' + r.more + ' (USDA).')); p.hidden = false;
    }, function () { /* no signal or no reading: the line stays away */ });
  });
});
