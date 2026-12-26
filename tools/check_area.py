#!/usr/bin/env python3
"""Check published layer files offline. Run python3 tools/check_area.py [--root DIR] [ID ...].

Counts on problem lines refer to occurrences, with the first 1-based row for
inspection. Never print property values, coordinates or parcel identifiers.
LOOK is advisory. A malformed file, privacy violation or broken geometry fails.
"""
import argparse
import ast
import base64
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
import json
import os
from pathlib import Path
import re
import sys

# Snapshot of the 32 live areas, Dec 2026. Do not learn the allowlist or
# thresholds from the candidate tree. These are the unions of properties.keys()
# across every feature, including the optional layers. places and routes are
# respectively positional rows and a packed network, not GeoJSON.
KEYS = {
    "buildings": "b c h",
    "burns": "acres name year",
    "cell": "a t v",
    "creeks": "name",
    "gates": "kind name state",
    "hunt_areas": "kind name num unit",
    "hunt_units": "name num",
    "lakes": "name",
    "land": "kind name",
    "mines": "kind name ore url",
    "mvum_roads": "atv car id motorcycle name rule season seasonal symbol",
    "mvum_trails": "atv car id motorcycle name rule season seasonal symbol",
    "plss": "label town",
    "plss_towns": "label",
    "roads_added": "id kind name note",
    "sites": "boat fee icon motor name note on reserve season status toilets url water",
    "ski_lifts": "name resort type",
    "ski_runs": "color drop_ft length_ft name resort",
    "snow_trails": "id name",
    "springs": "name",
    "tax_lots": "private",
    "trails": "motor name note rating use wilderness",
    "wilderness": "name",
}

# Largest file in bytes, then counts in the order below (absent = 0, routes counted by edges).
PEERS = {
    "forest": "granite winom eaglecap cascade lowman boise atlanta mccall yellowpine middlefork challis stanley ketchum salmon losttrail".split(),
    "open": "weiser homedale silvercity murphy bruneau".split(),
    "MT": "bitterroot missoula philipsburg anaconda butte pioneer".split(),
    "NV": "santarosa mountaincity jarbidge paradise tuscarora elko".split(),
}
SAMPLE = {
    "buildings": (157308,
        "652 0 0 0 0 0 0 0 0 0 0 0 0 0 0", "0 0 0 0 0", "0 0 0 0 0 0", "0 0 0 0 0 0"),
    "burns": (1867941,
        "52 7 137 87 62 243 55 27 88 53 19 15 53 33 58", "120 116 91 226 331", "41 23 6 6 19 13", "82 51 74 99 71 60"),
    "cell": (519191,
        "21 13 24 24 10 24 21 25 6 11 21 7 23 23 23", "25 22 18 24 21", "22 26 25 22 25 23", "18 11 10 24 23 22"),
    "creeks": (5812764,
        "4509 398 17896 2654 3257 2909 3598 2202 2499 3165 2279 2945 2755 2786 2835", "1923 2161 1723 678 1254", "2405 2079 1842 2554 2167 3052", "1802 2695 2742 764 1941 1890"),
    "gates": (34013,
        "48 16 64 21 5 119 32 11 4 25 12 38 46 21 55", "258 295 140 177 95", "155 245 150 55 116 36", "76 32 62 142 13 136"),
    "hunt_areas": (146037,
        "7 2 18 2 0 1 0 2 0 0 2 1 3 1 0", "4 1 2 0 2", "0 0 0 0 0 0", "0 0 0 0 0 0"),
    "hunt_units": (246343,
        "6 0 12 5 7 4 3 7 8 5 6 9 10 9 14", "7 5 3 5 7", "11 7 10 10 8 5", "3 7 9 4 7 8"),
    "lakes": (463570,
        "264 1 479 159 439 365 117 223 207 120 123 391 166 262 239", "288 263 169 169 157", "206 447 267 288 126 204", "70 165 55 38 44 110"),
    "land": (763840,
        "1816 129 2926 535 63 537 298 265 44 65 173 190 523 197 74", "914 1315 1054 352 419", "207 232 300 303 411 172", "692 193 280 504 477 175"),
    "mines": (160835,
        "679 0 544 116 143 116 135 24 305 155 89 416 433 235 55", "49 152 213 66 35", "99 31 367 236 591 344", "126 156 150 124 212 36"),
    "mvum_roads": (1019353,
        "135 57 327 411 464 100 563 525 209 120 141 304 239 232 513", "2 0 0 0 6", "222 218 7 0 2 0", "120 111 164 35 28 107"),
    "mvum_trails": (774018,
        "50 3 39 66 96 54 222 46 68 29 52 95 139 51 204", "0 0 0 0 0", "10 11 0 0 0 0", "21 378 401 3 105 242"),
    "places": (551813,
        "7169 653 8127 2042 1793 4244 2091 2344 1545 1106 1056 1815 3141 1672 2122", "1918 2224 1141 852 1501", "2616 2203 1485 1659 2574 1564", "818 1251 1451 576 719 1836"),
    "plss": (1185636,
        "1636 140 4307 1738 1612 1688 1703 1338 1553 1576 1658 1543 1663 1627 1541", "1765 1704 1742 1681 1730", "1467 1549 1573 1501 1640 1553", "1804 1811 1768 1754 1715 1765"),
    "plss_towns": (106650,
        "64 5 174 52 53 58 62 48 64 64 65 56 64 73 57", "71 78 73 56 64", "59 61 49 62 56 64", "69 66 61 64 69 64"),
    "roads_added": (8026132,
        "13485 1053 17303 5486 890 15495 1614 6516 340 667 2506 1476 4164 2030 2472", "11729 14011 5230 9311 7539", "6221 4931 3168 2600 5462 2570", "2047 1587 2801 1793 830 3780"),
    "routes": (1491531,
        "8250 776 24006 13732 4044 66292 5860 20634 1776 2630 2878 5379 11651 4932 7703", "42072 54022 9737 17186 15653", "21496 22759 7536 6919 17313 5296", "1981 3693 3703 4153 1151 12999"),
    "sites": (89177,
        "128 7 296 87 120 341 94 122 130 83 61 140 72 62 95", "77 114 12 40 36", "106 180 33 97 71 70", "8 34 21 6 3 46"),
    "ski_lifts": (4500,
        "3 0 2 0 0 11 0 14 0 0 0 1 21 0 8", "0 0 0 0 0", "0 6 8 0 0 0", "0 0 0 0 0 0"),
    "ski_runs": (77472,
        "22 0 11 0 0 131 0 173 0 0 0 2 215 0 67", "0 0 0 0 0", "0 60 65 0 0 0", "0 0 0 0 0 0"),
    "snow_trails": (244765,
        "10 0 0 3 80 15 8 2 12 13 6 40 65 24 32", "0 0 0 0 0", "1 73 15 19 15 18", "0 0 0 0 0 0"),
    "springs": (184947,
        "844 44 1838 570 98 54 275 43 70 145 316 68 413 170 73", "657 193 951 176 358", "47 34 111 19 151 216", "944 635 531 257 1440 475"),
    "tax_lots": (8077314,
        "3258 0 17069 3023 359 6133 437 1948 151 25 0 0 1655 1236 3912", "3756 0 0 519 392", "7838 5483 4748 4508 5980 3487", "0 0 0 0 0 0"),
    "trails": (1841697,
        "615 10 2761 130 757 1050 202 723 359 396 263 709 1063 390 561", "572 385 955 4242 408", "879 1265 419 433 1679 299", "73 163 199 40 33 406"),
    "wilderness": (607129,
        "1 0 4 0 3 0 1 0 2 2 0 8 3 0 1", "0 0 0 2 1", "2 3 0 1 0 0", "1 5 2 1 0 2"),
}

# build_layers always writes these, even for a source with no records.
REQUIRED = set("roads_added mvum_roads mvum_trails trails wilderness creeks lakes "
               "sites land tax_lots places routes".split())
POINTS = {"sites", "gates", "springs", "mines"}
LINES = set("roads_added mvum_roads mvum_trails trails creeks snow_trails ski_runs ski_lifts plss_towns".split())
LAND = {
    "National forest", "BLM land", "State land", "State park", "State wildlife area",
    "State forest", "Local government land", "Tribal land", "Military land", "Private land",
    "Bureau of Reclamation land", "National Park Service land", "National wildlife refuge",
    "Army Corps of Engineers land", "US Fish and Wildlife Service land", "Other federal land",
    "Department of Energy land",
}
# Review prompts only. Presence is not evidence of complete reservation coverage.
RESERVATIONS = set("santarosa mountaincity jarbidge paradise elko grasmere potlatch stmaries "
                   "coeurdalene lewiston orofino grangeville craigmountain pocatello aberdeen "
                   "grayslake missoula".split())
WIDER = {"granite": (-118.8321, 44.5136, -117.90, 45.1030),
         "eaglecap": (-117.90, 44.485, -116.45, 45.65)}

UNSAFE = re.compile(r"[<>\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\ud800-\udfff]")
PRIVATE = re.compile(r"\b(?:home|cabins?)\b", re.I)
DATE = re.compile(r"([0-9]{2})/([0-9]{2})-([0-9]{2})/([0-9]{2})")
CLOSED = re.compile(r"Closed (\w+) (\d+) - (\w+) (\d+)", re.I | re.ASCII)
MONTHS = "january february march april may june july august september october november december".split()
DAYS = (31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)
VEHICLES = ("car", "motorcycle", "atv")
USES = ("Motorcycle single track", "ATV trail", "UTV trail")
SYMBOLS = {str(i) for i in range(1, 13)} | {"16", "17"}
# fetch_places can return MultiPoints for these USGS classes. build_layers
# uses the first vertex, even if a different vertex was inside the query.
GEOGRAPHIC = {"Town or place", "Spring", "Valley", "Flat", "Summit", "Lake", "Reservoir",
              "Ridge", "Range", "Island", "Plain", "Bench", "Basin"}


def valid_day(month, day):
    return 1 <= month <= 12 and 1 <= day <= DAYS[month - 1]


def dates(value):
    # ride.js slices at fixed offsets. A season can straddle New Year.
    if not isinstance(value, str) or len(value) not in (11, 23, 35):
        return False
    for interval in value.split(","):
        m = DATE.fullmatch(interval)
        if not m:
            return False
        a, b, c, d = map(int, m.groups())
        if not valid_day(a, b) or not valid_day(c, d):
            return False
    return True


def readable(note):
    if not isinstance(note, str):
        return False
    m = CLOSED.search(note)
    if not m:
        return "motorcycles only" in note.lower()
    # ride.js only sees the first closure, and requires full month names.
    if CLOSED.search(note, m.end()):
        return False
    for month, day in (m.groups()[:2], m.groups()[2:]):
        if month.lower() not in MONTHS or len(day) > 2 or not valid_day(MONTHS.index(month.lower()) + 1, int(day)):
            return False
    return True


def check_mvum(report, symbol, values):
    if not isinstance(symbol, str):
        report.fail("missing or non-string vehicle symbol")
    elif symbol not in SYMBOLS:
        report.look("unknown vehicle symbol (check width rule)")
    if all(v == "" for v in values):
        report.look("no vehicle dates listed")
    good = True
    for field, value in zip(VEHICLES, values):
        if value != "" and not dates(value):
            report.fail(f"unreadable {field} dates")
            good = False
    return good


def check_blm(report, use, note):
    if use is not None and use not in USES:
        report.look("unreadable motor trail use")
    if note != "" and not readable(note):
        report.look("unreadable BLM limit")


def check_name(report, name, point=False, sourced=False, town=False):
    if not isinstance(name, str) or UNSAFE.search(name):
        report.fail("invalid name, markup or control character")
    elif point and PRIVATE.search(name):
        # A bare/private label is different from a public geographic name.
        # Longer names without provenance need inspection. Never echo either.
        personal = re.search(r"(?:\b(?:my|our)|['’]s)\s+(?:home|cabins?)\b", name, re.I)
        if (personal and not sourced) or (not town and re.fullmatch(r"(?:the\s+)?(?:home|cabins?)[.!]?", name.strip(), re.I)):          # Home, Washington, is a town
            report.fail("private point label")
        elif not sourced or personal:
            report.look("check point label for home/cabin")


class Report:
    def __init__(self):
        self.layer = ""
        self.row = None
        self.problems = Counter()
        self.first = {}
        self.files = set()
        self.counts = {}
        self.kinds = Counter()
        self.shapes = defaultdict(set)
        self.nodes = set()
        self.outer = set()

    def add(self, level, reason):
        key = (level, self.layer, reason)
        self.problems[key] += 1
        self.first.setdefault(key, self.row)

    def fail(self, reason):
        self.add("FAIL", reason)

    def look(self, reason):
        self.add("LOOK", reason)

    def show(self, area):
        for key, n in self.problems.items():
            level, layer, reason = key
            first = self.first[key]
            where = f" (first #{first})" if first else ""
            count = f" x{n}" if n > 1 else ""
            location = f"{area} {layer}" if layer else area
            print(f"{level} {location} {reason}{count}{where}")
        fails = sum(k[0] == "FAIL" for k in self.problems)
        print(f"{area}  {len(self.counts)} files checked, {fails} FAIL, {len(self.problems)-fails} LOOK")
        return bool(fails)


def properties(r, p, point):
    layer = r.layer
    for field in ("name", "label", "title", "text", "id", "town", "resort"):
        if field in p:
            sourced = layer in ("mines", "springs") or (
                layer == "sites" and str(p.get("note", "")).startswith(("From OpenStreetMap", "BLM site")))
            check_name(r, p[field], point, sourced)
    if layer == "tax_lots":
        if "private" in p and type(p["private"]) is not bool:
            r.fail("private field must be boolean")
    elif layer == "buildings" and ("name" in p or "label" in p):
        r.fail("named building")
    elif layer == "land":
        k = p.get("kind")
        if not isinstance(k, str) or k not in LAND:
            r.fail("unknown or missing land kind")
        else:
            r.kinds[k] += 1
    elif layer in ("mvum_roads", "mvum_trails"):
        values = [p.get(k, "") for k in VEHICLES]
        if check_mvum(r, p.get("symbol"), values):
            seasons = sorted(set(values) - {"", "01/01-12/31"})
            label = ", ".join(s.replace("-", " to ").replace(",", " and ") for s in seasons)
            if p.get("seasonal") is not bool(seasons) or p.get("season", "") != label:
                r.fail("season label or seasonal flag disagrees with dates")
    elif layer == "trails":
        if any(k in p and type(p[k]) is not bool for k in ("motor", "wilderness")):
            r.fail("motor/wilderness must be boolean")
        if p.get("motor") and "use" not in p:
            r.look("motor trail with no vehicle class")
        if "use" in p and p["use"] is None:
            r.fail("null vehicle use")
        check_blm(r, p.get("use"), p.get("note", "") if p.get("motor") else "")
    elif layer == "roads_added":
        check_blm(r, None, p.get("note", ""))


def valid_point(p):
    return (isinstance(p, (list, tuple)) and len(p) == 2 and
            type(p[0]) in (int, float) and type(p[1]) in (int, float) and
            -180 <= p[0] <= 180 and -90 <= p[1] <= 90)


def valid_box(b):
    return (isinstance(b, (tuple, list)) and len(b) == 4 and valid_point(b[:2]) and
            valid_point(b[2:]) and b[0] < b[2] and b[1] < b[3])


# Most queries select intersecting features without clipping. Use both the
# distance of the whole feature and the farthest vertex. Some hunting units
# span nearly two degrees. Split roads may lie beyond the original query.
REACH = {"roads_added": .75, "tax_lots": .7, "wilderness": 1.5, "hunt_units": 2,
         "hunt_areas": 2, "burns": 1.1, "lakes": .5, "land": .04, "cell": .001,
         "creeks": .15, "plss": .04, "plss_towns": .14, "places": 2}


def extent(r, box, bounds, point=False, geographic=False):
    if not box:
        return
    w, s, e, n = box
    x, y, X, Y = bounds
    far = max(w-x, X-e, s-y, Y-n)
    if far <= 0:
        return
    away = max(w-X, x-e, s-Y, y-n)
    reach = .02 if point else REACH.get(r.layer, .35)
    slack = .02 if point else .32 if r.layer in ("wilderness", "roads_added", "places") else .06
    if geographic and .02 < far <= 8:
        r.look("USGS search point outside box, check MultiPoint selection")
    elif r.layer not in ("wilderness", "lakes") and (away > max(.1, 2*slack) or far > max(.2, 2*reach)):   # a wilderness and a long lake are kept whole
        r.fail("coordinates far outside box")
    elif away > slack or far > reach:
        r.look("coordinates beyond usual margin")


def geometry(r, g, box):
    t, coords = g.get("type"), g.get("coordinates")
    if not isinstance(coords, list) or not coords:
        r.fail("empty or invalid coordinates")
        return
    if t in ("Point", "MultiPoint"):
        kind = "point"
        parts = [[coords]] if t == "Point" else [coords]
    elif t in ("LineString", "MultiLineString"):
        kind = "line"
        parts = [coords] if t == "LineString" else coords
    elif t in ("Polygon", "MultiPolygon"):
        kind = "polygon"
        polygons = [coords] if t == "Polygon" else coords
        if any(not isinstance(poly, list) or not poly for poly in polygons):
            r.fail("empty or invalid polygon")
            return
        parts = [ring for poly in polygons for ring in poly]
    else:
        r.fail("unknown geometry type")
        return
    layer = r.layer
    if layer in KEYS:
        wanted = "point" if layer in POINTS else "line" if layer in LINES else "polygon"
        if kind != wanted or (wanted == "point" and t != "Point"):
            r.fail("wrong geometry type for layer")
    left, bottom, right, top = 180, 90, -180, -90
    fingerprints = []
    for part in parts:
        if not isinstance(part, list) or not part or not all(map(valid_point, part)):
            r.fail("bad or empty lon/lat coordinates")
            continue
        points = tuple(map(tuple, part))
        xs, ys = zip(*points)
        left, bottom = min(left, min(xs)), min(bottom, min(ys))
        right, top = max(right, max(xs)), max(top, max(ys))
        if kind == "line":
            if points.count(points[0]) == len(points):
                r.fail("zero-length line")
            points = min(points, points[::-1])
        elif kind == "polygon":
            if points[0] != points[-1]:
                r.fail("unclosed ring")
            elif len(points) < 4:
                r.fail("short ring (<4 positions)")
            else:
                # Translate to the first vertex to resolve sub-metre slivers.
                x, y = points[0]
                twice = sum((a-x)*(d-y) - (b-y)*(c-x)
                            for (a, b), (c, d) in zip(points, points[1:]))
                if abs(twice) < 1e-16:
                    r.fail("zero-area ring")
                elif abs(twice) < 2.5e-11:
                    r.look("tiny ring (under about 0.1 m²)")
                # The same ring may start on another corner or run backwards.
                ring = points[:-1]
                i = ring.index(min(ring))
                ring = ring[i:] + ring[:i]
                points = min(ring, ring[:1] + ring[:0:-1])
        # Hash only numeric tuples (stable across processes). A match is
        # advisory: separate sources sometimes draw the same shape.
        fingerprints.append(hash(points))
    if fingerprints:
        extent(r, box, (left, bottom, right, top), kind == "point")
        r.shapes[layer].add(hash(tuple(sorted(fingerprints))))


def geojson(r, data, box):
    if not isinstance(data, dict) or data.get("type") != "FeatureCollection" or not isinstance(data.get("features"), list):
        r.fail("expected GeoJSON FeatureCollection")
        return
    lots = r.layer == "tax_lots"
    if lots and data.keys() - {"type", "features"}:
        r.fail("extra parcel collection fields")
    allowed = set(KEYS.get(r.layer, "").split())
    r.counts[r.layer] = len(data["features"])
    for r.row, f in enumerate(data["features"], 1):
        if not isinstance(f, dict) or f.get("type") != "Feature":
            r.fail("invalid feature")
            continue
        g, p = f.get("geometry"), f.get("properties")
        if lots and (f.keys() - {"type", "properties", "geometry"} or
                     isinstance(g, dict) and g.keys() - {"type", "coordinates"}):
            r.fail("extra parcel fields outside properties")
        if not isinstance(p, dict):
            r.fail("invalid properties")
        else:
            for key in sorted(p.keys() - allowed):
                field = key if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,39}", key) else "(unusual key)"
                (r.fail if lots else r.look)(f"new property {field}")
            properties(r, p, isinstance(g, dict) and g.get("type") in ("Point", "MultiPoint"))
        if not isinstance(g, dict):
            r.fail("missing geometry")
        else:
            geometry(r, g, box)


def places(r, data, box):
    if not isinstance(data, list):
        r.fail("expected search rows")
        return
    r.counts["places"] = len(data)
    for r.row, row in enumerate(data, 1):
        if not isinstance(row, list) or len(row) not in (4, 6):
            r.fail("invalid search row")
            continue
        p, q = row[2:4], row[-2:]
        point = p == q
        geographic = len(row) == 4 and isinstance(row[1], str) and row[1] in GEOGRAPHIC
        # The six-column rows repeat labels already checked on the features.
        check_name(r, row[0], point, geographic or len(row) == 6, geographic and row[1] == "Town or place")
        check_name(r, row[1], point)
        if not valid_point(p) or not valid_point(q) or p[0] > q[0] or p[1] > q[1]:
            r.fail("bad search lon/lat or reversed bounds")
        else:
            extent(r, box, p+q, point, geographic)


class Packed:
    """The worker reads 7-bit groups, least significant first, with zigzag signs."""

    def __init__(self, text):
        if not isinstance(text, str):
            raise ValueError
        self.data = base64.b64decode(text, validate=True)
        self.at = 0

    def number(self):
        v = 0
        for shift in (0, 7, 14, 21, 28):
            b = self.data[self.at]
            self.at += 1
            v |= (b & 127) << shift
            if b < 128:
                return v
        raise ValueError

    def signed(self):
        v = self.number()
        return (v >> 1) ^ -(v & 1)


def tables(r, d):
    for name in ("tags", "names", "recs", "stops"):
        if not isinstance(d.get(name), list):
            r.fail(f"missing or invalid {name} table")
            return False
    for r.row, name in enumerate(d["names"], 1):
        check_name(r, name)
    for r.row, row in enumerate(d["tags"], 1):
        if (not isinstance(row, list) or len(row) != 2 or not isinstance(row[0], str)
                or not isinstance(row[1], dict) or any(
                    type(v) is not (int if k == "inches" else str) for k, v in row[1].items())):
            r.fail("invalid tags row")
    for r.row, rec in enumerate(d["recs"], 1):
        if (not isinstance(rec, list) or not rec or not all(isinstance(v, str) for v in rec)
                or len(rec) != {"R": 6, "T": 6, "B": 4, "X": 2}.get(rec[0])):
            r.fail("invalid agency record")
            continue
        check_name(r, rec[1])
        if rec[0] in ("R", "T"):
            check_mvum(r, rec[2], rec[3:])
        elif rec[0] == "B":
            check_blm(r, None if rec[2] in ("", "road") else rec[2], rec[3])
    r.row = None
    return True


def routes(r, d, area, box):
    if not isinstance(d, dict):
        r.fail("expected route object")
        return
    if d.get("area") != area or d.get("v") != 1:
        r.fail("wrong area or route version")
    license_line = d.get("license")
    if not isinstance(license_line, str) or not all(s in license_line for s in ("OpenStreetMap contributors", "ODbL", "1.0")):
        r.fail("missing OpenStreetMap / ODbL license")
    if not valid_box(d.get("box")):
        r.fail("invalid route box")
        return
    if box and tuple(d["box"]) != WIDER.get(area, box):
        r.fail("wrong route box")
    if not tables(r, d):
        return

    # Decode through EOF, never trusting count to control the loops or allocation.
    w, s, e, n = (round(v*100000) for v in d["box"])
    x, y = w, s
    nodes = []
    stream = "nodes"
    try:
        p = Packed(d.get(stream))
        while p.at < len(p.data):
            r.row = len(nodes) + 1
            x += p.signed()
            y += p.signed()
            nodes.append((x, y))
            if not (w <= x <= e and s <= y <= n):
                r.outer.add((x, y))
                if max(w-x, x-e, s-y, y-n) > 5000 or abs(x) > 18000000 or abs(y) > 9000000:
                    r.fail("junction far outside route box")
        r.nodes = set(nodes)
        for r.row, stop in enumerate(d["stops"], 1):
            if (not isinstance(stop, list) or len(stop) != 3 or type(stop[0]) is not int
                    or not 0 <= stop[0] < len(nodes) or not isinstance(stop[1], str)
                    or not isinstance(stop[2], dict) or not all(isinstance(v, str) for v in stop[2].values())):
                r.fail("invalid stop or node reference")

        stream = "edges"
        p = Packed(d.get(stream))
        start = edges = 0
        while p.at < len(p.data):
            edges += 1
            r.row = edges
            start += p.number()
            end = start + p.signed()
            tag, name, record = p.number(), p.number(), p.number()
            flag = p.data[p.at]
            p.at += 1
            length, mids = p.number(), p.number()
            if not (start < len(nodes) and 0 <= end < len(nodes)):
                r.fail("bad edge node reference")
                return
            if (tag >= len(d["tags"]) or name >= len(d["names"]) or record > len(d["recs"])
                    or max(tag, name, record) > 65535 or flag > 31):
                r.fail("bad edge reference or flag")
            if not length:
                r.fail("zero route length")
            x, y = nodes[start]
            for _ in range(mids):
                x += p.signed()
                y += p.signed()
                if not (w <= x <= e and s <= y <= n):
                    r.fail("intermediate route point outside box")
    except (IndexError, ValueError):
        r.fail(f"invalid or truncated packed {stream}")
        return
    r.row = None
    r.counts["routes"] = edges
    count = d.get("count")
    if count != [len(nodes), edges] or any(type(v) is not int for v in count):
        r.fail(f"count mismatch, decoded {len(nodes)} nodes and {edges} edges")


def reject_constant(value):
    raise ValueError("invalid JSON number")


def unique_fields(pairs):
    # A duplicate "properties" could otherwise hide a parcel field.
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("repeated key")
    return result


def read_json(path):
    return json.loads(path.read_bytes(), parse_constant=reject_constant,
                      object_pairs_hook=unique_fields if path.name == "tax_lots.json" else None)


def scan(job):
    folder, area, box = job
    r = Report()
    try:
        files = sorted(p for p in folder.iterdir() if p.suffix == ".json" and p.is_file())
    except OSError:
        r.fail("missing or unreadable layer folder")
        return r
    if not files:
        r.fail("no layer files")
    r.files = {p.stem for p in files}
    for path in files:
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", path.stem):
            r.layer, r.row = "", None
            r.fail("invalid layer filename")
            continue
        r.layer = layer = path.stem
        r.row = None
        try:
            size = path.stat().st_size
            if layer not in SAMPLE:
                r.look("unfamiliar layer")
            elif size > 1.5*SAMPLE[layer][0]:
                r.look(f"{size} bytes exceeds 1.5 times old maximum {SAMPLE[layer][0]}")
            data = read_json(path)
        except (ValueError, OSError, RecursionError):
            r.fail("unreadable or invalid JSON")
            continue
        if layer == "places":
            places(r, data, box)
        elif layer == "routes":
            routes(r, data, area, box)
        else:
            geojson(r, data, box)
    r.layer, r.row = "", None
    return r


def country(area, definition, r):
    for group, ids in PEERS.items():
        if area in ids:
            return group
    states = definition.get("states", ())
    if not isinstance(states, (tuple, list)):
        r.fail("invalid states in tools/areas.py")
        states = ()
    if "NV" in states:
        return "NV"
    if "MT" in states and "ID" not in states:
        return "MT"
    # Coarse proxy only. A small tongue of forest in BLM country does
    # not imply a large inventory of Forest Service motor routes.
    forests = r.kinds["National forest"]
    return "forest" if forests and r.kinds["BLM land"] < 50*forests else "open"


def coverage(area, definition, r, neighbours):
    group = country(area, definition, r)
    required = REQUIRED.copy()
    if area == "granite":
        required.add("buildings")
    ski = {"ski_lifts", "ski_runs"}
    if ski & r.files:
        required.update(ski)
    for layer, (_, *columns) in SAMPLE.items():
        r.layer = layer
        old = {key: int(n) for ids, column in zip(PEERS.values(), columns)
               for key, n in zip(ids, column.split())}
        peers = [old[key] for key in PEERS[group] if key != "winom"]
        typical = [n for n in peers if n]
        here = r.counts.get(layer, 0)
        if layer in r.files and layer not in r.counts:
            continue  # already reported parse/format error
        if layer not in r.files and layer in required:
            r.fail("required file missing")
            continue
        if definition.get("beside") and not old.get(area):
            continue  # build_layers.not_twice deliberately empties some layers
        if layer in ("buildings", "ski_lifts", "ski_runs") and not old.get(area) and layer not in r.files:
            continue  # imported for individual towns and resorts, not regional sources
        nearby = [other.counts.get(layer, 0) for other in neighbours]
        have = sum(n > 0 for n in nearby)
        common = len(typical) >= .8*len(peers)
        supported = have and 2*have > len(nearby) and len(typical) >= .5*len(peers)
        if not here and (old.get(area) or common or supported or layer in r.files and layer not in REQUIRED):
            sample = typical or [n for n in old.values() if n]
            label = group if typical else "all"
            r.look(f"0 {'features' if layer in r.files else '(absent)'}, old {label} nonempty "
                   f"{min(sample)}-{max(sample)}, neighbours {have}/{len(nearby)}")
        elif here and common and here*3 < min(typical) and not definition.get("beside"):
            r.look(f"{here}, old {group} nonempty {min(typical)}-{max(typical)}, neighbours {have}/{len(nearby)}")
    r.layer = "land"
    if area in RESERVATIONS and not r.kinds["Tribal land"]:
        r.look("no Tribal land, check reservation coverage")
    r.layer = ""


def distances(a, b):
    return tuple(max(a[i], b[i]) - min(a[i+2], b[i+2]) for i in (0, 1))


def adjacent(a, b):
    x, y = distances(a, b)
    return max(x, y) == 0 and min(x, y) < 0


def missing_junctions(r, other, box):
    w, s, e, n = (round(v*100000) for v in box)
    return sum(w <= x <= e and s <= y <= n and (x, y) not in other.nodes for x, y in r.outer)


def seam(a, b, boxes, reports):
    r, other = reports[a], reports[b]
    x, y = distances(boxes[a], boxes[b])
    if max(x, y) < 0:
        r.fail(f"box overlaps {b}")
    elif min(x, y) < 0 and 0 < max(x, y) <= .02:
        r.look(f"narrow gap to {b} ({max(x,y):.6g} degrees)")
    if adjacent(boxes[a], boxes[b]):
        duplicates = {}
        for layer in sorted(r.shapes.keys() & other.shapes.keys()):
            count = len(r.shapes[layer] & other.shapes[layer])
            if count:
                duplicates[layer] = count
        if duplicates:
            top = sorted(duplicates, key=duplicates.get, reverse=True)[:3]
            detail = ", ".join(f"{k}={duplicates[k]}" for k in top)
            if len(duplicates) > len(top):
                detail += f", +{len(duplicates)-len(top)} layers"
            r.look(f"{sum(duplicates.values())} duplicate shapes with {b} ({detail})")
    ra, rb = WIDER.get(a, boxes[a]), WIDER.get(b, boxes[b])
    if adjacent(ra, rb) and r.nodes and other.nodes:
        out = missing_junctions(r, other, rb)
        back = missing_junctions(other, r, ra)
        if not (r.outer & other.nodes or other.outer & r.nodes):
            r.look(f"routes no shared outer junctions with {b} ({out} out, {back} back)")
        elif out or back:
            r.look(f"routes unmatched junctions with {b} ({out} out, {back} back)")


def definitions(path):
    # Importing areas.py would create directories and consult $AREA.
    for stmt in ast.parse(path.read_text(encoding="utf-8")).body:
        if isinstance(stmt, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "AREAS" for t in stmt.targets):
            result = ast.literal_eval(stmt.value)
            if isinstance(result, dict):
                return result
    raise ValueError


def check_index(area, r, rows, definition, box):
    r.layer = "areas.json"
    if not box:
        r.fail("unknown area or invalid box in tools/areas.py")
    if not rows:
        r.fail("area missing")
    if len(rows) > 1:
        r.fail("duplicate area")
    for row in rows:
        if "name" in row:
            check_name(r, row["name"])
        if box and row.get("box") != list(box):
            r.fail("box disagrees with tools/areas.py")
        if row.get("beside") != definition.get("beside"):
            r.fail("wrong beside area")
        files = row.get("files")
        if not isinstance(files, list) or not all(isinstance(f, str) for f in files):
            r.fail("invalid file list")
            continue
        if len(files) != len(set(files)):
            r.fail("duplicate file entry")
        for layer in sorted(set(files) ^ r.files):
            label = layer if re.fullmatch("[a-zA-Z0-9_-]+", layer) else "(invalid filename)"
            r.fail(label + (" not listed" if layer in r.files else " listed but absent"))
    r.layer = ""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("ids", nargs="*")
    args = parser.parse_args()
    layers = args.root / "layers"
    failed = False
    try:
        config = definitions(args.root / "tools" / "areas.py")
    except (OSError, SyntaxError, ValueError, TypeError, RecursionError):
        print("FAIL tools/areas.py cannot read AREAS")
        config, failed = {}, True
    index = defaultdict(list)
    try:
        rows = read_json(layers / "areas.json")
        if not isinstance(rows, list) or not rows:
            raise ValueError
        for row in rows:
            if not isinstance(row, dict) or not isinstance(row.get("id"), str):
                print("FAIL areas.json invalid area entry")
                failed = True
            else:
                index[row["id"]].append(row)
    except (ValueError, OSError, RecursionError):
        print("FAIL layers/areas.json unreadable or invalid index")
        failed = True
    selected = dict.fromkeys(args.ids or index)
    for area in list(selected):
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", area):
            print("FAIL invalid area id")
            failed = True
            del selected[area]
    if not selected:
        return 1

    boxes = {a: tuple(d["box"]) for a, d in config.items()
             if isinstance(a, str) and re.fullmatch(r"[a-zA-Z0-9_-]+", a)
             and isinstance(d, dict) and valid_box(d.get("box"))}
    # Read a one-area fringe even for an explicit single id. Ignore unfinished
    # neighbours. Only report the requested areas, and each pair once.
    pairs, needed = [], dict.fromkeys(selected)
    for a in selected:
        if a not in boxes:
            continue
        for b in boxes:
            if a == b or b in selected and b < a:
                continue
            x, y = distances(boxes[a], boxes[b])
            if not (min(x, y) < 0 and max(x, y) <= .02 or
                    adjacent(WIDER.get(a, boxes[a]), WIDER.get(b, boxes[b]))):
                continue
            if b not in selected and not (layers / b / "routes.json").is_file():
                continue
            needed[b] = None
            pairs.append((a, b))
    jobs = [(layers / a, a, boxes.get(a)) for a in needed]
    with ProcessPoolExecutor(max_workers=min(len(jobs), os.cpu_count() or 2, 8)) as pool:
        reports = dict(zip(needed, pool.map(scan, jobs)))
    neighbours = defaultdict(list)
    for a, b in pairs:
        seam(a, b, boxes, reports)
        if adjacent(boxes[a], boxes[b]):
            neighbours[a].append(reports[b])
            neighbours[b].append(reports[a])
    for a in selected:
        r = reports[a]
        definition = config[a] if a in boxes else {}
        check_index(a, r, index[a], definition, boxes.get(a))
        if r.files:
            coverage(a, definition, r, neighbours[a])
        failed |= r.show(a)
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
