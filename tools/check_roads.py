#!/usr/bin/env python3
"""Look for orphaned roads and trails in the built layers: groups of lines joined to nothing else,
and ends that stop a little short of another line. Run it after build_layers.py.

    python3 tools/check_roads.py            the whole map
    python3 tools/check_roads.py --miles 3  only within 1.5 miles each way of the town point

A dead end can be real, so this is a list to look at against the photo, not a pass or fail.
Needs numpy, scipy and pyproj.
"""
import argparse
import json
import os

import numpy as np
from scipy.spatial import cKDTree

import grid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOWN = (-118.4175, 44.8097)
BOX = (-118.8321, 44.5136, -118.0041, 45.1030)   # the area the road data was fetched for
MEET, SHORT = 8.0, 60.0          # metres: ends this close are joined; ends this close but not joined are suspect


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--miles", type=float, default=0, help="side of the square to check, 0 for everything")
    ap.add_argument("--list", type=int, default=25, help="how many of each kind to print")
    a = ap.parse_args()
    cx, cy = grid.plain(*TOWN)
    half = a.miles * 1609.34 / 2 if a.miles else 1e9
    segs = []
    for name in ("roads_added", "mvum_roads", "mvum_trails", "trails"):
        with open(os.path.join(ROOT, "layers", name + ".json")) as f:
            for ft in json.load(f)["features"]:
                g = ft["geometry"]
                for c in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]):
                    c = np.array(c, float)
                    e, n = grid.to_utm.transform(c[:, 0], c[:, 1])
                    p = ft["properties"]
                    segs.append((name, str(p.get("name") or p.get("id") or ""), np.c_[e - cx, n - cy]))

    def dense(p, step=5.0):
        out = []
        for u, v in zip(p, p[1:]):
            k = max(1, int(np.hypot(*(v - u)) / step))
            out.append(u + (v - u) * np.arange(k)[:, None] / k)
        return np.concatenate(out + [p[-1:]])

    pts = [dense(p) for _, _, p in segs]
    own = np.concatenate([np.full(len(d), i) for i, d in enumerate(pts)])
    P = np.concatenate(pts)
    tree = cKDTree(P)
    parent = list(range(len(segs)))

    def top(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    where = lambda q: "%.5f, %.5f" % tuple(grid.to_geo.transform(q[0] + cx, q[1] + cy))[::-1]
    short = []
    for i, (name, label, p) in enumerate(segs):
        for end in (p[0], p[-1]):
            near = [k for k in tree.query_ball_point(end, SHORT) if own[k] != i]
            d = min((float(np.hypot(*(P[k] - end))) for k in near), default=1e9)
            if d < MEET:
                for k in near:
                    if np.hypot(*(P[k] - end)) < MEET:
                        parent[top(i)] = top(int(own[k]))
            elif d < SHORT and (abs(end) < half).all():
                short.append((d, name, label, where(end)))
    for u, v in tree.query_pairs(4.0, output_type="ndarray"):      # lines that cross or touch mid-way join too
        if own[u] != own[v]:
            parent[top(int(own[u]))] = top(int(own[v]))
    groups = {}
    for i in range(len(segs)):
        groups.setdefault(top(i), []).append(i)
    biggest = max(map(len, groups.values()))
    alone, off = [], []
    w, s_ = grid.to_utm.transform(BOX[0], BOX[1])
    e, n_ = grid.to_utm.transform(BOX[2], BOX[3])
    lo, hi = np.array([w - cx, s_ - cy]), np.array([e - cx, n_ - cy])
    for ids in groups.values():
        mid = np.concatenate([segs[i][2] for i in ids]).mean(0)
        if len(ids) < biggest and (abs(mid) < half).all():
            length = sum(np.hypot(*np.diff(segs[i][2], axis=0).T).sum() for i in ids)
            every = np.concatenate([segs[i][2] for i in ids])
            if ((every < lo + 400) | (every > hi - 400)).any():
                off.append(length)        # it leaves the area the data covers, so it may well join out there
            else:
                alone.append((length, sorted({segs[i][1] for i in ids if segs[i][1]})[:3], where(mid)))
    print(f"{len(segs)} lines. Groups joined to nothing else: {len(alone)}, "
          f"{sum(x[0] for x in alone) / 1609.34:.0f} miles of line in them "
          f"({sum(x[0] >= 1000 for x in alone)} of them over 1 km). "
          f"Not counted: {len(off)} groups that run off the edge of the data ({sum(off) / 1609.34:.0f} miles).")
    for x in sorted(alone, reverse=True)[:a.list]:
        print("  %6.0f m  %s  near %s" % (x[0], ", ".join(x[1]) or "(no name)", x[2]))
    print(f"Ends that stop {MEET:.0f} to {SHORT:.0f} m short of another line: {len(short)}")
    for x in sorted(short)[:a.list]:
        print("  %4.0f m  %s %s  at %s" % x)


if __name__ == "__main__":
    main()
