#!/usr/bin/env python3
"""Turn the source GeoJSON in data/ into the small files the site loads from layers/.

Rounds coordinates to 5 decimals (about 1 metre), drops repeated points and unused
attributes, and writes compact JSON. Standard library only.

    python3 tools/build_layers.py
"""
import json
import math
import os
import re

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
    "trails": ["name", "wilderness", "motor", "rating", "use", "note", "by"],   # use: BLM Idaho's kind of motor trail; by: who lists it, when not BLM
    "wilderness": ["name"],
    "creeks": ["name"],
    "lakes": ["name"],
    "sites": ["name", "icon", "fee", "toilets", "water", "url", "reserve", "note", "status", "boat", "on", "season", "motor"],   # campgrounds, trailheads, cabins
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


def nearby(g, name):
    """A long trail record, or a county's far-apart land in one record, keeps only what lies in or beside this area: the next one has the rest."""
    (w, s, e, n), pad = areas.BOX, 0.03
    t, c = g["type"], g["coordinates"]
    if name == "tax_lots" and t == "Polygon" and len(c) > 1:
        c = [r for r in c if min(p[0] for p in r) < e + pad and max(p[0] for p in r) > w - pad and min(p[1] for p in r) < n + pad and max(p[1] for p in r) > s - pad]
        return {"type": t, "coordinates": c} if c else None
    if name != "trails" or "Line" not in t:
        return g
    out, cut = [], False
    for part in ([c] if t == "LineString" else c):
        keep = [w - pad <= p[0] <= e + pad and s - pad <= p[1] <= n + pad for p in part]
        keep = [k or any(keep[max(0, i - 1):i + 2]) for i, k in enumerate(keep)]          # and the point just past the edge
        cut = cut or not all(keep)
        run = []
        for p, k in list(zip(part, keep)) + [(None, False)]:
            if k:
                run.append(p)
            else:
                if len(run) > 1:
                    out.append(run)
                run = []
    if not cut:
        return g
    return {"type": "LineString", "coordinates": out[0]} if len(out) == 1 else {"type": "MultiLineString", "coordinates": out} if out else None


def geom(g, fine=False, moved=False):
    if moved and "Line" in g["type"]:      # moved onto the photo: keep it there, to about 2 feet
        c = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
        c = [line(x, 0.6, 6) for x in c]
        return {"type": g["type"], "coordinates": c[0] if g["type"] == "LineString" else c}
    if fine == "big":                     # a whole state's parcels of 10 acres or more, 200,000 of them: to about 3 feet, or a phone carries megabytes for nothing
        return {"type": "Polygon", "coordinates": [r for r in (line(r, 1.0, 5) for r in g["coordinates"]) if len(r) > 3]}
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


def parking_and_boats(sites):
    """Join sites_access (fetch_access.py) to the agencies' sites: a place both know is drawn once, the agency's words first.
    OHV parking gets its own badge, and a camp or parking area says how far the nearest motor trail is."""
    def at(f):
        return f["geometry"]["coordinates"]

    def metres(a, b):
        return math.hypot((a[0] - b[0]) * math.cos(math.radians(a[1])), a[1] - b[1]) * 111320

    def words(p):
        return set(re.findall(r"[a-z]{4,}", p.get("name", "").lower())) - {
            "boat", "ramp", "launch", "site", "campground", "campsite", "camp", "area", "park", "recreation", "access", "trailhead",
            "parking", "staging", "lake", "creek", "river", "reservoir", "marina", "public", "county", "state", "fishing", "lower", "upper"}

    def one_place(p, q, d):                          # near is not enough: a shared name, or no name at all, or all but the same spot
        a, b = words(p), words(q)
        return d < 60 or bool(a & b) or not a

    out = [{**f, "properties": dict(f["properties"])} for f in sites]
    for f in out:
        p = f["properties"]
        if p.get("icon") == "siteCabin" and re.search(r"cabins", p.get("name", ""), re.I):      # the word is never printed (CLAUDE.md)
            p["name"] = re.sub(r"\s*\bcabins\b", "", p["name"], flags=re.I).strip()
            p["name"] = p["name"].title() if p["name"].split()[0].isupper() else p["name"]
        if p.get("icon") == "siteTrailhead" and (re.search(r"\b(OHV|ATV|UTV|ORV|Motorcycle|Staging)\b", p.get("name", ""), re.I)
                                                 or re.search(r"\((staging area|ohv)", p.get("note", ""))):
            p["icon"] = "siteOhv"
    path = os.path.join(SRC, "sites_access.geojson")
    if os.path.exists(path):
        with open(path) as fh:
            for f in json.load(fh)["features"]:
                p, twin = f["properties"], None
                same = {"siteOhv": ("siteOhv", "siteTrailhead"), "siteInfo": ("siteBoat", "siteInfo")}.get(p["icon"], (p["icon"],))
                near = {"siteBoat": 250, "siteOhv": 400, "siteInfo": 250}.get(p["icon"], 300)
                for g in sorted(out, key=lambda g: metres(at(f), at(g))):     # the nearest one; two entries of one list are two places
                    if metres(at(f), at(g)) >= near:
                        break
                    if g["properties"].get("icon") in same and (g["properties"].get("note") or "")[:20] != p["note"][:20] \
                            and one_place(p, g["properties"], metres(at(f), at(g))):
                        twin = g["properties"]
                        break
                if not twin:
                    out.append({**f, "properties": dict(p)})
                    continue
                if p["icon"] == "siteOhv":
                    twin["icon"] = "siteOhv"
                for k in ("status", "boat", "on", "season", "toilets", "fee"):
                    if p.get(k) and not twin.get(k):
                        twin[k] = p[k]
                sleds = re.search(r"(Not for|For) snowmobiles[^.]*\. ", p.get("note") or "")
                if sleds and p["icon"] == "siteSno" and "snowmobiles" not in (twin.get("note") or ""):
                    twin["note"] = sleds[0] + (twin.get("note") or "")
    grid = {}
    motor = [f for f in roads.load("mvum_trails")] + [f for f in roads.load("trails") if f["properties"].get("motor")]
    for f in motor:
        g = f.get("geometry") or {}
        for line in [g["coordinates"]] if g.get("type") == "LineString" else g.get("coordinates", []):
            for a, b in zip(line, line[1:]):
                n = max(1, int(metres(a, b) / 60))
                for i in range(n + 1):
                    q = (a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)
                    grid.setdefault((int(q[0] * 50), int(q[1] * 50)), []).append(q)
    for f in out:
        p = f["properties"]
        if p.get("icon") not in ("siteCamp", "siteOhv"):
            continue
        x, y = at(f)[:2]
        d = min((metres((x, y), q) for i in (-1, 0, 1) for j in (-1, 0, 1) for q in grid.get((int(x * 50) + i, int(y * 50) + j), ())), default=9e9)
        if d < 1609:
            p["motor"] = "right here" if d < 160 else f"about {d / 1609.34:.1f} mi, straight line"
    return out


def sound(g):
    """The shape without what thinning squashed flat: rings that hold no ground, lines that go nowhere."""
    def ring(r):
        return len(r) >= 4 and abs(sum((a[0] - r[0][0]) * (b[1] - r[0][1]) - (b[0] - r[0][0]) * (a[1] - r[0][1]) for a, b in zip(r, r[1:]))) > 1e-12

    def poly(rings):
        return [rings[0]] + [r for r in rings[1:] if ring(r)] if rings and ring(rings[0]) else None

    def line(c):
        return c if len({tuple(p[:2]) for p in c}) > 1 else None

    one = {"Polygon": poly, "LineString": line}.get((g or {}).get("type", "").replace("Multi", ""))
    if not one:
        return g
    if not g["type"].startswith("Multi"):
        c = one(g["coordinates"])
        return {**g, "coordinates": c} if c else None
    c = [x for x in map(one, g["coordinates"]) if x]
    return {**g, "coordinates": c} if c else None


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
            src["features"] = parking_and_boats(src["features"])
        else:
            src = {"features": roads.on_photo(roads.load(name))}
        feats = []
        for ft in src["features"]:
            if not ft.get("geometry"):
                continue
            g = nearby(ft["geometry"], name)
            g = sound(geom(g, name == "tax_lots" and ("big" if str((ft.get("properties") or {}).get("county")).startswith(("washington", "utah")) else True), ft.get("moved"))) if g else None
            if not g:
                continue
            p = ft.get("properties") or {}
            if name.startswith("mvum"):          # a blank for a date means not listed
                p = {k: v.strip() if isinstance(v, str) else v for k, v in p.items()}
            props = {k: plain(p[k]) for k in keep if p.get(k) not in (None, "")}
            if name.startswith("mvum"):
                props["seasonal"] = seasonal(p)
                if props["seasonal"]:
                    props["season"] = season_text(p)
            feats.append({"type": "Feature", "properties": props, "geometry": g})
        if areas.AREAS[areas.AREA].get("beside"):
            feats = not_twice(name, feats, areas.AREAS[areas.AREA]["beside"])
            feats = [{**f, "geometry": g} for f in feats if (g := sound(f["geometry"]))]      # the cut can leave slivers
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
            index.append({"id": a, "name": d["name"], "box": list(d["box"]),
                          "states": list(d.get("shown_as") or d.get("states", ("OR",))),      # the state it is mostly in comes first
                          **({"beside": d["beside"]} if d.get("beside") else {}),
                          "files": sorted(n[:-5] for n in os.listdir(folder) if n.endswith(".json"))})
    path = os.path.join(ROOT, "layers", "areas.json")
    with open(f"{path}.{os.getpid()}", "w") as f:       # swapped in whole: another area may be built at the same time
        json.dump(index, f, separators=(",", ":"))
    os.replace(f.name, path)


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
            p, all_c, b = ft["properties"], flat(ft["geometry"]), areas.BOX
            # a creek's entry holds several spots, its mouth first: take the first that lies in this area
            c = next((q for q in all_c if b[0] <= q[0] <= b[2] and b[1] <= q[1] <= b[3]), all_c[0])
            if p["kind"] not in ("Lake", "Reservoir") or not any(r[0] == p["name"] and r[1] == "Lake" for r in rows):
                rows.append([p["name"], p["kind"], round(c[0], 5), round(c[1], 5)])
    rows.sort(key=lambda r: r[0].lower())
    path = os.path.join(OUT, "places.json")
    with open(path, "w") as f:
        json.dump(rows, f, separators=(",", ":"))
    print(f"places: {len(rows)} names to search, {os.path.getsize(path) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
