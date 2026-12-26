"""Cell coverage -> layers/<area>/cell.json, for every area.

Source: FCC National Broadband Map, Broadband Data Collection, "4G LTE, hexagon coverage, GeoPackage" for one carrier and
state at a time, https://broadbandmap.fcc.gov/data-download/data-by-provider (no account; the site refuses scripts, so the
files are downloaded by hand in a browser). It is what the CARRIERS report (4G at 5 Mbps down, 1 up), not a measurement.
Put the zips in private/fcc/ (never committed: 1.2 GB) and run:  python3 tools/build_cell.py   (needs: h3, shapely)

The FCC's hexagons are about 1,100 ft across (H3 size 9). Seven of them make one of ours (size 8, about half a mile): it counts
as covered when at least 6 of the 7 are: showing signal where there is none is the mistake that matters out here. For each carrier (v Verizon, a AT&T, t T-Mobile): 2 = also in a moving vehicle,
1 = outdoors only, left out = nothing reported. Hexagons that say the same are merged into one shape.
"""
import collections, glob, json, os, re, sqlite3, sys, tempfile, zipfile
from concurrent.futures import ProcessPoolExecutor

import h3
from shapely.geometry import box, shape, mapping
from shapely import set_precision

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import areas

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CARRIER = {"131425": "v", "130077": "a", "130403": "t"}
NEED = 6                 # of 7
STATES = {"16", "30", "32", "41"}


def one(path):
    """(carrier, {our hexagon: [covered, covered in a vehicle]}) from one FCC file."""
    state, who = re.match(r"bdc_(\d+)_(\d+)_4GLTE", os.path.basename(path)).groups()
    n = {}
    with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(path) as z:
        name = [x for x in z.namelist() if x.endswith(".gpkg")][0]
        with z.open(name) as src, open(os.path.join(tmp, "f.gpkg"), "wb") as out:
            while chunk := src.read(1 << 22):
                out.write(chunk)
        db = sqlite3.connect(os.path.join(tmp, "f.gpkg"))
        table = db.execute("select table_name from gpkg_contents").fetchone()[0]
        rows = 0
        for cell, tech, pid, moving in db.execute(f'select h3_res9_id, technology, providerid, environmnt from "{table}"'):
            if tech != 400 or str(pid) != who or moving not in (0, 1):
                raise SystemExit(f"{path}: not what was expected ({tech}, {pid}, {moving})")
            rows += 1
            k = n.setdefault(h3.cell_to_parent(cell, 8), [0, 0])
            k[0] += 1
            k[1] += moving
        db.close()
    return state, CARRIER[who], rows, n


def main():
    files = sorted(glob.glob(os.path.join(ROOT, "private", "fcc", "bdc_*_4GLTE_*.zip")))
    total = {c: collections.defaultdict(lambda: [0, 0]) for c in "vat"}
    seen = set()
    with ProcessPoolExecutor(4) as pool:
        for state, c, rows, n in pool.map(one, files):
            seen.add((state, c))
            print(state, c, f"{rows:,} FCC hexagons", flush=True)
            for k, (x, y) in n.items():            # a hexagon on a state line gets its seven from both files
                total[c][k][0] += x
                total[c][k][1] += y
    want = {(s, c) for s in STATES for c in "vat"}
    if seen != want:
        raise SystemExit(f"files missing: {sorted(want - seen)}")
    says = collections.defaultdict(dict)
    for c in "vat":
        for k, (x, y) in total[c].items():
            if x >= NEED:
                says[k][c] = 2 if y >= NEED else 1
    size = 0
    for a, d in areas.AREAS.items():
        folder = os.path.join(ROOT, "layers", a)
        if not os.path.isdir(folder):
            continue
        w, s, e, n = d["box"]
        edge, groups = box(w, s, e, n), collections.defaultdict(list)
        m = 0.02
        for k in h3.geo_to_cells(mapping(box(w - m, s - m, e + m, n + m)), 8):
            if k in says:
                groups[tuple(says[k].get(c, 0) for c in "vat")].append(k)
        feats = []
        for key, cells in sorted(groups.items()):
            g = shape(h3.cells_to_h3shape(cells).__geo_interface__).buffer(0).intersection(edge)
            g = set_precision(g, 0.0001)
            polys = [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and not p.is_empty]
            if polys:
                geo = {"type": "MultiPolygon", "coordinates": [mapping(p)["coordinates"] for p in polys]}
                geo = json.loads(json.dumps(geo), parse_float=lambda v: round(float(v), 4))
                feats.append({"type": "Feature", "properties": {c: v for c, v in zip("vat", key) if v}, "geometry": geo})
        path = os.path.join(folder, "cell.json")
        with open(path, "w") as f:
            json.dump({"type": "FeatureCollection", "features": feats}, f, separators=(",", ":"))
        size += os.path.getsize(path)
        print(f"{a}: {len(feats)} shapes, {os.path.getsize(path) / 1e3:.0f} KB")
    print(f"{size / 1e6:.1f} MB in all")
    path = os.path.join(ROOT, "layers", "areas.json")
    index = json.load(open(path))
    for x in index:
        if os.path.exists(os.path.join(ROOT, "layers", x["id"], "cell.json")):
            x["files"] = sorted(set(x["files"]) | {"cell"})
    json.dump(index, open(path, "w"), separators=(",", ":"))


if __name__ == "__main__":
    main()
