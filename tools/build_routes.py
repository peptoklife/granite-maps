#!/usr/bin/env python3
"""The road network the trip planner (js/plan.js) finds its way on: layers/<area>/routes.json.

    AREA=boise python3 tools/build_routes.py            fetch (or read the cache) and build one area
    python3 tools/build_routes.py --list                only write "routes" into layers/areas.json again

Why OpenStreetMap: its roads share a point where they meet. The agencies' lines the map draws stop 10 to 50 m short of
each other at many junctions, so no route can be found on them. They still say what a road is: a road here that lies on a
Forest Service or BLM line carries that agency's record (dates by vehicle, closed roads), matched by position and heading.

The file is a database derived from OpenStreetMap, (c) OpenStreetMap contributors, and stays under the Open Database
License (ODbL) 1.0. The answers from Overpass are kept in $OSM_CACHE (default ~/.cache/trailcheat/osm), never in the repo.

What is in it: js/plan-worker.js reads it, see unpack() there.
  tags    each different set of OSM tags once: [class, {tag: value}]
  names   road names and numbers
  recs    agency records: ["R" or "T", name, symbol, car, motorcycle, atv]  Forest Service MVUM (dates, "" = not listed)
                          ["B", name, use, note]  BLM motor trail    ["X", name]  listed closed (Forest Service level 1, or BLM)
  nodes   ends and junctions; edges run between them. Numbers are packed (variable length, base64).
  stops   gates, fords and barriers on the road: [node, what, {tag: value}]
Areas join because a road that crosses a border is kept, in both, as far as its first point on the other side.
"""
import base64
import datetime
import json
import math
import os
import re
import sys

import areas

CLASSES = ("motorway trunk primary secondary tertiary unclassified residential living_street road service track path footway "
           "bridleway cycleway steps motorway_link trunk_link primary_link secondary_link tertiary_link").split()
# Granite's own layers stop 5 miles short of the Eagle Cap area, and those 15 miles short of Weiser's: Highway 7 to Baker City
# and the interstate to Ontario run through the gaps. The roads are carried on to the next area's edge (WIDER in js/plan.js too).
WIDER = {"granite": (-118.8321, 44.5136, -117.90, 45.1030), "eaglecap": (-117.90, 44.485, -116.45, 45.65)}
BOX = WIDER.get(areas.AREA, areas.BOX)
CACHE = os.environ.get("OSM_CACHE", os.path.expanduser("~/.cache/trailcheat/osm"))
ROUND = 100000                  # places are kept to 0.00001 degrees, about 3 ft


def fetch():
    """The roads and trails of the area, straight from OpenStreetMap or from the cache."""
    path = os.path.join(CACHE, areas.AREA + ".json")
    if not os.path.exists(path):
        import fetch_roads
        s, w, n, e = BOX[1], BOX[0], BOX[3], BOX[2]
        rows, cols = (2, 2) if areas.AREA in ("boise", "missoula", "homedale", "eaglecap") else (1, 1)       # many streets: four smaller questions
        ways, nodes = {}, {}
        for r in range(rows):
            for c in range(cols):
                box = f"{s + (n - s) * r / rows:.5f},{w + (e - w) * c / cols:.5f},{s + (n - s) * (r + 1) / rows:.5f},{w + (e - w) * (c + 1) / cols:.5f}"
                q = (f'[out:json][timeout:240];way["highway"~"^({"|".join(CLASSES)})$"]'
                     f'["footway"!~"sidewalk|crossing|traffic_island"]["service"!~"parking_aisle|drive-through"]["area"!="yes"]({box})->.w;'
                     '.w out body qt;node(w.w)->.n;.n out skel qt;(node.n["barrier"];node.n["ford"];);out body qt;')
                for el in fetch_roads.overpass(q):
                    if el["type"] == "way":
                        ways[el["id"]] = {"nodes": el["nodes"], "tags": el.get("tags", {})}
                    else:
                        old = nodes.get(el["id"], [0, 0, None])
                        nodes[el["id"]] = [el["lon"], el["lat"], el.get("tags") or old[2]]
        if not ways:
            raise SystemExit("OpenStreetMap sent no roads")
        os.makedirs(CACHE, exist_ok=True)
        with open(path + ".part", "w") as f:
            json.dump({"date": datetime.date.today().isoformat(), "ways": ways, "nodes": nodes}, f)
        os.replace(path + ".part", path)
        print(areas.AREA, "fetched", len(ways), "ways", len(nodes), "points", flush=True)
    with open(path) as f:
        return json.load(f)


# ---- What is kept of the tags
MODES = ("access", "vehicle", "motor_vehicle", "motorcar", "motorcycle", "atv", "ohv", "bicycle", "foot")
PAVED = {"asphalt", "paved", "concrete", "chipseal", "concrete:plates", "concrete:lanes", "cement", "paving_stones"}
GRAVEL = {"gravel", "fine_gravel", "compacted", "pebblestone"}
ROUGH = {"rock", "rocky", "stone", "sand", "mud", "clay", "earth", "cobblestone"}
DIRT = {"dirt", "ground", "unpaved", "grass", "woodchips", "soil"}
NUMBER = re.compile(r"\d+(?:\.\d+)?")


def inches(v):
    """'50"', "50 in", "1.3", "4'2\"" as inches; None when it cannot be read."""
    n = [float(x) for x in NUMBER.findall(v)]
    if not n or len(n) > 2:
        return None
    if "'" in v:
        return round(n[0] * 12 + (n[1] if len(n) > 1 else 0))
    if '"' in v or "in" in v or n[0] > 30:
        return round(n[0])
    return round(n[0] * (12 if "ft" in v else 39.37))


def tidy(t):
    out = {}
    for k in MODES:
        for key in (k, k + ":conditional"):
            if t.get(key):
                out[key] = t[key].strip().lower()[:80] if key == k else t[key].strip()[:80]
    s = t.get("surface", "").split(";")[0].strip()
    kind = "paved" if s in PAVED else "gravel" if s in GRAVEL else "rough" if s in ROUGH else "dirt" if s in DIRT else None
    if kind:
        out["surface"] = kind
    for k in ("tracktype", "smoothness"):
        if t.get(k):
            out[k] = t[k][:20]
    if t.get("4wd_only") in ("yes", "recommended"):
        out["4wd_only"] = t["4wd_only"]
    if t.get("seasonal") and t["seasonal"] != "no":
        out["seasonal"] = t["seasonal"][:30]
    wide = [inches(t[k]) for k in ("maxwidth", "maxwidth:physical", "width", "est_width") if t.get(k)]
    wide = [w for w in wide if w and w <= 80]                 # wider than that and everything here fits
    if wide:
        out["inches"] = min(wide)
    one = t.get("oneway")
    if one in ("yes", "true", "1", "-1") or t["highway"] == "motorway" or t.get("junction") in ("roundabout", "circular"):
        out["oneway"] = "-1" if one == "-1" else "yes"
        if t.get("oneway:bicycle") == "no":
            out["bikes_both_ways"] = "yes"
    return out


def name_of(t):
    n, r = " ".join(t.get("name", "").split())[:60], " ".join(t.get("ref", "").replace(";", ", ").split())[:24]
    return f"{n} ({r})" if n and r and r not in n else n or r


# ---- Ground the roads cross: a coarse picture of the land and wilderness layers, 40 m a dot
KX, KY = 111320 * math.cos(math.radians((BOX[1] + BOX[3]) / 2)), 111132
DOT = 40
PUBLIC, TRIBAL, MILITARY = 1, 2, 3


class Ground:
    def __init__(self):
        self.w, self.h = int((BOX[2] - BOX[0]) * KX / DOT) + 2, int((BOX[3] - BOX[1]) * KY / DOT) + 2
        self.dots = bytearray(self.w * self.h)

    def paint(self, geometry, value):
        polys = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
        for poly in polys:
            cross = {}
            for ring in poly:
                for a, b in zip(ring, ring[1:]):
                    ax, ay, bx, by = (a[0] - BOX[0]) * KX / DOT, (a[1] - BOX[1]) * KY / DOT, (b[0] - BOX[0]) * KX / DOT, (b[1] - BOX[1]) * KY / DOT
                    if ay > by:
                        ax, ay, bx, by = bx, by, ax, ay
                    for y in range(max(0, math.ceil(ay - 0.5)), min(self.h, math.ceil(by - 0.5))):
                        cross.setdefault(y, []).append(ax + (y + 0.5 - ay) * (bx - ax) / (by - ay))
            for y, xs in cross.items():
                xs.sort()
                for x0, x1 in zip(xs[::2], xs[1::2]):
                    i, j = max(0, round(x0)), min(self.w, round(x1))
                    if j > i:
                        self.dots[y * self.w + i:y * self.w + j] = bytes([value]) * (j - i)

    def at(self, p):
        x, y = int((p[0] - BOX[0]) * KX / DOT), int((p[1] - BOX[1]) * KY / DOT)
        return self.dots[y * self.w + x] if 0 <= x < self.w and 0 <= y < self.h else 0


def layer(name, area=None):
    path = os.path.join(areas.ROOT, "layers", area or areas.AREA, name + ".json")
    if not os.path.exists(path):
        return []
    with open(path) as f:
        return json.load(f)["features"]


def near_areas():
    """This area, and those whose ground its wider road box reaches into."""
    return [a for a, d in areas.AREAS.items() if a == areas.AREA or areas.AREA in WIDER and
            d["box"][0] <= BOX[2] and d["box"][2] >= BOX[0] and d["box"][1] <= BOX[3] and d["box"][3] >= BOX[1]]


def lines(g):
    return [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"] if g["type"] == "MultiLineString" else []


# ---- Agency records, matched to the roads
CLOSE, TURN, SURE, MAYBE, STEP = 25, 30, 0.8, 0.35, 25          # metres, degrees, share of the road that lies on the line


ROAD_NO = re.compile(r"\b(?:NF|NFD|FS|FR|FSR|USFS|Nf|Forest Road|Forest Service Road|Development Road|Road)[ -]*#?(\d{3,7})\b")


def same_road(name, number):
    """False when both sides give a Forest Service number and the two are different roads. OpenStreetMap often has only the last
    three digits (NF 350 is 5450350), or the main number (NF 73 is 7300000)."""
    a, b = ROAD_NO.findall(name), re.match(r"\d{4,7}", str(number or ""))
    if not a or not b:
        return True
    b = b.group()
    return any(b.endswith(n) or b.startswith(n) or b.rstrip("0") == n.rstrip("0") for n in a)


class Records:
    def __init__(self):
        self.table, self.grid, self.number = [], {}, []
        ids = {}

        def add(row, geometry, number=""):
            i = ids.setdefault(json.dumps([row, number]), len(ids))
            if i == len(self.table):
                self.table.append(row)
                self.number.append(number)
            for line in lines(geometry):
                for a, b in zip(line, line[1:]):
                    ax, ay, bx, by = a[0] * KX, a[1] * KY, b[0] * KX, b[1] * KY
                    seg, n = (ax, ay, bx, by, i), max(1, int(math.hypot(bx - ax, by - ay) / 50))
                    for k in {(int((ax + (bx - ax) * t / n) // 100), int((ay + (by - ay) * t / n) // 100)) for t in range(n + 1)}:
                        self.grid.setdefault(k, []).append(seg)

        for area in near_areas():
            for kind, name in (("R", "mvum_roads"), ("T", "mvum_trails")):
                for f in layer(name, area):
                    p = f["properties"]
                    add([kind, p.get("name") or p.get("id") or "", p.get("symbol", ""), p.get("car", ""), p.get("motorcycle", ""), p.get("atv", "")], f["geometry"], p.get("id") if kind == "R" else "")
            for f in layer("trails", area):
                p = f["properties"]
                if p.get("motor") and not p.get("wilderness") and not p.get("by"):       # by: a state's list, for information only: no proof of access
                    add(["B", p.get("name", ""), p.get("use", ""), p.get("note", "")], f["geometry"])
            for f in layer("roads_added", area):
                p = f["properties"]
                if p.get("kind") == "closed":
                    add(["X", str(p.get("id") or p.get("name") or "")], f["geometry"], p.get("id", ""))
                elif p.get("note"):
                    add(["B", str(p.get("name") or p.get("id") or ""), "road", p["note"]], f["geometry"])

    def match(self, line, name):
        """(record, is it sure) for a road, or (None, False). Only a line that runs along the road counts, not one that crosses it."""
        hits, n, best = {}, 0, None
        pts = [(p[0] * KX, p[1] * KY) for p in line]
        total = sum(math.dist(a, b) for a, b in zip(pts, pts[1:]))
        step, left = max(STEP, total / 80), 0
        left = step / 2 if total > step else total / 2
        for a, b in zip(pts, pts[1:]):
            d = math.dist(a, b)
            while left < d:
                x, y, n = a[0] + (b[0] - a[0]) * left / d, a[1] + (b[1] - a[1]) * left / d, n + 1
                heading, here = math.atan2(b[1] - a[1], b[0] - a[0]), {}
                cx, cy = int(x // 100), int(y // 100)
                for i in (-1, 0, 1):
                    for j in (-1, 0, 1):
                        for ax, ay, bx, by, r in self.grid.get((cx + i, cy + j), ()):
                            vx, vy = bx - ax, by - ay
                            t = max(0, min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy or 1)))
                            off = math.hypot(ax + t * vx - x, ay + t * vy - y)
                            if off > CLOSE or off >= here.get(r, 1e9):
                                continue
                            turn = abs(math.degrees(math.atan2(vy, vx) - heading)) % 180
                            if min(turn, 180 - turn) <= TURN:
                                here[r] = off
                for r, off in here.items():
                    h = hits.setdefault(r, [0, 0])
                    h[0] += 1
                    h[1] += off
                left += step
            left -= d
        for r, (count, off) in hits.items():
            share = count / max(1, n)
            # the Forest Service's own use map outranks its road list; then the closer line
            sure = share >= SURE and same_road(name, self.number[r])
            rank = (sure, self.table[r][0] in "RT", share, -off / count)
            if share >= MAYBE and (best is None or rank > best[0]):
                best = (rank, r, sure)
        return (best[1], best[2]) if best else (None, False)


# ---- The network
def inside(p):
    return BOX[0] <= p[0] <= BOX[2] and BOX[1] <= p[1] <= BOX[3]


def simplify(pts, tol):
    keep, stack = {0, len(pts) - 1}, [(0, len(pts) - 1)]
    m = [(p[0] * KX, p[1] * KY) for p in pts]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by), far, at = m[a], m[b], tol, None
        vx, vy = bx - ax, by - ay
        for i in range(a + 1, b):
            t = max(0, min(1, ((m[i][0] - ax) * vx + (m[i][1] - ay) * vy) / (vx * vx + vy * vy or 1)))
            d = math.hypot(ax + t * vx - m[i][0], ay + t * vy - m[i][1])
            if d > far:
                far, at = d, i
        if at is not None:
            keep.add(at)
            stack += [(a, at), (at, b)]
    return [pts[i] for i in sorted(keep)]


def metres(line):
    return sum(math.hypot((b[0] - a[0]) * math.cos(math.radians((a[1] + b[1]) / 2)) * 111320, (b[1] - a[1]) * KY) for a, b in zip(line, line[1:]))


def number(out, v):
    """One whole number, 7 bits a byte, the smallest first."""
    while v > 127:
        out.append(v & 127 | 128)
        v >>= 7
    out.append(v)


def signed(out, v):
    number(out, v * 2 if v >= 0 else -v * 2 - 1)


def mend(edges, oneways, kept):
    """A road split where nothing meets it becomes one again. kept: points that must stay a junction."""
    touch = {}
    for i, e in enumerate(edges):
        touch.setdefault(e[0], []).append(i)
        touch.setdefault(e[1], []).append(i)
    for n, both in touch.items():
        if len(both) != 2 or n in kept or both[0] == both[1]:
            continue
        a, b = edges[both[0]], edges[both[1]]
        if a[3:] != b[3:] or a[0] == a[1] or b[0] == b[1]:
            continue
        one = a[3] in oneways
        if a[1] != n:
            if one or a[0] != n:
                continue
            a[0], a[1], a[2] = a[1], a[0], a[2][::-1]
        if b[0] != n:
            if one:
                continue
            b[0], b[1], b[2] = b[1], b[0], b[2][::-1]
        far = b[1]
        a[2] = a[2] + b[2][1:]
        a[1] = far
        edges[both[1]] = None
        touch[far] = [both[0] if i == both[1] else i for i in touch[far]]
    return [e for e in edges if e]


def build():
    raw = fetch()
    place = {int(k): v for k, v in raw["nodes"].items()}
    rows, names, stops = {}, {}, {}
    for i, (x, y, t) in place.items():
        if not t:
            continue
        what = t.get("barrier") or ("ford" if t.get("ford") not in (None, "no") else "")
        if what and what not in ("cattle_grid", "entrance", "kerb", "toll_booth", "border_control", "height_restrictor", "no", "sump_buster"):
            keep = {k: t[k].lower()[:40] for k in MODES + ("locked",) if t.get(k)}
            stops[i] = [what[:24], keep]

    ways, used = [], {}
    for w in raw["ways"].values():
        t = w["tags"]
        line = [n for n in w["nodes"] if n in place]
        town = areas.in_metro(place[line[0]]) if line else False
        snow = t["highway"] == "path" and (t.get("snowmobile") in ("yes", "designated") or t.get("piste:type")) and not any(
            t.get(k) in ("yes", "designated", "permissive") for k in MODES)
        if len(line) < 2 or snow or t.get("motorroad") == "never" or (town and t.get("service") == "driveway"):
            continue
        street, tags = town and t["highway"] in ("residential", "living_street", "service"), tidy(t)
        if street:
            tags = {**{k: v for k, v in tags.items() if k not in ("smoothness", "tracktype")}, "surface": "paved"}
        if town and t["highway"] in ("footway", "steps", "service") and not t.get("name"):       # city paving: the base map has it
            continue
        row = rows.setdefault(json.dumps([t["highway"], tags]), len(rows))
        name = names.setdefault("" if street else name_of(t), len(names))       # town streets: the way through, not each name
        run = []                            # as far as the first point past the border
        for a, b in zip(line, line[1:]):
            if a != b and (inside(place[a]) or inside(place[b])):
                run = run or [a]
                run.append(b)
            elif run:
                ways.append((row, name, run, t.get("ford") not in (None, "no")))
                run = []
        if run:
            ways.append((row, name, run, t.get("ford") not in (None, "no")))
    ends, border = set(stops), set()
    for _, _, run, _ in ways:
        ends.update((run[0], run[-1]))
        for a, b in zip(run, run[1:]):                       # both sides of a border are junctions, in both areas
            if inside(place[a]) != inside(place[b]):
                border.update((a, b))
        for n in run:
            used[n] = used.get(n, 0) + 1
    ends.update(n for n, c in used.items() if c > 1)
    ends |= border

    land, wild, recs = Ground(), Ground(), Records()
    for area in near_areas():
        for f in layer("land", area):
            k = f["properties"].get("kind")
            if k != "Private land":
                land.paint(f["geometry"], TRIBAL if k == "Tribal land" else MILITARY if k == "Military land"
                           or "access restricted" in (f["properties"].get("name") or "") else PUBLIC)      # Idaho National Laboratory too
        for f in layer("wilderness", area):
            wild.paint(f["geometry"], 1)

    called = list(names)
    edges = []                              # [from, to, points, row, name, record, flags]
    for row, name, run, ford in ways:
        at = 0
        for i in range(1, len(run)):
            if run[i] not in ends and i < len(run) - 1:
                continue
            pts = [place[n][:2] for n in run[at:i + 1]]
            rec, sure = recs.match(pts, called[name])
            mids = [pts[len(pts) * k // 6] for k in range(1, 6)] if len(pts) > 5 else \
                [[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] for a, b in zip(pts, pts[1:])]
            kinds = [land.at(p) for p in mids]
            flags = max(set(kinds), key=kinds.count) | (4 if all(wild.at(p) for p in mids) else 0) | (8 if ford else 0) | (16 if rec is not None and not sure else 0)
            edges.append([run[at], run[i], run[at:i + 1], row, name, rec, flags])
            at = i

    oneways = {v for k, v in rows.items() if "oneway" in json.loads(k)[1]}
    kept = set(stops) | border | {n for e in edges for n in e[:2] if not inside(place[n])}
    edges = mend(edges, oneways, kept)
    # In the big towns, dead-end streets under 150 m are left out: a trip starts from the street they leave
    towny = {v for k, v in rows.items() if json.loads(k)[0] in ("residential", "living_street", "service")}
    ways_at = {}
    for e in edges:
        for n in e[:2]:
            ways_at[n] = ways_at.get(n, 0) + 1
    edges = mend([e for e in edges if not (e[3] in towny and areas.in_metro(place[e[0]]) and min(ways_at[e[0]], ways_at[e[1]]) == 1
                                           and metres([place[n][:2] for n in e[2]]) < 150)], oneways, kept)

    def grid(p):
        return round(p[0] * ROUND), round(p[1] * ROUND)

    def curve(p):                           # neighbours on the ground stay neighbours in the file: smaller steps, a smaller file
        x, y, z = int((p[0] - BOX[0]) * KX / 300) & 1023, int((p[1] - BOX[1]) * KY / 300) & 1023, 0
        for b in range(10):
            z |= (x >> b & 1) << 2 * b | (y >> b & 1) << 2 * b + 1
        return z

    order = sorted({n for e in edges for n in e[:2]}, key=lambda n: (curve(place[n]), n))
    index = {n: i for i, n in enumerate(order)}
    out, x, y = bytearray(), round(BOX[0] * ROUND), round(BOX[1] * ROUND)
    for n in order:
        gx, gy = grid(place[n])
        signed(out, gx - x)
        signed(out, gy - y)
        x, y = gx, gy
    packed, last, count = bytearray(), 0, 0
    used_rec = sorted({e[5] for e in edges if e[5] is not None})
    fold = {json.dumps(recs.table[r]): r for r in used_rec}                 # records that say the same are kept once
    rec_at = {r: list(fold).index(json.dumps(recs.table[r])) + 1 for r in used_rec}
    used_name = {}
    miles = 0
    for e in sorted(edges, key=lambda e: (index[e[0]], index[e[1]])):
        pts = [place[n][:2] for n in e[2]]
        long = metres(pts)
        miles += long / 1609.344
        a, b = index[e[0]], index[e[1]]
        number(packed, a - last)
        signed(packed, b - a)
        number(packed, e[3])
        number(packed, used_name.setdefault(e[4], len(used_name)))
        number(packed, rec_at.get(e[5], 0))
        packed.append(e[6])
        number(packed, max(1, round(long)))
        mid = [grid(p) for p in simplify(pts, 10 if e[3] in towny and areas.in_metro(pts[0]) else 4)][1:-1]
        number(packed, len(mid))
        gx, gy = grid(pts[0])
        for px, py in mid:
            signed(packed, px - gx)
            signed(packed, py - gy)
            gx, gy = px, py
        last, count = a, count + 1
    text = [n for n, _ in sorted(names.items(), key=lambda kv: kv[1])]
    data = {"v": 1, "area": areas.AREA, "from": raw["date"], "box": list(BOX),
            "license": "Road network derived from OpenStreetMap, (c) OpenStreetMap contributors, under the Open Database License (ODbL) 1.0: "
                       "https://opendatacommons.org/licenses/odbl/1-0/ . Changed: simplified, joined at junctions, US Forest Service and BLM records matched to it.",
            "tags": [json.loads(k) for k, _ in sorted(rows.items(), key=lambda kv: kv[1])],
            "names": [text[i] for i in used_name], "recs": [json.loads(k) for k in fold],
            "stops": [[index[n], *s] for n, s in stops.items() if n in index],
            "count": [len(order), count],
            "nodes": base64.b64encode(out).decode(), "edges": base64.b64encode(packed).decode()}
    path = os.path.join(areas.LAYERS, "routes.json")
    with open(path, "w") as f:
        json.dump(data, f, separators=(",", ":"), ensure_ascii=False)
    sure = sum(e[5] is not None and not e[6] & 16 for e in edges)
    print(f"{areas.AREA}: {len(order)} junctions, {count} roads, {miles:.0f} miles, {sure} carry an agency record, "
          f"{len(stops)} gates and fords, {os.path.getsize(path) / 1e6:.2f} MB")


def list_files():
    """layers/areas.json tells the site, and the offline copy, which files an area has."""
    path = os.path.join(areas.ROOT, "layers", "areas.json")
    with open(path) as f:
        text = f.read()
    have = json.loads(text)
    for a in have:
        names = {n for n in a["files"] if n != "routes"}
        if os.path.exists(os.path.join(areas.ROOT, "layers", a["id"], "routes.json")):
            names.add("routes")
        a["files"] = sorted(names)
    with open(f"{path}.{os.getpid()}", "w") as f:       # swapped in whole: another area may be built at the same time
        json.dump(have, f, separators=(",", ":"))
    os.replace(f.name, path)
    print("routes in", sum("routes" in a["files"] for a in have), "of", len(have), "areas")


if __name__ == "__main__":
    if "--list" not in sys.argv:
        build()
    list_files()
