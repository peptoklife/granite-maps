#!/usr/bin/env python3
"""Make one geotagged PDF map sheet for offline use.

What makes these sheets different from the first set of maps:
  * the photo is cut into small tiles, so a viewer only draws what is on screen;
  * roads, routes, trails and property lines are real lines, not part of the photo;
  * every name and number is real text, so the PDF can be searched;
  * colors and wording come from js/legend.js, the one legend the website also uses.

Sheets are laid out on a grid anchored to the town point of Granite. Use --east / --north
to pick a neighbouring sheet (in whole sheets). Never anchor a sheet to a private place.

    pip install pymupdf pyproj
    python3 tools/make_sheet.py --miles 3 --ft 1 --out maps/Granite_3x3_Satellite.pdf
"""
import argparse
import json
import math
import os
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import pymupdf
from pyproj import CRS, Transformer

import areas
import brand
import grid
import build_layers
import roads as road_data
import sheet_places

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOWN = (-118.4175, 44.8097)  # town of Granite, Oregon (the grid anchor)
OSIP = ("https://imagery.oregonexplorer.info/arcgis/rest/services/OSIP_2024/OSIP_2024_WM/"
        "ImageServer/exportImage")
TOPO = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/export"
DPI = 400          # print resolution of the photo on the page
LEGEND_H = 675     # height of the legend strip under the map, in points
TO_UTM = grid.to_utm          # lines land on the photo as they do on the website
TO_GEO = Transformer.from_crs(26911, 4269, always_xy=True)

DARK = (0.13, 0.10, 0.08)
WHITE = (1, 1, 1)
# the brand's colors, on the strip under the map only
PINE, INK, ORANGE, RUST = (0.071, 0.235, 0.200), (0.129, 0.247, 0.216), (0.929, 0.439, 0.212), (0.573, 0.243, 0.098)
CREAM, PAPER, SUN, RULE = (0.961, 0.937, 0.859), (0.988, 0.984, 0.965), (1.0, 0.686, 0.392), (0.80, 0.83, 0.79)


LAND_KINDS = ("National forest", "BLM land", "State land", "State park", "State wildlife area", "Local government land")


def rgb(hex_color):
    h = hex_color.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def load_legend():
    text = open(os.path.join(ROOT, "js", "legend.js")).read()
    return json.loads(text[text.index("{", text.index("window.LEGEND")):text.rindex("}") + 1])


load = road_data.load


# ---------------------------------------------------------------- geometry helpers
ROAD_OPACITY, ROAD_DASH_OPACITY = 0.42, 0.65      # low enough to see the real road under the line


def beside(pts, d):
    """The same line, moved d points to one side."""
    pts = [(p[0], p[1]) for p in pts]
    pts = [p for i, p in enumerate(pts) if i == 0 or math.dist(p, pts[i - 1]) > 0.01]
    if len(pts) < 2:
        return [pts[0], pts[0]]
    unit = []
    for a, b in zip(pts, pts[1:]):
        n = math.dist(a, b)
        unit.append(((b[1] - a[1]) / n, (a[0] - b[0]) / n))
    out = []
    for i, p in enumerate(pts):
        u, v = unit[max(0, i - 1)], unit[min(i, len(unit) - 1)]
        x, y = u[0] + v[0], u[1] + v[1]
        k = d * 2 / max(x * x + y * y, 1.5)           # keep sharp corners from shooting outward
        out.append((p[0] + x * k, p[1] + y * k))
    return out


def clip_segment(a, b, r):
    """Liang-Barsky: the part of segment a-b inside rect r, or None."""
    x0, y0, x1, y1 = a[0], a[1], b[0], b[1]
    dx, dy, t0, t1 = x1 - x0, y1 - y0, 0.0, 1.0
    for p, q in ((-dx, x0 - r[0]), (dx, r[2] - x0), (-dy, y0 - r[1]), (dy, r[3] - y0)):
        if p == 0:
            if q < 0:
                return None
        else:
            t = q / p
            if p < 0:
                if t > t1:
                    return None
                t0 = max(t0, t)
            else:
                if t < t0:
                    return None
                t1 = min(t1, t)
    return (x0 + t0 * dx, y0 + t0 * dy), (x0 + t1 * dx, y0 + t1 * dy)


def clip_line(pts, r):
    """Clip a polyline to a rect. Returns a list of polylines."""
    out, cur = [], []
    for a, b in zip(pts, pts[1:]):
        c = clip_segment(a, b, r)
        if not c:
            if len(cur) > 1:
                out.append(cur)
            cur = []
            continue
        if cur and (abs(cur[-1][0] - c[0][0]) > 1e-6 or abs(cur[-1][1] - c[0][1]) > 1e-6):
            if len(cur) > 1:
                out.append(cur)
            cur = []
        if not cur:
            cur = [c[0]]
        cur.append(c[1])
    if len(cur) > 1:
        out.append(cur)
    return out


def clip_polygon(pts, r):
    """Sutherland-Hodgman clip of one ring to a rect."""
    def cut(points, inside, cross):
        res = []
        for i, cur in enumerate(points):
            prev = points[i - 1]
            if inside(cur):
                if not inside(prev):
                    res.append(cross(prev, cur))
                res.append(cur)
            elif inside(prev):
                res.append(cross(prev, cur))
        return res

    def xcross(x):
        return lambda a, b: (x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]))

    def ycross(y):
        return lambda a, b: (a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), y)

    for inside, cross in ((lambda p: p[0] >= r[0], xcross(r[0])), (lambda p: p[0] <= r[2], xcross(r[2])),
                          (lambda p: p[1] >= r[1], ycross(r[1])), (lambda p: p[1] <= r[3], ycross(r[3]))):
        if not pts:
            break
        pts = cut(pts, inside, cross)
    return pts


def lines_of(geom):
    t, c = geom["type"], geom["coordinates"]
    if t == "LineString":
        return [c]
    if t in ("MultiLineString", "Polygon"):
        return c
    if t == "MultiPolygon":
        return [ring for poly in c for ring in poly]
    return []


def length(pts):
    return sum(math.dist(a, b) for a, b in zip(pts, pts[1:]))


def join(parts):
    """Join lines that meet end to end, so a long creek or street can carry its label."""
    parts, key = [list(p) for p in parts], lambda q: (round(q[0], 1), round(q[1], 1))
    merged = True
    while merged:
        merged = False
        for i in range(len(parts)):
            for j in range(len(parts)):
                if i != j and key(parts[i][-1]) == key(parts[j][0]):
                    parts[i] += parts[j][1:]
                elif i < j and key(parts[i][-1]) == key(parts[j][-1]):
                    parts[i] += parts[j][-2::-1]
                elif i < j and key(parts[i][0]) == key(parts[j][0]):
                    parts[i] = parts[i][::-1] + parts[j][1:]
                else:
                    continue
                del parts[j]
                merged = True
                break
            if merged:
                break
    return parts


def by_name(items):
    """[(props, parts)] -> {name: joined parts}, in a stable order"""
    out = {}
    for p, parts in items:
        if p.get("name"):
            out.setdefault(p["name"], []).extend(parts)
    return {k: join(v) for k, v in out.items()}


def point_at(pts, d):
    for a, b in zip(pts, pts[1:]):
        seg = math.dist(a, b)
        if d <= seg and seg > 0:
            t = d / seg
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        d -= seg
    return pts[-1]


# ---------------------------------------------------------------- the sheet
class Sheet:
    def __init__(self, args):
        self.a = args
        self.legend = load_legend()
        side = args.miles * 1609.344
        self.place = sheet_places.PLACES[args.place] if args.place else None
        lat, lon = sheet_places.center(args.place, args.miles) if args.place else (TOWN[1], TOWN[0])
        cx, cy = grid.plain(lon, lat)
        cx += args.east * side
        cy += args.north * side
        self.x0, self.x1, self.y0, self.y1 = cx - side / 2, cx + side / 2, cy - side / 2, cy + side / 2
        self.px = round(args.miles * 5280 / args.ft)
        # topo is line work at about 5 ft a pixel at best, so it goes on the page at half the photo's density:
        # the page, the lettering and the legend then come out the same size as a satellite sheet
        self.map = self.px / (DPI / 2 if args.base == "topo" else DPI) * 72.0            # map side in points
        self.rect = (0.0, 0.0, self.map, self.map)
        self.doc = pymupdf.open()
        self.page = self.doc.new_page(width=self.map, height=self.map + LEGEND_H)
        # lon/lat box with a margin, for quick rejection of far-away features
        lon0, lat0 = TO_GEO.transform(self.x0, self.y0)
        lon1, lat1 = TO_GEO.transform(self.x1, self.y1)
        self.box = (lon0 - 0.01, lat0 - 0.01, lon1 + 0.01, lat1 + 0.01)
        if self.place:
            used = sheet_places.merged(self.box, os.path.join(os.path.expanduser(args.cache), "sheet-data", os.path.basename(args.out)))
            print("areas:", ", ".join(used))
            self.no_gates = any(not os.path.exists(os.path.join(ROOT, "data", a, "gates.geojson")) for a in used)
        self.placed = []     # rectangles of labels already on the map
        self.where = {}      # text -> points where it has been placed
        self.labels = 0

    def xy(self, lon, lat):
        e, n = TO_UTM.transform(lon, lat)
        return ((e - self.x0) / (self.x1 - self.x0) * self.map, (self.y1 - n) / (self.y1 - self.y0) * self.map)

    def near(self, coords):
        b = self.box
        xs, ys = [c[0] for c in coords], [c[1] for c in coords]      # boxes overlap; clipping does the rest
        return min(xs) <= b[2] and max(xs) >= b[0] and min(ys) <= b[3] and max(ys) >= b[1]

    def project(self, feats):
        """-> list of (properties, [clipped polylines in page points])"""
        out = []
        for f in feats:
            if not f.get("geometry"):
                continue
            parts = []
            for line in lines_of(f["geometry"]):
                if self.near(line):
                    parts += clip_line([self.xy(c[0], c[1]) for c in line], self.rect)
            if parts:
                out.append((f.get("properties") or {}, parts))
        return out

    # ---- photo
    def photo(self):
        n = max(1, round(self.px / 512))
        while self.px % n and n < self.px / 256:
            n += 1
        tile = self.px // n if self.px % n == 0 else math.ceil(self.px / n)
        step = (self.x1 - self.x0) / n
        cache = os.path.expanduser(self.a.cache)
        os.makedirs(cache, exist_ok=True)

        naip = None
        if self.place and self.a.base != "topo":
            from naip import Naip
            naip = Naip(self.box)

        def fetch(ij):
            i, j = ij
            bx0, by1 = self.x0 + j * step, self.y1 - i * step
            topo = self.a.base == "topo"
            key = f"{'usgstopo' if topo else 'naip' if self.place else 'osip24'}_{bx0:.2f}_{by1:.2f}_{step:.2f}_{tile}.jpg"
            path = os.path.join(cache, key)
            if os.path.exists(path):
                return ij, open(path, "rb").read()
            if naip:
                a, b = TO_GEO.transform(bx0, by1 - step), TO_GEO.transform(bx0 + step, by1)
                rgb, gap = naip.tile(bx0, by1 - step, bx0 + step, by1, tile, (min(a[0], b[0]) - 0.003, a[1] - 0.003, max(a[0], b[0]) + 0.003, b[1] + 0.003))
                if gap > 0.001:
                    raise SystemExit(f"NAIP has no photo for {gap:.1%} of tile {ij}")
                data = pymupdf.Pixmap(pymupdf.csRGB, tile, tile, rgb.tobytes(), False).tobytes("jpeg", jpg_quality=85)
                with open(path, "wb") as fh:
                    fh.write(data)
                return ij, data
            q = urllib.parse.urlencode(dict(
                bbox=f"{bx0},{by1 - step},{bx0 + step},{by1}", bboxSR=26911, imageSR=26911,
                size=f"{tile},{tile}", format="jpg", compressionQuality=88,
                interpolation="RSP_BilinearInterpolation", f="image"))
            if topo:
                q = urllib.parse.urlencode(dict(
                    bbox=f"{bx0},{by1 - step},{bx0 + step},{by1}", bboxSR=26911, imageSR=26911,
                    size=f"{tile},{tile}", format="jpg", f="image"))
            err = None
            for attempt in range(6):
                try:
                    data = urllib.request.urlopen((TOPO if topo else OSIP) + "?" + q, timeout=120).read()
                    pm = pymupdf.Pixmap(data)
                    sample = pm.samples[::211]
                    if pm.width == tile and pm.height == tile and sample.count(0) < len(sample) * 0.6:
                        with open(path, "wb") as fh:
                            fh.write(data)
                        return ij, data
                    err = "wrong size or mostly black"
                except Exception as e:  # network trouble: wait and try again
                    err = e
                time.sleep(3 + 2 * attempt)
            raise SystemExit(f"Imagery tile {ij} failed: {err}")

        t = time.time()
        with ThreadPoolExecutor(12 if naip else 6) as pool:
            tiles = list(pool.map(fetch, [(i, j) for i in range(n) for j in range(n)]))
        pt = self.map / n
        for (i, j), data in tiles:
            # a hair of overlap hides seams between tiles
            self.page.insert_image(pymupdf.Rect(j * pt - 0.03, i * pt - 0.03, (j + 1) * pt + 0.03, (i + 1) * pt + 0.03),
                                   stream=data, keep_proportion=False)
        if naip:
            print("photo years, by share:", {y: f"{v / sum(naip.years.values()):.0%}" for y, v in naip.years.items()})
        print(f"photo: {n}x{n} tiles of {tile} px ({time.time() - t:.0f} s)")

    # ---- lines
    def stroke(self, items, color, width, dash=None, casing=True, cap=1):
        if not items:
            return
        if casing:
            sh = self.page.new_shape()
            for _, parts in items:
                for p in parts:
                    sh.draw_polyline(p)
            sh.finish(color=DARK, width=width + 1.5, closePath=False, lineJoin=1, lineCap=1)
            sh.commit()
        sh = self.page.new_shape()
        for _, parts in items:
            for p in parts:
                sh.draw_polyline(p)
        sh.finish(color=color, width=width, dashes=dash, closePath=False, lineJoin=1, lineCap=0 if dash else cap)
        sh.commit()

    def road(self, items, color, width, dash=None):
        """A see-through road with thin dark edges, so the road in the photo shows between them."""
        if not items:
            return
        sh = self.page.new_shape()
        for _, parts in items:
            for p in parts:
                for side in (1, -1):
                    sh.draw_polyline(beside(p, side * (width / 2 + 0.2)))
        sh.finish(color=DARK, width=0.45, closePath=False, lineJoin=1, stroke_opacity=0.75)
        sh.commit()
        sh = self.page.new_shape()
        for _, parts in items:
            for p in parts:
                sh.draw_polyline(p)
        sh.finish(color=color, width=width, dashes=dash, closePath=False, lineJoin=1, lineCap=0,
                  stroke_opacity=ROAD_DASH_OPACITY if dash else ROAD_OPACITY)
        sh.commit()

    # ---- searchable labels, set beside the line and turned to follow it
    def label(self, text, parts, size, fill, bold=True, italic=False, gap=3.0, spacing=650,
              center=False):
        font = "hebi" if (bold and italic) else "hebo" if bold else "heit" if italic else "helv"
        w = pymupdf.get_text_length(text, fontname=font, fontsize=size)
        for pts in sorted(parts, key=length, reverse=True):
            total = length(pts)
            if total < w * 1.15:
                continue
            for frac in (0.5, 0.3, 0.7, 0.15, 0.85):
                mid = total * frac
                if mid - w / 2 < 0 or mid + w / 2 > total:
                    continue
                a, b = point_at(pts, mid - w / 2), point_at(pts, mid + w / 2)
                chord = math.dist(a, b)
                if chord < w * 0.93:      # too bendy here for straight text
                    continue
                if a[0] > b[0]:
                    a, b = b, a           # keep text reading left to right
                ang = math.atan2(b[1] - a[1], b[0] - a[0])
                nx, ny = math.sin(ang), -math.cos(ang)   # unit normal, pointing up the page
                if center:                # sit on the middle of the street itself
                    gap = -size * 0.36
                p = (a[0] + nx * gap, a[1] + ny * gap)
                corners = [p, (p[0] + math.cos(ang) * w, p[1] + math.sin(ang) * w)]
                corners += [(c[0] + nx * size, c[1] + ny * size) for c in corners]
                box = (min(c[0] for c in corners) - 2, min(c[1] for c in corners) - 2,
                       max(c[0] for c in corners) + 2, max(c[1] for c in corners) + 2)
                if box[0] < 4 or box[1] < 4 or box[2] > self.map - 4 or box[3] > self.map - 4:
                    continue
                if any(box[0] < q[2] and box[2] > q[0] and box[1] < q[3] and box[3] > q[1] for q in self.placed):
                    continue
                if any(math.dist(p, q) < spacing for q in self.where.get(text, [])):
                    return True
                pt = pymupdf.Point(p)
                self.page.insert_text(pt, text, fontname=font, fontsize=size, color=DARK, fill=fill,
                                      render_mode=2, border_width=0.045,
                                      morph=(pt, pymupdf.Matrix(-math.degrees(ang))))
                self.placed.append(box)
                self.where.setdefault(text, []).append(p)
                self.labels += 1
                return True
        return False

    # ---- everything on the map
    def overlays(self):
        L = {k: rgb(v["color"]) for k, v in self.legend.items()}
        dash = "[7 3.5] 0"

        # property: very light shading on private lots, thin lines, no lot numbers
        lots = [f for f in load("tax_lots_fitted") if self.near(f["geometry"]["coordinates"][0])]
        sh = self.page.new_shape()
        n = 0
        for f in lots:
            if f["properties"].get("private"):
                ring = clip_polygon([self.xy(c[0], c[1]) for c in f["geometry"]["coordinates"][0]], self.rect)
                if len(ring) > 2:
                    sh.draw_polyline(ring + [ring[0]])
                    n += 1
        if n:
            sh.finish(color=None, fill=(1.0, 0.77, 0.0), fill_opacity=0.10, closePath=True)
            sh.commit()
        lot_lines = self.project(lots)
        self.stroke(lot_lines, WHITE, 1.0, casing=False)
        self.stroke(lot_lines, L["lotPrivate"], 0.45, casing=False)

        def area(feats, color, opacity, edge=None):
            """Shade areas. Holes (private land inside a forest, an island in a lake) stay clear."""
            for f in feats:
                g = f.get("geometry")
                for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]) if g else []:
                    if not self.near(poly[0]):
                        continue
                    sh, n = self.page.new_shape(), 0
                    for k, r in enumerate(poly):
                        ring = clip_polygon([self.xy(c[0], c[1]) for c in r], self.rect)
                        if len(ring) > 2:
                            sh.draw_polyline(ring + [ring[0]])
                            n += 1
                        elif k == 0:
                            break                       # the area itself is off the sheet
                    if n:
                        sh.finish(color=edge, width=0.8 if edge else 0, fill=color, fill_opacity=opacity, closePath=True, even_odd=True)
                        sh.commit()

        # public land: national forest, BLM, state and other federal, one light color each
        for key, kinds, opacity in (("landForest", ("National forest",), 0.16), ("landBLM", ("BLM land",), 0.24),
                                    ("landState", ("State land", "State park", "State wildlife area", "Local government land"), 0.24),
                                    ("landOther", None, 0.24)):
            area([f for f in load("land") if f["properties"].get("kind") != "Private land" and
                  ((f["properties"].get("kind") in kinds) if kinds else f["properties"].get("kind") not in LAND_KINDS)], L[key],
                 opacity * (0.55 if self.place and key != "landForest" else 1.0))     # BLM covers whole desert sheets: let the photo through

        # wilderness: shaded so it reads at a glance, the photo still showing through
        sh, n = self.page.new_shape(), 0
        for f in build_layers.separate(load("wilderness")):
            g = f["geometry"]
            for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
                ring = clip_polygon([self.xy(c[0], c[1]) for c in poly[0]], self.rect)
                if len(ring) > 2:
                    sh.draw_polyline(ring + [ring[0]])
                    n += 1
        if n:
            sh.finish(color=None, fill=L["wilderness"], fill_opacity=0.28, closePath=True)
            sh.commit()
        wild = self.project(build_layers.separate(load("wilderness")))
        self.stroke(wild, L["wilderness"], 3.0, dash="[12 4 3 4] 0")

        # reference layers, as on the website: past wildfires, hunting areas and unit lines
        def rings(feats):                    # the outlines of areas, as lines to clip, draw and letter
            out = []
            for f in feats:
                g = f.get("geometry")
                if not g:
                    continue
                polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
                polys = [poly for poly in polys if self.near(poly[0])]
                if polys:
                    out.append({"properties": f["properties"],
                                "geometry": {"type": "MultiLineString", "coordinates": [r for poly in polys for r in poly]}})
            return self.project(out)

        shade = area

        def extra(name):                              # layers an area may not have
            return load(name) if os.path.exists(os.path.join(areas.DATA, name + ".geojson")) else []

        # survey grid: a thin line on the photo; the USGS topo prints its own
        sections = rings(extra("plss")) if self.a.base != "topo" else []
        self.stroke(sections, L["section"], 0.7, casing=False)

        burns = load("burns")
        light = 0.3 if self.place else 1.0      # in Idaho fires and hunting rules cover whole sheets: keep them faint
        shade(burns, L["burn"], 0.2 * light)
        burn_lines = rings(burns)
        self.stroke(burn_lines, L["burn"], 1.3, casing=False)
        hunt_lines = {}
        for kind, key in (("travel", "huntTravel"), ("access", "huntAccess")):
            some = [f for f in load("hunt_areas") if f["properties"].get("kind") == kind]
            shade(some, L[key], 0.14 * light)
            hunt_lines[key] = rings(some)
            self.stroke(hunt_lines[key], L[key], 1.5, casing=False)
        units = rings(load("hunt_units"))
        self.stroke(units, L["huntUnit"], 2.6, dash="[10 5] 0")

        area(load("lakes"), L["creek"], 0.3, edge=L["lake"])
        creeks = self.project(load("creeks"))
        self.stroke(creeks, L["creek"], 1.3, casing=False)

        names = self.project(road_data.names())
        main = [x for x in names if x[0]["kind"] == "main"]
        streets = self.project(road_data.streets())
        self.road(streets, L["roadOther"], 1.7)
        self.road(main, L["roadMain"], 3.6)

        roads = self.project(road_data.roads())
        by = lambda k: [x for x in roads if x[0].get("kind") == k]
        self.road(by("other"), L["roadOther"], 1.7)
        self.road(by("open"), L["roadOpen"], 2.2)
        self.road(by("unclear"), L["roadUnclear"], 2.2, dash=dash)
        self.road(by("closed"), L["roadClosed"], 2.2, dash=dash)

        mv = [(p, parts, "r") for p, parts in self.project(road_data.on_photo(load("mvum_roads")))]
        mv += [(p, parts, "t") for p, parts in self.project(road_data.on_photo(load("mvum_trails")))]

        def mv_color(p, kind):
            s = p.get("symbol")
            if kind == "r":
                return L["mvumHighway"] if s in ("3", "4") else L["mvumSpecial"] if s in ("11", "12") else L["mvumAll"]
            return L["mvumAll"] if s in ("5", "6") else L["mvumTrail50"] if s in ("7", "8", "16", "17") else L["mvumMoto"] if s in ("9", "10") else L["mvumSpecial"]

        def seasonal(p):
            return any(p.get(k) and p[k] != "01/01-12/31" for k in ("car", "motorcycle", "atv"))

        groups = {}
        for p, parts, kind in mv:
            groups.setdefault((mv_color(p, kind), seasonal(p)), []).append((p, parts))
        for (color, seas), items in groups.items():
            self.road(items, color, 3.4, dash="[9 5] 0" if seas else None)

        trails = self.project(build_layers.not_motor(road_data.on_photo(load("trails"))))
        self.stroke([x for x in trails if not x[0].get("wilderness") and not x[0].get("motor")], L["trailOther"], 1.8, dash="[6 3.5] 0")
        self.stroke([x for x in trails if x[0].get("motor") and not x[0].get("wilderness")], L["trailMotor"], 2.4)
        self.stroke([x for x in trails if x[0].get("wilderness")], L["trailWilderness"], 2.8)

        snow = self.project(load("snow_trails"))
        self.stroke(snow, L["trailSnow"], 2.4, dash="[6 3.5] 0")

        # labels, most important first
        for p, parts in main:
            name = p.get("name") or p.get("ref")
            if name and name.endswith(" Street"):
                self.label(name.replace(" Street", " St"), parts, 8.5, WHITE, center=True)
            elif name:
                self.label(name, parts, 10.5, WHITE, gap=4.0)
        self.seasons = {}
        for p, parts, kind in mv:
            for use, word in (("car", "car or jeep"), ("atv", "ATV"), ("motorcycle", "motorcycle")):
                if p.get(use) and p[use] != "01/01-12/31" and (p.get("name") or p.get("id")):
                    self.seasons.setdefault((p.get("name") or p.get("id"), p[use]), []).append(word)
        byday = {}
        for (name, d), words in self.seasons.items():
            byday.setdefault(d.replace("-", " to ") + " (" + ", ".join(sorted(set(words))) + ")", set()).add(name)
        self.seasons = byday
        for p, parts, kind in mv:
            text = p.get("name") or p.get("id") or ""
            dates = sorted({p[k] for k in ("car", "motorcycle", "atv") if p.get(k) and p[k] != "01/01-12/31"})
            if dates:
                text += "  open " + ", ".join(d.replace("-", " to ") for d in dates)
            if text and not self.label(text, parts, 9.5, (1.0, 0.93, 0.80), gap=4.0) and self.place and dates:
                name = p.get("name") or p.get("id")            # too winding for the dates: at least say which trail it is
                if name:
                    self.label(name, parts, 9.5, (1.0, 0.93, 0.80), gap=4.0)
        for p, parts in trails:
            note = sheet_places.closed_note(p)
            text = "  ".join(t for t in (p.get("name") or (p.get("use") if note else ""), note) if t)
            if text:                                  # BLM's own limit (closed part of the year, one kind of machine) goes with the line
                self.label(text, parts, 9.5, (1.0, 0.93, 0.80) if note else (0.80, 1.0, 0.80), spacing=900 if note else 650)
            elif p.get("use"):                        # no name, but BLM says what it is for: single track, ATV, UTV
                self.label(p["use"], parts, 8.5, (1.0, 0.93, 0.80), spacing=800)
        for name, parts in by_name(creeks).items():
            self.label(name, parts, 11, (0.72, 0.90, 1.0), italic=True, spacing=900)
        for name, parts in by_name(streets).items():
            self.label(name.replace(" Street", " St"), parts, 7.5, WHITE, center=True)
        for p, parts in roads:
            note = sheet_places.closed_note(p)
            if p.get("id") or note:
                self.label("  ".join(t for t in (p.get("id"), note) if t), parts, 8, WHITE, gap=2.5, spacing=900 if note else 650)
        for p, parts in wild:
            self.label(p.get("name") or "Wilderness", parts, 10, (0.75, 1.0, 0.75), gap=6, spacing=1200)
        for p, parts in snow:
            if p.get("name"):
                self.label(p["name"], parts, 9.5, (0.80, 0.88, 1.0), gap=4.0)
        for p, parts in units:
            self.label(f"{p.get('name', '')} unit {p.get('num', '')}".strip(), parts, 10.5, (0.98, 0.82, 1.0), gap=5.0, spacing=1400)
        for key in hunt_lines:
            for p, parts in hunt_lines[key]:
                if p.get("name"):
                    self.label(p["name"], parts, 9, (1.0, 0.86, 0.92) if key == "huntTravel" else (0.80, 1.0, 0.96), gap=4.0, spacing=1400)
        for p, parts in burn_lines:
            self.label(f"{p.get('name') or 'Unnamed'} fire {p.get('year', '')}".strip(), parts, 9, (1.0, 0.85, 0.72), gap=4.0, spacing=1400)
        for f in extra("plss") if sections else []:   # section number and township, once per section
            ring = f["geometry"]["coordinates"][0]
            x, y = self.xy(sum(c[0] for c in ring) / len(ring), sum(c[1] for c in ring) / len(ring))
            if 20 < x < self.map - 60 and 20 < y < self.map - 20:
                self.page.insert_text((x, y), f"Sec {f['properties'].get('label', '')}  {f['properties'].get('town', '')}", fontname="helv",
                                      fontsize=8, color=DARK, fill=rgb(self.legend["section"]["color"]), render_mode=2, border_width=0.03)
        for name, key in (("springs", "spring"), ("gates", "gate")):
            for f in extra(name):
                x, y = self.xy(*f["geometry"]["coordinates"][:2])
                if 8 < x < self.map - 8 and 8 < y < self.map - 8:
                    self.badge(x, y, 5, key)
                    if self.a.miles <= 6 and f["properties"].get("name"):
                        self.page.insert_text((x + 7, y + 2.8), f["properties"]["name"], fontname="hebo", fontsize=8.5,
                                              color=DARK, fill=WHITE, render_mode=2, border_width=0.03)
        mines = 0
        for f in load("mines"):                       # old mines and prospects: an X badge; names on the closer sheets
            lon, lat = f["geometry"]["coordinates"][:2]
            x, y = self.xy(lon, lat)
            if 8 < x < self.map - 8 and 8 < y < self.map - 8:
                self.badge(x, y, 5.5, "mine")
                if self.a.miles <= 6 and f["properties"].get("name"):
                    self.page.insert_text((x + 7.5, y + 2.8), f["properties"]["name"], fontname="hebo", fontsize=9,
                                          color=DARK, fill=WHITE, render_mode=2, border_width=0.03)
                mines += 1
        print(f"mines: {mines}")
        n = 0
        for f in load("sites") + extra("sites_more") + extra("sites_osm") + extra("sites_access"):                       # campgrounds, trailheads, cabins: the legend's badges
            lon, lat = f["geometry"]["coordinates"][:2]
            x, y = self.xy(lon, lat)
            if 12 < x < self.map - 12 and 12 < y < self.map - 12:
                self.badge(x, y, 9, f["properties"]["icon"])
                self.page.insert_text((x + 12, y + 3.5), f["properties"]["name"], fontname="hebo", fontsize=10,
                                      color=DARK, fill=WHITE, render_mode=2, border_width=0.045)
                n += 1
        if self.place and self.a.base != "topo":      # the topo prints its own place names; a photo has none
            sizes = {"Town or place": 15, "Summit": 11, "Basin": 11, "Flat": 11, "Ridge": 11, "Gap": 10}
            for f in sorted(load("places"), key=lambda f: -sizes.get(f["properties"].get("kind"), 0)):
                size, name = sizes.get(f["properties"].get("kind")), f["properties"].get("name")
                c = f["geometry"]["coordinates"]
                if not size or not name or not c:
                    continue
                x, y = self.xy(*(c[0] if isinstance(c[0], list) else c)[:2])
                w = pymupdf.get_text_length(name, fontname="hebo", fontsize=size)
                for dx, dy in ((0, 0), (0, -size * 1.6), (0, size * 1.6), (-w * 0.7, 0), (w * 0.7, 0), (-w * 0.7, -size * 2), (w * 0.7, size * 2)):
                    box = (x + dx - w / 2 - 2, y + dy - size, x + dx + w / 2 + 2, y + dy + 4)
                    if box[0] >= 4 and box[1] >= 4 and box[2] <= self.map - 4 and box[3] <= self.map - 4 and not any(
                            box[0] < q[2] and box[2] > q[0] and box[1] < q[3] and box[3] > q[1] for q in self.placed):
                        break
                else:
                    continue
                x, y = x + dx, y + dy
                self.page.insert_text((x - w / 2, y), name, fontname="hebo", fontsize=size, color=DARK, fill=(1.0, 0.98, 0.75),
                                      render_mode=2, border_width=0.045)
                self.placed.append(box)
                self.labels += 1
        print(f"labels placed: {self.labels}; sites: {n}")

    def badge(self, x, y, r, key):
        """A site's badge as the website draws it: white ring, colored disc, white picture (js/legend.js)."""
        pg, e = self.page, self.legend[key]
        pg.draw_circle((x, y), r, color=None, fill=WHITE)
        pg.draw_circle((x, y), r * 0.87, color=None, fill=rgb(e["color"]))
        u = 2 * r / 14
        sh = pg.new_shape()
        for poly in e["icon"]:
            pts = [(x - r + (a * 0.92 + 2.4) * u, y - r + (b * 0.92 + 2.4) * u) for a, b in poly]
            sh.draw_polyline(pts + [pts[0]])
        sh.finish(color=None, fill=WHITE, closePath=True)
        sh.commit()

    # ---- legend strip: the approved Trailcheat design (cream band, pine access strip, five or six columns)
    def words(self, x, y, text, size, color=INK, font="helv"):
        self.page.insert_text((x, y), text, fontname=font, fontsize=size, color=color)

    @staticmethod
    def wrap(text, size, width, font="helv"):
        lines, line = [], ""
        for word in text.split():
            longer = f"{line} {word}".strip()
            if line and pymupdf.get_text_length(longer, fontname=font, fontsize=size) > width:
                lines.append(line)
                line = word
            else:
                line = longer
        return lines + [line]

    def heading(self, x, w, y, text, small=""):
        pg = self.page
        pg.draw_rect(pymupdf.Rect(x, y - 15, x + 5, y + 3), color=None, fill=ORANGE)
        self.words(x + 16, y, text, 20, PINE, "hebo")
        if small:
            self.words(x + 28 + pymupdf.get_text_length(text, fontname="hebo", fontsize=20), y, small, 13, RUST, "hebo")
        pg.draw_line((x, y + 9), (x + w, y + 9), color=RULE, width=1)

    def sample(self, k, r):
        """One legend sample, drawn the way the line or area is drawn on the map."""
        pg, L, mid = self.page, self.legend, (r.y0 + r.y1) / 2
        if k in ("mine", "gate", "spring"):
            pg.draw_rect(r, color=RULE, fill=WHITE, width=0.8)
            self.badge((r.x0 + r.x1) / 2, mid, 9, k)
            return
        pg.draw_rect(r, color=None, fill=(0.24, 0.30, 0.20))
        if k == "number":
            t = "312A" if self.place else "7355070"
            self.words((r.x0 + r.x1 - pymupdf.get_text_length(t, fontname="hebo", fontsize=11)) / 2, mid + 4, t, 11, WHITE, "hebo")
            return
        e = L[k]
        color = rgb(e["color"])
        if e.get("fill"):
            box = pymupdf.Rect(r.x0 + 12, r.y0 + 4, r.x1 - 12, r.y1 - 4)
            if k == "lotPrivate":
                pg.draw_rect(box, color=None, fill=(1.0, 0.77, 0.0), fill_opacity=0.35)
            if k == "lake":
                pg.draw_rect(box, color=None, fill=rgb(L["creek"]["color"]), fill_opacity=0.3)
            if k == "wilderness":
                pg.draw_rect(box, color=None, fill=color, fill_opacity=0.28)
            if k in ("burn", "huntTravel", "huntAccess"):
                pg.draw_rect(box, color=None, fill=color, fill_opacity=0.3)
            if k.startswith("land"):
                pg.draw_rect(box, color=None, fill=color, fill_opacity=0.16 if k == "landForest" else 0.24)
            pg.draw_rect(box, color=color, width=1.6, dashes="[12 4 3 4] 0" if k == "wilderness" else None)
        else:
            wd = 4.0 if k == "roadMain" else 1.6 if k == "creek" else 2.8 if k.startswith("trail") else 3.4 if k.startswith("mvum") else 2.2
            dsh = ("[9 5] 0" if k.startswith("mvum") else "[7 3.5] 0") if e.get("dash") else None
            pg.draw_line((r.x0 + 6, mid), (r.x1 - 6, mid), color=DARK, width=wd + 1.5)
            pg.draw_line((r.x0 + 6, mid), (r.x1 - 6, mid), color=color, width=wd, dashes=dsh)

    def rows(self, keys, x, w, y, pitch, badges=False):
        """Samples with their labels: one size for the whole group, the largest that keeps every label on one line."""
        label = {k: self.legend[k]["label"] if k != "number" else
                 ("Road and trail numbers, as the agencies list them" if self.place else "Road numbers: 7355070 is spur 070 off road 7355")
                 for k in keys}
        left = 34 if badges else 82 if w > 460 else 72
        size = 15.0
        while size > 13 and any(len(self.wrap(t, size, w - left)) > 1 for t in label.values()):
            size -= 0.5
        for k in keys:
            mid = y + pitch / 2
            if badges:
                self.badge(x + 13, mid, 11.5, k)
            else:
                self.sample(k, pymupdf.Rect(x, mid - 11.5, x + left - 12, mid + 11.5))
            lines = self.wrap(label[k], size, w - left)
            if len(lines) * size * 1.12 > pitch + 2:
                raise SystemExit(f"legend label does not fit: {label[k]}")
            for i, t in enumerate(lines):
                self.words(x + left, mid + size * 0.35 + (i - (len(lines) - 1) / 2) * size * 1.12, t, size)
            y += pitch

    def paragraphs(self, items, x, w, y, bottom, largest, smallest, what):
        """Bulleted paragraphs in the largest size that fits; the first one is the warning in bold. Nothing is ever cut."""
        size = largest
        while True:
            sets = [(self.wrap(t, size, w - 16, "hebo" if bold else "helv"), bold) for t, bold in items]
            gap = size * 0.6
            need = sum(len(s) for s, _ in sets) * size * 1.2 + gap * (len(sets) - 1)
            if need <= bottom - y:
                break
            size -= 0.25
            if size < smallest:
                raise SystemExit(f"{what} does not fit")
        gap += min(gap, (bottom - y - need) / max(1, len(sets) - 1))
        y += size
        for lines, bold in sets:
            self.page.draw_rect(pymupdf.Rect(x, y - size * 0.55, x + 5, y - size * 0.55 + 5), color=None, fill=ORANGE)
            for t in lines:
                self.words(x + 16, y, t, size, RUST if bold else INK, "hebo" if bold else "helv")
                y += size * 1.2
            y += gap
        return size

    def legend_strip(self):
        pg, W, top, a = self.page, self.map, self.map, self.a
        band = lambda y0, y1, color: pg.draw_rect(pymupdf.Rect(0, top + y0, W, top + y1), color=None, fill=color)
        band(0, LEGEND_H, PAPER)
        band(0, 154, CREAM)
        band(154, 204, PINE)
        band(LEGEND_H - 36, LEGEND_H, CREAM)
        band(0, 5, PINE)

        # logo, title, picture, north and scale
        brand.place_svg(pg, "trailcheat.svg", pymupdf.Rect(34, top + 23, 414, top + 103))
        url = "trailcheat.com"
        self.words(224 - pymupdf.get_text_length(url, fontname="hebo", fontsize=23) / 2, top + 126, url, 23, PINE, "hebo")
        pg.draw_line((460, top + 28), (460, top + 130), color=RULE, width=1.5)
        span = max(0.5, a.miles / 6)                      # miles on the scale bar: the bar is then the same length on every sheet
        bar = span * 1609.344 / (self.x1 - self.x0) * W
        sx = W - 34 - bar
        north = sx - 98
        size = 80.0
        while pymupdf.get_text_length(a.title, fontname="tibo", fontsize=size) > north - 60 - 502 - 430:
            size -= 1
        self.words(502, top + 90, a.title, size, PINE, "tibo")
        detail = "USGS TOPOGRAPHIC BASE" if a.base == "topo" else f"SATELLITE, {a.ft:g} FOOT DETAIL"
        under = f"{a.miles:g} × {a.miles:g} MILES     /     {detail}"
        self.words(507, top + 128, under, 20, RUST, "hebo")
        left = 502 + max(pymupdf.get_text_length(a.title, fontname="tibo", fontsize=size),
                         pymupdf.get_text_length(under, fontname="hebo", fontsize=20) + 5) + 24
        wide = min(1079.0, north - 40 - left)
        if wide >= 300:
            right = north - 40
            brand.place_svg(pg, "panorama.svg", pymupdf.Rect(right - wide, top + 154 - wide * 149 / 1079, right, top + 154))
        for color, side in ((PINE, -1), (ORANGE, 1)):
            sh = pg.new_shape()
            sh.draw_polyline([(north, top + 32), (north + side * 34, top + 104), (north, top + 86), (north, top + 32)])
            sh.finish(color=None, fill=color, closePath=True)
            sh.commit()
        self.words(north - pymupdf.get_text_length("North is up", fontname="hebo", fontsize=14) / 2, top + 127, "North is up", 14, PINE, "hebo")
        self.words(sx, top + 52, "DISTANCE IN MILES", 16, PINE, "hebo")
        pg.draw_rect(pymupdf.Rect(sx, top + 70, sx + bar, top + 83), color=PINE, fill=PAPER, width=1.5)
        pg.draw_rect(pymupdf.Rect(sx, top + 70, sx + bar / 2, top + 83), color=PINE, fill=PINE, width=1.5)
        end = f"{span:g} mile" + ("s" if span > 1 else "")
        for d, t, k in ((0, "0", 0), (bar / 2, f"{span / 2:g}", 0.5), (bar, end, 1)):
            self.words(sx + d - k * pymupdf.get_text_length(t, fontname="hebo", fontsize=18), top + 111, t, 18, PINE, "hebo")

        # access warning
        self.words(36, top + 187, "ACCESS", 20, SUN, "hebo")
        self.words(156, top + 187, "A line shows that a road exists or existed. It is not permission to drive it. "
                   "For planning only; carry the official Forest Service motor vehicle use map.", 20, PAPER, "hebo")
        tag = "Off Road. Offline. On track."
        self.words(W - 34 - pymupdf.get_text_length(tag, fontname="tibo", fontsize=24), top + 188, tag, 24, CREAM, "tibo")

        # columns: a sheet with seasonal routes has a sixth one for their dates
        gap = 44
        widths = [456, 446, 438, 262, 508] if self.place and self.seasons else [540, 520, 500, 330]
        widths.append(W - 68 - sum(widths) - gap * len(widths))
        xs = [34 + sum(widths[:i]) + gap * i for i in range(len(widths))]
        for x in xs[1:]:
            pg.draw_line((x - gap / 2, top + 224), (x - gap / 2, top + 624), color=RULE, width=1)
        y0, y1, head = top + 260, top + 626, top + 242
        self.heading(xs[0], widths[0], head, "Roads")
        self.rows(["roadMain", "roadOpen", "roadClosed", "roadUnclear", "roadOther", "number"], xs[0], widths[0], y0, 26)
        self.heading(xs[0], widths[0], top + 450, "Motor vehicle routes", "MVUM, national forest only" if self.place else "MVUM, Umatilla side only")
        self.rows(["mvumAll", "mvumHighway", "mvumTrail50", "mvumMoto", "mvumSpecial", "mvumSeasonal"], xs[0], widths[0], top + 467, 26)
        self.heading(xs[1], widths[1], head, "Trails and land")
        land = ["trailWilderness", "trailMotor", "trailOther", "wilderness", "landForest", "landBLM", "landState", "landOther",
                "lotPrivate", "lotPublic", "creek", "lake"]
        self.rows(land, xs[1], widths[1], y0, (y1 - y0) / len(land))
        self.heading(xs[2], widths[2], head, "For reference")
        ref = ["huntUnit", "huntTravel", "huntAccess", "burn", "mine", "trailSnow", "gate", "spring", "section"]
        self.rows(ref, xs[2], widths[2], y0, (y1 - y0) / len(ref))
        self.heading(xs[3], widths[3], head, "Places")
        sites = [k for k in self.legend if k.startswith("site")]
        self.rows(sites, xs[3], widths[3], y0, (y1 - y0) / len(sites), badges=True)
        self.heading(xs[4], widths[4], head, "Before you go")
        notes = self.idaho_notes() if self.place else (
            "No MVUM data exists for the Whitman or Malheur sides, including the forest just east of Granite. "
            "A missing route there does not mean open or closed. Ask first: Whitman Ranger District, 541-523-4476.\n\n"
            "Tan roads may be private, gated or grown over.\n\n"
            "Hunting lines are for reference: ODFW regulations decide. Old mines are dangerous: stay out.\n\n"
            "Fuel, clinics, lookouts and gates come from OpenStreetMap volunteers: many are missing. A spring may be dry or unsafe to drink.\n\n"
            "Property lines are approximate, not a survey. In town they were moved to fit the photo; elsewhere they can sit tens of feet off.\n\n"
            "Every name and number on this map is real text: use your viewer's search to find a road or creek.")
        got = self.paragraphs([(t, i == 0) for i, t in enumerate(notes.split("\n\n"))], xs[4], widths[4], y0, y1, 17, 11.5, "Before you go")
        print(f"notes at {got} pt")
        if len(xs) > 5:
            self.heading(xs[5], widths[5], head, "Open only part of the year", "MVUM dates")
            table = [(f"{when}: " + ", ".join(sorted(names)), False) for when, names in sorted(self.seasons.items())]
            got = self.paragraphs(table, xs[5], widths[5], y0, y1, 14, 9, "the table of seasonal dates")
            print(f"seasonal routes listed: {sum(map(len, self.seasons.values()))} at {got} pt")

        if a.base == "topo":
            base = "Topographic base: USGS The National Map. "
        elif self.place:
            base = "Photos: USDA NAIP, newest flight (2025 over most of Idaho). "
        else:
            base = "Photos: Oregon Statewide Imagery Program 2024. "
        lots = ("Property lines: Idaho counties through the State of Idaho public parcel layer. Hunting: Idaho Fish and Game. "
                if self.place else "Property lines: Grant and Baker county tax lots. ")
        credit = (base + "Roads and routes: USFS, USGS, BLM, © OpenStreetMap contributors. " + lots +
                  "Land type: USFS and BLM. Sites: USFS, BLM and © OpenStreetMap. Survey grid: BLM. "
                  f"Made {time.strftime('%B %Y')}. NAD83 / UTM zone 11N. Free public service: no charge.")
        self.words(34, top + LEGEND_H - 13, credit, min(14, 14 * (W - 68) / pymupdf.get_text_length(credit, fontname="helv", fontsize=14)))

    def idaho_notes(self):
        p = self.place
        forest = ("On national forest the motor vehicle use map (MVUM) is the legal authority: check the current one. "
                  if p["forest"] else "Most riding here is on BLM land: the map shows the routes BLM lists, and the BLM field office decides. ")
        return (forest + "A line here, or no line, does not mean open or closed. Fire, mud and emergency closures and posted signs come first. "
                "Ask first: " + p["ask"] + "\n\n"
                "Dates are a summary of the records: vehicle type and width limits apply too. Tan roads may be private, gated or grown over. "
                "A road or trail across private land needs a legal right of way or the owner's permission, even if it is drawn here.\n\n"
                "Land with no color: do not assume it is public. Colored public land can still be closed to motor vehicles. State, county, city and "
                "other federal land have their own rules. Property lines are approximate, not a survey, and many are missing: some counties do not "
                "share theirs, and only parcels of about 10 acres or more are drawn.\n\n"
                "Hunting lines are for reference: Idaho Fish and Game regulations decide. Old mines are dangerous: stay out. "
                + ("Gates are not mapped yet on part or all of this sheet: expect some. " if self.no_gates else "") +
                "Fuel, clinics, lookouts and gates come from OpenStreetMap volunteers: many are missing. A spring may be dry or unsafe to drink.\n\n"
                "Every name and number on this map is real text: use your viewer's search to find a road or creek.")

    # ---- georeference (ISO 32000 geospatial viewport), so map apps can show your position
    def georeference(self):
        doc, page = self.doc, self.page
        corners = [(self.x0, self.y0), (self.x0, self.y1), (self.x1, self.y1), (self.x1, self.y0)]  # ll, ul, ur, lr
        gpts = []
        for e, n in corners:
            lon, lat = TO_GEO.transform(e, n)
            gpts += [f"{lat:.8f}", f"{lon:.8f}"]
        unit = "0 0 0 1 1 1 1 0"
        wkt = CRS.from_epsg(26911).to_wkt("WKT1_ESRI").replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        m = doc.get_new_xref()
        doc.update_object(m, f"<</Type/Measure/Subtype/GEO/Bounds[{unit}]/GPTS[{' '.join(gpts)}]/LPTS[{unit}]"
                             f"/GCS<</Type/PROJCS/EPSG 26911/WKT({wkt})>>>>")
        v = doc.get_new_xref()
        doc.update_object(v, f"<</Type/Viewport/Name(Map)/BBox[0 {LEGEND_H} {self.map:.3f} {LEGEND_H + self.map:.3f}]"
                             f"/Measure {m} 0 R>>")
        doc.xref_set_key(page.xref, "VP", f"[{v} 0 R]")

    def build(self):
        a = self.a
        print(f"sheet: {a.miles:g} x {a.miles:g} miles at {a.ft:g} ft, {self.px} px, "
              f"page {self.map / 72:.1f} x {(self.map + LEGEND_H) / 72:.1f} in")
        self.photo()
        self.overlays()
        self.legend_strip()
        self.georeference()
        self.doc.set_metadata({"title": f"{a.title} {a.miles:g} x {a.miles:g} mile {'topo' if a.base == 'topo' else 'satellite'} map",
                               "subject": "Geotagged map for offline use", "producer": "Trailcheat"})
        self.doc.save(a.out, deflate=True, garbage=3)
        print(f"saved {a.out}: {os.path.getsize(a.out) / 1e6:.1f} MB")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--miles", type=float, default=3, help="sheet side in miles")
    ap.add_argument("--ft", type=float, default=1, help="photo detail in feet per pixel")
    ap.add_argument("--east", type=int, default=0, help="sheets east of the town sheet (negative = west)")
    ap.add_argument("--north", type=int, default=0, help="sheets north of the town sheet (negative = south)")
    ap.add_argument("--place", choices=sorted(sheet_places.PLACES), help="a riding area from sheet_places.py instead of Granite")
    ap.add_argument("--base", choices=("sat", "topo"), default="sat", help="satellite photo or USGS topo underneath")
    ap.add_argument("--title", default="Granite, Oregon")
    ap.add_argument("--out", required=True)
    ap.add_argument("--cache", default="~/.cache/backroad-country-maps")
    args = ap.parse_args()
    if args.place:
        args.title = sheet_places.PLACES[args.place]["title"]
    Sheet(args).build()
