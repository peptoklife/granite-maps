#!/usr/bin/env python3
"""Fetch the Forest Service motor vehicle use map routes (roads and trails, with the dates each kind of
vehicle may use them) for an area: AREA=<id> python3 tools/fetch_mvum.py. Granite's were gathered earlier
and are left alone. An area the service has nothing for gets no file."""
import json
import os

import areas
import fetch_roads

MVUM = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_02/MapServer/"


def main():
    if areas.AREA == "granite":
        raise SystemExit("Granite's MVUM files are kept as they are.")
    for layer, name in ((1, "mvum_roads"), (2, "mvum_trails")):
        out, seen = [], set()
        for f in fetch_roads.arcgis(MVUM + str(layer), 0.25):
            p, g = f["properties"], f.get("geometry")
            key = (p.get("id"), p.get("bmp"), p.get("emp"))
            if not g or key in seen:
                continue
            seen.add(key)
            out.append({"type": "Feature", "geometry": g, "properties": {
                "id": p.get("id"), "name": p.get("name"), "symbol": str(p.get("symbol") or ""),
                "rule": p.get("mvum_symbol_name"), "car": (p.get("passengervehicle_datesopen") or "").strip(),
                "motorcycle": (p.get("motorcycle_datesopen") or "").strip(), "atv": (p.get("atv_datesopen") or "").strip()}})
        path = os.path.join(areas.DATA, name + ".geojson")
        if out:
            with open(path, "w") as fh:
                json.dump({"type": "FeatureCollection", "features": out}, fh)
        elif os.path.exists(path):
            os.remove(path)
        print(name, len(out))


if __name__ == "__main__":
    main()
