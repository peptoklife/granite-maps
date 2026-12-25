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
    return by_hand(rejoin(meet(on_photo(out)))) if fitted else out


def by_hand(feats):
    """Add the short joins listed in road_joins.json: places where a cut-off road plainly meets another in the photo
    but the agencies' lines stop too far apart, or too far off line, for rejoin() to close."""
    path = os.path.join(areas.DATA, "road_joins.json")
    if not os.path.exists(path):
        return feats
    with open(path) as fh:
        joins = json.load(fh)["joins"]
    return feats + [{"type": "Feature", "properties": {"kind": j["kind"]},
                     "geometry": {"type": "LineString", "coordinates": j["line"]}} for j in joins]


REACH, AHEAD, TOUCH = 30.0, 0.82, 6.0     # metres; cosine of 35 degrees; metres
GAP, FAR, GRID = 60.0, 40.0, 4.0          # metres: the widest gap rejoin() closes; where it starts to ask for a heading; its search squares


def routes():
    """Motor routes and trails as drawn: a road may end on one of these as well as on another road."""
    return on_photo(load("mvum_roads")) + on_photo(load("mvum_trails")) + on_photo(load("trails"))


def rejoin(feats):
    """A group of roads joined to nothing else is nearly always cut off by two agencies drawing one junction
    10 to 60 m apart, not a real island. For each such group, the end that comes closest to a line outside the
    group (no more than GAP away) is carried straight to it: each cut-off group makes one join, the shortest there is.
    No join crosses a creek or a lake, and one longer than FAR must run the way the road was heading.
    A group with no such end is left alone. rejoin.made lists the joins for checking against the photo."""
    kx, ky = 111320 * math.cos(math.radians(44.8)), 111132

    def parts(f):
        g = f.get("geometry") or {}
        return [c for c in ([g["coordinates"]] if g.get("type") == "LineString" else
                            g["coordinates"] if g.get("type") == "MultiLineString" else []) if len(c) > 1]

    lines, own = [], []                    # every line as metres; own = (feature, part) for lines we may extend
    for k, f in enumerate(feats):
        g = f.get("geometry") or {}
        for j, c in enumerate([g["coordinates"]] if g.get("type") == "LineString" else
                              g["coordinates"] if g.get("type") == "MultiLineString" else []):
            if len(c) > 1:
                lines.append([(q[0] * kx, q[1] * ky) for q in c])
                own.append((k, j))
    for f in streets() + mains() + routes():
        lines += [[(q[0] * kx, q[1] * ky) for q in c] for c in parts(f)]
    water = {}                             # creek and shore segments, by 60 m square
    wet = load("creeks") + load("lakes")
    for f in wet:
        g = f.get("geometry") or {}
        rings = parts(f) + ([r for r in g["coordinates"]] if g.get("type") == "Polygon" else
                            [r for poly in g["coordinates"] for r in poly] if g.get("type") == "MultiPolygon" else [])
        for c in rings:
            for a, b in zip(c, c[1:]):
                seg = (a[0] * kx, a[1] * ky, b[0] * kx, b[1] * ky)
                for i in range(int(min(seg[0], seg[2]) // GAP), int(max(seg[0], seg[2]) // GAP) + 1):
                    for j in range(int(min(seg[1], seg[3]) // GAP), int(max(seg[1], seg[3]) // GAP) + 1):
                        water.setdefault((i, j), []).append(seg)

    def crosses_water(px, py, x, y):
        def side(ax, ay, bx, by, cx, cy):
            return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        for i in range(int(min(px, x) // GAP), int(max(px, x) // GAP) + 1):
            for j in range(int(min(py, y) // GAP), int(max(py, y) // GAP) + 1):
                for ax, ay, bx, by in water.get((i, j), ()):
                    if side(px, py, x, y, ax, ay) * side(px, py, x, y, bx, by) < 0 and \
                       side(ax, ay, bx, by, px, py) * side(ax, ay, bx, by, x, y) < 0:
                        return True
        return False

    cells = {}

    def index(n, c):
        for (ax, ay), (bx, by) in zip(c, c[1:]):
            steps = max(1, math.ceil(math.hypot(bx - ax, by - ay) / GRID))
            for i in range(steps + 1):
                x, y = ax + (bx - ax) * i / steps, ay + (by - ay) * i / steps
                cells.setdefault((int(x // GRID), int(y // GRID)), {}).setdefault(n, []).append((x, y))

    for n, c in enumerate(lines):
        index(n, c)
    group = list(range(len(lines)))

    def top(n):
        while group[n] != n:
            group[n] = group[group[n]]
            n = group[n]
        return n

    reach = int(TOUCH // GRID) + 1
    for (cx, cy), here in cells.items():   # lines whose points come within TOUCH of each other are one group
        for n, pts in here.items():
            for i in range(0, reach + 1):
                for j in range(-reach, reach + 1):
                    for m, more in cells.get((cx + i, cy + j), {}).items():
                        if top(m) != top(n) and any(math.hypot(x - u, y - v) <= TOUCH for x, y in pts for u, v in more):
                            group[top(n)] = top(m)
    size = {}
    for n, c in enumerate(lines):
        size[top(n)] = size.get(top(n), 0) + sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(c, c[1:]))
    made, reach = [], int(GAP // GRID) + 1
    for _ in range(4):                     # a joined group may bring its neighbour within reach
        best, biggest = {}, max(size.values())
        for n in range(len(own)):
            g = top(n)
            if size[g] >= biggest:
                continue                   # the main network: nothing to rejoin
            for end in (0, -1):
                px, py = lines[n][end]
                hx = hy = 0.0              # heading: from about 15 m back along the line to its end
                for q in (lines[n][1:] if end == 0 else lines[n][-2::-1]):
                    hx, hy = px - q[0], py - q[1]
                    if math.hypot(hx, hy) >= 15:
                        break
                h = math.hypot(hx, hy) or 1.0
                cx, cy = int(px // GRID), int(py // GRID)
                for i in range(-reach, reach + 1):
                    for j in range(-reach, reach + 1):
                        for m, pts in cells.get((cx + i, cy + j), {}).items():
                            if top(m) == g:
                                continue
                            for x, y in pts:
                                d = math.hypot(x - px, y - py)
                                if d > GAP or (g in best and d >= best[g][0]):
                                    continue
                                if d > FAR and ((x - px) * hx + (y - py) * hy) / (d * h) < AHEAD:
                                    continue          # a long join must run the way the road was heading
                                if crosses_water(px, py, x, y):
                                    continue
                                best[g] = (d, n, end, x, y, m)
        if not best:
            break
        for g, (d, n, end, x, y, m) in sorted(best.items(), key=lambda kv: kv[1][0]):
            a, b = top(n), top(m)
            if a == b:
                continue                   # an earlier join in this pass already brought them together
            index(n, [lines[n][end], (x, y)])
            lines[n] = [(x, y)] + lines[n] if end == 0 else lines[n] + [(x, y)]
            group[a] = b
            size[b] += size.pop(a) + d
            made.append((round(d), round(y / ky, 6), round(x / kx, 6), own[n], end))
    out = [dict(f) for f in feats]
    for d, lat, lon, (k, j), end in made:
        g = out[k]["geometry"]
        c = list(g["coordinates"] if g["type"] == "LineString" else g["coordinates"][j])
        c = [[lon, lat]] + c if end == 0 else c + [[lon, lat]]
        out[k]["geometry"] = {"type": g["type"], "coordinates": c if g["type"] == "LineString" else
                              [c if i == j else p for i, p in enumerate(g["coordinates"])]}
    rejoin.made = [(d, lat, lon) for d, lat, lon, _, _ in made]
    return out


def meet(feats):
    """Two agencies seldom draw the same junction in the same place, so a road often stops 10 to 30 m
    short of the road it runs into. Where a road's end points at another line no more than REACH away,
    carry it straight on to that line. An end that points nowhere is left alone: it may be a real dead end."""
    kx, ky = 111320 * math.cos(math.radians(44.8)), 111132
    cells, lines = {}, []
    for f in feats + streets() + mains() + routes():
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
