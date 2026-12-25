#!/usr/bin/env python3
"""Turn the source GeoJSON in data/ into the small files the site loads from layers/.

Rounds coordinates to 5 decimals (about 1 metre), drops repeated points and unused
attributes, and writes compact JSON. Standard library only.

    python3 tools/build_layers.py
"""
import json
import math
import os

import roads

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data")
OUT = os.path.join(ROOT, "layers")

# file -> attributes to keep
KEEP = {
    "roads_added": ["kind", "id", "name"],
    "mvum_roads": ["id", "name", "symbol", "rule", "car", "motorcycle", "atv"],
    "mvum_trails": ["id", "name", "symbol", "rule", "car", "motorcycle", "atv"],
    "trails": ["name", "wilderness"],
    "wilderness": ["name"],
    "tax_lots": ["private"],  # lines only: no lot numbers, never owner names
}


def seasonal(props):
    """True when any vehicle class has dates other than all year."""
    dates = [props.get(k) for k in ("car", "motorcycle", "atv")]
    return any(d and d != "01/01-12/31" for d in dates)


def season_text(props):
    dates = sorted({d for d in (props.get(k) for k in ("car", "motorcycle", "atv"))
                    if d and d != "01/01-12/31"})
    return ", ".join(d.replace("-", " to ") for d in dates)


def line(coords, tol=2.5):
    """Round to about 1 metre and drop points within 2.5 metres of a straight line."""
    pts = []
    for c in coords:
        p = [round(c[0], 5), round(c[1], 5)]
        if not pts or pts[-1] != p:
            pts.append(p)
    if len(pts) < 5:                      # short lines and simple lots stay exact
        return pts
    keep, stack = {0, len(pts) - 1}, [(0, len(pts) - 1)]
    if pts[0] == pts[-1]:                 # a closed ring: split it so it cannot collapse
        m = len(pts) // 2
        keep.add(m)
        stack = [(0, m), (m, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        x0, y0 = pts[i][0] * 78990, pts[i][1] * 111132
        dx, dy = pts[j][0] * 78990 - x0, pts[j][1] * 111132 - y0
        n, best, at = math.hypot(dx, dy), tol, None
        for k in range(i + 1, j):
            x, y = pts[k][0] * 78990 - x0, pts[k][1] * 111132 - y0
            d = abs(dx * y - dy * x) / n if n else math.hypot(x, y)
            if d > best:
                best, at = d, k
        if at:
            keep.add(at)
            stack += [(i, at), (at, j)]
    return [pts[k] for k in sorted(keep)]


def geom(g):
    t, c = g["type"], g["coordinates"]
    if t == "LineString":
        c = line(c)
        return {"type": t, "coordinates": c} if len(c) > 1 else None
    if t == "MultiLineString":
        c = [l for l in (line(x) for x in c) if len(l) > 1]
        return {"type": t, "coordinates": c} if c else None
    if t == "Polygon":
        c = [r for r in (line(x) for x in c) if len(r) > 3]
        return {"type": t, "coordinates": c} if c else None
    if t == "MultiPolygon":
        c = [[r for r in (line(x) for x in poly) if len(r) > 3] for poly in c]
        c = [p for p in c if p]
        return {"type": t, "coordinates": c} if c else None
    return g


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, keep in KEEP.items():
        if name == "roads_added":     # cleaned roads plus named town streets
            src = {"features": roads.roads() + [
                {"type": "Feature", "geometry": f["geometry"],
                 "properties": {"kind": kind, "name": f["properties"].get("name") or f["properties"].get("ref")}}
                for kind, group in (("other", roads.streets()), ("main", roads.mains())) for f in group]}
        elif name == "tax_lots":      # fitted to the ground in town, see fit_lots.py
            src = {"features": roads.load("tax_lots_fitted")}
        else:
            src = {"features": roads.load(name)}
        feats = []
        for ft in src["features"]:
            if not ft.get("geometry"):
                continue
            g = geom(ft["geometry"])
            if not g:
                continue
            p = ft.get("properties") or {}
            props = {k: p[k] for k in keep if p.get(k) not in (None, "")}
            if name.startswith("mvum"):
                props["seasonal"] = seasonal(p)
                if props["seasonal"]:
                    props["season"] = season_text(p)
            feats.append({"type": "Feature", "properties": props, "geometry": g})
        path = os.path.join(OUT, name + ".json")
        with open(path, "w") as f:
            json.dump({"type": "FeatureCollection", "features": feats}, f,
                      separators=(",", ":"))
        print(f"{name}: {len(feats)} features, {os.path.getsize(path) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
