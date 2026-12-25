#!/usr/bin/env python3
"""Check a finished map sheet against the locked rules in .claude/map-rules.md.

    python3 tools/check_sheet.py maps/Granite_3x3_Satellite.pdf --miles 3 --ft 1
"""
import argparse
import getpass
import glob
import math
import os
import re
import sys

import pymupdf
from pyproj import Transformer

from make_sheet import LEGEND_H, ROOT, TOWN, load_legend

ap = argparse.ArgumentParser()
ap.add_argument("pdf")
ap.add_argument("--miles", type=float, required=True)
ap.add_argument("--ft", type=float, required=True)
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
for _ in range(4):
    if "GPTS" in s:
        break
    s = " ".join(doc.xref_object(int(r)) for r in re.findall(r"(\d+) 0 R", s))
m = re.search(r"GPTS\s*\[([^\]]+)\]", s)
check(bool(m), "geotagged")
if m:
    g = [float(v) for v in m.group(1).split()]
    pts = [utm.transform(g[i + 1], g[i]) for i in range(0, 8, 2)]
    cx, cy = sum(p[0] for p in pts) / 4, sum(p[1] for p in pts) / 4
    tx, ty = utm.transform(*TOWN)
    side = a.miles * 1609.344
    check(abs(math.dist(pts[0], pts[1]) - side) < 2, f"covers {a.miles:g} miles a side")
    off = [((c - t) / side + 0.5) % 1 - 0.5 for c, t in ((cx, tx), (cy, ty))]
    check(max(map(abs, off)) * side < 3, "center sits on the town grid")
    # Private coordinates exist only on the owner's computer; nothing about them is printed.
    for f in glob.glob(os.path.join(ROOT, "private", "scripts", "geo.py")):
        q = re.search(r"LAT,LON=([\d.]+),(-[\d.]+)", open(f).read())
        if q:
            px, py = utm.transform(float(q.group(2)), float(q.group(1)))
            check(math.dist((cx, cy), (px, py)) > 100, "center is not the private point")
text = page.get_text()
check(not re.search("cabin|" + re.escape(getpass.getuser()), text, re.I), "no private words")
check(len(re.findall(r"\b\d{7}\b", text)) >= 5, "road numbers are searchable text")
missing = [v["label"] for v in load_legend().values() if not page.search_for(v["label"][:18])]
check(not missing, "legend matches js/legend.js" + (f": missing {missing}" if missing else ""))
for need in ("not a survey", "541-523-4476", "carry the official", "Oregon Statewide Imagery"):
    check(need in " ".join(text.split()), f"says: {need}")
px = round(a.miles * 5280 / a.ft)
images = page.get_images(full=True)
got = math.sqrt(sum(i[2] * i[3] for i in images))
check(abs(got - px) / px < 0.02, f"photo is {got:.0f} px a side, {a.ft:g} ft detail wants {px}")
check(max(max(i[2], i[3]) for i in images) <= 700, "photo is cut into small tiles (no flicker)")
lab = [w for w in page.get_text("words") if w[3] < page.rect.height - LEGEND_H]
check(len(lab) > 30, f"{len(lab)} label words on the map")
mb = os.path.getsize(a.pdf) / 1e6
check(mb <= a.max_mb, f"file is {mb:.0f} MB (limit {a.max_mb:.0f})")
sys.exit(1 if bad else 0)
