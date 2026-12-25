#!/usr/bin/env python3
"""Fetch who manages the public land (national forest, BLM, state) from the BLM Oregon ownership service.

Private land is left out: the county lots show it. Fetched once and saved, so visitors' phones never
ask the agency. Shapes are simplified to about 30 metres: good for "what land is this?", not for lines.

    python3 tools/fetch_land.py      ->  data/land.geojson, then run tools/build_layers.py
"""
import json
import os
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "https://gis.blm.gov/orarcgis/rest/services/Land_Status/BLM_OR_Ownership/MapServer/0/query?"
BOX = "-118.83,44.52,-118.0,45.10"          # the area the other layers reach today
KIND = {"USFS": "National forest", "BLM": "BLM land", "BR": "Bureau of Reclamation land",
        "STW": "State wildlife area", "STP": "State park", "ST": "State land", "STF": "State forest",
        "NPS": "National Park Service land", "FWS": "National wildlife refuge", "LG": "Local government land"}
FOREST = {"WALLOWA-WHITMAN NF": "Wallowa-Whitman National Forest", "UMATILLA NF": "Umatilla National Forest",
          "UMATILLA NATIONAL FOREST": "Umatilla National Forest", "MALHEUR NF": "Malheur National Forest",
          "WHITMAN NF": "Wallowa-Whitman National Forest"}


def main():
    out, at, seen = [], 0, {}
    while True:
        q = {"where": "PROPERTY_STATUS <> 'PV'", "geometry": BOX, "geometryType": "esriGeometryEnvelope",
             "inSR": 4326, "outSR": 4326, "outFields": "PROPERTY_STATUS,JURIS_NAME", "orderByFields": "OBJECTID",
             "maxAllowableOffset": 0.0003, "geometryPrecision": 4, "resultOffset": at, "resultRecordCount": 1000,
             "f": "geojson"}
        with urllib.request.urlopen(URL + urllib.parse.urlencode(q), timeout=120) as r:
            got = json.load(r)["features"]
        for f in got:
            p = f["properties"]
            status, name = p["PROPERTY_STATUS"], (p["JURIS_NAME"] or "").strip()
            kind = KIND.get(status)
            if not kind or not f.get("geometry"):
                seen[status] = seen.get(status, 0) + 1          # say what was left out, never guess
                continue
            name = FOREST.get(name.upper(), name.title() if status != "USFS" else "")
            out.append({"type": "Feature", "properties": {"kind": kind, "name": name}, "geometry": f["geometry"]})
        if len(got) < 1000:
            break
        at += 1000
    with open(os.path.join(ROOT, "data", "land.geojson"), "w") as fh:
        json.dump({"type": "FeatureCollection", "features": out}, fh, separators=(",", ":"))
    kinds = {}
    for f in out:
        k = f["properties"]["kind"] + (": " + f["properties"]["name"] if f["properties"]["name"] else "")
        kinds[k] = kinds.get(k, 0) + 1
    print(len(out), "pieces of public land;", "left out:", seen or "nothing")
    for k in sorted(kinds, key=kinds.get, reverse=True):
        print("  ", kinds[k], k)


if __name__ == "__main__":
    main()
