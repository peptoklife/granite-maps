"""Where the sheets outside Granite are centered, and the words that belong to each place.

Every center is a public riding area, picked as the middle of the mapped motor trails there. Never center a sheet on,
or name, a private place. A sheet may reach over several site areas (areas.py): merged() gathers their source files.

    python3 tools/make_sheet.py --place danskin --miles 12 --ft 4 --out maps/x.pdf
"""
import json
import os
import re

import areas

BOISE_NF = "Boise National Forest: 208-373-4100."
BLM = "BLM Boise District: 208-384-3300."          # the same number the website gives
PLACES = {      # center (latitude, longitude); six = center of the 6 x 6 mile sheets where the trails are thickest elsewhere
    "owyhee-front": {"title": "Owyhee Front, Idaho", "at": (43.270, -116.600), "six": (43.245, -116.597), "forest": False, "ask": BLM},
    "grand-view": {"title": "Southwest of Grand View, Idaho", "at": (42.907, -116.245), "six": (42.893, -116.245), "forest": False, "ask": BLM},
    "silver-city": {"title": "Silver City, Idaho", "at": (43.020, -116.730), "forest": False, "ask": BLM},
    "danskin": {"title": "Danskin Mountains, Idaho", "at": (43.500, -115.810), "six": (43.498, -115.800), "forest": True,
                "ask": "Mountain Home Ranger District: 208-587-7961. " + BOISE_NF},
    "idaho-city": {"title": "Idaho City, Idaho", "at": (43.810, -115.740), "six": (43.801, -115.733), "forest": True, "ask": BOISE_NF},
    "silver-creek": {"title": "Silver Creek and Middle Fork Payette, Idaho", "at": (44.350, -115.860), "six": (44.324, -115.884),
                     "forest": True, "ask": BOISE_NF},
    "featherville": {"title": "Featherville, Idaho", "at": (43.600, -115.220), "forest": True,
                     "ask": "Mountain Home Ranger District: 208-587-7961. " + BOISE_NF + " East of Featherville is the Sawtooth National Forest: ask there."},
    "weiser-dunes": {"title": "Weiser Sand Dunes", "at": (44.298, -117.208), "sizes": (3, 6), "forest": False, "ask": BLM},
    "hemingway": {"title": "Hemingway Butte, Idaho", "at": (43.325, -116.643), "sizes": (3,), "forest": False, "ask": BLM},
    "little-gem": {"title": "Little Gem Cycle Park, Idaho", "at": (43.851, -116.436), "sizes": (3,), "forest": False, "ask": BLM},
    "clay-peak": {"title": "Clay Peak Motorcycle Park, Idaho", "at": (44.052, -116.889), "sizes": (3,), "forest": False, "ask": BLM},
}


def center(place, miles):
    p = PLACES[place]
    return p.get("six", p["at"]) if miles <= 6 else p["at"]


def merged(box, folder):
    """Put every area's source files for this box (west, south, east, north) in one folder and point the loaders at it."""
    pad = 0.03                                      # room past the edge, so roads join there as they do on the website
    w, s, e, n = box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad

    def points(c):
        if isinstance(c[0], (int, float)):
            yield c
        else:
            for q in c:
                yield from points(q)

    os.makedirs(folder, exist_ok=True)
    for old in os.listdir(folder):
        if old.endswith(".geojson"):
            os.remove(os.path.join(folder, old))
    found, used = {}, []
    for a, d in areas.AREAS.items():
        x = d["box"]
        if a == "granite" or x[0] > e or x[2] < w or x[1] > n or x[3] < s:
            continue
        used.append(a)
        src = os.path.join(areas.ROOT, "data", a)
        for name in sorted(os.listdir(src)):
            if not name.endswith(".geojson"):
                continue
            with open(os.path.join(src, name)) as fh:
                feats = json.load(fh)["features"]
            keep = found.setdefault(name, {})
            for f in feats:
                g = f.get("geometry")
                if not g or not g.get("coordinates"):
                    continue
                pts = list(points(g["coordinates"]))
                if min(p[0] for p in pts) <= e and max(p[0] for p in pts) >= w and min(p[1] for p in pts) <= n and max(p[1] for p in pts) >= s:
                    keep[json.dumps([g, f.get("properties", {}).get("name")])] = f       # a line two areas both hold is drawn once
    if "tax_lots.geojson" in found:
        found["tax_lots_fitted.geojson"] = found["tax_lots.geojson"]       # as the counties drew them: not fitted here
    for name, feats in found.items():
        with open(os.path.join(folder, name), "w") as fh:
            json.dump({"type": "FeatureCollection", "features": list(feats.values())}, fh)
    areas.DATA, areas.AREA = folder, "+".join(used)
    return used


def closed_note(p):
    """BLM's own limit on a route, short enough to print beside it."""
    return re.sub(r"^BLM: ", "", p.get("note") or "")
