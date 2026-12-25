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
    # OpenStreetMap paths fill in where the agencies publish nothing (the Eagle Cap itself, for one)
    cell = {}
    for f in out:
        for x, y in f["geometry"]["coordinates"]:
            cell[(round(x * 2000), round(y * 2800))] = 1          # about 40 m squares
    w, s, e, n = areas.BOX
    q = ('[out:json][timeout:180];way["highway"~"^(path|footway|bridleway)$"]["access"!~"^(private|no)$"]'
         f"({s},{w},{n},{e});out tags geom;")
    agency, added = len(out), 0
    for el in fetch_roads.get("https://overpass-api.de/api/interpreter", urllib.parse.urlencode({"data": q}).encode())["elements"]:
        line = [[round(p["lon"], 6), round(p["lat"], 6)] for p in el.get("geometry", [])]
        if len(line) < 2:
            continue
        near = sum(any((round(x * 2000) + i, round(y * 2800) + j) in cell for i in (-1, 0, 1) for j in (-1, 0, 1)) for x, y in line)
        if near > 0.6 * len(line):
            continue                                              # an agency already has this trail
        out.append({"type": "Feature", "properties": {"name": el.get("tags", {}).get("name", ""),
                                                      "wilderness": bool(in_wild(line[len(line) // 2])),
                                                      "source": "OpenStreetMap"},
                    "geometry": {"type": "LineString", "coordinates": line}})
        added += 1
    print(f"agency trails {agency}, added from OpenStreetMap {added}")
    save("trails", out)
    print("in wilderness:", sum(f["properties"]["wilderness"] for f in out))


if __name__ == "__main__":
    main()
