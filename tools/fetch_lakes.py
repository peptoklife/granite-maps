#!/usr/bin/env python3
"""Fetch lakes, ponds and reservoirs from the USGS National Hydrography Dataset for the area the
other layers reach, and save them as data/lakes.geojson. Standard library only.

Named waters are all kept; unnamed ones only from about one acre up, so mine ponds do not clutter the map.

    python3 tools/fetch_lakes.py      then      python3 tools/build_layers.py
"""
import json
import os
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/12/query"
BOX = "-118.8321,44.5136,-118.0041,45.1030"


def main():
    q = dict(where="ftype IN (390,436)", geometry=BOX, geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326,
             outFields="gnis_name,areasqkm", maxAllowableOffset=0.00003, geometryPrecision=5, f="geojson")
    with urllib.request.urlopen(URL + "?" + urllib.parse.urlencode(q), timeout=120) as r:
        d = json.load(r)
    if d.get("exceededTransferLimit") or "features" not in d:
        raise SystemExit("the service did not send everything: ask for smaller squares, as fetch_creeks.py does")
    out = []
    for f in d["features"]:
        p = {k.lower(): v for k, v in f["properties"].items()}
        name = (p.get("gnis_name") or "").strip()
        if f.get("geometry") and (name or (p.get("areasqkm") or 0) >= 0.004):
            out.append({"type": "Feature", "properties": {"name": name} if name else {}, "geometry": f["geometry"]})
    with open(os.path.join(ROOT, "data", "lakes.geojson"), "w") as fh:
        json.dump({"type": "FeatureCollection", "features": out}, fh, separators=(",", ":"))
    named = sorted({f["properties"]["name"] for f in out if f["properties"]})
    print(f"{len(out)} lakes and ponds kept of {len(d['features'])}; {len(named)} names:", ", ".join(named))


if __name__ == "__main__":
    main()
