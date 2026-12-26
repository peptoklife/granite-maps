#!/usr/bin/env python3
"""Fetch named roads, main roads and named creeks from OpenStreetMap for the map area and
save them as data/osm_names.geojson. Standard library only. Data © OpenStreetMap contributors.

    python3 tools/fetch_osm_names.py
"""
import json
import os

import areas
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BOX = (areas.BOX[1], areas.BOX[0], areas.BOX[3], areas.BOX[2])  # south, west, north, east (20 mile maps)
MAIN = {"motorway", "trunk", "primary", "secondary", "tertiary"}
Q = f"""[out:json][timeout:240];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"]({BOX[0]},{BOX[1]},{BOX[2]},{BOX[3]});
  way["highway"]["name"]({BOX[0]},{BOX[1]},{BOX[2]},{BOX[3]});
  way["waterway"~"^(river|stream)$"]["name"]({BOX[0]},{BOX[1]},{BOX[2]},{BOX[3]});
);
out tags geom;"""


def main():
    import fetch_roads
    els = fetch_roads.overpass(Q)
    feats = []
    for e in els:
        t = e.get("tags", {})
        pts = [[round(p["lon"], 6), round(p["lat"], 6)] for p in e.get("geometry", [])]
        if len(pts) < 2:
            continue
        if (areas.IDAHO or areas.MONTANA or areas.WASHINGTON) and t.get("highway") in ("residential", "living_street", "service") and areas.in_metro(pts[0]):
            continue  # town streets in the Boise metro box are left to the base map (areas.METRO)
        if "waterway" in t:
            kind = "water"
        elif t.get("highway") in MAIN:
            kind = "main"
        elif t.get("highway") in ("path", "footway", "bridleway", "cycleway", "steps"):
            continue  # trails come from the trails layer
        else:
            kind = "street"
        props = {"kind": kind}
        if t.get("name"):
            props["name"] = t["name"]
        if t.get("ref"):
            props["ref"] = t["ref"]
        feats.append({"type": "Feature", "properties": props,
                      "geometry": {"type": "LineString", "coordinates": pts}})
    out = os.path.join(areas.DATA, "osm_names.geojson")
    with open(out, "w") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, separators=(",", ":"))
    kinds = {}
    for ft in feats:
        kinds[ft["properties"]["kind"]] = kinds.get(ft["properties"]["kind"], 0) + 1
    print(len(feats), "features", kinds, f"{os.path.getsize(out) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
