#!/usr/bin/env python3
"""Fit the county lot lines to the ground in the town of Granite.

The county's lines sit tens of feet off the photo in town, by different amounts in different
parts. Streets run through the gaps between lots, and the street centerlines match the photo,
so each neighbourhood is moved until its streets run down the middle of the gaps. The moves
are blended smoothly and fade to nothing outside town, where there is nothing to fit against.
Lines remain approximate and are not a survey. data/tax_lots.geojson stays as the county made it.

    pip install numpy scipy pillow pyproj
    python3 tools/fit_lots.py      ->  data/tax_lots_fitted.geojson
"""
import json
import math
import os

import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from scipy.ndimage import distance_transform_edt, map_coordinates

import roads

FT = 0.3048
TOWN = (-118.4175, 44.8097)
HALF, G = 800.0, 0.5            # half width of the fitting area and pixel size, metres
WINDOW, FADE = 80.0, 120.0      # neighbourhood radius and fade distance, metres
LIMIT = 80                      # largest move tried, feet
to_utm = Transformer.from_crs(4326, 26911, always_xy=True)
to_geo = Transformer.from_crs(26911, 4326, always_xy=True)
cx, cy = to_utm.transform(*TOWN)
N = int(2 * HALF / G)


def px(c):
    e, n = to_utm.transform(c[0], c[1])
    return (e - cx + HALF) / G, (cy + HALF - n) / G


def clearance(rings):
    im = Image.new("L", (N, N))
    d = ImageDraw.Draw(im)
    for r in rings:
        d.polygon(r, fill=1)
    a = np.asarray(im)
    out, inn = distance_transform_edt(a == 0) * G / FT, distance_transform_edt(a == 1) * G / FT
    return np.where(a > 0, -np.minimum(inn, 40), np.minimum(out, 40))


def area_acres(r):
    return abs(sum(r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1] for i in range(len(r)))) / 2 * G * G / 4046.86


def main():
    feats = roads.load("tax_lots")
    lots = []
    for f in feats:
        r = [px(c) for c in f["geometry"]["coordinates"][0]]
        # big parcels include the streets themselves, so they cannot show where the gaps are
        if area_acres(r) < 4 and all(0 < u < N and 0 < v < N for u, v in r):
            lots.append(r)
    pts = []
    for f in roads.streets():
        p = [px(c) for c in f["geometry"]["coordinates"]]
        for a, b in zip(p, p[1:]):
            k = max(1, int(math.dist(a, b) / 6))
            pts += [(a[0] + (b[0] - a[0]) * i / k, a[1] + (b[1] - a[1]) * i / k) for i in range(k)]
    lot_mid = np.array([np.mean(r, 0) for r in lots])
    pts = np.array([p for p in pts if 0 < p[0] < N and 0 < p[1] < N
                    and (np.hypot(*(lot_mid - p).T) < 70 / G).sum() >= 2])
    D = clearance(lots)
    steps = np.arange(-LIMIT, LIMIT + 1, 3)
    shifts = np.array([(e, n) for e in steps for n in steps], float)
    vals = np.stack([map_coordinates(D, [pts[:, 1] + n * FT / G, pts[:, 0] - e * FT / G], order=1, mode="nearest")
                     for e, n in shifts])                                   # shifts x points
    # a small cost for distance keeps a street from pulling lots along its own direction
    cost = 0.0012 * (shifts ** 2).sum(1) ** 1.0
    nodes, moves, weight = [], [], []
    for gx in np.arange(0, N, 40 / G):
        for gy in np.arange(0, N, 40 / G):
            w = np.exp(-((pts[:, 0] - gx) ** 2 + (pts[:, 1] - gy) ** 2) * G * G / (2 * WINDOW ** 2))
            if w.sum() < 25:
                continue
            nodes.append((gx, gy))
            moves.append(shifts[((vals * w).sum(1) / w.sum() - cost).argmax()])
            weight.append(min(w.sum(), 80))
    nodes, moves, weight = np.array(nodes), np.array(moves), np.array(weight)

    def move(q):
        d2 = ((nodes - q) ** 2).sum(1) * G * G
        w = weight * np.exp(-d2 / (2 * 55.0 ** 2)) + 1e-12
        far = max(0.0, math.sqrt(d2.min()) - 40)
        fade = max(0.0, 1 - far / FADE)
        return (w[:, None] * moves).sum(0) / w.sum() * fade

    def shift_ring(ring):
        """Extra points on long edges, so an edge bends with the ground instead of cutting across."""
        out = []
        for a, b in zip(ring, ring[1:]):
            pa, pb = px(a), px(b)
            inside = any(-300 < v < N + 300 for v in (pa[0], pb[0])) and any(-300 < v < N + 300 for v in (pa[1], pb[1]))
            k = min(60, max(1, int(math.dist(pa, pb) * G / 60))) if inside else 1
            out += [[a[0] + (b[0] - a[0]) * i / k, a[1] + (b[1] - a[1]) * i / k] for i in range(k)]
        out.append(ring[-1])
        res = []
        for c in out:
            q = px(c)
            if -300 < q[0] < N + 300 and -300 < q[1] < N + 300:
                e, n = move(np.array(q))
                x, y = to_utm.transform(c[0], c[1])
                c = to_geo.transform(x + e * FT, y + n * FT)
            res.append([round(c[0], 6), round(c[1], 6)])
        return res

    out = [{"type": "Feature", "properties": {"private": f["properties"]["private"]},
            "geometry": {"type": "Polygon", "coordinates": [shift_ring(r) for r in f["geometry"]["coordinates"]]}}
           for f in feats]
    path = os.path.join(roads.ROOT, "data", "tax_lots_fitted.geojson")
    with open(path, "w") as f:
        json.dump({"type": "FeatureCollection", "features": out}, f, separators=(",", ":"))

    fitted = [[px(c) for c in shift_ring([list(to_geo.transform(cx - HALF + u * G, cy + HALF - v * G)) for u, v in r])]
              for r in lots]
    E2 = clearance(fitted)
    at = lambda A: map_coordinates(A, [pts[:, 1], pts[:, 0]], order=1, mode="nearest")
    b, a = at(D), at(E2)
    m = np.array([move(np.mean(r, 0)) for r in lots])
    print(f"street centers to nearest lot line: {b.mean():.1f} ft before, {a.mean():.1f} ft after")
    print(f"street points that fall inside a lot: {(b < 0).mean():.0%} before, {(a < 0).mean():.0%} after")
    print(f"moves in town: east {m[:, 0].min():.0f} to {m[:, 0].max():.0f} ft, north {m[:, 1].min():.0f} to "
          f"{m[:, 1].max():.0f} ft, typical {np.median(np.hypot(*m.T)):.0f} ft")


if __name__ == "__main__":
    main()
