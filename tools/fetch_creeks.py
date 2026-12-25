#!/usr/bin/env python3
"""Fetch named creeks and rivers from the USGS National Hydrography Dataset for the area the
20 mile maps cover, and save them as data/creeks.geojson. Standard library only.

    python3 tools/fetch_creeks.py
"""
import json
import math
import os
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/6/query"
BOX = (-118.8321, 44.5136, -118.0041, 45.1030)
STEP = 0.07   # the service times out on large areas, so ask for small squares


def fetch(cell):
    q = dict(where="gnis_name IS NOT NULL", geometry=",".join(f"{v:.4f}" for v in cell),
             geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326,
             spatialRel="esriSpatialRelIntersects", outFields="objectid,gnis_name",
             returnGeometry="true", geometryPrecision=6, f="geojson")
    err = None
    for n in range(5):
        try:
            d = json.load(urllib.request.urlopen(URL + "?" + urllib.parse.urlencode(q), timeout=60))
            if "features" in d and not d.get("exceededTransferLimit"):
                return d["features"]
            err = d.get("error", "too many features in one square")
        except Exception as e:
            err = e
        time.sleep(2 + 2 * n)
    raise SystemExit(f"square {cell} failed: {err}")


def simplify(pts, tol=0.00002):
    """Douglas-Peucker: drop points that sit within about 2 metres of a straight line."""
    keep, stack = {0, len(pts) - 1}, [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (x0, y0), (x1, y1) = pts[a], pts[b]
        dx, dy = x1 - x0, y1 - y0
        n, best, at = dx * dx + dy * dy, tol, None
        for i in range(a + 1, b):
            x, y = pts[i][0] - x0, pts[i][1] - y0
            t = min(1, max(0, (x * dx + y * dy) / n)) if n else 0
            d = math.hypot(x - t * dx, y - t * dy)
            if d > best:
                best, at = d, i
        if at:
            keep.add(at)
            stack += [(a, at), (at, b)]
    return [pts[i] for i in sorted(keep)]


def trim(c):
    """Round to 5 decimals (about 1 metre) and drop heights."""
    if isinstance(c[0], (int, float)):
        return [round(c[0], 5), round(c[1], 5)]
    out = [trim(x) for x in c]
    return simplify(out) if isinstance(out[0][0], float) else out


def main():
    cells, y = [], BOX[1]
    while y < BOX[3]:
        x = BOX[0]
        while x < BOX[2]:
            cells.append((x, y, min(x + STEP, BOX[2]), min(y + STEP, BOX[3])))
            x += STEP
        y += STEP
    found = {}
    with ThreadPoolExecutor(3) as pool:
        for feats in pool.map(fetch, cells):
            for f in feats:
                p = {k.lower(): v for k, v in f["properties"].items()}
                if f.get("geometry"):
                    found[p["objectid"]] = {"type": "Feature", "properties": {"name": p["gnis_name"]},
                                            "geometry": {"type": f["geometry"]["type"],
                                                         "coordinates": trim(f["geometry"]["coordinates"])}}
    out = os.path.join(ROOT, "data", "creeks.geojson")
    with open(out, "w") as f:
        json.dump({"type": "FeatureCollection", "features": [found[k] for k in sorted(found)]}, f, separators=(",", ":"))
    print(len(cells), "squares,", len(found), "features,",
          len({v["properties"]["name"] for v in found.values()}), "names,", f"{os.path.getsize(out) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
