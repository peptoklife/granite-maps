#!/usr/bin/env python3
"""Fetch who manages the public land (national forest, BLM, state) from the BLM Oregon ownership service,
and for an Idaho area from BLM Idaho's surface management records. Those also say where land is private:
that is kept as "Private land" so a tap can say so (the map does not shade it).

Private land is left out: the county lots show it. Fetched once and saved, so visitors' phones never
ask the agency. Shapes are simplified to about 30 metres: good for "what land is this?", not for lines.

    python3 tools/fetch_land.py      ->  data/land.geojson, then run tools/build_layers.py
"""
import json
import os

import areas
import nevada
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "https://gis.blm.gov/orarcgis/rest/services/Land_Status/BLM_OR_Ownership/MapServer/0/query?"
BOX = areas.BOX_TEXT
KIND = {"USFS": "National forest", "BLM": "BLM land", "BR": "Bureau of Reclamation land",
        "STW": "State wildlife area", "STP": "State park", "ST": "State land", "STF": "State forest",
        "NPS": "National Park Service land", "FWS": "National wildlife refuge", "LG": "Local government land",
        "BIA": "Tribal land"}
FOREST = {"WALLOWA-WHITMAN NF": "Wallowa-Whitman National Forest", "UMATILLA NF": "Umatilla National Forest",
          "UMATILLA NATIONAL FOREST": "Umatilla National Forest", "MALHEUR NF": "Malheur National Forest",
          "WHITMAN NF": "Wallowa-Whitman National Forest"}


# BLM Idaho surface management agency -> the same wording
ID_URL = "https://gis.blm.gov/idarcgis/rest/services/lands/BLM_ID_Surface_Management_Agency/MapServer/0/query?"
ID_KIND = {"USFS": "National forest", "BLM": "BLM land", "BOR": "Bureau of Reclamation land",
           "STATE": "State land", "STATEFG": "State wildlife area", "STATEPR": "State park",
           "NWR": "National wildlife refuge", "NPS": "National Park Service land", "MIL": "Military land",
           "COE": "Army Corps of Engineers land", "PRIVATE": "Private land",
           "IR": "Tribal land", "BIA": "Tribal land",
           "LU_DOI": "BLM land", "LU_USDA": "National forest",       # old land-use project lands: BLM's national map gives them to BLM and the Forest Service
           "DOE": "Other federal land"}
# "OTHER" is told by the record's second field. BIA there is land held in trust, most of the Fort Hall Reservation included.
ID_OTHER = {"BIA": "Tribal land", "BLM": "BLM land", "USDA": "Other federal land", "FAA": "Other federal land",
            "FHA": "Other federal land", "DOI": "Other federal land", "GSA": "Other federal land"}
ID_NAME = {"DOE": "US Department of Energy (access restricted)", "USDA": "US Department of Agriculture",
           "FAA": "Federal Aviation Administration", "FHA": "Federal Highway Administration", "DOI": "US Department of the Interior",
           "GSA": "General Services Administration"}
# left out on purpose: HSTRCWTR, old river and lake beds, whose owner the record does not say
FORESTS = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_ForestSystemBoundaries_01/MapServer/0/query?"


def page(url, q):
    at = 0
    while True:
        with urllib.request.urlopen(url + urllib.parse.urlencode(dict(q, resultOffset=at, resultRecordCount=500)), timeout=180) as r:
            d = json.load(r)
        if "features" not in d:
            raise SystemExit(f"{url} did not answer: {str(d)[:200]}")
        yield from d["features"]
        if len(d["features"]) < 500:
            return
        at += 500


def inside(p, ring):
    c = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > p[1]) != (y2 > p[1]) and p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1) + x1:
            c = not c
    return c


def forest_name(poly, forests, n=9):
    """The forest a piece of land lies in, from a grid of spots inside the piece (its corners will not do: they follow the
    forest's own edge). No name when two forests turn up, or when most of the piece lies outside any."""
    xs, ys = [p[0] for p in poly[0]], [p[1] for p in poly[0]]
    x0, y0, dx, dy = min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)
    spots = [(x0 + dx * (i + 0.5) / n, y0 + dy * (j + 0.5) / n) for i in range(n) for j in range(n)]
    spots = [p for p in spots if sum(inside(p, r) for r in poly) % 2] or poly[0][:-1]
    got = [next((nm for nm, rings in forests if sum(inside(p, r) for r in rings) % 2), "") for p in spots]
    names = set(got) - {""}
    return names.pop() if len(names) == 1 and 2 * got.count("") <= len(got) else ""


def idaho(out, seen):
    """A big shape is cut to the area's box by the service, so a square holds only its own piece."""
    w, s, e, n = areas.BOX
    box = json.dumps({"xmin": w, "ymin": s, "xmax": e, "ymax": n, "spatialReference": {"wkid": 4326}})
    forests = []                                   # (name, rings) to name a piece of national forest
    for f in page(FORESTS, {"where": "1=1", "geometry": BOX, "geometryType": "esriGeometryEnvelope", "inSR": 4326,
                            "outSR": 4326, "outFields": "forestname", "maxAllowableOffset": 0.0005, "f": "geojson"}):
        g = f.get("geometry")
        if g:
            forests.append((f["properties"]["forestname"],
                            [r for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]) for r in poly]))

    ids = json.load(urllib.request.urlopen(ID_URL + urllib.parse.urlencode(
        {"where": "1=1", "geometry": BOX, "geometryType": "esriGeometryEnvelope", "inSR": 4326, "returnIdsOnly": "true", "f": "json"}),
        timeout=180)).get("objectIds") or []
    if not ids:
        raise SystemExit("BLM Idaho sent no land records: they cover the state, so ask again")
    for k in range(0, len(ids), 40):
        q = {"objectIds": ",".join(map(str, ids[k:k + 40])), "outSR": 4326, "outFields": "MGMT_AGNCY,AGNCY_NAME",
             "maxAllowableOffset": 0.0003, "geometryPrecision": 4, "f": "json"}
        req = urllib.request.Request(ID_URL[:-1], data=urllib.parse.urlencode(q).encode())
        got = json.load(urllib.request.urlopen(req, timeout=300))
        if "features" not in got:
            raise SystemExit(f"BLM Idaho did not answer: {str(got)[:200]}")
        if len(got["features"]) != len(ids[k:k + 40]):
            raise SystemExit("BLM Idaho did not send every record")
        for f in got["features"]:
            status, agency = f["attributes"]["MGMT_AGNCY"], f["attributes"]["AGNCY_NAME"]
            kind, rings = ID_OTHER.get(agency) if status in ("OTHER", None) else ID_KIND.get(status), (f.get("geometry") or {}).get("rings") or []
            if not kind or not rings:
                seen[status] = seen.get(status, 0) + 1
                continue
            for ring in clip(rings, areas.BOX):
                out.append({"type": "Feature", "properties": {"kind": kind, "name": forest_name(ring, forests) if kind == "National forest" else ID_NAME.get(agency) or ID_NAME.get(status, "")},
                            "geometry": {"type": "Polygon", "coordinates": ring}})


def clip(rings, box):
    """Esri rings (outer rings clockwise, holes counter-clockwise) cut to the box, as polygons [outer, hole, ...]."""
    w, s, e, n = box

    def cut(ring, keep, cross):
        out = []
        for a, b in zip(ring, ring[1:] + ring[:1]):
            if keep(a):
                out.append(a)
            if keep(a) != keep(b):
                out.append(cross(a, b))
        return out

    def area(r):
        return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:] + r[:1])) / 2

    polys, holes = [], []
    for ring in rings:
        r = [list(p[:2]) for p in ring[:-1]]
        hole = area(r) > 0                     # Esri: a counter-clockwise ring is a hole
        for keep, cross in ((lambda p: p[0] >= w, lambda a, b: [w, a[1] + (b[1] - a[1]) * (w - a[0]) / (b[0] - a[0])]),
                            (lambda p: p[0] <= e, lambda a, b: [e, a[1] + (b[1] - a[1]) * (e - a[0]) / (b[0] - a[0])]),
                            (lambda p: p[1] >= s, lambda a, b: [a[0] + (b[0] - a[0]) * (s - a[1]) / (b[1] - a[1]), s]),
                            (lambda p: p[1] <= n, lambda a, b: [a[0] + (b[0] - a[0]) * (n - a[1]) / (b[1] - a[1]), n])):
            r = cut(r, keep, cross) if r else r
        if len(r) >= 3 and abs(area(r)) > 1e-9:
            r = [[round(x, 5), round(y, 5)] for x, y in r]
            (holes if hole else polys).append(r + r[:1])
    out = [[p] for p in polys]
    for h in holes:                            # each hole goes to the outer ring that holds it
        for poly in out:
            if inside(h[0], poly[0]) or inside(h[len(h) // 2], poly[0]):
                poly.append(h)
                break
    return out


def main():
    out, at, seen = [], 0, {}
    if areas.IDAHO:
        idaho(out, seen)
    if areas.MONTANA:
        import montana
        montana.land(out, seen)
    while areas.OREGON:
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
    if areas.WASHINGTON:
        import washington
        washington.land(out, seen)               # after Idaho and Oregon: it cuts them off at the state line
    if areas.NEVADA:
        nevada.land(out, seen)                   # last: it cuts the others off at the state line
    with open(os.path.join(areas.DATA, "land.geojson"), "w") as fh:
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
