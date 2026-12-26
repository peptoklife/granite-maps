#!/usr/bin/env python3
"""Answer the fetch tools' OpenStreetMap questions from files on this computer, so a big build does not lean on the
public Overpass servers (often full). fetch_roads.overpass() and fetch_osm_extra.ask() come here by themselves when the
region file holds every state of the area; without it they ask Overpass as before.

    python3 tools/osm_local.py --make      join ~/.cache/trailcheat/pbf/<state>/<state>-latest.osm.pbf into the region file
    AREA=<id> python3 tools/osm_local.py   how many of each kind the area holds

The state files are Geofabrik's daily copies of OpenStreetMap (https://download.geofabrik.de/north-america/us.html,
ODbL 1.0, the same data and license as Overpass): download them again, check their md5, and run --make to bring the roads
up to date. Needs the osmium command (brew install osmium-tool). Nothing of this is kept in the repository.

Only the few forms of question our tools use are understood. Anything else stops the tool instead of guessing.
"""
import datetime
import glob
import json
import os
import re
import subprocess
import sys
import tempfile

import areas

HOME = os.path.expanduser("~/.cache/trailcheat")
REGION, ABOUT = os.path.join(HOME, "region.osm.pbf"), os.path.join(HOME, "region.json")
CODE = {"idaho": "ID", "montana": "MT", "oregon": "OR", "nevada": "NV", "washington": "WA", "utah": "UT", "wyoming": "WY", "california": "CA"}
# every tag a question may start from; the points and lines these are made of come along
KEEP = ["w/highway", "w/waterway=river,stream", "nwr/leisure=slipway,marina", "nwr/man_made=pier,tower",
        "nwr/tourism=camp_site,caravan_site", "nwr/amenity=fuel,hospital,clinic,ranger_station,parking",
        "nwr/natural=hot_spring", "n/barrier", "n/ford"]
MARGIN = 0.05            # degrees around the area: a road with no point inside it can still cross a corner


def ready():
    """Does the region file hold every state of this area?"""
    if os.environ.get("OSM") == "overpass" or not (os.path.exists(REGION) and os.path.exists(ABOUT)):
        return False
    with open(ABOUT) as f:
        return set(areas.STATES) <= set(json.load(f)["states"])


def make():
    files = {CODE[os.path.basename(p)[:-15]]: p for p in glob.glob(os.path.join(HOME, "pbf", "*", "*-latest.osm.pbf"))}
    if not files:
        raise SystemExit("no state files in " + os.path.join(HOME, "pbf"))
    dates = {s: subprocess.run(["osmium", "fileinfo", "-g", "header.option.osmosis_replication_timestamp", p], check=True,
                               capture_output=True, text=True).stdout.strip() for s, p in files.items()}
    if len(set(dates.values())) > 1:          # one road in two versions would come out twice
        raise SystemExit(f"the state files are not from the same day, download them again: {dates}")
    with tempfile.TemporaryDirectory(dir=HOME) as tmp:
        small = []
        for s, p in files.items():
            small.append(os.path.join(tmp, s + ".osm.pbf"))
            subprocess.run(["osmium", "tags-filter", "--no-progress", "-o", small[-1], p, *KEEP], check=True)
        out = os.path.join(tmp, "region.osm.pbf")
        subprocess.run(["osmium", "merge", "--no-progress", "-o", out, *small], check=True)
        os.replace(out, REGION)
    with open(ABOUT, "w") as f:
        json.dump({"states": sorted(files), "date": next(iter(dates.values())), "made": datetime.date.today().isoformat()}, f)
    print("region file:", sorted(files), next(iter(dates.values())), f"{os.path.getsize(REGION) / 1e6:.0f} MB")


ESC = re.compile(r"%([0-9a-f]+)%")


def read(box):
    """{kind: {id: object}} of everything in and just around the box."""
    w, s, e, n = box
    got = {"node": {}, "way": {}, "relation": {}}
    with tempfile.TemporaryDirectory(dir=HOME) as tmp:
        cut = os.path.join(tmp, "cut.opl")
        subprocess.run(["osmium", "extract", "--no-progress", "-s", "smart", "-b", f"{w - MARGIN},{s - MARGIN},{e + MARGIN},{n + MARGIN}",
                        "-o", cut, "-f", "opl,add_metadata=false", REGION], check=True)
        with open(cut, encoding="utf-8") as f:
            for line in f:
                kind = {"n": "node", "w": "way", "r": "relation"}.get(line[0])
                if not kind:
                    continue
                parts = line.rstrip("\n").split(" ")
                o = {"type": kind, "id": int(parts[0][1:])}
                for p in parts[1:]:
                    c, v = p[:1], p[1:]
                    if c == "T" and v:
                        o["tags"] = {plain(k): plain(x) for k, x in (t.split("=", 1) for t in v.split(","))}
                    elif c == "x" and v:
                        o["lon"] = float(v)
                    elif c == "y" and v:
                        o["lat"] = float(v)
                    elif c == "N" and v:
                        o["nodes"] = [int(x[1:].split("x")[0]) for x in v.split(",")]
                    elif c == "M" and v:
                        o["members"] = [({"n": "node", "w": "way", "r": "relation"}[m[0]], int(m[1:].split("@")[0])) for m in v.split(",")]
                got[kind][o["id"]] = o
    return got


def plain(text):
    return ESC.sub(lambda m: chr(int(m.group(1), 16)), text)


def crosses(a, b, box):
    """Does the straight line from a to b touch the box?"""
    t0, t1 = 0.0, 1.0
    for p, d, lo, hi in ((a[0], b[0] - a[0], box[0], box[2]), (a[1], b[1] - a[1], box[1], box[3])):
        if d == 0:
            if p < lo or p > hi:
                return False
            continue
        u, v = sorted(((lo - p) / d, (hi - p) / d))
        t0, t1 = max(t0, u), min(t1, v)
        if t0 > t1:
            return False
    return True


class Data:
    def __init__(self, box):
        self.box, self.all = box, read(box)

    def points(self, o):
        """Every point of a thing, as (lon, lat)."""
        if o["type"] == "node":
            return [(o["lon"], o["lat"])] if "lon" in o else []
        if o["type"] == "way":
            nodes = self.all["node"]
            return [(nodes[i]["lon"], nodes[i]["lat"]) for i in o.get("nodes", []) if i in nodes and "lon" in nodes[i]]
        return [p for kind, i in o.get("members", []) if kind != "relation" and i in self.all[kind] for p in self.points(self.all[kind][i])]

    def inside(self, o):
        if o["type"] == "relation":
            return any(self.inside(self.all[k][i]) for k, i in o.get("members", []) if k != "relation" and i in self.all[k])
        pts, b = self.points(o), self.box
        if any(b[0] <= x <= b[2] and b[1] <= y <= b[3] for x, y in pts):
            return True
        return any(crosses(p, q, b) for p, q in zip(pts, pts[1:]))


TEST = re.compile(r'\["([^"]+)"(?:(=|!=|~|!~)"((?:[^"\\]|\\.)*)")?\]')
ONE = re.compile(r'^(node|way|nwr)((?:\["[^"]+"(?:(?:=|!=|~|!~)"(?:[^"\\]|\\.)*")?\])+)(?:\(([-\d.,]+)\))?$')


def fits(tags, tests):
    for key, how, value in tests:
        have = tags.get(key)
        if not how and have is None or how == "=" and have != value or how == "!=" and have == value:
            return False
        if how == "~" and (have is None or not re.search(value, have)) or how == "!~" and have is not None and re.search(value, have):
            return False
    return True


HELD = {}


def data(box):
    if box not in HELD:
        HELD.clear()
        HELD[box] = Data(box)
    return HELD[box]


def pick(one, everywhere):
    m = ONE.match(one)
    if not m:
        raise SystemExit("osm_local.py does not understand: " + one[:200])
    kind, tests, box = m.group(1), TEST.findall(m.group(2)), m.group(3)
    s, w, n, e = map(float, (box or everywhere).split(","))
    d = data((w, s, e, n))
    return d, [o for k in (("node", "way", "relation") if kind == "nwr" else (kind,)) for o in d.all[k].values()
               if o.get("tags") and fits(o["tags"], tests) and d.inside(o)]


def answer(query):
    """The elements Overpass would send for one of our tools' questions."""
    query = re.sub(r"\s*\n\s*", "", query.strip())
    head = re.match(r"^((?:\[(?:out|timeout|bbox):[^\]]*\])+);", query)
    if not head:
        raise SystemExit("osm_local.py does not understand: " + query[:200])
    everywhere, body = (re.findall(r"\[bbox:([^\]]+)\]", head.group(1)) or [""])[0], query[head.end():]
    if "->.w;" in body:                      # build_routes.py: the roads, all their points, and the gates and fords among those
        one, rest = body.split("->.w;", 1)
        if rest != '.w out body qt;node(w.w)->.n;.n out skel qt;(node.n["barrier"];node.n["ford"];);out body qt;':
            raise SystemExit("osm_local.py does not understand: " + rest[:200])
        d, ways = pick(one, everywhere)
        nodes = d.all["node"]
        used = {i for o in ways for i in o["nodes"]}
        lost = [i for i in used if i not in nodes or "lon" not in nodes[i]]
        if lost:
            raise SystemExit(f"{len(lost)} points of roads are missing from the region file")
        return (ways + [{"type": "node", "id": i, "lon": nodes[i]["lon"], "lat": nodes[i]["lat"]} for i in used]
                + [nodes[i] for i in used if {"barrier", "ford"} & set(nodes[i].get("tags", {}))])
    m = re.match(r"^(.*);out( tags geom| center|);$", body)
    if not m:
        raise SystemExit("osm_local.py does not understand: " + body[:200])
    ones, how = m.group(1), m.group(2).strip()
    if ones.startswith("(") and ones.endswith(";)"):
        ones = ones[1:-2]
    found, d = {}, None
    for one in re.split(r";(?=node|way|nwr)", ones):
        d, some = pick(one, everywhere)
        found.update({(o["type"], o["id"]): o for o in some})
    out = []
    for key in sorted(found):
        o = dict(found[key])
        pts = d.points(o)
        if how == "tags geom":
            o["geometry"] = [{"lon": x, "lat": y} for x, y in pts]
        elif how == "center" and o["type"] != "node" and pts:
            o["center"] = {"lon": (min(p[0] for p in pts) + max(p[0] for p in pts)) / 2, "lat": (min(p[1] for p in pts) + max(p[1] for p in pts)) / 2}
        out.append(o)
    return out


if __name__ == "__main__":
    if "--make" in sys.argv:
        make()
    else:
        w, s, e, n = areas.BOX
        found = data((w, s, e, n))
        print(areas.AREA, {k: len(v) for k, v in found.all.items()})
