#!/usr/bin/env python3
"""Copy BLM's difficulty rating (Easiest, More Difficult, Most Difficult) onto the trails an area already has.

BLM rates the trails of its off-highway vehicle areas (Virtue Flat near Baker City, for one) in the comments
field of its trail inventory. Run with AREA=<id> after fetch_trails.py, then build_layers.py."""
import collections
import json
import os

import areas
import fetch_roads

BLM = "https://gis.blm.gov/orarcgis/rest/services/Facility/BLM_OR_GTRN_PUB_Trails/MapServer/0"
RATINGS = ("Easiest", "More Difficult", "Most Difficult")


def cells(line):
    out = []
    for a, b in zip(line, line[1:]):                 # a point every 10 m or so, in about 25 m squares
        n = max(1, int(max(abs(b[0] - a[0]) * 80000, abs(b[1] - a[1]) * 111000) / 10))
        out += [(round((a[0] + (b[0] - a[0]) * i / n) * 3200), round((a[1] + (b[1] - a[1]) * i / n) * 4400)) for i in range(n + 1)]
    return out


def main():
    rated = {}
    for f in fetch_roads.arcgis(BLM, 0.25):
        note = (f["properties"].get("COMMENTS") or "").strip()
        rating = next((r for r in RATINGS[::-1] if note.startswith(r)), None)
        g = f.get("geometry")
        if rating and g:
            for line in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]):
                for c in cells(line):
                    rated[c] = rating
    path = os.path.join(areas.DATA, "trails.geojson")
    with open(path) as fh:
        d = json.load(fh)
    count = collections.Counter()
    for f in d["features"]:
        votes = []                                   # one vote for each point of the trail that lies on a rated BLM trail
        pts = cells(f["geometry"]["coordinates"])
        for a, b in pts:
            near = [rated[(a + i, b + j)] for i in (-1, 0, 1) for j in (-1, 0, 1) if (a + i, b + j) in rated]
            if near:
                votes.append(collections.Counter(near).most_common(1)[0][0])
        f["properties"].pop("rating", None)
        if len(votes) >= 0.6 * len(pts):
            f["properties"]["rating"] = collections.Counter(votes).most_common(1)[0][0]
            count[f["properties"]["rating"]] += 1
    with open(path, "w") as fh:
        json.dump(d, fh)
    print("rated:", dict(count))


if __name__ == "__main__":
    main()
