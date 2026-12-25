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
             ("12, on ? 0.55 : 0.45, 13, on ? 0.66 : 0.52, 16, on ? 1.1 : 0.92", "12, 0.32, 13, 0.44, 14, 0.6, 16, 0.8", 1)]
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
    ap.add_argument("source")
    ap.add_argument("--pdf")
    a = ap.parse_args()
    src = a.source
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
    write(read(src, "js/route.js"), app, "js/route.js")
    write(read(src, "js/words.js"), app, "js/words.js")
    write(swap(read(src, "js/extras.js"), ("'/img/'", "'/ski/app/img/'", 1)), app, "js/extras.js")
    write(swap(read(src, "js/explore.js"), ("'/img/'", "'/ski/app/img/'", 2), *ARROWS_3D), app, "js/explore.js")
    write(swap(read(src, "js/map.js"), ("'/img/'", "'/ski/app/img/'", 1), ("'/vendor/fonts/", "'/ski/app/fonts/", 1), *ARROWS), app, "js/map.js")
    write(read(app, "css/site.css") + KEY_ARROWS + BACK_LINK, app, "css/site.css")
    # The worker's own name and reach. Its script sits beside the folder, so that it also covers the address without a last slash.
    write("/* Starts the part of a ski map that works with no signal. The page says which one. */\n"
          "(function () {\n  'use strict';\n  if (!('serviceWorker' in navigator)) return;\n"
          "  var at = document.getElementById('map').getAttribute('data-base').replace(/\\/$/, '');\n"
          "  addEventListener('load', function () {\n"
          "    navigator.serviceWorker.register(at + '-sw.js', { scope: at }).catch(function (e) { console.error(e); });\n  });\n})();\n",
          app, "js/app.js")

    # The page
    if a.pdf:
        html = re.sub(r'href="[^"]+\.pdf"', f'href="{a.pdf}"', html)
    else:
        html = re.sub(r"<h2>Or keep the PDF</h2><p>[^<]*</p>", "", html)
        html = re.sub(r'<a class="btn main pdf"[^>]*>[^<]*</a>', "", html)
        if re.search(r"pdf", html, re.I):
            raise SystemExit("the page still speaks of a PDF")
    html = swap(html, (f'data-base="/{slug}/"', f'data-base="{at}"', 1), ('"/img/favicon.svg"', '"/favicon.svg"', 1),
                ('"/img/icon-180.png"', '"/icons/icon-180.png"', 1), ('"/manifest.webmanifest"', f'"{at}manifest.webmanifest"', 1),
                ('"/css/', '"/ski/app/css/', 2), ('"/js/', '"/ski/app/js/', 5), ('"/img/', '"/ski/app/img/', 1),
                ('<a href="https://awesome-ski-maps.vercel.app/">Awesome Ski Maps</a>', f'<a href="/map#go={slug}">‹ Trail Cheat map</a>', 1),
                ('<meta name="robots" content="noindex">\n', "", 1), ('d="M36 8 25 3l3 5-3 5z"', 'd="M42 8 22 0l5 8-5 8z"', 1))
    shutil.rmtree(out, ignore_errors=True)
    for k in ("data", "dem", "photo", "topo"):
        shutil.copytree(os.path.join(src, slug, k), os.path.join(out, k))
    write(html, out, "index.html")
    write(json.dumps({"name": f"{name} ski map, Trail Cheat", "short_name": name, "start_url": at, "scope": f"/ski/{slug}", "display": "standalone",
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
