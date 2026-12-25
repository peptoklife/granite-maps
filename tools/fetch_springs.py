#!/usr/bin/env python3
"""Fetch springs and seeps from the USGS National Hydrography Dataset:
AREA=<id> python3 tools/fetch_springs.py, then build_layers.py. Writes springs.geojson."""
import json
import os

import areas
import fetch_roads

NHD = "https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/0"

out, seen = [], set()
for f in fetch_roads.arcgis(NHD, 0.25):
    p, g = f["properties"], f.get("geometry")
    if not g or str(p.get("FTYPE") or p.get("ftype")) != "458":       # 458: spring or seep
        continue
    c = g["coordinates"] if g["type"] == "Point" else g["coordinates"][0]
    at = [round(c[0], 5), round(c[1], 5)]
    if tuple(at) not in seen:
        seen.add(tuple(at))
        name = p.get("GNIS_NAME") or p.get("gnis_name")
        out.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": at}, "properties": {"name": name} if name else {}})
with open(os.path.join(areas.DATA, "springs.geojson"), "w") as fh:
    json.dump({"type": "FeatureCollection", "features": out}, fh)
print(f"{areas.AREA}: {len(out)} springs, {sum(1 for f in out if f['properties'])} with a name")
