"""Shared by the website layers and the PDF sheets, so both draw the same roads."""
import json
import math
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Forest road numbers come from the Forest Service data; from OpenStreetMap only real street names.
STREET = re.compile(r"(Street|Avenue|Lane|Drive|Court|Way|Place|Loop)$")


def load(name):
    with open(os.path.join(ROOT, "data", name + ".geojson")) as f:
        return json.load(f)["features"]


def line_id(f):
    return coords_id(f["geometry"]["coordinates"])


def coords_id(c):
    return "%.6f,%.6f,%.6f,%.6f,%d" % (*c[0][:2], *c[-1][:2], len(c))


def names(fitted=True):
    """Named lines from OpenStreetMap, moved onto the photo: streets by fit_streets.py, then ends and
    main roads by fit_roads.py. fitted="streets" stops after the first."""
    feats = load("osm_names")
    if fitted and os.path.exists(os.path.join(ROOT, "data", "streets_fitted.geojson")):
        new = {f["properties"]["of"]: f["geometry"] for f in load("streets_fitted")}
        if fitted != "streets" and os.path.exists(os.path.join(ROOT, "data", "roads_fitted.geojson")):
            new.update({f["properties"]["of"]: f["geometry"] for f in load("roads_fitted")})
        feats = [{**f, "geometry": new.get(line_id(f), f["geometry"]), "moved": line_id(f) in new} for f in feats]
    return feats


def on_photo(feats):
    """Forest roads and routes with their lines moved onto the photo (fit_roads.py), where that has been done."""
    if not os.path.exists(os.path.join(ROOT, "data", "roads_fitted.geojson")):
        return feats
    new = {f["properties"]["of"]: f["geometry"]["coordinates"] for f in load("roads_fitted")}
    out = []
    for f in feats:
        g, moved = f.get("geometry"), False
        if g and g["type"] == "LineString":
            moved = coords_id(g["coordinates"]) in new
            g = {"type": g["type"], "coordinates": new.get(coords_id(g["coordinates"]), g["coordinates"])}
        elif g and g["type"] == "MultiLineString":
            moved = any(coords_id(c) in new for c in g["coordinates"])
            g = {"type": g["type"], "coordinates": [new.get(coords_id(c), c) for c in g["coordinates"]]}
        out.append({**f, "geometry": g, "moved": moved})
    return out


def streets(fitted=True):
    return [f for f in names(fitted)
            if f["properties"]["kind"] == "street" and STREET.search(f["properties"].get("name") or "")]


def mains(fitted=True):
    return [f for f in names(fitted) if f["properties"]["kind"] == "main"]


def roads(more=True, fitted=True):
    """The road layer, plus roads found by fetch_roads.py, without the unnumbered scraps that only repeat a street or main road."""
    k = 111320 * math.cos(math.radians(44.8))
    cell, index = 25.0, set()
    for f in load("osm_names"):
        p = f["properties"]
        if p["kind"] != "main" and not STREET.search(p.get("name") or ""):
            continue
        c = f["geometry"]["coordinates"]
        for a, b in zip(c, c[1:]):
            n = max(1, int(math.hypot((b[0] - a[0]) * k, (b[1] - a[1]) * 111132) / 8))
            for i in range(n + 1):
                x, y = (a[0] + (b[0] - a[0]) * i / n) * k, (a[1] + (b[1] - a[1]) * i / n) * 111132
                index.add((int(x // cell), int(y // cell)))

    def near(q):
        x, y = int(q[0] * k // cell), int(q[1] * 111132 // cell)
        return any((x + i, y + j) in index for i in (-1, 0, 1) for j in (-1, 0, 1))

    out = []
    for f in load("roads_added"):
        if f["properties"].get("kind") == "other" and not f["properties"].get("id"):
            c = f["geometry"]["coordinates"]
            pts = []
            for a, b in zip(c, c[1:]):
                pts += [(a[0] + (b[0] - a[0]) * i / 5, a[1] + (b[1] - a[1]) * i / 5) for i in range(6)]
            if sum(map(near, pts)) >= 0.6 * len(pts):
                continue
        out.append(f)
    out += load("roads_more") if more else []
    return on_photo(out) if fitted else out
