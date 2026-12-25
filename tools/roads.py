"""Shared by the website layers and the PDF sheets, so both draw the same roads."""
import json
import math
import os

import areas
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Forest road numbers come from the Forest Service data; from OpenStreetMap only real street names.
STREET = re.compile(r"(Street|Avenue|Lane|Drive|Court|Way|Place|Loop)$")


def load(name):
    path = os.path.join(areas.DATA, name + ".geojson")
    if not os.path.exists(path) and areas.AREA != "granite":
        return []                       # a newer area may not have this source (no MVUM data, for one)
    with open(path) as f:
        return json.load(f)["features"]


def line_id(f):
    return coords_id(f["geometry"]["coordinates"])


def coords_id(c):
    return "%.6f,%.6f,%.6f,%.6f,%d" % (*c[0][:2], *c[-1][:2], len(c))


def names(fitted=True):
    """Named lines from OpenStreetMap, moved onto the photo: streets by fit_streets.py, then ends and
    main roads by fit_roads.py. fitted="streets" stops after the first."""
    feats = load("osm_names")
    if fitted and os.path.exists(os.path.join(areas.DATA, "streets_fitted.geojson")):
        new = {f["properties"]["of"]: f["geometry"] for f in load("streets_fitted")}
        if fitted != "streets" and os.path.exists(os.path.join(areas.DATA, "roads_fitted.geojson")):
            new.update({f["properties"]["of"]: f["geometry"] for f in load("roads_fitted")})
        feats = [{**f, "geometry": new.get(line_id(f), f["geometry"]), "moved": line_id(f) in new} for f in feats]
    return feats


def on_photo(feats):
    """Forest roads and routes with their lines moved onto the photo (fit_roads.py), where that has been done."""
    if not os.path.exists(os.path.join(areas.DATA, "roads_fitted.geojson")):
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
    return meet(on_photo(out)) if fitted else out


REACH, AHEAD, TOUCH = 30.0, 0.82, 6.0     # metres; cosine of 35 degrees; metres


def meet(feats):
    """Two agencies seldom draw the same junction in the same place, so a road often stops 10 to 30 m
    short of the road it runs into. Where a road's end points at another line no more than REACH away,
    carry it straight on to that line. An end that points nowhere is left alone: it may be a real dead end."""
    kx, ky = 111320 * math.cos(math.radians(44.8)), 111132
    cells, lines = {}, []
    for f in feats + streets() + mains():
        g = f.get("geometry")
        if not g:
            continue
        for c in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]):
            n = len(lines)
            lines.append(c)
            for a, b in zip(c, c[1:]):
                ax, ay, bx, by = a[0] * kx, a[1] * ky, b[0] * kx, b[1] * ky
                steps = max(1, int(math.hypot(bx - ax, by - ay) / 6))
                for i in range(steps + 1):
                    x, y = ax + (bx - ax) * i / steps, ay + (by - ay) * i / steps
                    cells.setdefault((int(x // REACH), int(y // REACH)), []).append((x, y, n))
    out, n, joined = [], 0, 0
    for f in feats:
        g = f.get("geometry")
        if not g:
            out.append(f)
            continue
        parts = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
        new = []
        for c in parts:
            c = list(c)
            for end in (0, -1):
                if len(c) < 2:
                    break
                px, py = c[end][0] * kx, c[end][1] * ky
                # heading: from a point about 15 m back along the line to the end
                back = c[1:] if end == 0 else c[-2::-1]
                hx = hy = 0.0
                for q in back:
                    hx, hy = px - q[0] * kx, py - q[1] * ky
                    if math.hypot(hx, hy) >= 15:
                        break
                h = math.hypot(hx, hy)
                if not h:
                    continue
                near = [(x, y, m) for i in (-1, 0, 1) for j in (-1, 0, 1)
                        for x, y, m in cells.get((int(px // REACH) + i, int(py // REACH) + j), ()) if m != n]
                if any(math.hypot(x - px, y - py) < TOUCH for x, y, _ in near):
                    continue          # already meets something
                best = None
                for x, y, _ in near:
                    d = math.hypot(x - px, y - py)
                    if d <= REACH and ((x - px) * hx + (y - py) * hy) / (d * h) >= AHEAD and (not best or d < best[0]):
                        best = (d, x, y)
                if best:
                    q = [round(best[1] / kx, 6), round(best[2] / ky, 6)]
                    c = [q] + c if end == 0 else c + [q]
                    joined += 1
            new.append(c)
            n += 1
        out.append({**f, "geometry": {"type": g["type"], "coordinates": new[0] if g["type"] == "LineString" else new}})
    meet.count = joined
    return out
