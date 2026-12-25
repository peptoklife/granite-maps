/* Starts the part of a ski map that works with no signal. The page says which one. */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator)) return;
  var at = document.getElementById('map').getAttribute('data-base').replace(/\/$/, '');
  addEventListener('load', function () {
    navigator.serviceWorker.register(at + '-sw.js', { scope: at }).catch(function (e) { console.error(e); });
  });
})();
