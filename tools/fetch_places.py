#!/usr/bin/env python3
"""Fetch named places (towns, summits, valleys, flats, springs and the like) from the USGS
Geographic Names service for the area the other layers reach, and save them as
data/places.geojson. The site's search box uses them. Standard library only.

    python3 tools/fetch_places.py      then      python3 tools/build_layers.py
"""
import json
import os
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/%d/query"
BOX = "-118.8321,44.5136,-118.0041,45.1030"
LAYERS = (3, 5, 7)     # populated places, landforms, springs and other water points


def main():
    out = []
    for layer in LAYERS:
        q = dict(where="1=1", geometry=BOX, geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326,
                 outFields="gaz_name,gaz_featureclass", geometryPrecision=5, f="geojson")
        with urllib.request.urlopen(URL % layer + "?" + urllib.parse.urlencode(q), timeout=120) as r:
            d = json.load(r)
        if d.get("exceededTransferLimit") or "features" not in d:
            raise SystemExit(f"layer {layer}: the service did not send everything")
        for f in d["features"]:
            p = f["properties"]
            if f.get("geometry") and p.get("gaz_name"):
                kind = "Town or place" if p["gaz_featureclass"] == "Populated Place" else p["gaz_featureclass"]
                out.append({"type": "Feature", "properties": {"name": p["gaz_name"], "kind": kind},
                            "geometry": f["geometry"]})
    with open(os.path.join(ROOT, "data", "places.geojson"), "w") as fh:
        json.dump({"type": "FeatureCollection", "features": out}, fh, separators=(",", ":"))
    print(len(out), "named places:", ", ".join(sorted(f["properties"]["name"] for f in out
                                                       if f["properties"]["kind"] == "Town or place")))


if __name__ == "__main__":
    main()
