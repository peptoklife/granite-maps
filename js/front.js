/* Front page: the live map in a window that opens to the full screen.
   The window holds map.html itself, so it is the same map, not a picture of it. */
(function () {
  'use strict';
  var win = document.getElementById('mapwin');
  var cover = document.getElementById('mapwin-cover');
  var size = document.getElementById('mapwin-size');
  var text = document.getElementById('mapwin-size-text');
  var frame = document.getElementById('mapwin-map');
  // Same site, so the front page can tell the map inside the window that it is in use: its buttons show then.
  function wake() {
    win.classList.add('mapwin-live');
    cover.hidden = true;
    try { frame.contentDocument.documentElement.classList.remove('embed-idle'); } catch (e) {}
  }
  function phone() { return window.matchMedia('(max-width: 700px)').matches; }
  function setFull(on) {
    win.classList.toggle('mapwin-full', on);
    document.documentElement.classList.toggle('mapwin-open', on);
    size.setAttribute('aria-pressed', String(on));
    text.textContent = on ? 'Close map' : 'Full screen';
    if (on) wake();
    else if (phone()) {   // back in the small window on a phone: let the page scroll over the map again
      win.classList.remove('mapwin-live');
      cover.hidden = false;
      try { frame.contentDocument.documentElement.classList.add('embed-idle'); } catch (e) {}
    }
    if (on) { try { frame.focus(); } catch (e) {} } else { size.focus(); }
  }
  // Until it is tapped, the map does not take the finger or the mouse wheel, so the page scrolls over it.
  // On a phone a tap opens it to the full screen; on a wider screen the map comes alive in its window.
  cover.addEventListener('click', function () {
    if (phone()) setFull(true); else wake();
  });
  size.addEventListener('click', function () { setFull(!win.classList.contains('mapwin-full')); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && win.classList.contains('mapwin-full')) setFull(false);
  });
})();
