#!/usr/bin/env python3
"""Turn the source GeoJSON in data/ into the small files the site loads from layers/.

Rounds coordinates to 5 decimals (about 1 metre), drops repeated points and unused
attributes, and writes compact JSON. Standard library only.

    python3 tools/build_layers.py
"""
import json
import math
import os

import areas

import roads

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = areas.DATA
OUT = areas.LAYERS

# file -> attributes to keep
KEEP = {
    "roads_added": ["kind", "id", "name", "note"],     # note: BLM's own words where it limits a route
    "mvum_roads": ["id", "name", "symbol", "rule", "car", "motorcycle", "atv"],
    "mvum_trails": ["id", "name", "symbol", "rule", "car", "motorcycle", "atv"],
    "trails": ["name", "wilderness", "motor", "rating", "use", "note"],   # use: BLM Idaho's kind of motor trail
    "wilderness": ["name"],
    "creeks": ["name"],
    "lakes": ["name"],
    "sites": ["name", "icon", "fee", "toilets", "water", "url", "reserve", "note"],   # campgrounds, trailheads, cabins
    "hunt_units": ["name", "num"],           # ODFW wildlife management units, Idaho Fish and Game units
    "hunt_areas": ["kind", "name", "num", "unit"],
    "burns": ["name", "year", "acres"],
    "mines": ["name", "kind", "ore", "url"],
    "snow_trails": ["name", "id"],
    "ski_runs": ["name", "color", "drop_ft", "length_ft", "resort"],   # OpenStreetMap, import_ski.py
    "ski_lifts": ["name", "type", "resort"],
    "gates": ["kind", "name", "state"],      # OpenStreetMap, fetch_osm_extra.py
    "springs": ["name"],                    # USGS, fetch_springs.py
    "plss": ["label", "town"],               # sections, fetch_plss.py
    "plss_towns": ["label"],
    "land": ["kind", "name"],     # who manages public land: for "what is this?" on a tap, not drawn
    "tax_lots": ["private"],  # lines only: no lot numbers, never owner names
}

EXTRA = ("hunt_units", "hunt_areas", "burns", "mines", "snow_trails",     # from fetch_extra.py
         "ski_runs", "ski_lifts",                                   # from import_ski.py
         "gates", "springs", "plss", "plss_towns")                   # fetch_osm_extra.py, fetch_plss.py


def plain(v):
    """Curly quotes and long dashes in a name become plain ones: the site's label font holds Latin letters only."""
    return v.translate(PLAIN) if isinstance(v, str) else v


PLAIN = str.maketrans({"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-", "\u2014": "-", "\u2026": "...", "\u00a0": " "})


def seasonal(props):
    """True when any vehicle class has dates other than all year."""
    dates = [props.get(k) for k in ("car", "motorcycle", "atv")]
    return any(d and d != "01/01-12/31" for d in dates)


def season_text(props):
    dates = sorted({d for d in (props.get(k) for k in ("car", "motorcycle", "atv"))
                    if d and d != "01/01-12/31"})
    return ", ".join(d.replace("-", " to ").replace(",", " and ") for d in dates)      # two seasons on one route


def line(coords, tol=2.5, digits=5):
    """Round to about 1 metre and drop points within 2.5 metres of a straight line."""
    pts = []
    for c in coords:
        p = [round(c[0], digits), round(c[1], digits)]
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
        n, best, at = dx * dx + dy * dy, tol, None
        for k in range(i + 1, j):
            x, y = pts[k][0] * 78990 - x0, pts[k][1] * 111132 - y0
            t = min(1, max(0, (x * dx + y * dy) / n)) if n else 0      # distance to the piece itself, so a spur is kept
            d = math.hypot(x - t * dx, y - t * dy)
            if d > best:
                best, at = d, k
        if at:
            keep.add(at)
            stack += [(i, at), (at, j)]
    return [pts[k] for k in sorted(keep)]


def rings(poly):
    """Outer edge first; if it would collapse, keep it as it was so a hole never takes its place."""
    if not poly:
        return []
    out = line(poly[0])
    return [out if len(out) > 3 else poly[0]] + [r for r in (line(x) for x in poly[1:]) if len(r) > 3]


def geom(g, fine=False, moved=False):
    if moved and "Line" in g["type"]:      # moved onto the photo: keep it there, to about 2 feet
        c = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
        c = [line(x, 0.6, 6) for x in c]
        return {"type": g["type"], "coordinates": c[0] if g["type"] == "LineString" else c}
    if fine:                              # property lines: keep every corner, to about 4 inches
        return {"type": "Polygon", "coordinates": [line(r, 0.3, 6) for r in g["coordinates"]]}
    t, c = g["type"], g["coordinates"]
    if t == "LineString":
        c = line(c)
        return {"type": t, "coordinates": c} if len(c) > 1 else None
    if t == "MultiLineString":
        c = [l for l in (line(x) for x in c) if len(l) > 1]
        return {"type": t, "coordinates": c} if c else None
    if t == "Polygon":
        c = rings(c)
        return {"type": t, "coordinates": c} if c else None
    if t == "MultiPolygon":
        c = [rings(poly) for poly in c]
        c = [p for p in c if p]
        return {"type": t, "coordinates": c} if c else None
    return g


def steps(coords, step=10.0):
    """Points every 10 metres or so along a line, in metres."""
    out = []
    for a, b in zip(coords, coords[1:]):
        ax, ay, bx, by = a[0] * 78990, a[1] * 111132, b[0] * 78990, b[1] * 111132
        n = max(1, int(math.hypot(bx - ax, by - ay) / step))
        out += [(ax + (bx - ax) * i / n, ay + (by - ay) * i / n) for i in range(n + 1)]
    return out


def lines(g):
    return [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"] if g["type"] == "MultiLineString" else []


def not_motor(trails):
    """Hiking trails only: a trail that is also a motor route on the MVUM is drawn once, as the motor route.

    The trail data lists some motor trails too. Drawn in green over the MVUM line they hid its color.
    """
    cell, near = 30.0, set()
    for name in ("mvum_trails", "mvum_roads"):
        for f in roads.on_photo(roads.load(name)):
            for c in lines(f["geometry"]):
                for x, y in steps(c):
                    near.add((int(x // cell), int(y // cell)))

    def motor(x, y):
        i, j = int(x // cell), int(y // cell)
        return any((i + a, j + b) in near for a in (-1, 0, 1) for b in (-1, 0, 1))

    keep, gone = [], 0
    for f in trails:
        pts = [p for c in lines(f["geometry"]) for p in steps(c)]
        if pts and sum(motor(x, y) for x, y in pts) > 0.8 * len(pts):
            gone += 1
        else:
            keep.append(f)
    print(f"trails: {gone} left out because the MVUM shows the same route as a motor route")
    return keep


def within(p, ring):
    n, c = len(ring), False
    for i in range(n - 1):
        (x1, y1), (x2, y2) = ring[i][:2], ring[i + 1][:2]
        if (y1 > p[1]) != (y2 > p[1]) and p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1) + x1:
            c = not c
    return c


def separate(features):
    """Some sources list separate areas as if they were holes in the first one. Give each its own shape."""
    out = []
    for f in features:
        g = f.get("geometry")
        if not g or g["type"] != "Polygon":
            out.append(f)
            continue
        polys = [[g["coordinates"][0]]]
        for ring in g["coordinates"][1:]:
            some = ring[::max(1, len(ring) // 25)]
            if sum(within(p, polys[0][0]) for p in some) * 2 > len(some):
                polys[0].append(ring)             # a real hole
            else:
                polys.append([ring])              # an area of its own
        geom_ = g if len(polys) == 1 else {"type": "MultiPolygon", "coordinates": polys}
        out.append({"type": "Feature", "properties": f.get("properties"), "geometry": geom_})
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, keep in KEEP.items():
        if name == "roads_added":     # cleaned roads plus named town streets
            src = {"features": roads.roads() + [
                {"type": "Feature", "geometry": f["geometry"], "moved": f.get("moved"),
                 "properties": {"kind": kind, "name": f["properties"].get("name") or f["properties"].get("ref")}}
                for kind, group in (("other", roads.streets()), ("main", roads.mains())) for f in group]}
        elif name == "tax_lots":      # fitted to the ground in town, see fit_lots.py
            src = {"features": roads.load("tax_lots_fitted") or roads.load("tax_lots")}
        elif name == "trails":
            src = {"features": not_motor(roads.on_photo(roads.load(name)))}
        elif name == "wilderness":
            src = {"features": separate(roads.load(name))}
        elif name in EXTRA:
            if not os.path.exists(os.path.join(SRC, name + ".geojson")):
                if os.path.exists(os.path.join(OUT, name + ".json")):
                    os.remove(os.path.join(OUT, name + ".json"))
                continue                  # this area has none (fetch_extra.py left it out)
            src = {"features": roads.load(name)}
        elif name == "sites":                # sites_more: a few added by hand from an agency's own map
            src = {"features": list(roads.load(name))}     # sites_osm: fuel, hospitals, lookouts (fetch_osm_extra.py)
            for more in ("sites_more", "sites_osm"):
                more = os.path.join(SRC, more + ".geojson")
                if os.path.exists(more):
                    with open(more) as fh:
                        src["features"] += json.load(fh)["features"]
        else:
            src = {"features": roads.on_photo(roads.load(name))}
        feats = []
        for ft in src["features"]:
            if not ft.get("geometry"):
                continue
            g = geom(ft["geometry"], name == "tax_lots", ft.get("moved"))
            if not g:
                continue
            p = ft.get("properties") or {}
            props = {k: plain(p[k]) for k in keep if p.get(k) not in (None, "")}
            if name.startswith("mvum"):
                props["seasonal"] = seasonal(p)
                if props["seasonal"]:
                    props["season"] = season_text(p)
            feats.append({"type": "Feature", "properties": props, "geometry": g})
        if areas.AREAS[areas.AREA].get("beside"):
            feats = not_twice(name, feats, areas.AREAS[areas.AREA]["beside"])
        path = os.path.join(OUT, name + ".json")
        with open(path, "w") as f:
            json.dump({"type": "FeatureCollection", "features": feats}, f,
                      separators=(",", ":"))
        print(f"{name}: {len(feats)} features, {os.path.getsize(path) / 1e6:.2f} MB")
    places()
    index = []                              # what the site may load, and where each area is
    for a, d in areas.AREAS.items():
        folder = os.path.join(ROOT, "layers", a)
        if os.path.isdir(folder):
            index.append({"id": a, "name": d["name"], "box": list(d["box"]), **({"beside": d["beside"]} if d.get("beside") else {}),
                          "files": sorted(n[:-5] for n in os.listdir(folder) if n.endswith(".json"))})
    with open(os.path.join(ROOT, "layers", "areas.json"), "w") as f:
        json.dump(index, f, separators=(",", ":"))


def not_twice(name, feats, other):
    """An area that touches another: leave out what the other area's files already draw, so nothing is drawn
    or shaded twice along the seam. Lines go when most of their length lies on the other area's lines, points
    when the other has one within 30 m, named areas when the other has the same one, and public land is cut
    off where the other area's land ends."""
    def load(n):
        path = os.path.join(ROOT, "layers", other, n + ".json")
        return json.load(open(path))["features"] if os.path.exists(path) else []

    def lines(g):
        return [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"] if g["type"] == "MultiLineString" else []

    def cells(c):
        out = []
        for a, b in zip(c, c[1:]):
            n = max(1, int(max(abs(b[0] - a[0]) * 79000, abs(b[1] - a[1]) * 111000) / 8))
            out += [(round((a[0] + (b[0] - a[0]) * i / n) * 5300), round((a[1] + (b[1] - a[1]) * i / n) * 7400)) for i in range(n + 1)]
        return out                               # a point every 8 m, in squares of about 15 m

    kind = next((f["geometry"]["type"] for f in feats), "")
    if "Line" in kind:
        there = {c for f in load(name) for line in lines(f["geometry"]) for c in cells(line)}   # the same layer only
        keep = []
        for f in feats:
            pts = [c for line in lines(f["geometry"]) for c in cells(line)]
            on = sum(any((a + i, b + j) in there for i in (-1, 0, 1) for j in (-1, 0, 1)) for a, b in pts)
            if on < 0.6 * len(pts):
                keep.append(f)
        return keep
    if kind == "Point":
        there = [f["geometry"]["coordinates"] for f in load(name)]
        return [f for f in feats if not any(abs(f["geometry"]["coordinates"][0] - x) < 0.0004 and
                                            abs(f["geometry"]["coordinates"][1] - y) < 0.0003 for x, y in there)]
    if name != "land":
        if not any(f["properties"] for f in feats):
            return feats                         # nothing to tell them apart by (lakes, lots)
        there = {json.dumps(f["properties"], sort_keys=True) for f in load(name)}
        return [f for f in feats if json.dumps(f["properties"], sort_keys=True) not in there]
    edge = max((p[1] for f in load(name) for poly in ([f["geometry"]["coordinates"]] if f["geometry"]["type"] == "Polygon"
                else f["geometry"]["coordinates"]) for p in poly[0]), default=None)
    if edge is None or edge <= areas.BOX[1]:
        return feats

    def north(ring):                             # the part of a ring north of the edge
        out = []
        for a, b in zip(ring, ring[1:] + ring[:1]):
            if a[1] >= edge:
                out.append(a)
            if (a[1] >= edge) != (b[1] >= edge):
                out.append([round(a[0] + (b[0] - a[0]) * (edge - a[1]) / (b[1] - a[1]), 6), edge])
        return out + out[:1] if len(out) >= 3 else None

    keep = []
    for f in feats:
        g = f["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        cut = [[r for r in (north(ring[:-1]) for ring in poly) if r] for poly in polys if north(poly[0][:-1])]
        if cut:
            keep.append({**f, "geometry": {"type": "MultiPolygon", "coordinates": cut}})
    return keep


def places():
    """The search list: every name on the map with where it is. One row per name and place:
    [name, kind, lon, lat] for a point, [name, kind, west, south, east, north] for a line or area."""
    def flat(g):
        c, t = g["coordinates"], g["type"]
        return ([c] if t == "Point" else c if t in ("LineString", "MultiPoint") else [p for part in c for p in part] if t in
                ("MultiLineString", "Polygon") else [p for poly in c for part in poly for p in part])

    def layer(name):
        if not os.path.exists(os.path.join(OUT, name + ".json")):
            return []
        with open(os.path.join(OUT, name + ".json")) as f:
            return json.load(f)["features"]

    named = []       # (name, kind, box)
    for src, key, kind in (("roads_added", "name", "Road or street"), ("roads_added", "id", "Forest road"),
                           ("mvum_roads", "id", "Motor route"), ("mvum_trails", "name", "Motor trail"),
                           ("mvum_trails", "id", "Motor trail"), ("trails", "name", "Hiking trail"),
                           ("creeks", "name", "Creek or river"), ("lakes", "name", "Lake"),
                           ("wilderness", "name", "Wilderness"),
                           ("sites", "name", "Campground, trailhead or site"),
                           ("mines", "name", "Old mine or prospect"), ("burns", "name", "Past wildfire"),
                           ("hunt_units", "name", "Hunting unit"), ("hunt_areas", "name", "Hunting area"),
                           ("snow_trails", "name", "Snowmobile trail"), ("springs", "name", "Spring"),
                           ("ski_runs", "name", "Ski run"), ("ski_lifts", "name", "Ski lift")):
        for f in layer(src):
            n = f["properties"].get(key)
            if n:
                xs, ys = zip(*[(p[0], p[1]) for p in flat(f["geometry"])])
                named.append((str(n), kind, [min(xs), min(ys), max(xs), max(ys)]))
    rows, groups = [], {}
    for n, kind, box in named:
        groups.setdefault((n.lower(), kind), []).append([n, list(box)])

    def near(a, b):
        return a[0] < b[2] + 0.01 and a[2] > b[0] - 0.01 and a[1] < b[3] + 0.01 and a[3] > b[1] - 0.01

    for (_, kind), gs in groups.items():
        # pieces of one road or creek join; two creeks of the same name far apart stay separate
        joined = True
        while joined:
            joined = False
            for a in range(len(gs)):
                for b in range(len(gs) - 1, a, -1):
                    if near(gs[a][1], gs[b][1]):
                        A, B = gs[a][1], gs.pop(b)[1]
                        gs[a][1] = [min(A[0], B[0]), min(A[1], B[1]), max(A[2], B[2]), max(A[3], B[3])]
                        joined = True
        for n, box in gs:
            n = n.title().replace("Atv", "ATV").replace("Ohv", "OHV") if n.isupper() else n
            rows.append([n, kind] + [round(v, 5) for v in box])
    with open(os.path.join(areas.DATA, "places.geojson")) as f:
        for ft in json.load(f)["features"]:
            p, c = ft["properties"], flat(ft["geometry"])[0]
            if p["kind"] not in ("Lake", "Reservoir") or not any(r[0] == p["name"] and r[1] == "Lake" for r in rows):
                rows.append([p["name"], p["kind"], round(c[0], 5), round(c[1], 5)])
    rows.sort(key=lambda r: r[0].lower())
    path = os.path.join(OUT, "places.json")
    with open(path, "w") as f:
        json.dump(rows, f, separators=(",", ":"))
    print(f"places: {len(rows)} names to search, {os.path.getsize(path) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
