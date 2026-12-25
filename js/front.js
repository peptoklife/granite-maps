/* Front page: the live map in a window that opens to the full screen.
   The window holds map.html itself, so it is the same map, not a picture of it. */
(function () {
  'use strict';
  var win = document.getElementById('mapwin');
  var cover = document.getElementById('mapwin-cover');
  var size = document.getElementById('mapwin-size');
  var text = document.getElementById('mapwin-size-text');
  var frame = document.getElementById('mapwin-map');
  if (!win || !cover || !size || !text || !frame) return;
  // A finger, not a mouse: the map is only used full screen there, so it can never trap the page's scrolling.
  function touchy() {
    return window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(hover: none)').matches ||
      window.matchMedia('(max-width: 700px)').matches;
  }
  function inner() { try { return frame.contentDocument; } catch (e) { return null; } }
  // Same site, so the front page can tell the map inside the window whether it is in use: its buttons show then.
  function sync() {
    var live = win.classList.contains('mapwin-live');
    cover.hidden = live;
    var d = inner();
    if (d && d.documentElement) d.documentElement.classList.toggle('embed-idle', !live);
  }
  function setLive(on) { win.classList.toggle('mapwin-live', on); sync(); }
  function setFull(on) {
    win.classList.toggle('mapwin-full', on);
    document.documentElement.classList.toggle('mapwin-open', on);
    size.setAttribute('aria-pressed', String(on));
    text.textContent = on ? 'Close map' : 'Full screen';
    if (on) setLive(true); else if (touchy()) setLive(false);
    size.focus();
  }
  function isFull() { return win.classList.contains('mapwin-full'); }
  function onKey(e) { if (e.key === 'Escape' && isFull()) setFull(false); }
  cover.querySelector('span').textContent = touchy() ? 'Tap to use the map' : 'Click to use the map';
  // Until it is tapped, the map does not take the finger or the mouse wheel, so the page scrolls over it.
  cover.addEventListener('click', function () { if (touchy()) setFull(true); else setLive(true); });
  size.addEventListener('click', function () { setFull(!isFull()); });
  document.addEventListener('keydown', onKey);
  // "Loading the map" shows until the map inside says it has drawn, or after 20 seconds whatever happens.
  var loading = document.getElementById('mapwin-loading');
  function drawn() { if (loading) loading.hidden = true; }
  window.addEventListener('message', function (e) {
    if (e.origin === window.location.origin && e.data === 'mapwin-ready') drawn();
  });
  setTimeout(drawn, 20000);
  // The map may finish loading after a tap, and Escape pressed inside it must still close the full screen.
  function wire() { sync(); var d = inner(); if (d) d.addEventListener('keydown', onKey); }
  frame.addEventListener('load', wire);
  wire();
  // Turned or resized while the map is live in its small window on a touch screen: hand scrolling back to the page.
  window.addEventListener('resize', function () { if (!isFull() && touchy()) setLive(false); });
})();
