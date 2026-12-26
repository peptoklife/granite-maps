"""Bring a finished ski map page into this site -> ski/<slug>/ (its page and data) and ski/app/ (code all ski maps share).

The ski maps are made in their own project, which is only read here, never changed. Build the page there first, then:
    python3 tools/import_ski.py <folder with the finished page> [--pdf <address of a PDF the owner made free>]
Do not edit ski/ by hand: change it there, or below, and run this again.

What changes on the way in:
- Addresses that started at the root of its own site now start at /ski/. MapLibre is the site's own copy (the same version).
- Its offline worker looks after /ski/<slug> only, and only clears its own old copies. It never touches the worker in
  sw.js (saved areas of the main map), and that one leaves these pages alone.
- The runs on the resort's own map, and the lifts, also go to data/<area>/ so the main map draws them. Then run
  AREA=<area> python3 tools/build_layers.py, and add the resort to SKI in js/map.js.
- The PDF and its buttons are left out unless --pdf says where a free one is. A PDF is never copied into the repository.
Every replacement must be found: if the ski project changes, this stops instead of making a half-moved page.
"""
import argparse
import getpass
import hashlib
import json
import os
import re
import shutil

import areas

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRIVATE = re.compile(r"/Users/|awesome|vercel\.app|\b" + re.escape(getpass.getuser()) + r"\b", re.I)

# Arrows that can be read through goggles on bright snow (the owner's ask, 25 Dec 2026): large, turned to face the reader in 3D
# instead of lying flat on the slope, in the rating's color inside a thick white rim and a black one (yellow: black only), so they stand out by
# brightness and not only by color. The key's samples are drawn the same way.
ARROWS = [("""    return canvas(40, 40, function (g) {
      g.beginPath(); g.moveTo(36, 20); g.lineTo(6, 6); g.lineTo(14, 20); g.lineTo(6, 34); g.closePath();
      g.fillStyle = fill; g.fill(); g.lineWidth = 3; g.lineJoin = 'round'; g.strokeStyle = edge; g.stroke();
    });""", """    return canvas(88, 88, function (g) {
      g.beginPath(); g.moveTo(76, 44); g.lineTo(16, 15); g.lineTo(30, 44); g.lineTo(16, 73); g.closePath(); g.lineJoin = 'round';
      [['#111', 22]].concat(edge === '#111' ? [] : [[edge, 14]]).forEach(function (r) { g.strokeStyle = r[0]; g.lineWidth = r[1]; g.stroke(); });
      g.fillStyle = fill; g.fill();
    });""", 1), ("'symbol-spacing': 110, 'icon-rotation-alignment': 'map'", "'symbol-spacing': 120, 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'viewport'", 1)]
ARROWS_3D = [("12, on ? 0.46 : 0.38, 13, on ? 0.56 : 0.44, 16, on ? 0.95 : 0.78", "12, 0.27, 13, 0.38, 14, 0.54, 16, 0.74", 1),
             ("12, on ? 0.55 : 0.45, 13, on ? 0.66 : 0.52, 16, on ? 1.1 : 0.92", "12, 0.24, 13, 0.32, 14, 0.42, 16, 0.6", 1)]
# Lifts must not look like runs (the owner's ask, 25 Dec 2026): no arrows, a plain red line of one width at every zoom, with chairs on it.
# In 3D they hang in the air as straight cables: tools/ski_cable.js. The lift-arrows layer stays, unseen, because the ski page's own code names it.
LIFTS = [("'icon-image': 'arrow-lift',", "visibility: 'none', 'icon-image': 'arrow-lift',", 1),
         ("paint: { 'line-color': '#fff', 'line-width': wide(2.1) }", "paint: { 'line-color': '#fff', 'line-width': 7 }", 1),
         ("paint: { 'line-color': COLOR.lift, 'line-width': wide(1.3) }", "paint: { 'line-color': COLOR.lift, 'line-width': 4 }", 1),
         ("        if (hit) show1(ev.lngLat, hit.source, whole(hit));",
          "        var lift = (!hit || hit.source !== 'places') && explore && explore.cable && explore.cable(p, ev.lngLat);\n"
          "        if (lift) show1(ev.lngLat, 'lifts', lift); else if (hit) show1(ev.lngLat, hit.source, whole(hit));", 1),
         # Run arrows: fewer, the map was too busy. Seen from far away only the longer runs have them.
         ("'symbol-spacing': 120,", "'symbol-spacing': 300,", 1),
         ("'icon-image': ['concat', 'arrow-', ['get', 'color']]", "'icon-image': ['step', ['zoom'], ['case', ['>=', ['coalesce', ['get', 'length_ft'], 0], 1500], ['concat', 'arrow-', ['get', 'color']], ''], 14, ['concat', 'arrow-', ['get', 'color']]]", 1)]
LIFTS_3D = [("['lifts-case', 1.9], ['lifts', 1.15], ", "", 1),
            ("      map.addSource('built',", "      cables = window.SkiCable({ map: map, lifts: o.data.lifts.features, ground: ground, color: W.lift.line, signs: '/ski/app/img/' });\n"
             "      map.addLayer(cables, 'lift-names');\n      map.addSource('built',", 1),
            ("      mark('flat', on ? null : '1');", "      cables.show(on);\n"
             "      ['lifts-case', 'lifts'].forEach(function (l) { map.setPaintProperty(l, 'line-opacity', on ? 0 : 1); });\n"
             "      map.setFilter('lift-signs', on ? ['==', ['get', 'seats'], null] : null);\n      mark('flat', on ? null : '1');", 1),
            ("    return { run: run };", "    return { run: run, cable: function (p, at) { return is3d && cables ? cables.hit(p, at) : null; } };", 1),
            ("hasDem = false, ground = null;", "hasDem = false, ground = null, cables = null;", 1)]
# A page could freeze while it looked for the longest way down (found 26 Dec 2026 at Jackson Hole). Same answers on all 94 finished resorts.
LONGEST = [('    function from(u) {\n      if (best[u]) return best[u];\n      if (busy[u]) return null;',
            "    // Places with no way down to a lift are left out first: without this, many dead ends side by side took forever\n    function down(u, e) { return !(e.kind === 'lift' || e.kind === 'run' && (net.RANK[e.f.properties.color] > max || net.nodes[e.to][2] > net.nodes[u][2] + 2) || e.kind === 'walk' && !ends[e.to] && e.m > 30); }\n    var into = {}, live = {}, todo = Object.keys(ends).map(Number);\n    net.edges.forEach(function (es, u) { es.forEach(function (e) { if (down(u, e)) (into[e.to] = into[e.to] || []).push(u); }); });\n    todo.forEach(function (u) { live[u] = true; });\n    while (todo.length) (into[todo.pop()] || []).forEach(function (u) { if (!live[u]) { live[u] = true; todo.push(u); } });\n    var steps = 0;\n    function from(u) {\n      if (best[u]) return best[u];\n      if (busy[u]) return null;\n      if (!live[u] || ++steps > 200000) return null;", 1),
           ('    if (!top) return null;\n    var path = [', '    if (!top || steps > 200000) return null;                          // the search was cut short: better none than a wrong one\n    var path = [', 1)]
# The USDA snow station at each resort and its clock (hours from UTC): js/snow.js shows its reading under the buttons.
SNOTEL = {"bogus-basin": ("978:ID:SNTL", -8, ""), "brundage": ("370:ID:SNTL", -8, "Brundage Reservoir, 3 miles north"),
          "lost-trail": ("727:MT:SNTL", -8, "Saddle Mountain, half a mile away"), "little-ski-hill": ("319:ID:SNTL", -8, "Bear Basin, 2 miles away"),
          "soldier-mountain": ("769:ID:SNTL", -8, "Soldier Ranger Station, at the foot of the mountain"), "montana-snowbowl": ("901:MT:SNTL", -8, "Stuart Mountain, 4 miles away, near the height of the top"),
          "discovery": ("850:MT:SNTL", -8, "Warm Springs, 4 miles away, near the height of the top")}     # station, its clock, where if not at the resort
LIFTS_KEY = [('<path class="arr lift" d="M36 8 25 3l3 5-3 5z"/></svg>Lift, arrow points up', '</svg>Lift: goes up from B to T', 1),
             ('<script src="/js/explore.js" defer></script>', '<script src="/js/cable.js" defer></script>\n<script src="/js/explore.js" defer></script>', 1)]
# Along each chairlift, again and again: a chair with as many riders on it as it carries (the owner's ask). js/map.js draws the same one.
CHAIRS = [("map.addImage(k, canvas(48, 48, function (g) { g.drawImage(icons[k], 0, 0, 48, 48); }), { pixelRatio: 2 });",
           "var w = icons[k].naturalWidth || 48, h = icons[k].naturalHeight || 48, z = h === 48 ? 1 : 2;\n"
           "        map.addImage(k, canvas(w * z, h * z, function (g) { g.drawImage(icons[k], 0, 0, w * z, h * z); }), { pixelRatio: 2 });", 1),
          ("layout: { 'symbol-placement': 'line-center', 'icon-image': ['step'", "layout: { 'symbol-placement': 'line', 'symbol-spacing': 130, 'icon-padding': 0, 'icon-image': ['step'", 1),
          ("'icon-size': ['interpolate', ['linear'], ['zoom'], 12.5, 0.7, 16, 1.1], 'icon-allow-overlap'", "'icon-size': ['interpolate', ['linear'], ['zoom'], 11.5, 0.36, 12.5, 0.48, 14, 0.7, 16, 0.95], 'icon-allow-overlap'", 1)]


def towers(slug, osm):
    """Give each lift in ski/<slug> its real towers, in the order of its line. They are marked one by one in OpenStreetMap."""
    path = os.path.join(ROOT, "ski", slug, "data", "lifts.geojson")
    lifts = json.loads(read(path))
    osm = osm or next((p for p in (os.path.join(ROOT, "workshop", d, "resorts", slug, "data", "osm.json") for d in ("ski-maps-overnight", "ski-maps")) if os.path.exists(p)), None)
    if not osm:
        raise SystemExit(f"no OpenStreetMap file found for {slug}: say where it is with --osm")
    every = json.loads(read(osm))["elements"]
    pylons = {e["id"]: [round(e["lon"], 6), round(e["lat"], 6)] for e in every if e["type"] == "node" and (e.get("tags") or {}).get("aerialway") == "pylon"}
    ways = {e["id"]: e for e in every if e["type"] == "way"}
    count = 0
    for f in lifts["features"]:
        f["properties"].pop("towers", None)
        way, line = ways.get(f["properties"].get("osm_id")), f["geometry"]["coordinates"]
        if not way:
            continue
        up = [pylons[n] for n in way["nodes"] if n in pylons]
        def far(a, b):
            return ((a[0] - b[0]) * 0.72) ** 2 + (a[1] - b[1]) ** 2
        if len(up) > 1 and far(up[0], line[0]) > far(up[-1], line[0]):
            up.reverse()
        # One tower on a long lift is a map half made: better none than a cable that sags through the hill
        if len(up) > 1 or (up and len(line) <= 4):
            f["properties"]["towers"] = up
            count += 1
    write(json.dumps(lifts, ensure_ascii=False, separators=(",", ":")), path)
    print(f"{slug}: {count} of {len(lifts['features'])} lifts hang from their real towers")


def renew(slug):
    """A new version for a page's worker when any file it keeps has changed: the shared code changes for all of them at once."""
    path = os.path.join(ROOT, "ski", f"{slug}-sw.js")
    sw = re.sub(rf"'shell-{slug}-[0-9a-f]{{12}}'", f"'shell-{slug}-VERSION'", read(path), count=1)
    h = hashlib.sha256()
    for u in json.loads(re.search(r"FILES = (\[.*?\]);", sw, re.S)[1]):
        with open(os.path.join(ROOT, u.replace("%20", " ").lstrip("/") + ("index.html" if u.endswith("/") else "")), "rb") as f:
            h.update(u.encode() + f.read())
    h.update(sw.encode())
    write(swap(sw, ("VERSION'", h.hexdigest()[:12] + "'", 1)), path)


def published():
    return sorted(d for d in os.listdir(os.path.join(ROOT, "ski")) if os.path.exists(os.path.join(ROOT, "ski", d, "index.html")))


def chair_svg(n):
    w = 13 * n + 11
    riders = "".join(f'<circle cx="{12 + 13 * i}" cy="16" r="3.9"/><rect x="{7.5 + 13 * i}" y="20.8" width="9" height="10" rx="3"/>' for i in range(n))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} 40" width="{w}" height="40">'
            f'<rect x="1.25" y="1.25" width="{w - 2.5}" height="37.5" rx="6" fill="#fff" stroke="#d5101f" stroke-width="2.5"/>'
            f'<path d="M{w / 2} 2v7M5 32V9h{w - 10}v23z" fill="none" stroke="#d5101f" stroke-width="2.4"/><g fill="#18222b">{riders}</g></svg>\n')


KEY_ARROWS = "\n.sw{overflow:visible}.arr{stroke-width:2.6;paint-order:stroke;filter:drop-shadow(0 0 .7px #111) drop-shadow(0 0 .5px #111)}\n"
# The way back to the main map is small print: a finger gets the title under it too (44 px and more).
BACK_LINK = ".x3d h1{position:relative}.x3d h1 a::after{content:\"\";position:absolute;inset:-6px -16px -6px -12px}\n"


def swap(text, *pairs):
    for old, new, least in pairs:
        if text.count(old) < least:
            raise SystemExit(f"expected {least} of {old!r}, found {text.count(old)}: the ski page has changed, look before importing")
        text = text.replace(old, new)
    return text


def read(*p):
    with open(os.path.join(*p), encoding="utf-8") as f:
        return f.read()


def write(text, *p):
    os.makedirs(os.path.dirname(os.path.join(*p)), exist_ok=True)
    with open(os.path.join(*p), "w", encoding="utf-8") as f:
        f.write(text)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("source", nargs="?")
    ap.add_argument("--osm", help="the resort's OpenStreetMap file, if it is not in the ski project")
    ap.add_argument("--towers", action="store_true", help="no import: give the pages already here their real lift towers and the newest cable code")
    ap.add_argument("--pdf")
    ap.add_argument("--mb", type=int)
    a = ap.parse_args()
    if a.towers:
        shutil.copy(os.path.join(ROOT, "tools", "ski_cable.js"), os.path.join(ROOT, "ski", "app", "js", "cable.js"))
        for d in published():
            towers(d, None)
        for d in published():
            renew(d)
        return
    src = a.source
    if not src:
        ap.error("say which finished page to bring in")
    html = read(src, "index.html")
    slug = re.search(r'data-base="/([a-z0-9-]+)/"', html).group(1)
    name = re.search(r"</a><span>([^<]+)</span></h1>", html).group(1)
    if read(src, "vendor/maplibre-gl/maplibre-gl.js") != read(ROOT, "vendor/maplibre-gl/maplibre-gl.js"):
        raise SystemExit("the ski page uses another MapLibre than this site: its 3D camera needs the very same version")
    app, out, at = os.path.join(ROOT, "ski", "app"), os.path.join(ROOT, "ski", slug), f"/ski/{slug}/"

    # Code and signs, shared by all ski maps
    shutil.rmtree(app, ignore_errors=True)
    shutil.copytree(os.path.join(src, "css"), os.path.join(app, "css"))
    shutil.copytree(os.path.join(src, "vendor", "fonts"), os.path.join(app, "fonts"))
    shutil.copytree(os.path.join(src, "img"), os.path.join(app, "img"), ignore=shutil.ignore_patterns("favicon.svg", "icon-*"))
    write(swap(read(src, "js/route.js"), *LONGEST), app, "js/route.js")
    write(read(src, "js/words.js"), app, "js/words.js")
    write(swap(read(src, "js/extras.js"), ("'/img/'", "'/ski/app/img/'", 1)), app, "js/extras.js")
    write(swap(read(src, "js/explore.js"), ("'/img/'", "'/ski/app/img/'", 2), *ARROWS_3D, *LIFTS_3D), app, "js/explore.js")
    write(swap(read(src, "js/map.js"), ("'/img/'", "'/ski/app/img/'", 1), ("'/vendor/fonts/", "'/ski/app/fonts/", 1), *ARROWS, *LIFTS, *CHAIRS), app, "js/map.js")
    write(read(app, "css/site.css") + KEY_ARROWS + BACK_LINK, app, "css/site.css")
    shutil.copy(os.path.join(ROOT, "tools", "ski_cable.js"), os.path.join(app, "js", "cable.js"))
    shutil.copy(os.path.join(ROOT, "js", "snow.js"), os.path.join(app, "js", "snow.js"))
    for n in (1, 2, 3, 4, 6, 8):
        write(chair_svg(n), app, "img", f"lift-{n}.svg")
    # The worker's own name and reach. Its script sits beside the folder, so that it also covers the address without a last slash.
    write("/* Starts the part of a ski map that works with no signal. The page says which one. */\n"
          "(function () {\n  'use strict';\n  if (!('serviceWorker' in navigator)) return;\n"
          "  var at = document.getElementById('map').getAttribute('data-base').replace(/\\/$/, '');\n"
          "  addEventListener('load', function () {\n"
          "    navigator.serviceWorker.register(at + '-sw.js', { scope: at }).catch(function (e) { console.error(e); });\n  });\n})();\n",
          app, "js/app.js")

    # The page
    if a.pdf and not re.search(r"\.pdf", html):          # a page built without its PDF: the same two buttons as a page built with it
        if not a.mb:
            raise SystemExit("say how big the PDF is: --mb 23")
        link = f'<a class="btn main pdf" href="{a.pdf}" target="_blank" rel="noopener">PDF map ({a.mb} MB)</a>'
        html = swap(html, ('<div id="lists">', f'<div id="lists"><div class="two">{link}</div>', 1))
        at_end = html.index("\n</aside>") + 1          # the panel about saving the map
        html = html[:at_end] + f"<h2>Or keep the PDF</h2><p>One large map with a legend. It opens in any PDF reader.</p>{link}" + html[at_end:]
    if a.pdf:
        html = re.sub(r'href="[^"]+\.pdf"', f'href="{a.pdf}"', html)
    else:
        html = re.sub(r"<h2>Or keep the PDF</h2><p>[^<]*</p>", "", html)
        html = re.sub(r'<a class="btn main pdf"[^>]*>[^<]*</a>', "", html)
        if re.search(r"pdf", html, re.I):
            raise SystemExit("the page still speaks of a PDF")
    html = swap(html, *LIFTS_KEY)
    first = []                                       # the key's chairs: each drawn as wide as it seats (chair_svg)
    def chair(m):
        first.append(1)
        return f'lift-{m[1]}.svg" alt="" width="{13 * int(m[1]) + 11}" height="40">Chair for {m[1]}' + (": count the riders" if len(first) == 1 else "")
    html = re.sub(r'lift-(\d)\.svg" alt="" width="22" height="22">\d-person chair', chair, html)
    if not first and any("chair" in str(f["properties"].get("type")) for f in json.loads(read(src, slug, "data", "lifts.geojson"))["features"]):      # a small hill may have tows only
        raise SystemExit("no chairlift in the page's key: its wording has changed")
    if slug in SNOTEL:
        html = swap(html, ('<script src="/js/cable.js" defer></script>', '<script src="/js/snow.js" defer></script>\n<script src="/js/cable.js" defer></script>', 1),
                    ('<div id="lists">', '<div id="lists"><p class="fine" data-snotel="%s" data-zone="%d" data-place="%s" hidden></p>' % SNOTEL[slug], 1))
    html = swap(html, (f'data-base="/{slug}/"', f'data-base="{at}"', 1), ('"/img/favicon.svg"', '"/favicon.svg"', 1),
                ('"/img/icon-180.png"', '"/icons/icon-180.png"', 1), ('"/manifest.webmanifest"', f'"{at}manifest.webmanifest"', 1),
                ('"/css/', '"/ski/app/css/', 2), ('"/js/', '"/ski/app/js/', 6), ('"/img/', '"/ski/app/img/', 1),
                ('<a href="https://awesome-ski-maps.vercel.app/">Awesome Ski Maps</a>', f'<a href="/map#go={slug}">‹ Trailcheat map</a>', 1),
                ('<meta name="robots" content="noindex">\n', "", 1), ('d="M36 8 25 3l3 5-3 5z"', 'd="M42 8 22 0l5 8-5 8z"', 1))
    shutil.rmtree(out, ignore_errors=True)
    for k in ("data", "dem", "photo", "topo"):
        shutil.copytree(os.path.join(src, slug, k), os.path.join(out, k))
    towers(slug, a.osm)
    write(html, out, "index.html")
    write(json.dumps({"name": f"{name} ski map, Trailcheat", "short_name": name, "start_url": at, "scope": f"/ski/{slug}", "display": "standalone",
                      "background_color": "#1f3a2b", "theme_color": "#1f3a2b",
                      "icons": [{"src": f"/icons/icon-{n}.png", "sizes": f"{n}x{n}", "type": "image/png"} for n in (192, 512)]}, indent=1),
          out, "manifest.webmanifest")
    pack = json.loads(read(src, slug, "pack.json"))
    pack["files"] = ["/ski" + f for f in pack["files"]]
    write(json.dumps(pack, separators=(",", ":")), out, "pack.json")

    # The worker: what it always keeps, and a version that changes when any of it does
    keep = [at, at + "manifest.webmanifest", "/favicon.svg", "/icons/icon-180.png", "/icons/icon-192.png", "/icons/icon-512.png",
            "/vendor/maplibre-gl/maplibre-gl.js", "/vendor/maplibre-gl/maplibre-gl.css"]
    for top in (app, os.path.join(out, "data")):
        for folder, _, names in os.walk(top):
            keep += ["/" + os.path.relpath(os.path.join(folder, n), ROOT).replace(os.sep, "/").replace(" ", "%20")
                     for n in names if n not in ("ground.geojson", "trees.bin", ".DS_Store")]
    keep = sorted(keep)
    h = hashlib.sha256()
    for u in keep:
        with open(os.path.join(ROOT, u.replace("%20", " ").lstrip("/") + ("index.html" if u == at else "")), "rb") as f:
            h.update(u.encode() + f.read())
    sw = read(src, "sw.js")
    sw = re.sub(r"var SHELL = 'shell-[^']+', FILES = \[.*?\];", lambda m: f"var SHELL = 'shell-{slug}-VERSION', FILES = {json.dumps(keep)};", sw, count=1, flags=re.S)
    sw = swap(sw, ("k.indexOf('shell-')", f"k.indexOf('shell-{slug}-')", 1), ("u.pathname === '/sw.js'", f"u.pathname === '/ski/{slug}-sw.js'", 1),
              ("caches.match('/')", f"caches.match('{at}')", 1),
              ("return c.match(r, { ignoreSearch: true }); })", f"return c.match(r.mode === 'navigate' ? '{at}' : r, {{ ignoreSearch: true }}); }})", 1),
              ("tools/build_site.py fills in", "tools/import_ski.py fills in", 1))
    h.update(sw.encode())
    write(swap(sw, ("VERSION'", h.hexdigest()[:12] + "'", 1)), ROOT, "ski", f"{slug}-sw.js")

    for d in published():
        renew(d)

    # For the main map: into the area the resort is in, beside any other resort there
    def features(n):
        return json.loads(read(src, slug, "data", n + ".geojson"))["features"]
    runs = [f for f in features("runs") if f["properties"]["on_resort_map"]]
    lon, lat = runs[0]["geometry"]["coordinates"][0][:2]
    area = [k for k, d in areas.AREAS.items() if d["box"][0] <= lon < d["box"][2] and d["box"][1] <= lat < d["box"][3]][0]
    for n, feats, props in (("ski_runs", runs, ("name", "color", "drop_ft", "length_ft")), ("ski_lifts", features("lifts"), ("name", "type"))):
        path = os.path.join(ROOT, "data", *([] if area == "granite" else [area]), n + ".geojson")
        old = json.loads(read(path))["features"] if os.path.exists(path) else []
        new = [{"type": "Feature", "properties": {**{p: f["properties"][p] for p in props if f["properties"].get(p)}, "resort": name},
                "geometry": {"type": f["geometry"]["type"], "coordinates": [c[:2] for c in f["geometry"]["coordinates"]]}} for f in feats]
        write(json.dumps({"type": "FeatureCollection", "features": [f for f in old if f["properties"]["resort"] != name] + new}), path)

    # Every script and style a ski page asks for must be here: also in the pages brought in before, which share the code
    for d in sorted(os.listdir(os.path.join(ROOT, "ski"))):
        if os.path.exists(os.path.join(ROOT, "ski", d, "index.html")):
            for u in re.findall(r'(?:src|href)="(/ski/app/[^"]+|/vendor/[^"]+)"', read(ROOT, "ski", d, "index.html")):
                if not os.path.exists(os.path.join(ROOT, u.lstrip("/"))):
                    raise SystemExit(f"{u} is missing: ski/{d} needs it")

    # Nothing private, nothing left pointing at the old addresses
    size = 0
    for folder, _, names in os.walk(os.path.join(ROOT, "ski")):
        for n in names:
            p = os.path.join(folder, n)
            size += os.path.getsize(p)
            if n == ".DS_Store" or n.endswith((".pdf", ".md", ".py")):
                raise SystemExit("should not be here: " + p)
            if n.endswith((".html", ".js", ".css", ".json", ".geojson", ".webmanifest", ".svg")):
                hit = PRIVATE.search(read(p))
                if hit:
                    raise SystemExit(f"{hit.group()!r} in {p}")
                old = re.search(r"""["'(]/(img|css|js|%s|vendor/fonts)/""" % slug, read(p))
                if old:
                    raise SystemExit(f"old address {old.group()!r} in {p}")
    print(f"next: AREA={area} python3 tools/build_layers.py")
    print(f"{name}: ski/{slug}, {size / 1e6:.0f} MB with the shared code, {len(keep)} files always kept, {'with' if a.pdf else 'no'} PDF")


if __name__ == "__main__":
    main()
