#!/usr/bin/env python3
"""Fetch lakes, ponds and reservoirs from the USGS National Hydrography Dataset for the area the
other layers reach, and save them as data/lakes.geojson. Standard library only.

Named waters are all kept; unnamed ones only from about one acre up, so mine ponds do not clutter the map.

    python3 tools/fetch_lakes.py      then      python3 tools/build_layers.py
"""
import json
import os

import areas
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/12/query"
BOX = areas.BOX_TEXT


def ask(x, y, X, Y, deep=0):
    """Every lake touching this square. The service cuts a big answer short: then ask for its four quarters."""
    q = dict(where="ftype IN (390,436)", geometry=f"{x},{y},{X},{Y}",
             geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326, outFields="gnis_name,areasqkm",
             maxAllowableOffset=0.00003, geometryPrecision=5, f="geojson")
    with urllib.request.urlopen(URL + "?" + urllib.parse.urlencode(q), timeout=120) as r:
        part = json.load(r)
    if "features" in part and not part.get("exceededTransferLimit"):
        return part["features"]
    if "features" not in part or deep > 4:
        raise SystemExit("the service did not send everything")
    a, b = (x + X) / 2, (y + Y) / 2
    return [f for s in ((x, y, a, b), (a, y, X, b), (x, b, a, Y), (a, b, X, Y)) for f in ask(*s, deep + 1)]


def main():
    w, s, e, n = areas.BOX
    d, seen, step = {"features": []}, set(), 0.21
    y = s
    while y < n:                                  # small squares: the service cuts a big answer short
        x = w
        while x < e:
            for f in ask(x, y, min(x + step, e), min(y + step, n)):
                k = json.dumps(f.get("geometry"))[:400]
                if k not in seen:
                    seen.add(k)
                    d["features"].append(f)
            x += step
        y += step
    out = []
    for f in d["features"]:
        p = {k.lower(): v for k, v in f["properties"].items()}
        name = (p.get("gnis_name") or "").strip()
        if f.get("geometry") and (name or (p.get("areasqkm") or 0) >= 0.004):
            out.append({"type": "Feature", "properties": {"name": name} if name else {}, "geometry": f["geometry"]})
    with open(os.path.join(areas.DATA, "lakes.geojson"), "w") as fh:
        json.dump({"type": "FeatureCollection", "features": out}, fh, separators=(",", ":"))
    named = sorted({f["properties"]["name"] for f in out if f["properties"]})
    print(f"{len(out)} lakes and ponds kept of {len(d['features'])}; {len(named)} names:", ", ".join(named))


if __name__ == "__main__":
    main()
