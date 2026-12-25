"""Nevada's own sources, used by the fetch tools for areas marked "NV" in areas.py. Checked 25 Dec 2026.

- Who manages the land: BLM Nevada surface management records. Terms: "Reference and acknowledge the Bureau of Land
  Management in products derived from this map." BLM says they were last matched to the survey lines in 2010 and have
  known alignment errors, so a boundary can be off by some hundreds of feet.
- Hunting units: Nevada Department of Wildlife, "public information ... available for download without restrictions";
  no warranty. The state regulations decide.
- Recreation sites: BLM's national recreation site points.

Left out on purpose:
- Parcels. The state's layer (Division of Water Resources, from the State Demographer) says it may not be copied or
  shared (Nevada Revised Statutes chapter 250). Copies others have posted are not used either, and no public service run by
  a northern Nevada county was found. A tap still says "Private land", from the land records above.
- BLM routes. BLM's national route layer (BLM_Natl_GTLF_Public_Display) has none for northern Nevada, so its roads and
  trails come from the Forest Service, USGS and OpenStreetMap alone, and nothing here says which BLM routes are open.
- State trust land has no layer of its own: the land records show "State land".
"""
import json
import os
import time
import urllib.parse
import urllib.request

import areas

LAND = ("https://gis.blm.gov/nvarcgis/rest/services/BLM_Nevada_Surface_Management_Agency/"
        "BLM_Nevada_Surface_Management_Agency/MapServer/0/query")
LAND_KIND = {"BLM": "BLM land", "FS": "National forest", "PVT": "Private land", "NVST": "State land", "BIA": "Tribal land",
             "FWS": "National wildlife refuge", "NPS": "National Park Service land", "BR": "Bureau of Reclamation land",
             "DOD": "Military land", "DOE": "Department of Energy land"}      # "Water" is left to the lakes layer
FOREST = "Humboldt-Toiyabe National Forest"      # the only forest the Forest Service lists in northern Nevada
UNITS = "https://services.arcgis.com/RyxlXSfFi87rAosq/arcgis/rest/services/NDOW_Hunt_Units/FeatureServer/0"
SITES = "https://gis.blm.gov/arcgis/rest/services/recreation/BLM_Natl_Recs_pts/MapServer/23/query"      # 23: every kind
SITE_KIND = (("Campground", "siteCamp"), ("Campsite", "siteCamp"), ("Trail Head", "siteTrailhead"), ("Trailhead", "siteTrailhead"),
             ("OHV", "siteTrailhead"), ("Boat", "siteBoat"), ("Picnic", "sitePicnic"), ("Group Shelter", "sitePicnic"),
             ("Interpretive", "siteInfo"), ("Point of Interest", "siteInfo"), ("Scenic Overlook", "siteInfo"),
             ("Visitor Center", "siteInfo"))


def post(url, **q):
    req = urllib.request.Request(url, data=urllib.parse.urlencode(dict(q, f="json")).encode())
    with urllib.request.urlopen(req, timeout=600) as r:
        d = json.load(r)
    if "features" not in d and "count" not in d:
        raise SystemExit(f"{url} did not answer: {str(d)[:200]}")
    return d


def counted(url, got, **q):
    """A busy server at times sends nothing, or too little, without an error: compare with its own count."""
    want = post(url, geometry=areas.BOX_TEXT, geometryType="esriGeometryEnvelope", inSR=4326, returnCountOnly="true", **q)["count"]
    if want != len(got):
        raise SystemExit(f"{url} holds {want} for this area but sent {len(got)}: run this again")
    return got


def statewide():
    """The land records hold one shape per agency for the whole state, so they are fetched once a week at most and kept
    outside the repository; each area then cuts out its own piece."""
    path = os.path.expanduser("~/.cache/trailcheat/nevada_land.json")
    if not os.path.exists(path) or time.time() - os.path.getmtime(path) > 7 * 86400:
        got = {}
        for abbr in [f["attributes"]["ABBR"] for f in post(LAND, where="1=1", outFields="ABBR", returnGeometry="false")["features"]]:
            d = post(LAND, where=f"ABBR='{abbr}'", outFields="ABBR", outSR=4326, maxAllowableOffset=0.0003, geometryPrecision=5)
            if d.get("exceededTransferLimit") or not d["features"]:
                raise SystemExit(f"BLM Nevada did not send all of {abbr}")
            got[abbr] = [r for f in d["features"] for r in f["geometry"]["rings"]]
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path + f".{os.getpid()}", "w") as f:
            json.dump(got, f)
        os.replace(path + f".{os.getpid()}", path)
    with open(path) as f:
        return json.load(f)


LINE = 41.9975      # Nevada's north edge, as its own land records draw it


def north(out):
    """Idaho's and Oregon's records also hold some land in Nevada. Two copies would shade darker: keep theirs north of the line."""
    def cut(ring):
        got = []
        for a, b in zip(ring, ring[1:]):
            if a[1] >= LINE:
                got.append(a[:2])
            if (a[1] >= LINE) != (b[1] >= LINE):
                got.append([round(a[0] + (b[0] - a[0]) * (LINE - a[1]) / (b[1] - a[1]), 5), LINE])
        return got + got[:1] if len(got) >= 3 else None

    for f in out[:]:
        f["properties"]["name"] = f["properties"]["name"].replace("Mcdermitt", "McDermitt")
        g = f["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        polys = [[r for r in map(cut, poly) if r] for poly in polys if cut(poly[0])]
        if polys:
            f["geometry"] = {"type": "MultiPolygon", "coordinates": polys} if len(polys) > 1 else {"type": "Polygon", "coordinates": polys[0]}
        else:
            out.remove(f)


def land(out, seen):
    import fetch_land
    north(out)
    w, s, e, n = areas.BOX
    for abbr, rings in statewide().items():
        near = [r for r in rings if min(p[0] for p in r) < e and max(p[0] for p in r) > w
                and min(p[1] for p in r) < n and max(p[1] for p in r) > s]
        if not near:
            continue
        if abbr not in LAND_KIND:
            seen[abbr] = seen.get(abbr, 0) + len(near)
            continue
        for poly in fetch_land.clip(near, areas.BOX):
            out.append({"type": "Feature", "properties": {"kind": LAND_KIND[abbr], "name": FOREST if abbr == "FS" else ""},
                        "geometry": {"type": "Polygon", "coordinates": poly}})


def hunt_units(ask, feature):
    """The label on the map reads "<name> unit <number>", so these read "Nevada unit 061"."""
    where = "is_active='true' AND is_open='true'"
    return [feature({"name": "Nevada", "num": f["properties"].get("display_name")}, f["geometry"])
            for f in counted(UNITS + "/query", ask(UNITS, where=where, fields="display_name", offset_deg=0.0002), where=where)
            if f.get("geometry") and f["properties"].get("display_name")]


def sites(out, seen, skipped):
    where = "WEB_DISPLAY='YES' AND ADMIN_ST IN ('NV','OR')"
    d = post(SITES, where=where, geometry=areas.BOX_TEXT, geometryType="esriGeometryEnvelope",
             inSR=4326, outSR=4326, outFields="FET_SUBTYPE,FET_NAME,WEB_LINK", geometryPrecision=6)
    if d.get("exceededTransferLimit"):
        raise SystemExit("BLM did not send every site")
    for f in counted(SITES, d["features"], where=where):
        a, g = f["attributes"], f.get("geometry")
        sub, name = a.get("FET_SUBTYPE") or "", " ".join((a.get("FET_NAME") or "").split())
        icon = next((i for word, i in SITE_KIND if word.lower() in sub.lower()), None)
        name = name.title() if name.isupper() else name
        if not icon or not g or not name or (name.lower(), icon) in seen:
            skipped[sub] = skipped.get(sub, 0) + 1
            continue
        seen.add((name.lower(), icon))
        url = a.get("WEB_LINK") or ""
        props = {"name": name, "icon": icon, "url": url if url.startswith("https://www.blm.gov/") else "",
                 "note": "BLM site (%s). From BLM records. Seasons, fees and closures change: check before you go." % sub.lower()}
        out.append({"type": "Feature", "properties": {k: v for k, v in props.items() if v},
                    "geometry": {"type": "Point", "coordinates": [g["x"], g["y"]]}})
