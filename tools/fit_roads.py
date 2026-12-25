#!/usr/bin/env python3
"""Move forest roads onto the roads seen in the satellite photo, and tidy their ends.

Agency lines are often 20 to 60 feet off. Each line is compared with the photo every few metres; a dirt
road shows as a pale band, and the line is moved sideways onto it. Where trees hide the road, the line is
carried smoothly between the parts that can be seen. A road that ends at another road stops there.
Run fit_streets.py first.

    pip install numpy scipy pillow pyproj
    python3 tools/fit_roads.py --miles 3                        ->  data/roads_fitted.geojson (starts afresh)
    python3 tools/fit_roads.py --miles 0.5 --at -4220,-855      adds one more spot, metres east,north of town
"""
import argparse
import io
import json
import math
import os
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image
from scipy.ndimage import correlate1d, gaussian_filter, gaussian_filter1d, map_coordinates
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra

import roads
from fit_streets import CACHE, SERVICE, cx, cy, to_geo, to_utm

TILE, N = 1609.344 * 3 / 32, 495           # same photo tiles as the 3x3 sheet, at 1 ft
M = 248                                    # kept at about 2 ft: plenty for finding a road
G = TILE / M
STEP = 4.0
LINKS = os.path.join(roads.ROOT, "data", "road_links.json")   # gaps in the agency lines that the photo plainly fills
FILES = ("roads", "mvum_roads", "mvum_trails", "trails")


def photo(half, east=0.0, north=0.0):
    """Photo of the square 'half' metres each way from its center, plus one tile all round."""
    k = math.ceil(half / TILE - 1e-6) + 1

    def spot(c):
        return cx + east + c[0] * TILE, cy + north + c[1] * TILE

    def saved(c):
        x, y = spot(c)
        # the sheet names its tiles by their top edge
        for path in (os.path.join(CACHE, f"osip24_{x:.2f}_{y + TILE:.2f}_{TILE:.2f}_{N}.jpg"),
                     os.path.join(CACHE, f"fit_{x:.1f}_{y:.1f}_{N}.png"), fresh(c)):
            if os.path.exists(path):
                return path

    def fresh(c):                          # no sheet photo here: kept at the 2 ft the fit uses
        x, y = spot(c)
        return os.path.join(CACHE, f"fit_{x:.1f}_{y:.1f}_{M}.png")

    def block(b):
        """Four tiles in one request (the same size of request as one sheet tile, so nothing comes back black)."""
        x, y = spot(b)
        q = dict(bbox=f"{x},{y},{x + 2 * TILE},{y + 2 * TILE}", bboxSR=26911, imageSR=26911,
                 size=f"{2 * M},{2 * M}", format="png", f="image")
        for t in range(4):
            try:
                data = urllib.request.urlopen(SERVICE + urllib.parse.urlencode(q), timeout=60).read()
                big = Image.open(io.BytesIO(data)).convert("RGB")
                break
            except Exception:
                if t == 3:
                    raise
        for di in (0, 1):
            for dj in (0, 1):
                c = (b[0] + di, b[1] + dj)
                if not saved(c):
                    big.crop((di * M, (1 - dj) * M, (di + 1) * M, (2 - dj) * M)).save(fresh(c))

    def one(c):
        return c, Image.open(saved(c)).convert("RGB").resize((M, M), Image.BOX)

    cells = [(i, j) for i in range(-k, k) for j in range(-k, k)]
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(block, sorted({(i // 2 * 2, j // 2 * 2) for i, j in cells if not saved((i, j))})))

    im = Image.new("RGB", (2 * k * M, 2 * k * M))
    with ThreadPoolExecutor(12) as pool:
        for (i, j), t in pool.map(one, cells):
            im.paste(t, ((i + k) * M, (k - 1 - j) * M))
    return im, k * TILE


def road_score(im):
    """High on pale bare ground that stands out from what is around it; zero under trees."""
    a = np.asarray(im, np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    bright = a.mean(2) - 1.5 * (g - (r + b) / 2)
    roof = gaussian_filter(((a.mean(2) > 212) | ((b > r + 3) & (a.mean(2) > 120))).astype(np.float32), 1.5) > 0.25
    ok = ((a.mean(2) > 95) & ~roof).astype(np.float32)          # white or bluish: a roof or a trailer, not dirt
    s = 14 / G
    w = gaussian_filter(ok, s, truncate=2.5) + 0.02
    mean = gaussian_filter(bright * ok, s, truncate=2.5) / w
    dev = np.sqrt(gaussian_filter((bright - mean) ** 2 * ok, s, truncate=2.5) / w) + 6
    return np.clip((bright - mean) / dev, -2, 2.5) * ok


def paved_score(im):
    """High on pavement: grayer than the gravel, grass and trees beside it."""
    a = np.asarray(im, np.float32)
    gray = np.clip((60 - (a.max(2) - a.min(2)) * 2.0) / 30, -1.5, 1.5)
    # shade is gray too, but dark and bluish: it says nothing about where the pavement is
    lit = (a.mean(2) > 118) & (a[..., 2] < a[..., 0] + 4)
    return np.where(lit, gray, 0)


def bridge(p, targets, score, edge, most=45.0, sure=False):
    """The road in the photo from a loose end to the nearest other road, or None if the photo shows none."""
    r = int((most + 10) / G)
    ci, ri = int((p[0] + edge) / G), int((edge - p[1]) / G)
    if min(ci, ri) < r or max(ci, ri) + r >= score.shape[0]:
        return None
    win = score[ri - r:ri + r + 1, ci - r:ci + r + 1]
    n = 2 * r + 1
    price = 1 / (0.25 + np.clip(gaussian_filter(win, 1.0) + 0.3, 0, 1.5))
    goal = np.zeros((n, n), bool)
    for t in targets:
        q = dense(t, 0.5)
        q = q[np.hypot(*(q - p).T) < most]
        if len(q):
            goal[((edge - q[:, 1]) / G).astype(int) - ri + r, ((q[:, 0] + edge) / G).astype(int) - ci + r] = True
    if not goal.any():
        return None
    idx = np.arange(n * n).reshape(n, n)
    A, B, W = [], [], []
    for di, dj in ((0, 1), (1, 0), (1, 1), (1, -1)):
        a = idx[:n - di, max(0, -dj):n - max(0, dj)]
        b = idx[di:, max(0, dj):n + min(0, dj)]
        A.append(a.ravel()); B.append(b.ravel())
        W.append(((price.ravel()[a] + price.ravel()[b]) / 2 * math.hypot(di, dj)).ravel())
    graph = coo_matrix((np.concatenate(W), (np.concatenate(A), np.concatenate(B))), (n * n, n * n)).tocsr()
    dist, prev = dijkstra(graph, directed=False, indices=int(idx[r, r]), return_predecessors=True)
    k = int(np.where(goal.ravel(), dist, np.inf).argmin())
    path = [k]
    while prev[path[-1]] >= 0:
        path.append(int(prev[path[-1]]))
    path = np.array(path[::-1])
    seen = float(win.ravel()[path].mean())
    q = np.c_[p[0] + (path % n - r) * G, p[1] - (path // n - r) * G]
    if len(q) < 3:
        return None
    long = np.hypot(*np.diff(q, axis=0).T).sum()
    straight = np.hypot(*(q[-1] - q[0]))
    if not sure and (seen < 0.65 or long > 1.5 * straight + 3):
        return None
    return smooth(dense(smooth(q, 3), 3.0), 1.0), seen


def dense(pts, step=STEP):
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
    n = max(2, int(round(d[-1] / step)) + 1)
    t = np.linspace(0, d[-1], n)
    return np.c_[np.interp(t, d, pts[:, 0]), np.interp(t, d, pts[:, 1])]


def smooth(p, s):
    """Smooth a line without moving its ends."""
    if len(p) < 4:
        return p
    e = 2 * p[[0]] - p[1:][:20][::-1], 2 * p[[-1]] - p[:-1][-20:][::-1]
    q = np.r_[e[0], p, e[1]]
    return gaussian_filter1d(q, s, axis=0)[len(e[0]):len(e[0]) + len(p)]


def nearest(q, line):
    a, b = line[:-1], line[1:]
    d = b - a
    t = np.clip(((q - a) * d).sum(1) / np.maximum((d * d).sum(1), 1e-9), 0, 1)
    p = a + d * t[:, None]
    e = np.hypot(*(p - q).T)
    i = int(e.argmin())
    return e[i], p[i]


def follow(p, at, reach, res, stiff, half_road=1.5, gap=3.5, stay=0.0006):
    """Slide a dense line sideways onto the best pale band. Returns the new line and how well it is seen."""
    t = np.gradient(smooth(p, 2), axis=0)
    t /= np.hypot(*t.T)[:, None] + 1e-9
    nrm = np.c_[-t[:, 1], t[:, 0]]
    offs = np.arange(-reach, reach + res / 2, res)
    lane = np.arange(-6.5, 6.6, 0.5)
    mid, side = abs(lane) <= half_road, abs(lane) >= gap
    shape = mid / mid.sum() - side / side.sum()
    fine = np.arange(-reach - 6.5, reach + 6.6, 0.5)
    prof = at(p[:, None, 0] + fine * nrm[:, None, 0], p[:, None, 1] + fine * nrm[:, None, 1])
    prof = correlate1d(prof, shape, axis=1, mode="nearest")
    val = np.array([np.interp(offs, fine, row) for row in prof])
    val = gaussian_filter1d(val, 2.0, axis=0)
    cost = -val + stay * offs ** 2
    jump = stiff * (offs[:, None] - offs[None]) ** 2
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
    path = np.array(path[::-1])
    o = gaussian_filter1d(offs[path], 1.5, mode="nearest")
    return p + nrm * o[:, None], val[np.arange(len(p)), path]


def crossing(line, other, within):
    """Where the last part of 'line' first crosses 'other': (index of the point before, crossing point)."""
    back = np.r_[0, np.cumsum(np.hypot(*np.diff(line[::-1], axis=0).T))][::-1]
    a, d2 = other[:-1], other[1:] - other[:-1]
    for i in range(len(line) - 1):
        if back[i + 1] > within:
            continue
        p, d1 = line[i], line[i + 1] - line[i]
        den = d1[0] * d2[:, 1] - d1[1] * d2[:, 0]
        den = np.where(abs(den) < 1e-9, np.nan, den)
        w = a - p
        t = (w[:, 0] * d2[:, 1] - w[:, 1] * d2[:, 0]) / den
        u = (w[:, 0] * d1[1] - w[:, 1] * d1[0]) / den
        hit = (t >= 0) & (t <= 1) & (u >= 0) & (u <= 1)
        if hit.any():
            return i, p + d1 * np.nanmin(np.where(hit, t, np.nan))
    return None


def shorten(line, d):
    """Take d metres off the end."""
    line = line.copy()
    while len(line) > 2 and d > 0:
        s = np.hypot(*(line[-1] - line[-2]))
        if s > d:
            line[-1] += (line[-2] - line[-1]) * d / s
            return line
        d -= s
        line = line[:-1]
    return line


def pull(line, target, over=30.0):
    """Bring the end to 'target', easing the move out over the last metres."""
    back = np.r_[0, np.cumsum(np.hypot(*np.diff(line[::-1], axis=0).T))][::-1]
    return line + (target - line[-1]) * np.clip(1 - back / over, 0, 1)[:, None]


MAIN_STAY = 0.03          # a highway leaves the agency's line only where the photo clearly says so


def steady(d, q, seen, reach=40.0):
    """A highway does not wander: slide it by the amount the clearly seen stretches agree on, slowly varying."""
    t = np.gradient(smooth(d, 2), axis=0)
    t /= np.hypot(*t.T)[:, None] + 1e-9
    n = np.c_[-t[:, 1], t[:, 0]]
    off = ((q - d) * n).sum(1)
    clear = np.clip(seen, 0, None) ** 2 + 1e-4
    s = reach / STEP
    w, go = clear, np.full(len(d), np.average(off, weights=clear))
    for _ in range(8):                                    # stretches that disagree with their neighbors count for less
        w = clear / (1 + ((off - go) / 1.2) ** 2) ** 2
        near = gaussian_filter1d(w, s, mode="nearest") + 1e-9
        go = gaussian_filter1d(w * off, s, mode="nearest") / near
    return d + n * go[:, None]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--miles", type=float, default=3)
    ap.add_argument("--at", help="center, metres east,north of town; keeps what is already fitted elsewhere")
    args = ap.parse_args()
    half = args.miles * 1609.344 / 2
    east, north = map(float, args.at.split(",")) if args.at else (0.0, 0.0)
    im, edge = photo(half, east, north)
    before = {f["properties"]["of"]: f for f in roads.load("roads_fitted")} if args.at else {}
    score, paved = road_score(im), paved_score(im)

    def at(x, y):
        return map_coordinates(score, [(edge - y) / G - 0.5, (x + edge) / G - 0.5], order=1, mode="nearest")

    def at_paved(x, y):
        return map_coordinates(paved, [(edge - y) / G - 0.5, (x + edge) / G - 0.5], order=1, mode="nearest")

    def metres(c):
        return np.array(to_utm.transform(*np.array([q[:2] for q in c]).T)).T - (cx + east, cy + north)

    def touches(p):
        return bool(((abs(dense(p, 20)) < half + 60).all(1)).any())

    def ease(p):                                          # beyond the photo: unchanged
        return np.clip((half + 100 - abs(p).max(1)) / 60, 0, 1)[:, None]

    # main roads follow the pavement; town streets were already placed by fit_streets.py
    items = []
    for f, g in zip(roads.names(False), roads.names("streets")):
        p = f["properties"]
        main = p["kind"] == "main"
        if main or (p["kind"] == "street" and roads.STREET.search(p.get("name") or "")):
            a = metres(f["geometry"]["coordinates"])
            if not touches(a):
                continue
            done_before = before.get(roads.line_id(f))
            it = dict(of=roads.line_id(f), old=a, name=p.get("name") or p.get("ref") or "", main=main, seen=1.0,
                      new=metres((done_before or g)["geometry"]["coordinates"]), kind="main" if main else "street")
            if main:
                d = smooth(dense(it["new"] if done_before else a), 1.0)
                q, seen = follow(d, at_paved, 7, 0.5, 0.4, 3.0, 5.0, MAIN_STAY)
                it["new"] = d + (steady(d, q, seen) - d) * ease(d)
            items.append(it)
    # another road's pale band must not attract a side road
    main_pts = np.concatenate([dense(it["new"], 1.0) for it in items if it["main"]] or [np.zeros((0, 2))])
    rows = np.round((edge - main_pts[:, 1]) / G - 0.5).astype(int)
    cols = np.round((main_pts[:, 0] + edge) / G - 0.5).astype(int)
    keep = (rows >= 0) & (rows < score.shape[0]) & (cols >= 0) & (cols < score.shape[1])
    band = np.zeros(score.shape, np.float32)
    band[rows[keep], cols[keep]] = 1
    band = gaussian_filter(band, 3.0 / G)
    if keep.any():                                          # a square may have no main road at all
        score[band > 0.12 * band.max()] = 0

    for name in FILES:
        feats = roads.roads(fitted=False) if name == "roads" else roads.load(name)
        for f in feats:
            geo = f.get("geometry")
            if not geo:
                continue
            for c in ([geo["coordinates"]] if geo["type"] == "LineString" else geo["coordinates"]):
                p = metres(c)
                if len(p) > 1 and touches(p):
                    old = before.get(roads.coords_id(c))
                    items.append(dict(of=roads.coords_id(c), old=p, base=metres(old["geometry"]["coordinates"]) if old else p, name=f["properties"].get("id") or "", main=False, kind=name))
    print(len(items), "lines")

    def fit(it):
        p = smooth(dense(it["base"]), 1.2)
        out = np.hypot(*np.clip(abs(p) - half - 60, 0, None).T) > 0
        q, _ = follow(p, at, 24, 1.0, 0.10)
        q = smooth(q, 1.5)
        q, seen = follow(q, at, 7, 0.4, 0.25)
        it["new"] = p + (smooth(q, 1.0) - p) * ease(p)
        it["seen"] = float(np.mean(seen[~out] > 0.35)) if (~out).any() else 0.0
        return it

    items = [it if "new" in it else fit(it) for it in items]

    # tidy the ends
    ends = [(i, e) for i in range(len(items)) for e in (0, -1)]
    first = np.array([items[i]["old"][e] for i, e in ends])
    done, ended, stops, joins = set(), set(), 0, 0
    for n, (i, e) in enumerate(ends):
        if n in done or abs(first[n]).max() > half + 60:
            continue
        group = [m for m in range(len(ends)) if m not in done and np.hypot(*(first[m] - first[n])) < 6]
        done.update(group)
        mine = {ends[m][0] for m in group}
        through = []
        for k, o in enumerate(items):
            if k not in mine:
                d = nearest(first[n], o["old"])[0]
                rank = 25 if o["main"] else 15 if o["kind"] == "street" else 12
                if d < rank and min(np.hypot(*(first[n] - o["old"][x])) for x in (0, -1)) >= 6:
                    through.append((d - rank, o["new"], o["main"]))
        mains = [m for m in group if items[ends[m][0]]["main"]]
        if mains:                                         # main roads join each other; side roads join them
            mid = np.mean([items[ends[m][0]]["new"][ends[m][1]] for m in mains], axis=0)
            for m in group:
                k, side = ends[m]
                line = items[k]["new"][::-1] if side == 0 else items[k]["new"]
                line = pull(line, mid)
                items[k]["new"] = line[::-1] if side == 0 else line
                ended.add(m)
            joins += len(group) > 1
        elif through:
            _, road, is_main = min(through, key=lambda t: t[0])
            for m in group:
                k, side = ends[m]
                line = items[k]["new"][::-1] if side == 0 else items[k]["new"]
                hit = crossing(line, road, 45)
                if hit:
                    line = np.r_[line[:hit[0] + 1], [hit[1]]]
                else:
                    line = pull(line, nearest(line[-1], road)[1])
                if is_main:
                    line = shorten(line, 3.5)             # stop at the edge of a main road, not its middle
                items[k]["new"] = line[::-1] if side == 0 else line
                stops += 1
                ended.add(m)
        elif len(group) > 1:
            mid = np.mean([items[ends[m][0]]["new"][ends[m][1]] for m in group], axis=0)
            for m in group:
                k, side = ends[m]
                line = items[k]["new"][::-1] if side == 0 else items[k]["new"]
                line = pull(line, mid)
                items[k]["new"] = line[::-1] if side == 0 else line
                ended.add(m)
            joins += 1

    # longer gaps, listed by hand: trace the road in the photo through the listed points
    with open(LINKS) as fh:
        by_hand = json.load(fh)
    links, leave = by_hand["links"], metres(by_hand["leave_loose"])
    for link in links:
        stops_at = metres(link["through"])
        if abs(stops_at).max() > half:
            continue
        def end_near(q):
            return min((float(np.hypot(*(it["new"][s] - q))), k, s) for k, it in enumerate(items)
                       for s in (0, -1) if it["kind"] == "roads")
        (d0, k, side), (d1, k2, side2) = end_near(stops_at[0]), end_near(stops_at[-1])
        if link.get("to") == "main road":
            d1, spot = min((nearest(stops_at[-1], it["new"]) for it in items if it["main"]), key=lambda t: t[0])
        if link.get("to") == "road":      # the end runs into the side of another road, not into its end
            d1, spot = min((nearest(stops_at[-1], it["new"]) for n, it in enumerate(items)
                            if it["kind"] == "roads" and n != k), key=lambda t: t[0])
        if max(d0, d1) > 25:
            print("  link skipped, no road end near", link["through"][0], round(d0), round(d1))
            continue
        path = [items[k]["new"][side], *stops_at[1:-1], spot if link.get("to") else items[k2]["new"][side2]]
        line = items[k]["new"][::-1] if side == 0 else items[k]["new"]
        for a, b in zip(path, path[1:]):
            got = bridge(line[-1], [np.array([b, b + 0.3])], score, edge, most=float(np.hypot(*(b - line[-1]))) + 25, sure=True)
            line = np.r_[line, got[0][1:]] if got else np.r_[line, [b]]
        if link.get("to"):
            line, k2 = shorten(line, 3.5), k
            side2 = side
        items[k]["new"] = line[::-1] if side == 0 else line
        ended |= {n for n, e in enumerate(ends) if e in ((k, side), (k2, side2))}
        print("  link traced", round(float(np.hypot(*(path[-1] - path[0])) / 0.3048)), "ft")

    # a loose end close to another road, with the road plainly carrying on in the photo: finish it
    bridged, shown = [], []
    for n, (k, side) in enumerate(ends):
        p = items[k]["new"][side]
        if n in ended or items[k]["main"] or abs(p).max() > half or np.hypot(*(leave - p).T).min() < 12:
            continue
        others = [(o["new"], o["main"]) for j, o in enumerate(items) if j != k]
        got = bridge(p, [o for o, _ in others], score, edge)
        if got is None:
            continue
        add, seen = got
        if min((nearest(add[-1], o)[0] for o, m in others if m), default=9e9) < 1.5:
            add = shorten(add, 3.5)
        line = items[k]["new"][::-1] if side == 0 else items[k]["new"]
        line = np.r_[line, add[1:]]
        items[k]["new"] = line[::-1] if side == 0 else line
        shown.append(add.round(1).tolist())
        bridged.append((items[k]["kind"], items[k]["name"], *np.round(p).astype(int).tolist(),
                        round(float(np.hypot(*np.diff(add, axis=0).T).sum() / 0.3048)), round(seen, 2)))

    out = []
    for it in items:
        q = it["new"]
        lon, lat = to_geo.transform(q[:, 0] + cx + east, q[:, 1] + cy + north)
        out.append({"type": "Feature", "properties": {"of": it["of"]}, "geometry": {
            "type": "LineString", "coordinates": [[round(a, 6), round(b, 6)] for a, b in zip(lon, lat)]}})
        inside = dense(it["old"])
        inside = inside[(abs(inside) < half).all(1)]
        it["moved"] = np.median([nearest(x, q)[0] for x in inside]) / 0.3048 if len(inside) else 0
    now = {f["properties"]["of"] for f in out}
    out = [f for k, f in before.items() if k not in now] + out
    with open(os.path.join(roads.ROOT, "data", "roads_fitted.geojson"), "w") as fh:
        json.dump({"type": "FeatureCollection", "features": out}, fh, separators=(",", ":"))
    print(f"{stops} ends stop at another road, {joins} joints kept together")
    print(f"{len(bridged)} loose ends carried on to the next road (kind, name, metres e/n of town, ft, how clear):")
    for b in bridged:
        print("  ", *b)
    if os.environ.get("FIT_DEBUG"):
        with open(os.environ["FIT_DEBUG"], "w") as fh:
            json.dump(shown, fh)
    print("moved, typical ft per line:", np.round(np.percentile([it["moved"] for it in items], [10, 50, 90, 100])))
    print("main roads moved, ft:", [round(float(it["moved"]), 1) for it in items if it["main"]])
    print("road seen along less than half of:", sum(it["seen"] < 0.5 for it in items), "lines")


if __name__ == "__main__":
    main()
