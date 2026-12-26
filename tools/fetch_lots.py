#!/usr/bin/env python3
"""Add county tax lots (lines only) for the whole area the other layers reach, to data/tax_lots.geojson.
Lots already in the file are left exactly as they are, so the fitted town lots do not change.
Grant and Baker counties publish these in the state's ORMAP layout. No owner names are asked for or kept.
A lot counts as private when its middle is not on land the BLM ownership records list as public
(data/land.geojson, from fetch_land.py). Standard library only.

    python3 tools/fetch_lots.py      then  fit_lots.py and build_layers.py
"""
import json
import os

import areas
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BOX = areas.BOX_TEXT
COUNTIES = {      # county -> (service, the field holding the map sheet number, if it has one)
    "grant": ("https://services3.arcgis.com/e3KSI9Py4B7m3xu6/arcgis/rest/services/Grant01/FeatureServer/0", "MapNumber"),
    "baker": ("https://services3.arcgis.com/QNL6ESLaMOiSE2DQ/arcgis/rest/services/Baker_County_Oregon_Taxlot_Shapefile/FeatureServer/0", "MapNumber"),
    # geometry and a lot id only; no terms stated on the service page (checked 24 Dec 2026)
    # Idaho's statewide public parcels (Ada, Boise, Washington, Valley, Camas, Gooding and the other counties
    # that share theirs with the state; terms: no warranty, not for mailing lists; checked 25 Dec 2026).
    # Only the shape is asked for, and only parcels of about 10 acres or more: town lots are left out.
    "idaho": ("https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7", None),
    "wallowa": ("https://services8.arcgis.com/IMdJDKFYUN1k5T2P/arcgis/rest/services/Taxlots_Public/FeatureServer/0", None),
}


def ask(url, **q):
    req = urllib.request.Request(url + "/query", data=urllib.parse.urlencode(dict(q, f="json")).encode())
    with urllib.request.urlopen(req, timeout=120) as r:
        d = json.load(r)
    if "error" in d:
        raise SystemExit(f"{url}: {d['error']}")
    return d


def inside(p, ring):
    c = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > p[1]) != (y2 > p[1]) and p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1) + x1:
            c = not c
    return c


def public_land():
    with open(os.path.join(areas.DATA, "land.geojson")) as f:
        polys = []
        for ft in json.load(f)["features"]:
            if ft["properties"]["kind"] == "Private land":
                continue
            g = ft["geometry"]
            for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
                rings = [[(c[0], c[1]) for c in r] for r in poly]
                xs, ys = zip(*rings[0])
                polys.append((min(xs), min(ys), max(xs), max(ys), rings))

    def on_public(p):
        return any(b[0] <= p[0] <= b[2] and b[1] <= p[1] <= b[3] and
                   sum(inside(p, r) for r in b[4]) % 2 == 1 for b in polys)
    return on_public


def middle(ring):
    """A point inside the ring: the middle of the widest crossing at the ring's mid height."""
    ys = [p[1] for p in ring]
    y = (min(ys) + max(ys)) / 2 + 1e-9
    xs = sorted(x1 + (x2 - x1) * (y - y1) / (y2 - y1) for (x1, y1), (x2, y2) in zip(ring, ring[1:]) if (y1 > y) != (y2 > y))
    a, b = max(zip(xs[::2], xs[1::2]), key=lambda s: s[1] - s[0], default=(ring[0][0], ring[0][0]))
    return (a + b) / 2, y


def state_lots(state, source, have, on_public, added):
    """A state's own parcel layer (source: montana.py or washington.py): shape and record number only, 10 acres or more."""
    count = 0
    for ft in source.everything(source.PARCELS, "OBJECTID", source.PARCEL_WHERE, 200, geometryPrecision=6):
        count += 1
        key = (state, "", str(ft["attributes"]["OBJECTID"]))
        rings = [[[round(x, 6), round(y, 6)] for x, y in r] for r in (ft.get("geometry") or {}).get("rings") or [] if len(r) > 3]
        xs, ys = [p[0] for r in rings for p in r], [p[1] for r in rings for p in r]
        if not rings or max(xs) < areas.BOX[0] or min(xs) > areas.BOX[2] or max(ys) < areas.BOX[1] or min(ys) > areas.BOX[3]:
            continue                          # the service also sends some that lie just past the edge: the next area has those
        if key not in have:
            big = max(rings, key=len)
            added[key] = {"type": "Feature", "properties": {"lot": key[2], "map": "", "county": state,
                                                            "private": not on_public(middle([tuple(p) for p in big]))},
                          "geometry": {"type": "Polygon", "coordinates": rings}}
    print(f"{state}: {count} parcels of 10 acres or more in the area")


def main():
    path = os.path.join(areas.DATA, "tax_lots.geojson")
    data = {"type": "FeatureCollection", "features": []}
    if os.path.exists(path):
        with open(path) as f:
            data = json.load(f)
    have = {(p["county"], p["map"], p["lot"]) for p in (ft["properties"] for ft in data["features"])}
    on_public, added = public_land(), {}
    if areas.MONTANA:                         # the State Library's parcels, asked for like Idaho's: shape only, 10 acres or more
        import montana
        state_lots("montana", montana, have, on_public, added)
    if areas.WASHINGTON:                      # the state's Current Parcels, the same way
        import washington
        state_lots("washington", washington, have, on_public, added)
    for county, (url, sheet) in COUNTIES.items():
        if not (areas.IDAHO if county == "idaho" else areas.OREGON):
            continue                          # Idaho areas ask the state layer; Oregon areas ask the counties; Nevada: see nevada.py
        idaho = county == "idaho"
        ids = ask(url, where="Shape__Area>=40000" if idaho else "1=1", geometry=BOX, geometryType="esriGeometryEnvelope", inSR=4326,
                  returnIdsOnly="true").get("objectIds") or []
        if idaho and not ids and ask(url, where="Shape__Area>=40000", geometry=BOX, geometryType="esriGeometryEnvelope", inSR=4326,
                                     returnCountOnly="true").get("count") != 0:
            raise SystemExit("Idaho's parcel service sent nothing, but does not say it has nothing here")
        for k in range(0, len(ids), 100):
            got = ask(url, objectIds=",".join(map(str, ids[k:k + 100])),
                      outFields="OBJECTID" if idaho else "Taxlot," + (sheet or "OBJECTID"),
                      outSR=4326, returnGeometry="true", geometryPrecision=6)
            if idaho and len(got["features"]) != len(ids[k:k + 100]):
                raise SystemExit("Idaho's parcel service did not send every parcel")
            for ft in got["features"]:
                a, rings = ft["attributes"], (ft.get("geometry") or {}).get("rings")
                key = (county, a.get(sheet) if sheet else "", str(a.get("OBJECTID")) if idaho else
                       a.get("Taxlot") if sheet else f"{a.get('Taxlot')}/{a.get('OBJECTID')}")
                if not rings or None in key or key in have or key in added:
                    continue
                rings = [[[round(x, 6), round(y, 6)] for x, y in r] for r in rings if len(r) > 3]
                if not rings:
                    continue
                big = max(rings, key=len)
                added[key] = {"type": "Feature",
                              "properties": {"lot": key[2], "map": key[1], "county": county,
                                             "private": not on_public(middle([tuple(p) for p in big]))},
                              "geometry": {"type": "Polygon", "coordinates": rings}}
        print(f"{county}: {len(ids)} lots in the area")
    if areas.IDAHO or areas.MONTANA:          # lots kept from an earlier run: the land records may have changed since
        for ft in data["features"]:
            ft["properties"]["private"] = not on_public(middle([tuple(p) for p in max(ft["geometry"]["coordinates"], key=len)]))
    data["features"] += added.values()
    with open(path, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    private = sum(ft["properties"]["private"] for ft in added.values())
    print(f"added {len(added)} lots ({private} private); the file now holds {len(data['features'])}")


if __name__ == "__main__":
    main()
