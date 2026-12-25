"""Granite's buildings as solid shapes for the 3D view -> layers/granite/buildings.json

Outlines: USA Structures (FEMA and Oak Ridge National Laboratory, CC BY 4.0: keep the credit).
Heights: the state's lidar, 3 ft pixels (DOGAMI; flown over Granite in 2020). Nothing is guessed: an outline with no
roof in the lidar is left out, and so is one hidden by trees.
Roof color: the middle color of the 2024 photo inside the outline. No names, addresses or uses are read or kept.

MapLibre draws only flat-topped blocks, so a pitched roof is a stack of thin slabs, each narrower than the one below.
It seats a block on the ground under the block's middle, so every slab of a part shares that middle, and heights are
measured from the lidar ground at the same point.
Run: python3 tools/fetch_buildings.py
"""
import io
import json
import os

import urllib.parse
import urllib.request

import numpy as np
from PIL import Image, ImageDraw

import fit_lots
from fit_streets import SERVICE as PHOTO_SERVER
from grid import plain, to_geo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIDAR = "https://gis.dogami.oregon.gov/arcgis/rest/services/lidar/%s_MODEL_MOSAIC/ImageServer/exportImage?"
CACHE = os.path.expanduser("~/.cache/backroad-country-maps/lidar_%s.tif")
H = 700                          # half the side of the lidar square, metres
FT = 0.3048
OFF_LIDAR = (1.0, 3.0)           # the outlines sit this far off the lidar roofs (best match over all of them)
STEP = 0.3                       # thickness of a roof slab, metres
LOW = 1.8                        # lower than this is not a building (or is gone)
cx, cy = plain(*fit_lots.TOWN)


def lidar(kind):
    path = CACHE % kind.lower()
    if not os.path.exists(path):
        q = {"bbox": f"{cx - H},{cy - H},{cx + H},{cy + H}", "bboxSR": 26911, "imageSR": 26911, "size": f"{2 * H},{2 * H}",
             "format": "tiff", "pixelType": "F32", "interpolation": "RSP_BilinearInterpolation", "f": "image"}
        with urllib.request.urlopen(LIDAR % kind + urllib.parse.urlencode(q), timeout=90) as r:
            b = r.read()
        a = np.array(Image.open(io.BytesIO(b)))
        if a.shape != (2 * H, 2 * H) or not 4000 < np.median(a) < 6000:
            raise SystemExit("the lidar service sent something else than heights: try again later")
        with open(path, "wb") as f:
            f.write(b)
    return np.array(Image.open(path)) * FT


def photo():
    """The town photo at 0.5 m, kept beside the lidar."""
    path = CACHE % "photo"
    if not os.path.exists(path):
        q = {"bbox": f"{cx - H},{cy - H},{cx + H},{cy + H}", "bboxSR": 26911, "imageSR": 26911, "size": f"{2 * H},{2 * H}",
             "format": "png", "f": "image"}
        with urllib.request.urlopen(PHOTO_SERVER + urllib.parse.urlencode(q), timeout=90) as r:
            b = r.read()
        with open(path, "wb") as f:
            f.write(b)
    return np.array(Image.open(path).convert("RGB")).astype(float)


def sample(img, p, off):
    """Values at points given in metres from the town point, on the outlines' own footing."""
    c = np.round(p[:, 0] + off[0] + H - 0.5).astype(int)
    r = np.round(H - p[:, 1] - off[1] - 0.5).astype(int)
    return img[np.clip(r, 0, 2 * H - 1), np.clip(c, 0, 2 * H - 1)]


def rectangles(ring):
    """Split an outline of right angles into rectangles: (axis, x0, x1, y0, y1) in the outline's own turned axes."""
    d = np.diff(ring, axis=0)
    a, b = d[np.hypot(*d.T).argmax()] / np.hypot(*d.T).max()
    turn = np.array([[a, b], [-b, a]])           # to the building's axes
    q = ring @ turn.T

    def lines(v):
        out = []
        for x in np.sort(v):
            if not out or x - out[-1][-1] > 0.6:
                out.append([x])
            else:
                out[-1].append(x)
        return [float(np.mean(g)) for g in out]
    xs, ys = lines(q[:, 0]), lines(q[:, 1])
    full = np.array([[fit_lots.inside(((x0 + x1) / 2, (y0 + y1) / 2), q) for x0, x1 in zip(xs, xs[1:])]
                     for y0, y1 in zip(ys, ys[1:])])
    out = []
    while full.any():                            # the biggest rectangle first
        best = None
        for i in range(full.shape[0]):
            for j in range(full.shape[1]):
                for k in range(i, full.shape[0]):
                    for m in range(j, full.shape[1]):
                        if full[i:k + 1, j:m + 1].all():
                            size = (xs[m + 1] - xs[j]) * (ys[k + 1] - ys[i])
                            if best is None or size > best[0]:
                                best = (size, i, k, j, m)
        _, i, k, j, m = best
        full[i:k + 1, j:m + 1] = False
        out.append((xs[j], xs[m + 1], ys[i], ys[k + 1]))
    return turn, out


def robust(A, z):
    """Least squares that lets a tree or a chimney be wrong. Returns the fit and the middling miss."""
    w = np.ones(len(z))
    for _ in range(25):
        s = np.linalg.lstsq(A * w[:, None], z * w, rcond=None)[0]
        miss = np.abs(A @ s - z)
        w = 1 / np.sqrt(np.maximum(miss, 0.1))
    return s, float(np.mean(np.minimum(miss, 1.5)))


def roof(turn, box, top, ground):
    """Flat, or a ridge along either axis: whichever the lidar shows. Heights above the ground at the middle."""
    x0, x1, y0, y1 = box
    X, Y = np.meshgrid(np.arange(x0 + 0.7, x1 - 0.69, 0.5), np.arange(y0 + 0.7, y1 - 0.69, 0.5))
    if X.size < 6:
        return None
    p = np.c_[X.ravel(), Y.ravel()]
    mid = np.array([[(x0 + x1) / 2, (y0 + y1) / 2]]) @ turn
    base = float(sample(ground, mid, OFF_LIDAR)[0])
    z, here = sample(top, p @ turn, OFF_LIDAR) - base, sample(top - ground, p @ turn, OFF_LIDAR)
    ok = (here > LOW) & (here < 12)              # ground and trees are not roof
    if ok.sum() < 6 or ok.mean() < 0.5:
        return None
    p, z = p[ok], z[ok]
    one = np.ones(len(z))
    s, miss = robust(one[:, None], z)
    best = {"miss": miss, "eave": s[0], "ridge": s[0], "axis": None}
    for axis, lo, hi in ((0, y0, y1), (1, x0, x1)):         # axis 0: the ridge runs along x
        t = 1 - np.abs(p[:, 1 - axis] - (lo + hi) / 2) / ((hi - lo) / 2)
        s, miss = robust(np.c_[one, t], z)
        rise = s[1]
        if rise > 0.6 and rise / ((hi - lo) / 2) < 2 and miss < best["miss"] * (0.8 if best["axis"] is None else 1):
            best = {"miss": miss, "eave": s[0], "ridge": s[0] + rise, "axis": axis}
    if best["ridge"] < LOW or best["miss"] > 1.1:           # rough all over: branches, not a roof
        return None
    best["eave"] = max(1.2, best["eave"])
    best["ridge"] = max(best["ridge"], best["eave"])
    return best


def color(img, ring):
    lo, hi = ring.min(0), ring.max(0)
    X, Y = np.meshgrid(np.arange(lo[0], hi[0], 0.7), np.arange(lo[1], hi[1], 0.7))
    p = np.c_[X.ravel(), Y.ravel()]
    p = p[[fit_lots.inside(q, ring) for q in p]]
    c = np.median(sample(img, p, fit_lots.PHOTO), axis=0)
    c = c.mean() + (c - c.mean()) * 1.3          # the photo is hazy and the map shades the slabs
    return "#%02x%02x%02x" % tuple(int(v) for v in np.clip(c * 1.08 + 6, 40, 235))


def main():
    top, ground, img = lidar("DIGITAL_SURFACE"), lidar("DIGITAL_TERRAIN"), photo()
    fit_lots.buildings()                         # fills its cache
    with open(fit_lots.CACHE) as f:
        found = json.load(f)["features"]
    feats, left, drawn, pitched, lines = [], [], 0, 0, []
    for n, f in enumerate(found):
        ring = np.array(f["geometry"]["rings"][0], float) - [cx, cy]
        turn, boxes = rectangles(ring)
        parts = [(b, roof(turn, b, top, ground)) for b in boxes]
        good = [r for _, r in parts if r]
        if not good:
            left.append(n)
            continue
        drawn += 1
        pitched += any(r["axis"] is not None for r in good)
        paint = color(img, ring)

        def block(b, low, high, what):
            c = np.array([(b[0], b[2]), (b[1], b[2]), (b[1], b[3]), (b[0], b[3]), (b[0], b[2])]) @ turn
            g = [[round(v, 7) for v in to_geo.transform(cx + e + fit_lots.PHOTO[0], cy + m + fit_lots.PHOTO[1])] for e, m in c]
            feats.append({"type": "Feature", "properties": {"b": round(low, 2), "h": round(high, 2), "c": what},
                          "geometry": {"type": "Polygon", "coordinates": [g]}})
        for b, r in parts:
            if r is None:                        # one corner under a tree: the size of a part next to it, if it is small
                size = (b[1] - b[0]) * (b[3] - b[2])
                if size > 40:
                    continue
                r = {"eave": min(g["eave"] for g in good), "axis": None}
                r["ridge"] = r["eave"]
            lines.append((n, r["eave"], r["ridge"]))
            block(b, 0, r["eave"], "wall")
            rise = r["ridge"] - r["eave"]
            if r["axis"] is None:
                block(b, r["eave"], r["eave"] + 0.15, paint)
                continue
            k = max(2, round(rise / STEP))
            for i in range(k):
                s = (i + 0.5) / k / 2 if i else 0        # how much of the width is gone on each side
                w, d = (b[1] - b[0]) * s, (b[3] - b[2]) * s
                block((b[0], b[1], b[2] + d, b[3] - d) if r["axis"] == 0 else (b[0] + w, b[1] - w, b[2], b[3]),
                      r["eave"] + rise * i / k, r["eave"] + rise * (i + 1) / k, paint)
    path = os.path.join(ROOT, "layers", "granite", "buildings.json")
    with open(path, "w") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, separators=(",", ":"))
    e, r = np.array([l[1:] for l in lines]).T
    print(f"{drawn} buildings ({pitched} with a pitched roof), {len(feats)} blocks, {os.path.getsize(path) / 1e3:.0f} KB")
    print(f"eaves {np.percentile(e, [5, 50, 95]).round(1)} m, tops {np.percentile(r, [5, 50, 95]).round(1)} m, highest {r.max():.1f} m")
    print(f"left out, no roof in the lidar: {len(left)}: {left}")


if __name__ == "__main__":
    main()
