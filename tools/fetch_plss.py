#!/usr/bin/env python3
"""Fetch the township, range and section grid (the Public Land Survey System) from BLM's national cadastral
service: AREA=<id> python3 tools/fetch_plss.py, then build_layers.py. Writes plss.geojson (one square per
section, with its number and its township's label, T9S R35E) and plss_towns.geojson (township edges). Hunters, miners and
anyone reading a land description use it. A reference layer: off until switched on."""
import json
import os

import areas
import fetch_roads

PLSS = "https://gis.blm.gov/arcgis/rest/services/Cadastral/BLM_Natl_PLSS_CadNSDI/MapServer/"


def rings(g):
    polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    return [[[round(x, 5), round(y, 5)] for x, y in (p[:2] for p in poly[0])] for poly in polys]     # outer rings only


def main():
    towns, edges, out, seen = {}, [], [], set()
    for f in fetch_roads.arcgis(PLSS + "1", 0.5):
        p, g = f["properties"], f.get("geometry")
        if g and p.get("PLSSID") not in towns:
            towns[p["PLSSID"]] = (p.get("TWNSHPLAB") or "").replace("T0", "T").replace(" R0", " R")
            edges.append({"type": "Feature", "properties": {"label": towns[p["PLSSID"]]},
                        "geometry": {"type": "MultiLineString", "coordinates": rings(g)}})
    for f in fetch_roads.arcgis(PLSS + "2", 0.25):
        p, g = f["properties"], f.get("geometry")
        if not g or p.get("FRSTDIVID") in seen or p.get("FRSTDIVTYP") != "SN":
            continue
        seen.add(p.get("FRSTDIVID"))
        out.append({"type": "Feature", "properties": {"label": (p.get("FRSTDIVNO") or "").lstrip("0"),
                                                      "town": towns.get(p.get("PLSSID"), "")},
                    "geometry": {"type": "Polygon", "coordinates": rings(g)[:1]}})
    for name, feats in (("plss", out), ("plss_towns", edges)):
        with open(os.path.join(areas.DATA, name + ".geojson"), "w") as fh:
            json.dump({"type": "FeatureCollection", "features": feats}, fh)
    print(f"plss: {len(towns)} townships, {len(seen)} sections")


if __name__ == "__main__":
    main()
