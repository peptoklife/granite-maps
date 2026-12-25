#!/usr/bin/env python3
"""Find roads the map lacks, from every public source, and save them as data/roads_more.geojson.

data/roads_added.geojson only holds roads the printed topo left out, so on satellite the rest
would be missing. Sources, most trusted first: Forest Service road database, USGS four-wheel-
drive roads, OpenStreetMap tracks. A piece is added only where nothing is drawn already.

    python3 tools/fetch_roads.py
"""
import json
import math
import os
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import roads

BOX = (-118.8321, 44.5136, -118.0041, 45.1030)
FS = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RoadBasic_01/MapServer/0"
USGS = "https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/35"
KX, KY = 111320 * math.cos(math.radians(44.8)), 111132
CELL, STEP, SHORTEST = 14, 7, 120      # metres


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
    drawn = set()

    def mark(line):
        drawn.update(key(p) for p in dense(line))

    def covered(p):
        x, y = key(p)
        return any((x + i, y + j) in drawn for i in (-1, 0, 1) for j in (-1, 0, 1))

    for f in (roads.roads(more=False) + roads.streets() + roads.mains() + roads.load("mvum_roads")
              + roads.load("mvum_trails") + roads.load("trails")):
        for line in parts(f["geometry"]):
            mark(line)

    osm_q = ('[out:json][timeout:90];way["highway"~"^(track|unclassified|service|residential)$"]'
             f"({BOX[1]},{BOX[0]},{BOX[3]},{BOX[2]});out tags geom;")
    fs = []
    for f in arcgis(FS, 0.14):
        p = f["properties"]
        # A maintenance level says how a road is kept up, not that the public may drive it.
        level = str(p.get("oper_maint_level") or "")[:1]
        fs.append(("closed" if level == "1" else "unclear" if level == "2" else "other",
                   p.get("id") or "", f["geometry"]))
    usgs = [("other", "", f["geometry"]) for f in arcgis(USGS, 0.14)]
    osm = [("other", "", {"type": "LineString", "coordinates": [(q["lon"], q["lat"]) for q in e["geometry"]]})
           for e in get("https://overpass-api.de/api/interpreter",
                        urllib.parse.urlencode({"data": osm_q}).encode())["elements"]]

    out = []
    for source, items in (("Forest Service", fs), ("USGS", usgs), ("OpenStreetMap", osm)):
        miles = 0
        for kind, rid, g in items:
            for line in parts(g):
                run, new = [], []
                for p in dense(line) + [None]:
                    if p is not None and not covered(p):
                        run.append(p)
                        continue
                    if len(run) * STEP >= SHORTEST:
                        new.append(run)
                    run = []
                for r in new:
                    miles += len(r) * STEP / 1609
                    keep = r[::3] + ([r[-1]] if (len(r) - 1) % 3 else [])
                    out.append({"type": "Feature", "properties": {"kind": kind, "id": rid, "source": source},
                                "geometry": {"type": "LineString",
                                             "coordinates": [[round(x, 5), round(y, 5)] for x, y in keep]}})
                for r in new:
                    drawn.update(map(key, r))
        print(f"{source}: {len(items)} checked, {miles:.0f} miles the map lacked")
    path = os.path.join(roads.ROOT, "data", "roads_more.geojson")
    with open(path, "w") as f:
        json.dump({"type": "FeatureCollection", "features": out}, f, separators=(",", ":"))
    print(len(out), "pieces,", f"{os.path.getsize(path) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
