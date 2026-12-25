#!/usr/bin/env python3
"""Fetch trails and wilderness for an area other than Granite -> data/<area>/trails.geojson, wilderness.geojson.
Trails come from the USGS National Map, which gathers Forest Service, BLM and state trails (the Forest Service's
own trail service returns nothing for the Wallowa-Whitman side). Wilderness comes from the Forest Service.
Granite's trails were gathered earlier, straight from the Forest Service, and are left alone.

    AREA=eaglecap python3 tools/fetch_trails.py
"""
import json
import os
import urllib.parse

import areas
import fetch_roads

TRAILS = "https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/37"
BLM = "https://gis.blm.gov/orarcgis/rest/services/Facility/BLM_OR_GTRN_PUB_Trails/MapServer/0"
WILD = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_Wilderness_01/MapServer/0"


def inside(p, ring):
    c = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > p[1]) != (y2 > p[1]) and p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1) + x1:
            c = not c
    return c


def save(name, feats):
    path = os.path.join(areas.DATA, name + ".geojson")
    with open(path, "w") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, separators=(",", ":"))
    print(f"{name}: {len(feats)} features, {os.path.getsize(path) / 1e6:.2f} MB")


def main():
    if areas.AREA == "granite":
        raise SystemExit("Granite's trails are already in data/ and are not replaced by this tool.")
    wild, rings, seen = [], [], set()
    for f in fetch_roads.arcgis(WILD, 2.0):
        g, name = f.get("geometry"), f["properties"].get("wildernessname")
        if not g or name in seen:
            continue
        seen.add(name)
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for poly in polys:
            poly = [[[round(x, 5), round(y, 5)] for x, y in (p[:2] for p in r)] for r in poly]
            xs, ys = zip(*poly[0])
            rings.append((min(xs), min(ys), max(xs), max(ys), poly))
            wild.append({"type": "Feature", "properties": {"name": name}, "geometry": {"type": "Polygon", "coordinates": poly}})
    save("wilderness", wild)

    def in_wild(p):
        return any(b[0] <= p[0] <= b[2] and b[1] <= p[1] <= b[3] and sum(inside(p, r) for r in b[4]) % 2 for b in rings)

    out, seen = [], set()
    for f in fetch_roads.arcgis(TRAILS, 0.25):
        p, g = f["properties"], f.get("geometry")
        if not g or p.get("permanentidentifier") in seen:
            continue
        seen.add(p.get("permanentidentifier"))
        name = (p.get("name") or "").strip()
        name = name.title() if name.isupper() else name
        if p.get("trailnumber") and name:
            name = f"{name} {p['trailnumber']}"
        for line in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]):
            line = [[round(c[0], 6), round(c[1], 6)] for c in line]
            if len(line) > 1:
                out.append({"type": "Feature", "properties": {"name": name, "wilderness": bool(in_wild(line[len(line) // 2]))},
                            "geometry": {"type": "LineString", "coordinates": line}})
    # Then BLM's trail inventory (it also holds Forest Service trails the Forest Service service leaves out),
    # then OpenStreetMap paths. Each adds only trails that no earlier source already has.
    cell = {}

    def mark(line):
        for x, y in line:
            cell[(round(x * 2000), round(y * 2800))] = 1          # about 40 m squares

    def known(line):
        near = sum(any((round(x * 2000) + i, round(y * 2800) + j) in cell for i in (-1, 0, 1) for j in (-1, 0, 1)) for x, y in line)
        return near > 0.6 * len(line)

    def add(line, name, source):
        if len(line) < 2 or known(line):
            return 0
        out.append({"type": "Feature", "properties": {"name": name, "wilderness": bool(in_wild(line[len(line) // 2])),
                                                      "source": source},
                    "geometry": {"type": "LineString", "coordinates": line}})
        return 1

    for f in out:
        mark(f["geometry"]["coordinates"])
    agency, blm, osm = len(out), 0, 0
    new = []
    for f in fetch_roads.arcgis(BLM, 0.25):
        p, g = f["properties"], f.get("geometry")
        if not g or p.get("TRAILONROAD") == "Y":
            continue
        name = (p.get("TRAILNAME") or "").strip()
        name = name.title() if name.isupper() else name
        num = (p.get("TRAILNUM") or "").strip()
        name = f"{name} {num}".strip() if num and num not in name else name
        for line in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]):
            line = [[round(c[0], 6), round(c[1], 6)] for c in line]
            if add(line, name, "BLM"):
                blm += 1
                new.append(line)
    for line in new:
        mark(line)
    w, s, e, n = areas.BOX
    q = ('[out:json][timeout:180];way["highway"~"^(path|footway|bridleway)$"]["access"!~"^(private|no)$"]'
         f"({s},{w},{n},{e});out tags geom;")
    for el in fetch_roads.get("https://overpass-api.de/api/interpreter", urllib.parse.urlencode({"data": q}).encode())["elements"]:
        line = [[round(p["lon"], 6), round(p["lat"], 6)] for p in el.get("geometry", [])]
        osm += add(line, el.get("tags", {}).get("name", ""), "OpenStreetMap")
    print(f"USGS trails {agency}, added from BLM's inventory {blm}, from OpenStreetMap {osm}")
    save("trails", out)
    print("in wilderness:", sum(f["properties"]["wilderness"] for f in out))


if __name__ == "__main__":
    main()
