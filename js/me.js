/* Trailcheat: the visitor's own spot, drawn as what they travel by. Picked under Tools, or taken from "What are you driving?".
   Only the picture's name is kept, in this browser. The location itself is the map library's own dot: nothing here stores or sends it. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B || !B.geo) return;
  var $ = function (id) { return document.getElementById(id); }, bar = $('me-bar'), kinds = $('me-kinds');
  var KEY = 'me-icon', FROM_RIDE = { car: 'jeep', utv: 'utv', atv: 'atv', motorcycle: 'moto', bicycle: 'bike' };
  var pic = '', way = null, badge = null, tip = null;
  function known(v) { return !!kinds.querySelector('[data-me="' + String(v).replace(/[^a-z]/g, '') + '"]'); }
  try { pic = window.localStorage.getItem(KEY) || ''; } catch (e) { /* private mode */ }
  if (!known(pic)) pic = '';

  function draw() {
    Array.prototype.forEach.call(kinds.children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-me') === pic)); });
    var dot = document.querySelector('.maplibregl-user-location-dot');
    if (!dot) return;
    dot.classList.toggle('me-dot', !!pic);
    if (!pic) { if (badge) { badge.remove(); badge = null; } return; }
    if (!badge || badge.parentNode !== dot) {
      if (badge) badge.remove();
      badge = document.createElement('span');
      badge.className = 'me-badge';
      tip = document.createElement('span');
      tip.className = 'me-way';
      badge.appendChild(tip);
      badge.appendChild(document.createElement('i'));
      dot.appendChild(badge);
    }
    badge.lastChild.setAttribute('data-icon', pic);
    badge.lastChild.className = way !== null && way > 180 ? 'me-west' : '';      // the pictures face right: turned round when heading west
    tip.hidden = way === null;
    if (way !== null) tip.style.transform = 'rotate(' + (way - B.map.getBearing()) + 'deg)';
  }
  function choose(v) {
    if (!known(v)) return;
    pic = v;
    try { window.localStorage.setItem(KEY, v); } catch (e) { /* private mode */ }
    draw();
  }
  B.geo.on('geolocate', function (e) {
    var c = e.coords || {};
    // Standing still, a phone's heading is noise: only a real course counts.
    way = typeof c.heading === 'number' && isFinite(c.heading) && c.speed > 0.8 ? c.heading : null;
    setTimeout(draw, 0);
  });
  B.map.on('rotate', function () { if (badge && way !== null) draw(); });
  Array.prototype.forEach.call(kinds.children, function (b) {
    b.addEventListener('click', function () { choose(b.getAttribute('data-me')); });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-ride]'), function (b) {
    b.addEventListener('click', function () { choose(FROM_RIDE[b.getAttribute('data-ride')] || pic); });
  });
  B.bars.me = { hide: function () { bar.hidden = true; } };
  $('tool-me').addEventListener('click', function () { B.tools(false); B.only('me'); bar.hidden = false; });
  $('me-close').addEventListener('click', function () { B.only(); });
  draw();
})();
