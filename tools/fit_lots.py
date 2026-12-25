#!/usr/bin/env python3
"""Place the county lot lines on the ground in the town of Granite, without changing their size.

The county draws the lots true to scale (recorded and drawn sizes agree to about 1%), but the drawing
sits tens of feet off the photo, and by a different amount from block to block. So each street block is
moved as one stiff piece: never stretched or bent. The slack between blocks falls in the streets. A
block's place is the one where buildings stand inside single lots, streets run clear of the lots, fences
measured in the photo match, and neighboring blocks move by about the same amount. Outside town the
move fades to nothing, because there is nothing to fit against. Lines stay approximate, not a survey.
data/tax_lots.geojson stays as the county made it.

    pip install numpy scipy pillow pyproj
    python3 tools/fit_streets.py && python3 tools/fit_lots.py      ->  data/tax_lots_fitted.geojson

Building outlines: FEMA / Oak Ridge National Laboratory "USA Structures", fetched once and cached.
They are used only for fitting and are not published here.
"""
import json
import math
import os
import urllib.parse
import urllib.request

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree

import roads
from grid import plain, to_geo, to_utm

FT = 0.3048
TOWN = (-118.4175, 44.8097)
HALF = 650.0                     # town: lots this near, in metres, are fitted
AROUND = 300.0                   # small lots this much farther out are stiff blocks too, moved with their sheet
FADE = 150.0                     # beyond the last block the move fades out over this distance
TOUCH = 0.5
SLIVER = 3.0                     # county sheets meet this badly in places: closer than this is the same line
JOIN = 8.0                       # lots closer than this are one block (an alley is narrower, a street wider)
SHOULDER = 6.0                   # lots should stay this far from the middle of a street
PHOTO = (1.5, 3.0)               # the building outlines sit this far off the photo, measured over 100 roofs
TURNS = np.arange(-1.6, 1.61, 0.4)
EAST, NORTH = np.arange(-18, 4, 1.0), np.arange(-11, 7, 1.0)      # how far a whole sheet may shift, metres
G = 0.5
CACHE = os.path.expanduser("~/.cache/backroad-country-maps/town_buildings.json")
STRUCTURES = ("https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/USA_Structures_View/"
              "FeatureServer/0/query?")
cx, cy = plain(*TOWN)


def xy(ring):
    e, n = to_utm.transform(*np.array([p[:2] for p in ring], float).T)
    return np.c_[e - cx, n - cy]


def area(r):
    return abs(np.sum(r[:-1, 0] * r[1:, 1] - r[1:, 0] * r[:-1, 1])) / 2


def dense(r, step):
    out = []
    for a, b in zip(r, r[1:]):
        k = max(1, int(np.hypot(*(b - a)) / step))
        out.append(a + (b - a) * np.arange(k)[:, None] / k)
    return np.concatenate(out + [r[-1:]])


def inside(p, r):
    a, b = r[:-1], r[1:]
    up = (a[:, 1] > p[1]) != (b[:, 1] > p[1])
    with np.errstate(divide="ignore", invalid="ignore"):
        x = (b[:, 0] - a[:, 0]) * (p[1] - a[:, 1]) / (b[:, 1] - a[:, 1]) + a[:, 0]
    return bool(np.sum(up & (p[0] < x)) % 2)


def to_edge(p, ring):
    """For each point: distance to the ring's nearest edge, which edge, and how far along it."""
    a, d = ring[:-1], np.diff(ring, axis=0)
    n = np.maximum((d ** 2).sum(1), 1e-9)
    t = np.clip(((p[:, None] - a) * d).sum(2) / n, 0, 1)
    e = np.hypot(*np.moveaxis(p[:, None] - a - t[..., None] * d, 2, 0))
    k = e.argmin(1)
    i = np.arange(len(p))
    return e[i, k], k, t[i, k]


def parts(f):
    """The county sometimes packs separate lots into one shape, listed as if the others were holes."""
    rs = f["geometry"]["coordinates"]
    outer = [[rs[0]]]
    q0 = xy(rs[0])
    for r in rs[1:]:
        q = xy(r)
        if np.mean([inside(p, q0) for p in q[:-1]]) > 0.5:
            outer[0].append(r)
        else:
            outer.append([r])
    return [{"properties": f["properties"], "rings": o} for o in outer]


def buildings():
    if not os.path.exists(CACHE):
        a, b = to_geo.transform(cx - HALF, cy - HALF), to_geo.transform(cx + HALF, cy + HALF)
        q = {"where": "1=1", "geometry": f"{a[0]},{a[1]},{b[0]},{b[1]}", "geometryType": "esriGeometryEnvelope",
             "inSR": 4326, "outSR": 26911, "outFields": "OBJECTID", "f": "json"}
        with urllib.request.urlopen(STRUCTURES + urllib.parse.urlencode(q), timeout=60) as r:
            d = json.load(r)
        if not d.get("features"):
            raise SystemExit("the building service sent nothing: try again later")
        os.makedirs(os.path.dirname(CACHE), exist_ok=True)
        with open(CACHE, "w") as fh:
            json.dump(d, fh)
    with open(CACHE) as fh:
        d = json.load(fh)
    out = []
    for f in d["features"]:
        r = np.array(f["geometry"]["rings"][0], float)[:, :2] - (cx, cy) + PHOTO
        lo, hi = r.min(0), r.max(0)
        w, h = ((hi - lo) / G).astype(int) + 2
        im = Image.new("1", (int(w), int(h)))
        ImageDraw.Draw(im).polygon([tuple((p - lo) / G) for p in r], fill=1)
        y, x = np.nonzero(np.asarray(im))
        p = np.c_[x, y] * G + lo
        if len(p) > 60:                                      # sheds under 160 sq ft stand anywhere
            out.append(p)
    return out


class Block:
    """Lots that touch, kept as one stiff piece: turned about its middle, then shifted."""

    def __init__(self, ids, lots):
        self.ids, self.rings = ids, [lots[i]["xy"][0] for i in ids]
        names = [lots[i]["properties"]["map"] for i in ids]
        self.sheet = max(sorted(set(names)), key=names.count)
        p = np.concatenate(self.rings)
        self.mid, self.turn, self.shift = (p.min(0) + p.max(0)) / 2, 0.0, np.zeros(2)
        self.lo = p.min(0) - 25
        w, h = ((p.max(0) + 25 - self.lo) / G).astype(int)
        im = Image.new("I", (int(w), int(h)))
        d = ImageDraw.Draw(im)
        for k, r in enumerate(self.rings):
            d.polygon([tuple((q - self.lo) / G) for q in r], fill=k + 1)
        self.lab = np.asarray(im)
        self.gap = distance_transform_edt(self.lab == 0) * G - distance_transform_edt(self.lab > 0) * G

    def matrix(self, turn=None):
        t = math.radians(self.turn if turn is None else turn)
        return np.array([[math.cos(t), math.sin(t)], [-math.sin(t), math.cos(t)]])

    def put(self, p):
        return (p - self.mid) @ self.matrix() + self.mid + self.shift

    def look(self, p, shift):
        """Which lot each ground point falls in, and how far it is from the block."""
        q = ((p - self.mid - shift) @ self.matrix().T + self.mid - self.lo) / G
        c, r = q[:, 0].astype(int), q[:, 1].astype(int)
        h, w = self.lab.shape
        ok = (c >= 0) & (r >= 0) & (c < w) & (r < h)
        c, r = c.clip(0, w - 1), r.clip(0, h - 1)
        return np.where(ok, self.lab[r, c], 0), np.where(ok, self.gap[r, c], 25.0)


def main():
    lots = [p for f in roads.load("tax_lots") if f["properties"]["lot"].isdigit() for p in parts(f)]
    for l in lots:
        l["xy"] = [xy(r) for r in l["rings"]]
    # nor the few-foot slivers where two county sheets meet badly
    lots = [l for l in lots if area(l["xy"][0]) * 2 >= 2.5 * np.hypot(*np.diff(l["xy"][0], axis=0).T).sum()]
    town = [i for i, l in enumerate(lots) if area(l["xy"][0]) < 32000 and (abs(l["xy"][0]) < HALF + AROUND).all()]
    far = HALF + AROUND + 40 + FADE + 10                     # past this nothing moves

    pts = {i: dense(lots[i]["xy"][0], 2.0) for i in town}
    group = {i: i for i in town}

    def top(i):
        while group[i] != i:
            i = group[i]
        return i

    for k, i in enumerate(town):
        for j in town[k + 1:]:
            a, b = pts[i], pts[j]
            # lots on two county sheets are one block only if the county draws them edge to edge
            near = JOIN if lots[i]["properties"]["map"] == lots[j]["properties"]["map"] else TOUCH
            if top(i) == top(j) or (a.min(0) - JOIN > b.max(0)).any() or (b.min(0) - JOIN > a.max(0)).any():
                continue
            if min(to_edge(a, lots[j]["xy"][0])[0].min(), to_edge(b, lots[i]["xy"][0])[0].min()) < near:
                group[top(i)] = top(j)
    sets = {}
    for i in town:
        sets.setdefault(top(i), []).append(i)
    blocks = [Block(v, lots) for v in sets.values()]

    houses = buildings()
    S = np.concatenate([dense(xy(f["geometry"]["coordinates"]), 2.0) for f in roads.streets("streets")])
    S = S[(abs(S) < HALF).all(1)]

    # Fences seen in the photo, measured by hand, say how far a county line must move. They sit in
    # people's yards, so the list stays on the owner's computer and out of this public repository.
    ties, edges, path = [], [], os.path.join(roads.ROOT, "private", "lot_ties.json")
    if os.path.exists(path):
        with open(path) as fh:
            known = json.load(fh)
        ties, edges = known["ties"], known.get("edges", [])
    else:
        print("no fence measurements here: blocks may settle some feet off")
    for b in blocks:
        b.ties = []
    for t in ties:
        at = np.array(t["at"], float)
        near = [b for b in blocks if b.sheet == t["sheet"]]
        if near:
            b = min(near, key=lambda b: min(np.hypot(*(dense(r, 1.0) - at).T).min() for r in b.rings))
            b.ties.append((at, t["move"]))

    def misses(b, shift):
        out = []
        for at, mv in b.ties:
            g = (at - b.mid) @ b.matrix() + b.mid + shift - at
            out += [g[c] - mv[c] for c in (0, 1) if mv[c] is not None]
        return np.array(out)

    reach = {}
    for b in blocks:
        p = np.concatenate(b.rings)
        lo, hi = p.min(0) - 22, p.max(0) + 22
        reach[b] = ([k for k, h in enumerate(houses) if (h.mean(0) > lo).all() and (h.mean(0) < hi).all()],
                    S[((S > lo) & (S < hi)).all(1)])
    share = {}                                               # (block, building) -> largest share in one lot

    def best_share(b, k, shift):
        v, _ = b.look(houses[k], shift)
        c = np.bincount(v, minlength=2)
        return c[1:].max() / len(v)

    def cost(b, shift, pull):
        c = 0.0
        for k in reach[b][0]:
            other = max((share.get((o, k), 0) for o in blocks if o is not b), default=0)
            c += min(1 - max(best_share(b, k, shift), other), 0.4)
        st = reach[b][1]
        if len(st):
            d = b.look(st, shift)[1]
            c += 0.012 * (np.clip((SHOULDER - d) / SHOULDER, 0, 2.5) ** 2).sum()
        m = misses(b, shift)
        if len(m):
            c += 0.5 * (np.minimum(abs(m), 5) ** 2).sum() / (len(m) if pull is None else 1)     # one block, one vote
        if pull is not None:
            c += 0.008 * ((shift - pull) ** 2).sum()
        return c

    # 1. each county sheet as a whole: one turn and one shift
    thin = []
    for name in sorted({b.sheet for b in blocks}):
        mine = [b for b in blocks if b.sheet == name]
        if sum(len(reach[b][0]) for b in mine) < 20:         # too little to go by: it follows its neighbor
            thin.append(mine)
            continue
        P = np.concatenate([r for b in mine for r in b.rings])
        mid, best = (P.min(0) + P.max(0)) / 2, None
        for turn in TURNS:
            for b in mine:
                b.turn = turn
            for e in EAST:
                for n in NORTH:
                    c = sum(cost(b, (b.mid - mid) @ b.matrix() + mid + (e, n) - b.mid, None) for b in mine)
                    if best is None or c < best[0]:
                        best = (c, turn, e, n)
        for b in mine:
            b.turn = best[1]
            b.shift = (b.mid - mid) @ b.matrix() + mid + best[2:] - b.mid
            b.fitted = True
        at_limit = best[1] in (TURNS[0], TURNS[-1]) or best[2] in (EAST[0], EAST[-1]) or best[3] in (NORTH[0], NORTH[-1])
        print(f"  sheet {name}: turn {best[1]:+.1f} deg, east {best[2] / FT:+.0f} ft, north {best[3] / FT:+.0f} ft"
              + ("   AT THE EDGE OF THE SEARCH: widen it, the true place may lie beyond" if at_limit else ""))
    live = [b for b in blocks if getattr(b, "fitted", False)]
    for mine in thin:
        P = np.concatenate([r for b in mine for r in b.rings])
        # it goes with the sheet it shares the longest edge with, moved as that sheet moved there
        P = dense(P, 10.0)
        edge = {}
        for o in live:
            q = np.concatenate(o.rings)
            n = sum(np.hypot(*(q - p).T).min() < 40 for p in P)
            edge[o.sheet] = edge.get(o.sheet, 0) + n
        name = max(sorted(edge), key=edge.get)
        print(f"  sheet {mine[0].sheet}: too few buildings, moved with sheet {name}")
        with_ = [o for o in live if o.sheet == name]
        for b in mine:
            o = min(with_, key=lambda o: np.hypot(*(o.mid - b.mid)))
            b.turn = o.turn
            b.shift, b.fitted = o.put(b.mid[None])[0] - b.mid, True
    live = [b for b in blocks if getattr(b, "fitted", False)]
    first = {b: b.shift.copy() for b in live}

    # 2. then each block by itself, held near its neighbors
    def refresh(b):
        for k in reach[b][0]:
            share[(b, k)] = best_share(b, k, b.shift)

    for b in live:
        b.turn0 = b.turn
        refresh(b)
    for size in (1.0, 1.0, 0.5, 0.5, 0.25):
        for b in live:
            w = np.array([math.exp(-np.hypot(*(o.mid - b.mid)) / 90) * (o is not b) for o in live])
            extra = sum(k * (o.shift - first[o]) for k, o in zip(w, live)) / w.sum()
            pull = first[b] + 0.7 * extra
            base, best = b.turn0, None
            turns = np.arange(-1.5, 1.6, 0.5) if len(b.ties) >= 4 else [0.0]      # well measured: it may turn a little
            for t in turns:
                b.turn = base + t
                for i in range(-4, 5):
                    for j in range(-4, 5):
                        s = b.shift + (i * size, j * size)
                        c = cost(b, s, pull) + 0.3 * t * t
                        if best is None or c < best[0]:
                            best = (c, b.turn, s)
            b.turn, b.shift = best[1:]
            refresh(b)

    # 3. everything else follows the nearest blocks, fading out
    bp = [dense(np.concatenate(b.rings), 4.0) for b in live]

    trees = [cKDTree(p) for p in bp]

    def follow(q):
        """Land beside a block rides with that block, exactly as it moved, so their lines cannot cross."""
        d = np.array([t.query(q)[0] for t in trees])
        w = np.exp(-(d - d.min()) / 4.0)
        go = sum(k * (b.put(q[None])[0] - q) for k, b in zip(w, live)) / w.sum()
        return go * min(1.0, max(0.0, 1 - (d.min() - 40) / FADE))

    def known_edge(q):
        """Extra move for an edge whose true place is known better than the county draws it."""
        for e in edges:
            a, b = np.array(e["old"], float)
            t = min(1.0, max(0.0, float((q - a) @ (b - a) / ((b - a) @ (b - a)))))
            if np.hypot(*(a + (b - a) * t - q)) < 0.6:
                return np.array(e["add"], float)
        return np.zeros(2)

    done = {}
    for b in live:
        for i in b.ids:
            done[i] = [b.put(r) + np.array([known_edge(q) for q in r]) for r in lots[i]["xy"]]
    edge0 = np.concatenate([np.c_[r[:-1], r[1:]] for i in done for r in lots[i]["xy"]])
    edge1 = np.concatenate([np.c_[r[:-1], r[1:]] for i in done for r in done[i]])
    corners = np.concatenate([r[:-1] for i in done for r in lots[i]["xy"]])

    def along(ring):
        """The ring with a point wherever a town lot's corner meets it, so the two can move as one."""
        res = []
        for a, b in zip(ring, ring[1:]):
            n = np.hypot(*(b - a))
            d = (b - a) / max(n, 1e-9)
            u, v = (corners - a) @ d, abs((corners - a) @ np.array([-d[1], d[0]]))
            near = u[(v < SLIVER) & (u > 0.5) & (u < n - 0.5)]
            at = np.unique(np.round(np.r_[0, near, np.arange(10, n, 10) if n < 5000 else []], 2))
            res.append(a + d * at[:, None])
        return np.concatenate(res + [ring[-1:]])

    def beside(q):
        """Land around town shares its edge with the town lots, so it goes exactly where they went."""
        a, d = edge0[:, :2], edge0[:, 2:] - edge0[:, :2]
        t = np.clip(((q - a) * d).sum(1) / np.maximum((d * d).sum(1), 1e-9), 0, 1)
        e = np.hypot(*(a + d * t[:, None] - q).T)
        k = int(e.argmin())
        return edge1[k, :2] + (edge1[k, 2:] - edge1[k, :2]) * t[k] if e[k] < SLIVER else q + follow(q)

    out = []
    for i, l in enumerate(lots):
        rings = []
        for k, ring in enumerate(l["rings"]):
            if i in done:
                q = done[i][k]
            else:
                r = l["xy"][k]
                if (r.min(0) > far).any() or (r.max(0) < -far).any():
                    rings.append([p[:2] for p in ring])
                    continue
                q = np.array([beside(p) if (abs(p) < far).all() else p for p in along(r)])
            lon, lat = to_geo.transform(q[:, 0] + cx, q[:, 1] + cy)
            rings.append([[round(a, 7), round(b, 7)] for a, b in zip(lon, lat)])
        out.append({"type": "Feature", "properties": {"private": l["properties"]["private"]},
                    "geometry": {"type": "Polygon", "coordinates": rings}})
    with open(os.path.join(roads.ROOT, "data", "tax_lots_fitted.geojson"), "w") as fh:
        json.dump({"type": "FeatureCollection", "features": out}, fh, separators=(",", ":"))

    # lines two lots share must still be one line, and no lot may lie over another
    was = [l["xy"][0] for l in lots]
    now = [xy(f["geometry"]["coordinates"][0]) for f in out]
    by = [i for i in range(len(lots)) if ((was[i].max(0) > -far) & (was[i].min(0) < far)).all()]
    split, cross = [], []
    for i in by:
        for j in by:
            if i == j or (was[i].max(0) + 15 < was[j].min(0)).any() or (was[j].max(0) + 15 < was[i].min(0)).any():
                continue
            q = dense(now[i], 4.0) if len(now[i]) < 400 else now[i]
            q = q[(abs(q) < far).all(1)]
            if len(q):
                d = to_edge(q, now[j])[0]
                for k in np.flatnonzero((d > 0.6) & (d < 30)):
                    if inside(q[k], now[j]):
                        cross.append((d[k], q[k]))
            if i in done:
                e, d = to_edge(was[i][:-1], was[j])[0], to_edge(done[i][0][:-1], now[j])[0]
                split += [(d[k], was[i][k]) for k in np.flatnonzero((e < 0.3) & (d > 0.6))]
    # exact: no side of one lot may cut through a side of another, unless the county drew it so
    def cuts(rings):
        found = {}
        segs = {i: np.c_[rings[i][:-1], rings[i][1:]] for i in by}
        for a, i in enumerate(by):
            for j in by[a + 1:]:
                if (rings[i].max(0) < rings[j].min(0)).any() or (rings[j].max(0) < rings[i].min(0)).any():
                    continue
                A, B = segs[i][:, None], segs[j][None]
                d1, d2 = A[..., 2:] - A[..., :2], B[..., 2:] - B[..., :2]
                den = d1[..., 0] * d2[..., 1] - d1[..., 1] * d2[..., 0]
                w = B[..., :2] - A[..., :2]
                with np.errstate(divide="ignore", invalid="ignore"):
                    t = (w[..., 0] * d2[..., 1] - w[..., 1] * d2[..., 0]) / den
                    u = (w[..., 0] * d1[..., 1] - w[..., 1] * d1[..., 0]) / den
                    la, lb = np.hypot(d1[..., 0], d1[..., 1]), np.hypot(d2[..., 0], d2[..., 1])
                    # a true crossing: at an angle (two copies of one line weave by inches), and well inside
                    # both sides, not two sides meeting at a corner
                    hit = (abs(den) > 0.1 * la * lb) & (t * la > 0.6) & ((1 - t) * la > 0.6) & (u * lb > 0.6) & ((1 - u) * lb > 0.6)
                for k, m in zip(*np.nonzero(hit)):
                    found.setdefault((i, j), segs[i][k, :2] + t[k, m] * d1[k, 0])
        return found

    before, after = cuts(was), cuts(now)
    fresh = [q for pair, q in after.items() if pair not in before]
    if os.environ.get("FIT_DEBUG"):
        of = {i: n for n, b in enumerate(live) for i in b.ids}
        for (i, j), q in after.items():
            if (i, j) not in before:
                print("  cut", q.round().astype(int).tolist(), [("block %d" % of[k]) if k in of else "tract" for k in (i, j)],
                      [lots[k]["properties"]["map"][-4:] for k in (i, j)], [round(area(was[k])) for k in (i, j)])
    print(f"pairs of lots whose sides cut through each other: {len(after)}, of which the county drew {len(before)} "
          f"that way; new: {len(fresh)}", [q.round().astype(int).tolist() for q in fresh[:10]])

    for word, bad in (("shared lines that came apart", split), ("places where one lot lies over another", cross)):
        bad = sorted(bad, key=lambda t: -t[0])
        print(f"{word}: {len(bad)}", [(round(float(d), 1), q.round().astype(int).tolist()) for d, q in bad[:10]])

    # proportions: a stiff lot keeps every side's length; the big tracts around town take up the slack
    def sides(q):
        return np.hypot(*np.diff(q, axis=0).T)

    stiff = [abs(sides(done[i][0]) - sides(was[i])).max() / FT for i in done]
    grew = [(abs(area(now[i]) / area(was[i]) - 1) * 100, i) for i in by if i not in done]
    print(f"proportions: {np.sum(np.array(stiff) < 0.1)} of {len(stiff)} town lots keep every side within an inch or so; "
          f"{np.sum(np.array(stiff) >= 0.1)} changed by a known edge (largest {max(stiff):.1f} ft)")
    print(f"  {len(grew)} large tracts around town take up the slack: area changes {np.median([g for g, i in grew]):.2f}% "
          f"typically, {max(grew)[0]:.2f}% at most")

    over = np.array([1 - max(share.get((b, k), 0) for b in live) for k in range(len(houses))
                     if any(k in reach[b][0] for b in live)])
    d = np.min([b.look(S, b.shift)[1] for b in live], axis=0)
    slack = np.array([np.hypot(*(b.shift - first[b])) for b in live]) / FT
    m = np.concatenate([misses(b, b.shift) for b in live]) / FT
    print(f"{len(out)} lots, {len(live)} town blocks, sizes unchanged; a block differs from its sheet's shift by "
          f"{np.median(slack):.0f} ft typically, {slack.max():.0f} ft at most")
    print(f"buildings: {np.sum(over < .05)} of {len(over)} inside one lot, {np.sum((over >= .05) & (over < .15))} "
          f"slightly over a line, {np.sum(over >= .15)} clearly over; street points inside a lot: {np.sum(d < 0)} of {len(S)}")
    if len(m):
        print(f"fences: {len(m)} measurements, typical miss {np.median(abs(m)):.1f} ft, largest {abs(m).max():.1f} ft")
    if os.environ.get("FIT_DEBUG"):
        for b in live:
            print(b.sheet[-4:], len(b.ids), b.mid.round(), "moved", b.shift.round(1), "from sheet",
                  (b.shift - first[b]).round(1), "over", [round(1 - share[(b, k)], 2) for k in reach[b][0]
                                                          if share[(b, k)] > .3 and share[(b, k)] < .95])


if __name__ == "__main__":
    main()
