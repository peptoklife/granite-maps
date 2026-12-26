#!/usr/bin/env python3
"""Fetch trails and wilderness for an area other than Granite -> data/<area>/trails.geojson, wilderness.geojson.
Trails come from the USGS National Map, which gathers Forest Service, BLM and state trails (the Forest Service's
own trail service returns nothing for the Wallowa-Whitman side). Wilderness comes from the Forest Service.
For Granite, whose trails were gathered earlier straight from the Forest Service, it only adds what is missing.

    AREA=eaglecap python3 tools/fetch_trails.py
"""
import json
import os
import urllib.parse

import areas
import fetch_roads
import roads

TRAILS = "https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/37"
BLM = "https://gis.blm.gov/orarcgis/rest/services/Facility/BLM_OR_GTRN_PUB_Trails/MapServer/0"
WILD = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_Wilderness_01/MapServer/0"
BLM_WILD = "https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_NLCS_WLD_WSA/MapServer/0"     # BLM's own wilderness (the Owyhee canyons)


def inside(p, ring):
    c = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > p[1]) != (y2 > p[1]) and p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1) + x1:
            c = not c
    return c


def save(name, feats):
    path = os.path.join(areas.DATA, name + ".geojson")
    with open(path, "w") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, separators=(",", ":"))
    print(f"{name}: {len(feats)} features, {os.path.getsize(path) / 1e6:.2f} MB")


def main():
    granite = areas.AREA == "granite"
    wild, rings, seen = [], [], set()
    # Granite's wilderness and its Forest Service trails were gathered earlier and stay as they are:
    # for Granite this tool only adds trails that file lacks.
    found = roads.load("wilderness") if granite else fetch_roads.arcgis(WILD, 2.0)
    if areas.IDAHO or areas.NEVADA or areas.MONTANA or areas.WASHINGTON:
        found = found + fetch_roads.arcgis(BLM_WILD, 2.0)
    if areas.WASHINGTON:
        import washington
        found = found + washington.wilderness()       # the national parks' own
    for f in found:
        g, name = f.get("geometry"), (f["properties"].get("wildernessname") or f["properties"].get("name")
                                      or f["properties"].get("NLCS_NAME"))
        if not g or (name in seen and not granite):
            continue
        seen.add(name)
        for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
            poly = [[[round(x, 5), round(y, 5)] for x, y in (p[:2] for p in r)] for r in poly]
            for r in poly:               # separate areas are sometimes stored as extra rings: test each
                xs, ys = zip(*r)
                rings.append((min(xs), min(ys), max(xs), max(ys), r))
            wild.append({"type": "Feature", "properties": {"name": name}, "geometry": {"type": "Polygon", "coordinates": poly}})
    if not granite:
        save("wilderness", wild)

    def in_wild(p):
        return any(b[0] <= p[0] <= b[2] and b[1] <= p[1] <= b[3] and inside(p, b[4]) for b in rings)

    out = roads.load("trails") if granite else []
    cell, motor_cell, note_cell, by_cell, count = {}, {}, {}, {}, {}

    def cells(line):
        return [(round(x * 2000), round(y * 2800)) for x, y in line]          # about 40 m squares

    def share(line, where):
        return sum(any((a + i, b + j) in where for i in (-1, 0, 1) for j in (-1, 0, 1)) for a, b in cells(line)) / len(line)

    def add(lines, name, source, motor=False, **more):
        """Adds the lines no earlier source already has. A source is marked only when it is finished."""
        for line in lines:
            line = [[round(c[0], 6), round(c[1], 6)] for c in line]
            if motor:
                motor_cell.update((k, more.get("use") or 1) for k in cells(line))
                if more.get("by"):
                    by_cell.update((k, more["by"]) for k in cells(line))
                if more.get("note"):
                    note_cell.update((k, more["note"]) for k in cells(line))
            if len(line) > 1 and share(line, cell) <= 0.6:
                out.append({"type": "Feature", "properties": {"name": name, "wilderness": bool(in_wild(line[len(line) // 2])),
                                                              "source": source, "motor": motor,
                                                              **{k: v for k, v in more.items() if v}},
                            "geometry": {"type": "LineString", "coordinates": line}})
                count[source] = count.get(source, 0) + 1

    def done():
        for f in out:
            cell.update((k, 1) for k in cells(f["geometry"]["coordinates"]))

    def parts(g):
        return [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]

    def tidy(name, num):
        name = (name or "").strip()
        name = name.title() if name.isupper() else name
        num = (num or "").strip()
        return f"{name} {num}".strip() if num and num not in name else name

    done()
    for f in fetch_roads.arcgis(TRAILS, 0.25):          # USGS: Forest Service, BLM and state trails
        p = f["properties"]
        if p.get("trailtype") == "Snow Trail":
            continue                                    # over snow only: fetch_extra.py puts these in the snowmobile layer
        if p.get("trailtype") == "Water Trail" or ((p.get("nationaltraildesignation") or "").startswith("NHT") and not p.get("hikerpedestrian")
                                                   and "Washington State" in (p.get("sourceoriginator") or "")):
            continue                                    # a way for boats, or the line of an old journey: neither is a trail to walk
        name = tidy(p.get("name"), p.get("trailnumber") if p.get("name") else "")
        if areas.WASHINGTON and washington.GENERIC.fullmatch(name):
            name = ""                                   # "State Government Trail" is no name
        add(parts(f["geometry"]), name, "USGS")
    done()
    for f in (fetch_roads.arcgis(BLM, 0.25) if areas.OREGON else []):      # BLM's inventory, which also holds forest trails
        p = f["properties"]
        if p.get("TRAILONROAD") != "Y":
            add(parts(f["geometry"]), tidy(p.get("TRAILNAME"), p.get("TRAILNUM")), "BLM", p.get("TRAILUSE") in ("ATV", "OHV"))
    if areas.IDAHO:                 # BLM Idaho: single track, ATV and UTV trails are motor trails unless the plan closes them
        for trail, p, g in fetch_roads.idaho_routes():
            if trail:
                add(parts(g), p["name"], "BLM", p["motor"] and not p["closed"], use=p["use"],
                    note=p["note"] or ("BLM: closed to motor vehicles" if p["closed"] and p["motor"] else ""))
    if areas.MONTANA:
        import montana
        for trail, p, g in montana.routes():
            if trail:
                add(parts(g), p["name"], "BLM", p["motor"], use=p["use"], note=p["note"])
    if areas.WASHINGTON:            # the state's trail records; by: a tap then names the state, not BLM
        for p, g in washington.trails():
            if p["name"] or not areas.in_metro(g["coordinates"][0][0]):
                add(parts(g), p["name"], "Washington State", p["motor"], use=p["use"], note=p["note"], by=p["by"])
    done()
    w, s, e, n = areas.BOX                              # OpenStreetMap paths, where the agencies publish nothing
    q = ('[out:json][timeout:180];way["highway"~"^(path|footway|bridleway)$"]["access"!~"^(private|no)$"]'
         f"({s},{w},{n},{e});out tags geom;")
    for el in fetch_roads.overpass(q):
        tags, pts = el.get("tags", {}), [(p["lon"], p["lat"]) for p in el.get("geometry", [])]
        if (areas.IDAHO or areas.NEVADA or areas.MONTANA or areas.WASHINGTON) and pts and ((tags.get("highway") == "footway" and tags.get("footway")) or
                                    (areas.in_metro(pts[0]) and not tags.get("name"))):
            continue          # sidewalks and crossings; in the Boise metro box a path must have a name to be a trail
        add([pts], tags.get("name", ""), "OpenStreetMap")
    for f in out:                                       # any copy of a trail BLM lists for motor use is one too
        if not f["properties"].get("motor") and share(f["geometry"]["coordinates"], motor_cell) > 0.6:
            f["properties"]["motor"] = True
            if share(f["geometry"]["coordinates"], by_cell) > 0.6:
                f["properties"]["by"] = by_cell[next(iter(by_cell))]          # one source so far
            uses = [motor_cell[k] for k in cells(f["geometry"]["coordinates"]) if isinstance(motor_cell.get(k), str)]
            if uses:                                    # BLM Idaho's kind of motor trail comes along with it
                f["properties"]["use"] = max(set(uses), key=uses.count)
            said = [note_cell[k] for k in cells(f["geometry"]["coordinates"]) if k in note_cell]
            if said and not f["properties"].get("note") and share(f["geometry"]["coordinates"], note_cell) > 0.6:
                f["properties"]["note"] = max(set(said), key=said.count)      # and so does its limit, such as winter closing dates
                if any("otorcycles only" in n for n in said):                 # where kinds are mixed along it, the narrower one
                    f["properties"]["use"] = "Motorcycle single track"
    print("added:", count, "| motor trails:", sum(bool(f["properties"].get("motor")) for f in out),
          "| in wilderness:", sum(bool(f["properties"].get("wilderness")) for f in out))
    save("trails", out)


if __name__ == "__main__":
    main()
