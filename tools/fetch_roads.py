#!/usr/bin/env python3
"""Find roads the map lacks, from every public source, and save them as data/roads_more.geojson.

data/roads_added.geojson only holds roads the printed topo left out, so on satellite the rest
would be missing. Sources, most trusted first: Forest Service road database, USGS four-wheel-
drive roads, OpenStreetMap tracks. A piece is added only where nothing is drawn already.

    python3 tools/fetch_roads.py
"""
import fcntl
import json
import math
import os

import areas
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager

import roads

BOX = areas.BOX
FS = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RoadBasic_01/MapServer/0"
BLM = "https://gis.blm.gov/orarcgis/rest/services/Facility/BLM_OR_GTRN_PUB_Roads/MapServer"   # 3 roads, 4 closed
# BLM Idaho keeps roads and trails in one inventory (ground transportation linear features)
BLM_ID = "https://gis.blm.gov/idarcgis/rest/services/transportation/BLM_ID_Ground_Transportation_Linear_Features_GTLF/MapServer/0"
ID_TRAIL = {"MOTORIZED SINGLE TRACK": "Motorcycle single track", "UTV": "UTV trail", "ATV": "ATV trail",
            "NON-MOTORIZED": "", "NON-MECHANIZED": ""}
USGS = "https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/35"
KX, KY = 111320 * math.cos(math.radians(44.8)), 111132
CELL, STEP, SHORTEST, JOIN, BRIDGE, ON_TOP = 14, 7, 120, 15, 80, 8      # metres


def get(url, data=None):
    err = None
    for n in range(5):
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": "backroad-country-maps/1.0"})
            d = json.load(urllib.request.urlopen(req, timeout=60))
            if "error" not in d:
                return d
            err = d["error"]
        except Exception as e:
            err = e
        time.sleep(2 + 2 * n)
    raise SystemExit(f"failed: {err}")


@contextmanager
def one_at_a_time():
    """Several areas may be fetched at once on one computer: only one of them asks OpenStreetMap at a time."""
    path = os.path.expanduser("~/.cache/trailcheat")
    os.makedirs(path, exist_ok=True)
    with open(os.path.join(path, "overpass.lock"), "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield                                    # closing the file, or the program ending, lets the next one in


def overpass(query, tries=12):
    """Ask OpenStreetMap's Overpass server, which is often full: wait and ask again, for up to about 20 minutes."""
    if os.environ.get("OSM") == "skip":      # a first build from agency data alone, while Overpass is down: run again without it
        print("OpenStreetMap skipped: this file is not complete")
        return []
    import osm_local
    if osm_local.ready():                    # the state files on this computer hold the same data
        return osm_local.answer(query)
    err = None
    for n in range(tries):
        for host in ("https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"):
            try:
                req = urllib.request.Request(host, data=urllib.parse.urlencode({"data": query}).encode(),
                                             headers={"User-Agent": "backroad-country-maps/1.0"})
                with one_at_a_time():
                    d = json.load(urllib.request.urlopen(req, timeout=300))
                if "elements" in d and "remark" not in d:        # a remark means the answer was cut short
                    return d["elements"]
                err = d.get("remark")
            except Exception as e:
                err = e
        time.sleep(min(180, 20 + 15 * n))
    raise SystemExit(f"OpenStreetMap did not answer: {err}")


def arcgis(layer, size):
    cells, y = [], BOX[1]
    while y < BOX[3]:
        x = BOX[0]
        while x < BOX[2]:
            cells.append((x, y, min(x + size, BOX[2]), min(y + size, BOX[3])))
            x += size
        y += size

    def one(c):
        out, offset = [], 0
        while True:
            q = dict(where="1=1", geometry=",".join(f"{v:.4f}" for v in c), geometryType="esriGeometryEnvelope",
                     inSR=4326, outSR=4326, spatialRel="esriSpatialRelIntersects", outFields="*",
                     returnGeometry="true", resultOffset=offset, f="geojson")
            d = get(layer + "/query?" + urllib.parse.urlencode(q))
            if not d["features"] and not offset:       # a busy server at times sends nothing, without an error: ask how many there are
                for n in range(4):
                    if not get(layer + "/query?" + urllib.parse.urlencode({**q, "returnCountOnly": "true", "f": "json"})).get("count"):
                        break
                    time.sleep(2 + 3 * n)
                    d = get(layer + "/query?" + urllib.parse.urlencode(q))
                    if d["features"]:
                        break
                else:
                    raise SystemExit(f"{layer} holds data for {c} but sends none")
            out += d["features"]
            offset += len(d["features"])
            if not d["features"] or not (d.get("exceededTransferLimit")
                                         or d.get("properties", {}).get("exceededTransferLimit")):
                return out

    seen = {}
    with ThreadPoolExecutor(4) as pool:
        for feats in pool.map(one, cells):
            for f in feats:
                if f.get("geometry"):
                    seen[json.dumps(f["geometry"]["coordinates"])] = f
    return list(seen.values())


def idaho_routes():
    """BLM Idaho's inventory, sorted into roads and trails: (is a trail, properties, geometry) for each line.
    A trail is what BLM saw used as single track, ATV or UTV trail or on foot, or planned as a trail.
    name: BLM's route name. use: the kind of motor trail. closed: BLM's plan closes it to motor vehicles.
    note: BLM's own words where a route is limited ("Closed January 15 - July 31")."""
    out = []
    for f in arcgis(BLM_ID, 0.14):
        p = f["properties"]
        seen, plan = p.get("OBSRVE_ROUTE_USE_CLASS") or "", p.get("PLAN_ASSET_CLASS") or ""
        trail = seen in ID_TRAIL or (seen == "UNKNOWN" and plan.endswith("TRAIL"))
        name = " ".join((p.get("ROUTE_PRMRY_NM") or "").split())
        name = "" if name.lower() in ("unknown", "unnamed", "none", "n/a") else name.title() if name.isupper() else name
        motor = (seen in ("MOTORIZED SINGLE TRACK", "UTV", "ATV") or
                 (seen == "UNKNOWN" and p.get("PLAN_MODE_TRNSPRT") == "MOTORIZED"))
        limit = " ".join((p.get("OHV_DSGNTN_LIM_EXPLAIN") or "").split())
        out.append((trail, {"name": name, "use": ID_TRAIL.get(seen, ""), "motor": motor,
                            "closed": p.get("PLAN_OHV_ROUTE_DSGNTN") == "CLOSED",
                            "note": ("BLM: " + limit[:160]) if limit else ""}, f["geometry"]))
    return out


def parts(g):
    return [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]


def dense(line):
    out = []
    for a, b in zip(line, line[1:]):
        n = max(1, int(math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY) / STEP))
        out += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n)]
    return out + [tuple(line[-1][:2])]


def key(p):
    return int(p[0] * KX // CELL), int(p[1] * KY // CELL)


def main():
    drawn = {}        # grid square -> points of lines already on the map

    def mark(line):
        for p in dense(line):
            drawn.setdefault(key(p), []).append(p)

    def reach(p):
        """How far, in metres, to the nearest line already drawn, and the spot on it."""
        x, y = key(p)
        return min(((math.hypot((q[0] - p[0]) * KX, (q[1] - p[1]) * KY), q) for i in (-1, 0, 1) for j in (-1, 0, 1)
                    for q in drawn.get((x + i, y + j), ())), default=(1e9, None))

    def join(pts, at, step):
        """A new piece was cut where it came close to a line already drawn. Carry it on along its own
        course to where it actually meets that line, so no road stops 20 to 30 metres short of its junction."""
        best, add, walked = (JOIN, None), [], []
        for n in range(1, 8):
            i = at + n * step
            if not 0 <= i < len(pts) or not covered(pts[i]):
                break
            walked.append(pts[i])
            d, q = reach(pts[i])
            if d < best[0]:
                best, add = (d, q), walked + [q]
            if d < 2:
                break
        return add

    def covered(p):
        x, y = key(p)
        return any((x + i, y + j) in drawn for i in (-1, 0, 1) for j in (-1, 0, 1))

    for f in (roads.roads(more=False) + roads.streets() + roads.mains() + roads.load("mvum_roads")
              + roads.load("mvum_trails") + roads.load("trails")):
        for line in parts(f["geometry"]):
            mark(line)

    osm_q = ('[out:json][timeout:180];way["highway"~"^(track|unclassified|service|residential)$"]'
             f"({BOX[1]},{BOX[0]},{BOX[3]},{BOX[2]});out tags geom;")
    fs = []
    for f in arcgis(FS, 0.14):
        p = f["properties"]
        # A maintenance level says how a road is kept up, not that the public may drive it.
        level = str(p.get("oper_maint_level") or "")[:1]
        fs.append(("closed" if level == "1" else "unclear" if level == "2" else "other",
                   p.get("id") or "", f["geometry"]))
    # BLM's inventory covers its own roads and many county and forest roads the other two leave out
    blm = [(kind, (f["properties"].get("ROADNUM") or "").strip(), f["geometry"])
           for layer, kind in ((3, "other"), (4, "closed")) for f in arcgis(f"{BLM}/{layer}", 0.14)] if areas.OREGON else []
    if areas.IDAHO:
        blm += [("closed" if p["closed"] else "other", "", g, {k: p[k] for k in ("name", "note") if p[k]})
                for trail, p, g in idaho_routes() if not trail]
    if areas.MONTANA:
        import montana
        blm += [("closed" if p["closed"] else "other", "", g, {k: p[k] for k in ("name", "note") if p[k]})
                for trail, p, g in montana.routes() if not trail]
    dnr = []
    if areas.WASHINGTON:
        import washington
        dnr = washington.roads()
    usgs = [("other", "", f["geometry"]) for f in arcgis(USGS, 0.14)]
    osm = [("other", "", {"type": "LineString", "coordinates": [(q["lon"], q["lat"]) for q in e["geometry"]]})
           for e in overpass(osm_q)
           # in the Boise metro box, town streets and driveways are left to the base map (areas.METRO)
           if not ((areas.IDAHO or areas.MONTANA or areas.WASHINGTON) and e.get("tags", {}).get("highway") in ("residential", "service")
                   and areas.in_metro((e["geometry"][0]["lon"], e["geometry"][0]["lat"])))]

    out = []
    for source, items in (("Forest Service", fs), ("BLM", blm), ("Washington DNR", dnr), ("USGS", usgs), ("OpenStreetMap", osm)):
        miles = 0
        for kind, rid, g, *more in items:
            for line in parts(g):
                run, runs, new, pts = [], [], [], dense(line)
                for i, p in enumerate(pts + [None]):
                    if p is not None and not covered(p):
                        run.append(i)
                    elif run:
                        runs.append(run)
                        run = []
                # A road that only passes the end of a side road is "covered" there for a few steps.
                # That stretch is still this road: keep it, unless it lies right on a line already drawn.
                # Only between two pieces long enough to be kept anyway, so that a copy of a road already
                # drawn, running a few metres beside it, is not stitched together into a second line.
                whole = []
                for r in runs:
                    gap = range(whole[-1][-1] + 1, r[0]) if whole else ()
                    if (whole and min(len(whole[-1]), len(r)) * STEP >= SHORTEST and len(gap) * STEP <= BRIDGE
                            and max(reach(pts[k])[0] for k in gap) > ON_TOP):
                        whole[-1] += list(gap) + r
                    else:
                        whole.append(list(r))
                for r in whole:
                    if len(r) * STEP >= SHORTEST:
                        new.append(join(pts, r[0], -1)[::-1] + [pts[k] for k in r] + join(pts, r[-1], 1))
                for r in new:
                    miles += len(r) * STEP / 1609
                    keep = r[::3] + ([r[-1]] if (len(r) - 1) % 3 else [])
                    out.append({"type": "Feature", "properties": {"kind": kind, "id": rid, "source": source, **(more[0] if more else {})},
                                "geometry": {"type": "LineString",
                                             "coordinates": [[round(x, 5), round(y, 5)] for x, y in keep]}})
                for r in new:
                    mark(r)
        print(f"{source}: {len(items)} checked, {miles:.0f} miles the map lacked")
    path = os.path.join(areas.DATA, "roads_more.geojson")
    with open(path, "w") as f:
        json.dump({"type": "FeatureCollection", "features": out}, f, separators=(",", ":"))
    print(len(out), "pieces,", f"{os.path.getsize(path) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
