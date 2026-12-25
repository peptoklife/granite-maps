#!/usr/bin/env python3
"""Check a finished map sheet against the locked rules in .claude/map-rules.md.

    python3 tools/check_sheet.py maps/Granite_3x3_Satellite.pdf --miles 3 --ft 1
"""
import argparse
import getpass
import glob
import json
import math
import os
import re
import sys

import pymupdf
from pyproj import Transformer

import sheet_places
from make_sheet import LEGEND_H, ROOT, TOWN, load_legend

ap = argparse.ArgumentParser()
ap.add_argument("pdf")
ap.add_argument("--miles", type=float, required=True)
ap.add_argument("--ft", type=float, required=True)
ap.add_argument("--base", choices=("sat", "topo"), default="sat")
ap.add_argument("--place", choices=sorted(sheet_places.PLACES))
ap.add_argument("--max-mb", type=float, default=130)
a = ap.parse_args()
bad = 0


def check(ok, text):
    global bad
    bad += not ok
    print(("PASS  " if ok else "FAIL  ") + text)


doc = pymupdf.open(a.pdf)
page = doc[0]
utm = Transformer.from_crs(4269, 26911, always_xy=True)
s = doc.xref_get_key(page.xref, "VP")[1]
vp = s
for _ in range(4):
    if "GPTS" in s:
        break
    s = " ".join(doc.xref_object(int(r)) for r in re.findall(r"(\d+) 0 R", s))
    vp += " " + s
m = re.search(r"GPTS\s*\[([^\]]+)\]", s)
check(bool(m), "geotagged")
if m:
    g = [float(v) for v in m.group(1).split()]
    pts = [utm.transform(g[i + 1], g[i]) for i in range(0, 8, 2)]
    cx, cy = sum(p[0] for p in pts) / 4, sum(p[1] for p in pts) / 4
    home = sheet_places.center(a.place, a.miles)[::-1] if a.place else TOWN
    tx, ty = utm.transform(*home)
    side = a.miles * 1609.344
    want = [(cx - side / 2, cy - side / 2), (cx - side / 2, cy + side / 2),
            (cx + side / 2, cy + side / 2), (cx + side / 2, cy - side / 2)]
    check(max(math.dist(p, q) for p, q in zip(pts, want)) < 2, f"all four corners right, {a.miles:g} miles a side")
    bb = re.search(r"BBox\s*\[([^\]]+)\]", vp)
    bb = [float(v) for v in bb.group(1).split()] if bb else []
    top = page.rect.height
    check(len(bb) == 4 and max(abs(x - y) for x, y in zip(bb, (0, LEGEND_H, page.rect.width, top))) < 1,
          "location applies to the map and not the legend")
    check(re.search(r"LPTS\s*\[\s*0 0 0 1 1 1 1 0\s*\]", s) and "26911" in s, "corner order and map grid (UTM 11N)")
    off = [((c - t) / side + 0.5) % 1 - 0.5 for c, t in ((cx, tx), (cy, ty))]
    check(max(map(abs, off)) * side < 3, "center sits on the riding area's public center" if a.place else "center sits on the town grid")
    # Private coordinates exist only on the owner's computer; nothing about them is printed.
    for f in glob.glob(os.path.join(ROOT, "private", "scripts", "geo.py")):
        q = re.search(r"LAT,LON=([\d.]+),(-[\d.]+)", open(f).read())
        if q:
            px, py = utm.transform(float(q.group(2)), float(q.group(1)))
            check(math.dist((cx, cy), (px, py)) > 100, "center is not the private point")
text = page.get_text()
plain = re.sub(r"\bcabins? (creek|springs?|gulch|road|traverse)\b", "", text, flags=re.I) if a.place else text   # a creek's public name is fine in Idaho
check(not re.search("cabin|" + re.escape(getpass.getuser()), plain, re.I), "no private words")
if not a.place:
    check(len(re.findall(r"\b\d{7}\b", text)) >= 5, "road numbers are searchable text")
elif sheet_places.PLACES[a.place]["forest"]:             # Idaho forests number roads 312A and trails 317 or 660003
    check(len(re.findall(r"\b\d{3}[A-Z]\d?\b|\b\d{6}\b|#\d{3}\b", text)) >= 3, "road or trail numbers are searchable text")
# on the website only: steep ground would hide the photo, buildings are drawn in 3D, and ski areas have their own maps
# tribal land is not in the printed legend yet: a sheet that touches a reservation fails here until it is added
def tribal_here():
    lat, lon = g[0::2], g[1::2]
    for path in glob.glob(os.path.join(ROOT, "layers", "*", "land.json")):
        for f in json.load(open(path))["features"]:
            if f["properties"].get("kind") == "Tribal land":
                c = f["geometry"]["coordinates"]
                pts = [q for poly in (c if f["geometry"]["type"] == "MultiPolygon" else [c]) for ring in poly for q in ring]
                xs, ys = [q[0] for q in pts], [q[1] for q in pts]
                if min(xs) < max(lon) and max(xs) > min(lon) and min(ys) < max(lat) and max(ys) > min(lat):
                    return True
    return False


skip = ("steep", "building", "ski") + (() if m and tribal_here() else ("landTribal",))
missing = [v["label"] for k, v in load_legend().items() if not k.startswith(skip) and not page.search_for(v["label"][:18])]
check(not missing, "legend matches js/legend.js" + (f": missing {missing}" if missing else ""))
local = ((re.search(r"\d{3}-\d{3}-\d{4}", sheet_places.PLACES[a.place]["ask"]).group(), "Idaho Fish and Game regulations decide", "the owner's permission", "USGS The National Map" if a.base == "topo" else "USDA NAIP")
         if a.place else ("541-523-4476", "ODFW regulations decide", "USGS The National Map" if a.base == "topo" else "Oregon Statewide Imagery"))
for need in ("not a survey", "carry the official", "stay out") + local:
    check(need in " ".join(text.split()), f"says: {need}")
px = round(a.miles * 5280 / a.ft)
side_pt = page.rect.width
shown = page.get_image_info()
area = sum((i["bbox"][2] - i["bbox"][0]) * (i["bbox"][3] - i["bbox"][1]) for i in shown)
check(shown and 0.99 < area / side_pt ** 2 < 1.03, "photo covers the whole map")
fine = [min(i["width"] / (i["bbox"][2] - i["bbox"][0]), i["height"] / (i["bbox"][3] - i["bbox"][1])) * side_pt
        for i in shown] or [0]
check(min(fine) > px * 0.98, f"every photo tile is at least {a.ft:g} ft detail where it is shown")
check(shown and max(max(i["width"], i["height"]) for i in shown) <= 700, "photo is cut into small tiles (no flicker)")
lab = [w for w in page.get_text("words") if w[3] < page.rect.height - LEGEND_H]
check(len(lab) > 30, f"{len(lab)} label words on the map")
mb = os.path.getsize(a.pdf) / 1e6
check(mb <= a.max_mb, f"file is {mb:.0f} MB (limit {a.max_mb:.0f})")
sys.exit(1 if bad else 0)
