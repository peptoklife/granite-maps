/* Trail Cheat: the 3D view. A button under the zoom buttons turns the hills on and off.
   Off by default, and no elevation is asked for until it is switched on. Heights are drawn taller than they are
   on purpose (EXAGGERATION), and the map says so while 3D is on. */
(function () {
  'use strict';
  var B = window.BCM;
  if (!B || !B.map || !window.maplibregl) return;
  var map = B.map;
  function $(id) { return document.getElementById(id); }

  // Terrain Tiles on AWS Open Data (Mapzen): here they are made from USGS 3DEP elevations, about 10 m apart.
  // Finer tiles than zoom 13 exist but add no real detail here, only downloads.
  var DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
  var CREDIT = 'Heights: USGS 3DEP, <a href="https://registry.opendata.aws/terrain-tiles/">Mapzen</a>';
  var EXAGGERATION = 1.5;
  var TILT = 58, MAX_TILT = 60;

  // Marks our own movements, so that "My location" keeps following (MapLibre takes any other move for the visitor's).
  var QUIET = { geolocateSource: true };
  var standing = false;       // js/stand.js has the camera
  var on = false, tilting = false, waiting = false, gotSome = false, errors = 0, timer = null;

  // ---- The button, and the words that say heights are exaggerated. js/compass.js has the way back to north.
  function Buttons() {}
  Buttons.prototype.onAdd = function () {
    var box = this.box = document.createElement('div');
    box.className = 'maplibregl-ctrl view3d';
    this.b3d = button('3D', 'Show the hills in 3D');
    this.b3d.id = 'view3d';
    this.b3d.setAttribute('aria-pressed', 'false');
    box.appendChild(this.b3d);
    return box;
  };
  Buttons.prototype.onRemove = function () { this.box.remove(); };
  function button(text, name) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.title = name;
    b.setAttribute('aria-label', name);
    return b;
  }
  var ui = new Buttons();
  map.addControl(ui, 'top-right');
  var note = document.createElement('p');
  note.id = 'view3d-note';
  note.className = 'view3d-note';
  var DRAWN = 'Hills drawn ' + EXAGGERATION + '× real height';
  note.textContent = DRAWN;
  note.hidden = true;
  map.getContainer().appendChild(note);    // inside the map, so a popup opens over it

  // For the compass button: north up again, and straight down (or tilted again), all without leaving 3D.
  B.view3d = {
    heights: DEM,        // for js/offline.js, which saves them
    on: function () { return on; },
    northUp: function () { map.easeTo({ bearing: 0, duration: 500 }, QUIET); },
    birdsEye: function () {
      if (map.getPitch() < 5) { tilt(); return; }
      tilting = false;
      map.easeTo({ pitch: 0, bearing: 0, duration: 700 }, QUIET);
    },
    changed: null,
    // For js/stand.js: heights as they are and a level camera while it stands; then as before, or off if 3D was off.
    stand: function (yes, keep) {
      if (yes) {
        if (!on && !turnOn(true)) return false;
        standing = true;
        tilting = waiting = false;
      } else standing = false;
      if (!yes && !keep) { flat(); return true; }
      map.setTerrain({ source: 'dem', exaggeration: yes ? 1 : EXAGGERATION });
      map.setMaxPitch(yes ? 85 : MAX_TILT);
      note.textContent = yes ? 'Hills drawn at real height' : DRAWN;
      gestures(!yes);
      if (B.view3d.changed) B.view3d.changed();
      return true;
    }
  };

  // ---- Gestures: turning and tilting belong to 3D only
  function gestures(yes) {
    var w = yes ? 'enable' : 'disable';
    map.dragRotate[w]();
    map.touchPitch[w]();
    map.touchZoomRotate[w + 'Rotation']();
    map.keyboard[w + 'Rotation']();
  }
  gestures(false);

  function show(yes) {
    on = yes;
    ui.b3d.setAttribute('aria-pressed', String(yes));
    ui.b3d.setAttribute('aria-label', yes ? 'Back to the flat map' : 'Show the hills in 3D');
    ui.b3d.title = ui.b3d.getAttribute('aria-label');
    note.hidden = !yes;
    document.documentElement.classList.toggle('in-3d', yes);   // hides the scale bar: near and far differ in a tilted view
    gestures(yes);
    if (map.getLayer('buildings-3d')) map.setLayerZoomRange('buildings-3d', yes ? 13 : 24, 24);
    if (yes) B.fill();                                         // the buildings load with the first look at 3D
    if (B.view3d.changed) B.view3d.changed();
  }

  function turnOn(quiet) {
    try {
      if (!map.getSource('dem')) {
        // Two copies on purpose: MapLibre draws poorly when shading and terrain share one source.
        ['dem', 'dem-shade'].forEach(function (id) {
          map.addSource(id, { type: 'raster-dem', tiles: [DEM], encoding: 'terrarium', tileSize: 256, minzoom: 6, maxzoom: 13,
            attribution: CREDIT });
        });
      }
      if (!map.getLayer('hillshade')) {
        map.addLayer({ id: 'hillshade', type: 'hillshade', source: 'dem-shade', paint: {
          'hillshade-exaggeration': 0.3, 'hillshade-shadow-color': '#1d2a22', 'hillshade-highlight-color': '#fffbe8',
          'hillshade-accent-color': '#1d2a22' } }, map.getLayer('land-fill') ? 'land-fill' : undefined);
      }
      map.setTerrain({ source: 'dem', exaggeration: EXAGGERATION });
    } catch (e) {
      if (window.console) console.warn(e);
      flat();
      B.toast(map.isStyleLoaded() ? 'This device cannot show the map in 3D. The flat map still works.'
        : 'The map is still loading. Try 3D again in a moment.', true);
      return false;
    }
    show(true);
    errors = 0; gotSome = false;
    clearTimeout(timer);
    timer = setTimeout(function () { if (on && !gotSome) giveUp(); }, 20000);
    if (quiet) return true;
    waiting = true;             // the tilt starts once the ground under the middle of the screen has its height
    B.toast(window.matchMedia('(pointer: coarse)').matches ?
      '3D is on. Two fingers: twist to turn, slide up or down to tilt. Compass: tap for north up, double tap to look straight down.' :
      '3D is on. Hold the right mouse button and drag to turn and tilt. Compass: click for north up, double-click to look straight down.');
    return true;
  }

  // MapLibre can finish a move before the heights there have arrived, and then looks at sea level instead of the
  // ground: the hills loom over the camera. Whenever the map is at rest, stand the camera on the real ground.
  function settle() {
    if (!on || standing || map.isMoving()) return;
    var off = map.queryTerrainElevation(map.getCenter());
    if (off && Math.abs(off) > 1) {
      map.transform.elevation += off;     // the same thing MapLibre does when a height tile arrives (version is pinned)
      map.fire('move', QUIET);            // markers and popups follow
      map.triggerRepaint();
    }
    if (waiting && gotSome && map.transform.elevation) {
      waiting = false;
      tilt();
    }
  }
  function tilt() { tilting = true; map.easeTo({ pitch: TILT, duration: 900 }, QUIET); }

  // Back to the plain map. Safe to call at any moment, 3D half on or not on at all.
  function flat() {
    if (standing) { standing = false; B.stand.dropped(); }
    map.setMaxPitch(MAX_TILT);
    note.textContent = DRAWN;
    show(false);
    clearTimeout(timer);
    tilting = waiting = false;
    try {
      map.stop();
      if (map.getTerrain()) map.setTerrain(null);
      if (map.getLayer('hillshade')) map.removeLayer('hillshade');
      // Taking the sources out lets the phone have the memory back.
      ['dem', 'dem-shade'].forEach(function (id) { if (map.getSource(id)) map.removeSource(id); });
    } catch (e) { if (window.console) console.warn(e); }
    if (map.getPitch() || map.getBearing()) map.easeTo({ pitch: 0, bearing: 0, duration: 500 }, QUIET);
  }
  function giveUp() {
    flat();
    B.toast('The heights for 3D did not load, so this is the flat map. Check your signal and try 3D again.', true);
  }

  // A finger can stop a movement half way: finish the tilt, and never leave a flat map leaning with its gestures locked.
  map.on('moveend', function () {
    if (standing) return;
    if (on) {
      if (tilting && map.getPitch() < 15) setTimeout(function () { if (on && !map.isMoving()) tilt(); }, 0);
      tilting = false;
      settle();
    } else if (!on && (map.getPitch() || map.getBearing())) {
      setTimeout(function () { if (!on && !map.isEasing()) map.jumpTo({ pitch: 0, bearing: 0 }, QUIET); }, 0);
    }
  });

  map.on('sourcedata', function (e) { if (e.sourceId === 'dem' && e.tile && e.tile.dem) gotSome = true; });
  map.on('idle', settle);
  map.on('render', function () { if (waiting && gotSome) settle(); });
  map.on('error', function (e) {
    if (!on || !e || (e.sourceId !== 'dem' && e.sourceId !== 'dem-shade')) return;
    if (++errors >= 4 && !gotSome) giveUp();
  });
  // The phone took the graphics away (usually out of memory). MapLibre 4.7.1 stays blank after that, flat or not, so
  // the page starts again with the flat map. Not while a track is being recorded: a reload would stop it.
  var LOST = '#3d-off';
  map.on('webglcontextlost', function () {
    if (!on) return;
    clearTimeout(timer);
    if (!$('track-bar').hidden && $('track-stop').textContent === 'Stop') {
      note.textContent = '3D ran out of memory. Your track is still recording. Stop it, then reload the page.';
      return;
    }
    try { window.history.replaceState(null, '', LOST); } catch (e) { /* the message is lost, the map is not */ }
    window.location.reload();
  });
  if (window.location.hash === LOST) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    B.toast('This device ran short of memory for 3D, so the flat map is back.', true);
  }

  map.setMaxPitch(MAX_TILT);
  ui.b3d.addEventListener('click', function () { if (on) flat(); else turnOn(); });
})();
