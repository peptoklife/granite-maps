#!/usr/bin/env python3
"""Fit the county lot lines to the ground in the town of Granite.

The county's lines sit tens of feet off the photo in town. Each county map sheet has its own error,
and it is not only a shift: there is some stretch and turn too. Streets run through the gaps between
lots, so each sheet is moved, stretched and turned until the roads seen in the photo (see
fit_streets.py) run down the middle of the gaps. Outside town the change fades to nothing, because
there is nothing to fit against. Lines remain approximate and are not a survey.
data/tax_lots.geojson stays as the county made it.

    pip install numpy scipy pillow pyproj
    python3 tools/fit_streets.py && python3 tools/fit_lots.py      ->  data/tax_lots_fitted.geojson
"""
import json
import math
import os
import sys

import numpy as np
from pyproj import Transformer

import roads

FT = 0.3048
TOWN = (-118.4175, 44.8097)
HALF, FADE = 750.0, 150.0
NODE, SPREAD = 90.0, 70.0            # spacing and reach of the small local corrections, metres
to_utm = Transformer.from_crs(4326, 26911, always_xy=True)
to_geo = Transformer.from_crs(26911, 4326, always_xy=True)
cx, cy = to_utm.transform(*TOWN)


def xy(c):
    e, n = to_utm.transform(c[0], c[1])
    return e - cx, n - cy


def acres(r):
    return abs(sum(r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1] for i in range(len(r)))) / 2 / 4046.86


def main():
    feats = roads.load("tax_lots")
    def sliver(f):
        r = [xy(c) for c in f["geometry"]["coordinates"][0]]
        return acres(r) * 4046.86 * 2 < 2.5 * sum(math.dist(a, b) for a, b in zip(r, r[1:]))

    # not the county's ROADS outlines, nor the few-foot slivers where two county sheets meet badly
    keep = [f for f in feats if f["properties"]["lot"].isdigit() and not sliver(f)]
    E0, E1, sheet = [], [], []
    names = {}
    for f in keep:
        r = [xy(c) for c in f["geometry"]["coordinates"][0]]
        if acres(r) < 8 and all(abs(x) < HALF and abs(y) < HALF for x, y in r):
            m = names.setdefault(f["properties"]["map"], len(names))
            for a, b in zip(r, r[1:]):
                k = max(1, int(math.dist(a, b) / 15))         # short pieces, so they can bend
                for i in range(k):
                    E0.append([a[0] + (b[0] - a[0]) * i / k, a[1] + (b[1] - a[1]) * i / k])
                    E1.append([a[0] + (b[0] - a[0]) * (i + 1) / k, a[1] + (b[1] - a[1]) * (i + 1) / k])
                    sheet.append(m)
    E0, E1, sheet = np.array(E0), np.array(E1), np.array(sheet)

    P, N = [], []
    for f in roads.streets():
        q = np.array([xy(c) for c in f["geometry"]["coordinates"]])
        for a, b in zip(q, q[1:]):
            L = np.hypot(*(b - a))
            if L < 0.5:
                continue
            for i in range(max(1, int(L / 5))):
                p = a + (b - a) * (i + 0.5) / max(1, int(L / 5))
                if (abs(p) < HALF).all():
                    P.append(p)
                    N.append([-(b - a)[1] / L, (b - a)[0] / L])
    P, N = np.array(P), np.array(N)

    grid = np.array([(x, y) for x in np.arange(-HALF, HALF + 1, NODE) for y in np.arange(-HALF, HALF + 1, NODE)
                     if np.hypot(*(P - (x, y)).T).min() < 60])
    K = len(names)
    per = 3 + len(grid)                                       # shift, stretch/turn, local corrections

    def basis(q):
        q = np.atleast_2d(q)
        d2 = ((q[:, None] - grid[None]) ** 2).sum(2)
        return np.c_[np.ones(len(q)), q / 300, np.exp(-d2 / (2 * SPREAD ** 2))]

    theta = np.zeros((K, per, 2))

    def moved(q, m):
        return q + np.einsum("ij,ijk->ik", basis(q), theta[m])

    def rays():
        """From each road point look both ways: which lot edge is met first, and how far off?"""
        a, b = moved(E0, sheet), moved(E1, sheet)
        out = []
        for p, n in zip(P, N):
            t = np.array([n[1], -n[0]])
            ua, ub, va, vb = (a - p) @ t, (b - p) @ t, (a - p) @ n, (b - p) @ n
            hit = (ua * ub <= 0) & (abs(ub - ua) > 6 * abs(vb - va)) & (abs(ub - ua) > 1e-6)
            if not hit.any():
                continue
            h = np.flatnonzero(hit)
            w = ua[h] / (ua[h] - ub[h])
            v = va[h] + (vb[h] - va[h]) * w
            # county gaps between lots are 40 to 80 feet; the road may start inside a lot by mistake
            order = h[np.argsort(v)]
            v = np.sort(v)
            best = None
            for i in range(len(v) - 1):
                gap, mid = v[i + 1] - v[i], (v[i + 1] + v[i]) / 2
                if 11 < gap < 27 and (best is None or abs(mid) < abs(best[0])):
                    best = (mid, gap, order[i], order[i + 1])
            if best and abs(best[0]) < 12:
                out.append((p, n, *best))
        return out

    # Fences seen in the photo, measured by hand, say how far a county line must move. They sit in
    # people's yards, so the list stays on the owner's computer and out of this public repository.
    ties, path = [], os.path.join(roads.ROOT, "private", "lot_ties.json")
    if os.path.exists(path):
        with open(path) as fh:
            ties = [t for t in json.load(fh)["ties"] if t["sheet"] in names]
    else:
        print("no fence measurements here: the town sheets may settle a few feet to tens of feet off")

    # start: the one shift per sheet that puts most road points in the middle of a gap
    # (never more than 10 metres each way: farther than that is the next street or alley, not this one)
    steps = np.arange(-10, 10.1, 1.0)
    for m in range(K):
        mine = [t for t in ties if names[t["sheet"]] == m]
        if mine:
            for c in (0, 1):
                v = [t["move"][c] for t in mine if t["move"][c] is not None]
                theta[m, 0, c] = np.mean(v) if v else 0
            continue
        near = np.array([np.hypot(*((E0[sheet == m] + E1[sheet == m]) / 2 - p).T).min() < 22 for p in P])
        if near.sum() < 15:
            continue
        a, b, pp, nn = E0[sheet == m], E1[sheet == m], P[near], N[near]
        ab = b - a
        score = {}
        for e in steps:
            for n in steps:
                q = pp - (e, n)
                s = np.clip(((q[:, None] - a[None]) * ab[None]).sum(2) / (ab ** 2).sum(1)[None], 0, 1)
                d = np.hypot(*np.moveaxis(q[:, None] - a[None] - s[..., None] * ab[None], 2, 0)).min(1)
                score[(e, n)] = np.minimum(d, 8).mean() - 0.0012 * (e * e + n * n)
        theta[m, 0] = max(score, key=score.get)

    def solve(start, rounds):
        nonlocal theta
        theta = start.copy()
        for step in range(rounds):
            rs = rays()
            R, y = [], []
            for p, n, mid, gap, i, j in rs:
                row = np.zeros((K, per, 2))
                for e in (i, j):
                    q = (E0[e] + E1[e]) / 2
                    row[sheet[e]] += 0.5 * basis(q)[0][:, None] * n[None]
                now = (row * theta).sum()
                w = 1 / (1 + (mid / 2.0) ** 2)                # points that disagree count for less
                R.append(row.ravel() * w)
                y.append((now - mid) * w)
            for t in ties:
                for c in (0, 1):
                    if t["move"][c] is not None:
                        row = np.zeros((K, per, 2))
                        row[names[t["sheet"]], :, c] = basis(np.array(t["at"], float))[0]
                        R.append(row.ravel() * 4)
                        y.append(t["move"][c] * 4)
            reg = np.zeros((K, per, 2))
            reg[:, 0], reg[:, 1:3], reg[:, 3:] = 0.02, 0.7, 1.6
            A = np.r_[np.array(R), np.diag(reg.ravel())]
            new = np.linalg.lstsq(A, np.r_[np.array(y), np.zeros(reg.size)], rcond=None)[0].reshape(K, per, 2)
            theta = 0.4 * theta + 0.6 * new
        rs = rays()
        return theta.copy(), rs, sum(1 / (1 + (r[2] / 2.0) ** 2) for r in rs)

    # Try several starting places for each sheet and keep the one where most road points fit.
    # A wrong start can settle one alley over, and then fewer roads run down the gaps.
    best = solve(theta, 6)
    for m in range(K):
        if not (abs(theta[m]) > 0).any() or any(names[t["sheet"]] == m for t in ties):
            continue
        for e in (-8, 0):
            for n in (-6, 0, 6):
                t = best[0].copy()
                t[m] = 0
                t[m, 0] = (e, n)
                got = solve(t, 6)
                if got[2] > best[2]:
                    best = got
                if "-v" in sys.argv:
                    print("  try", [k for k, v in names.items() if v == m][0], (e, n), f"score {got[2]:.0f}")
    theta, rs, score = solve(best[0], 10)

    used = np.array([[(sheet[r[4]] == m) or (sheet[r[5]] == m) for r in rs] for m in range(K)])
    rp = np.array([r[0] for r in rs])
    good = [m for m in range(K) if used[m].sum() >= 12]

    def move(q, name):
        d = np.hypot(*(rp - q).T).min()
        fade = min(1.0, max(0.0, 1 - (d - 90) / FADE))
        if fade <= 0:
            return np.zeros(2)
        B = basis(q)[0]
        if names.get(name, -1) in good:
            return B @ theta[names[name]] * fade
        w = np.array([np.exp(-(np.hypot(*(rp[used[m]] - q).T).min() / 40) ** 2) + 1e-9 for m in good])
        return sum(k * (B @ theta[m]) for k, m in zip(w, good)) / w.sum() * fade

    ea = ab = None

    def snap(q, name):
        """Land around town shares its edge with the town lots, so it must follow them, not run beside them."""
        if ea is None or names.get(name, -1) in good:
            return q
        s = np.clip(((q - ea) * ab).sum(1) / (ab ** 2).sum(1), 0, 1)
        on = ea + s[:, None] * ab
        d = np.hypot(*(on - q).T)
        return on[d.argmin()] if d.min() < 5 else q

    def fit_ring(ring, name):
        """Extra points on long edges, so an edge bends with the ground instead of cutting across."""
        res = []
        for c, d in zip(ring, ring[1:] + ring[-1:]):
            a, b = np.array(xy(c)), np.array(xy(d))
            inside = (np.minimum(a, b) < HALF + 300).all() and (np.maximum(a, b) > -HALF - 300).all()
            k = min(80, max(1, int(np.hypot(*(b - a)) / 30))) if inside else 1
            for i in range(k):
                q = a + (b - a) * i / k
                if (abs(q) < HALF + 300).all():
                    q = snap(q + move(q, name), name)
                    res.append([round(v, 7) for v in to_geo.transform(q[0] + cx, q[1] + cy)])
                elif i == 0:
                    res.append(c)
        return res

    done = {}
    for first_pass in (True, False):              # town lots first, then the land that must follow their edges
        for i, f in enumerate(keep):
            if (names.get(f["properties"]["map"], -1) in good) == first_pass:
                done[i] = [fit_ring(r, f["properties"]["map"]) for r in f["geometry"]["coordinates"]]
        if first_pass:
            rings = [np.array([xy(c) for c in r]) for v in done.values() for r in v]
            ea = np.concatenate([r[:-1] for r in rings])
            ab = np.concatenate([np.diff(r, axis=0) for r in rings])
            ok = (ab ** 2).sum(1) > 0
            ea, ab = ea[ok], ab[ok]
    out = [{"type": "Feature", "properties": {"private": f["properties"]["private"]},
            "geometry": {"type": "Polygon", "coordinates": done[i]}} for i, f in enumerate(keep)]
    with open(os.path.join(roads.ROOT, "data", "tax_lots_fitted.geojson"), "w") as fh:
        json.dump({"type": "FeatureCollection", "features": out}, fh, separators=(",", ":"))

    off = np.array([abs(r[2]) for r in rs]) / FT
    print(f"{len(rs)} of {len(P)} road points sit in a gap between lots; from the gap's middle: typical "
          f"{np.median(off):.1f} ft, 9 in 10 within {np.percentile(off, 90):.1f} ft")
    if ties:
        miss = []
        for t in ties:
            q = np.array(t["at"], float)
            got = moved(q[None], np.array([names[t["sheet"]]]))[0] - q
            miss += [abs(g - w) / FT for g, w in zip(got, t["move"]) if w is not None]
        print(f"fences: {len(miss)} measurements, typical miss {np.median(miss):.1f} ft, largest {max(miss):.1f} ft")
    for name, m in names.items():
        if m in good:
            q = rp[used[m]].mean(0)
            s = basis(q)[0] @ theta[m] / FT
            L = theta[m, 1:3] / 300
            print(f"  sheet {name}: east {s[0]:+.0f} ft, north {s[1]:+.0f} ft, stretch {100 * L[0, 0]:+.1f}% e-w "
                  f"{100 * L[1, 1]:+.1f}% n-s, turn {math.degrees((L[0, 1] - L[1, 0]) / 2):+.2f} deg, {used[m].sum()} points")


if __name__ == "__main__":
    main()
