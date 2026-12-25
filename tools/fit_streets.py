#!/usr/bin/env python3
"""Move the town's street lines onto the roads seen in the satellite photo.

OpenStreetMap's streets sit up to about 15 feet off the photo. Each street is compared with the
photo every few metres: a road shows as a pale, gray band, and the line is moved sideways onto its
middle. Streets that meet stay joined. Run this before fit_lots.py.

    pip install numpy scipy pillow pyproj
    python3 tools/fit_streets.py      ->  data/streets_fitted.geojson
"""
import io
import json
import math
import os
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image
from pyproj import Transformer
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import lsqr

import roads

TOWN = (-118.4175, 44.8097)
BOX = (-640, -600, 440, 660)            # metres east/north of the town point
G = 0.3                                 # photo pixel, metres
STEP, REACH = 5.0, 8.0                  # sample spacing and farthest sideways search, metres
SERVICE = ("https://imagery.oregonexplorer.info/arcgis/rest/services/OSIP_2024/OSIP_2024_WM/"
           "ImageServer/exportImage?")
to_utm = Transformer.from_crs(4326, 26911, always_xy=True)
to_geo = Transformer.from_crs(26911, 4326, always_xy=True)
cx, cy = to_utm.transform(*TOWN)
CACHE = os.path.expanduser("~/.cache/backroad-country-maps")


def photo():
    size = 180.0
    n = int(size / G)
    cols, rows = int((BOX[2] - BOX[0]) / size), int((BOX[3] - BOX[1]) / size)

    def one(c):
        x, y = cx + BOX[0] + c[0] * size, cy + BOX[3] - (c[1] + 1) * size
        path = os.path.join(CACHE, f"town_{x:.1f}_{y:.1f}_{n}.png")
        if not os.path.exists(path):
            q = dict(bbox=f"{x},{y},{x + size},{y + size}", bboxSR=26911, imageSR=26911, size=f"{n},{n}",
                     format="png", f="image")
            for k in range(4):
                try:
                    data = urllib.request.urlopen(SERVICE + urllib.parse.urlencode(q), timeout=60).read()
                    Image.open(io.BytesIO(data)).load()
                    break
                except Exception:
                    if k == 3:
                        raise
            os.makedirs(CACHE, exist_ok=True)
            with open(path, "wb") as f:
                f.write(data)
        return c, Image.open(path).convert("RGB")

    im = Image.new("RGB", (cols * n, rows * n))
    with ThreadPoolExecutor(5) as pool:
        for (i, j), t in pool.map(one, [(i, j) for i in range(cols) for j in range(rows)]):
            im.paste(t, (i * n, j * n))
    return im


def town_streets():
    """Every street or main road line inside the box, as metres from the town point."""
    out = []
    for f in roads.load("osm_names"):
        p = f["properties"]
        if p["kind"] != "main" and not (p["kind"] == "street" and roads.STREET.search(p.get("name") or "")):
            continue
        pts = [np.array(to_utm.transform(*c[:2])) - (cx, cy) for c in f["geometry"]["coordinates"]]
        if any(BOX[0] + 15 < q[0] < BOX[2] - 15 and BOX[1] + 15 < q[1] < BOX[3] - 15 for q in pts):
            out.append((f, pts))
    return out


def main():
    a = np.asarray(photo(), float)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    dark = a.mean(2) < 118               # trees and their shadows say nothing about where the road is
    # gravel and worn asphalt: bright, and gray rather than green or tan
    score = ((r + g + b) / 3 - 1.6 * (np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)))
    seen = gaussian_filter((~dark).astype(float), 1.5)
    score = np.where(seen > 0.1, gaussian_filter(np.where(dark, 0, score), 1.5) / np.maximum(seen, 0.1),
                     np.median(score[~dark]))

    def at(x, y):
        return map_coordinates(score, [(BOX[3] - y) / G, (x - BOX[0]) / G], order=1, mode="nearest")

    streets = town_streets()
    node, where = {}, []

    def nid(q):
        k = (round(q[0], 1), round(q[1], 1))
        if k not in node:
            node[k] = len(where)
            where.append(q)
        return node[k]

    chains, offs = [], np.arange(-REACH, REACH + 0.01, 0.4)
    A, B, V = [], [], []                          # rows: normal . move = offset
    rows = 0

    def add(entries, value, w):
        nonlocal rows
        for col, v in entries:
            A.append((rows, col, v * w))
        B.append(value * w)
        rows += 1

    for f, pts in streets:
        dense = []
        for p, q in zip(pts, pts[1:]):
            k = max(1, int(np.hypot(*(q - p)) / STEP))
            dense += [p + (q - p) * i / k for i in range(k)]
        dense.append(pts[-1])
        ids = [nid(q) for q in dense]
        chains.append((f, ids))
        d = np.array(dense)
        t = np.gradient(d, axis=0)
        t /= np.hypot(*t.T)[:, None] + 1e-9
        nrm = np.c_[-t[:, 1], t[:, 0]]
        lane = np.arange(-7.5, 7.6, 0.5)
        shape = np.where(abs(lane) <= 2.4, 1 / 11, np.where(abs(lane) >= 4, -1 / 16, 0))
        o = offs[:, None] + lane[None]
        val = np.array([(at(q[0] + o * m[0], q[1] + o * m[1]) * shape).sum(1) for q, m in zip(d, nrm)])
        val = gaussian_filter(np.clip(val, -40, 40), (1.5, 0))
        # best smooth path of sideways offsets along the street
        cost = -val + 0.04 * offs ** 2
        jump = 14 * (offs[:, None] - offs[None]) ** 2
        best, back = cost[0], []
        for c in cost[1:]:
            m = best[None] + jump
            back.append(m.argmin(1))
            best = m.min(1) + c
        k = int(best.argmin())
        path = [k]
        for bk in reversed(back):
            k = int(bk[k])
            path.append(k)
        path = path[::-1]
        for i, k, m, v in zip(ids, path, nrm, val):
            if f["properties"]["kind"] == "main":      # paved, already right, and its shoulder looks like gravel
                add([(2 * i, m[0]), (2 * i + 1, m[1])], 0, 2.0)
            else:
                add([(2 * i, m[0]), (2 * i + 1, m[1])], offs[k], 2 * min(1.0, max(0.05, v[k] / 15)))
        for i, j in zip(ids, ids[1:]):            # neighbours move together, more so along the line
            for c in (0, 1):
                add([(2 * i + c, 1), (2 * j + c, -1)], 0, 1.5)
        for i in ids:
            for c in (0, 1):
                add([(2 * i + c, 1)], 0, 0.03)
    rr, cc, vv = zip(*A)
    move = lsqr(coo_matrix((vv, (rr, cc)), (rows, 2 * len(where))).tocsr(), np.array(B))[0].reshape(-1, 2)

    # fade to no change at the edge of the box, so lines leave town where they were
    def new(i):
        q = where[i]
        edge = min(q[0] - BOX[0], BOX[2] - q[0], q[1] - BOX[1], BOX[3] - q[1]) - 10
        return q + move[i] * min(1.0, max(0.0, edge / 60))

    out = []
    for f, ids in chains:
        xy = [new(i) for i in ids]
        c = [[round(v, 7) for v in to_geo.transform(cx + q[0], cy + q[1])] for q in xy]
        out.append({"type": "Feature", "properties": {"of": roads.line_id(f)},
                    "geometry": {"type": "LineString", "coordinates": c}})
    with open(os.path.join(roads.ROOT, "data", "streets_fitted.geojson"), "w") as fh:
        json.dump({"type": "FeatureCollection", "features": out}, fh, separators=(",", ":"))
    m = np.hypot(*move.T) / 0.3048
    print(f"{len(out)} street lines moved onto the photo: typical {np.median(m):.0f} ft, largest {m.max():.0f} ft")


if __name__ == "__main__":
    main()
