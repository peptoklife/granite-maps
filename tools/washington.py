"""Washington's own sources, used by the fetch tools for areas marked "WA" in areas.py. Checked 26 Dec 2026.
Its land() needs the shapely library (~/.cache/trailcheat/venv/bin/python has it): run make_area.py with that Python.

- State land: DNR Managed Land Parcels, only what DNR owns with the right to the surface (parcel type 1; the others are
  easements and land already sold). Terms: "as is", no warranty.
- Who manages the other public land, and tribal land: DNR's Major Public Lands (non-DNR), last updated October 2021. Terms: "as
  available and with all faults", check it yourself before acting on it. Tribal land there is the reservation's outer line, so
  private lots inside it also read "Tribal land". Small town and county pieces, schools, prisons and hospitals are left out.
- Roads: DNR Active Roads. No terms stated on the service page. DNR says a road of unknown status "may not be drivable":
  only roads it lists as active are used, and private, city and power line roads are left out.
- Trails: Washington State Trails Database, Recreation and Conservation Office (RCO), version 2.0, April 2025. Terms: "Public
  Information"; "for informational purposes only and is not intended to be used for route-finding or navigation". So it is
  drawn as a record and never as proof that a trail is open. On national forest land its motor fields are not used: the
  motor vehicle use map decides there.
- Hunting: Fish and Wildlife (WDFW) game management units, April 2026 to March 2027. No terms stated on the polygon layer; the
  line layer says the wording in the pamphlet takes precedence. Get the new one each April.
- Water access sites: WDFW. No terms stated; credit "Washington Department of Fish and Wildlife".
- Sno-parks and groomed snowmobile trails: State Parks, Winter Recreation Program. Terms: "as is", no warranty.
- Recreation sites: DNR ("as is", no warranty) and BLM's national recreation points (BLM files Washington under Oregon).
- Parcels: the state's Current Parcels, April 2026, from the counties. Terms: "may be freely used, copied, modified,
  redistributed ... for any purpose, including commercial use"; not for legal, engineering or surveying use. This copy holds
  no owner names, but it has addresses and values: ask for the shape and the record number only, never for those.
- Wilderness in the national parks and refuges: Wilderness Connect, University of Montana. Terms: "available for public use
  of any kind", credit requested. (The Forest Service and BLM layers hold only their own.)

Left out on purpose:
- BLM Oregon/Washington's own road and trail service. It covers Washington too, but calls itself both "Internal BLM Use Only. Not
  for release" and a publication dataset: ask BLM first. An area that also reaches into Oregon still gets it, as Oregon does.
- WDFW's private land hunting access, and closures for hunting season: not looked into yet.
"""
import json
import os
import re

import areas
from montana import ask, everything

DNR = "https://gis.dnr.wa.gov/site3/rest/services/"
OWNED = DNR + "Public_Boundaries/WADNR_PUBLIC_Cadastre_OpenData/MapServer/6"
STATE = DNR + "Public_Boundaries/WADNR_PUBLIC_Cadastre_OpenData/MapServer/10"
OTHERS = DNR + "Public_Boundaries/WADNR_PUBLIC_Major_Public_Lands_NonDNR/MapServer/1"
TRIBAL = DNR + "Public_Boundaries/WADNR_PUBLIC_Major_Public_Lands_NonDNR/MapServer/2"
ROADS = DNR + "Public_Transportation/WADNR_PUBLIC_ENG_Roads/MapServer/5"
DNR_SITES = "https://gis.dnr.wa.gov/site2/rest/services/Recreation/DNR_Recreation_Sites/MapServer/0"
TRAILS = "https://services2.arcgis.com/TGEC20q86HQAeMS6/arcgis/rest/services/WA_RCO_Trails_Database_Public_View/FeatureServer/0"
WDFW = "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/"
UNITS = WDFW + "MapServices/SharedReferenceLayers/MapServer/0"
WATER = WDFW + "WP_RealEstate/WaterAccessSites/MapServer/1"
PARKS = "https://services5.arcgis.com/4LKAHwqnBooVDUlX/arcgis/rest/services/"
SNO_PARKS = PARKS + "SnoParks_(Public)/FeatureServer/0"
SNOW = PARKS + "PARKS__Winter_Rec_Motorized_Trails/FeatureServer/0"
PARCELS = "https://services.arcgis.com/jsIt88o09Q0r1j8h/arcgis/rest/services/Current_Parcels/FeatureServer/0"
PARCEL_WHERE = "Shape__Area>=435600"         # square feet: 10 acres
WILD = "https://services1.arcgis.com/ERdCHt0sNM6dENSD/arcgis/rest/services/Wilderness_Areas_in_the_United_States/FeatureServer/0"
BLM_SITES = "https://gis.blm.gov/arcgis/rest/services/recreation/BLM_Natl_Recs_pts/MapServer/23"


def words(v):
    return " ".join(str(v or "").split())


def name_of(v):
    """A name as it should read: no fillers, no capitals only."""
    v = words(v)
    if v.lower() in ("", "null", "<null>", "none", "n/a", "na", "unknown", "unnamed", "unnamed trail", "no name", "trail", "(x)"):
        return ""
    return v.title().replace("'S", "'s") if v.isupper() and len(v) > 4 else v


def lines(f):
    paths = [[[round(x, 6), round(y, 6)] for x, y in (q[:2] for q in p)] for p in (f.get("geometry") or {}).get("paths") or [] if len(p) > 1]
    return {"type": "MultiLineString", "coordinates": paths} if paths else None


def spot(f):
    g = f.get("geometry") or {}
    return (g["x"], g["y"]) if isinstance(g.get("x"), (int, float)) else None


# ---- Land
MANAGER = {        # as DNR words it -> the kind on the map. What is not here is left out and counted.
    "US Forest Service": "National forest", "US Bureau of Land Management": "BLM land", "US Bureau of Reclamation": "Bureau of Reclamation land",
    "US Fish and Wildlife Service": "US Fish and Wildlife Service land", "National Park Service": "National Park Service land",
    "US Dept of Defense": "Military land", "Army Corps of Engineers": "Army Corps of Engineers land", "US Department of Energy": "Department of Energy land",
    "WA Dept of Fish and Wildlife": "State land", "WA State Parks and Recreation Commission": "State park",
    "County": "Local government land", "City or Municipality": "Local government land",
}
LOCAL = ("Park", "Recreation", "Wildlife", "Non-Designated Forest", "Watershed")      # kinds of town and county land worth showing
PLACE = re.compile(r"national|refuge|wildlife area|park|recreation|preserve|monument|forest|hatchery|base|reservation|center|centre|site|conservation|natural|watershed", re.I)
TRUST = {74: "Natural area preserve (Washington DNR)", 75: "Natural resources conservation area (Washington DNR)", 48: "Community forest (Washington DNR)"}


def outline():
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    got = ask(STATE, where="1=1", outSR=4326, geometryPrecision=5)["features"]
    rings = [r for f in got for r in f["geometry"]["rings"]]
    if not rings:
        raise SystemExit("DNR sent no state line")
    return unary_union([Polygon(r).buffer(0) for r in rings])


def land(out, seen):
    """Puts Washington's land into out. The neighbours' records also hold land here (BLM Oregon keeps both states): theirs is cut
    off at the state line. Where Washington's own lists overlap, the first one wins, so nothing is shaded twice."""
    try:
        from shapely.geometry import Polygon, box, shape
        from shapely.ops import unary_union
        from shapely.strtree import STRtree
    except ImportError:
        raise SystemExit("washington.land needs shapely: run this with ~/.cache/trailcheat/venv/bin/python")
    import fetch_land

    def pieces(g, thin=False):       # thin: drop the slivers that cutting leaves, less than about 15 m wide
        for p in getattr(g, "geoms", [g]):
            if p.geom_type == "Polygon" and p.area > 1e-8 and not (thin and p.buffer(-0.00008).is_empty):
                yield p

    def feature(kind, name, p):
        rings = [[[round(x, 5), round(y, 5)] for x, y in r.coords] for r in (p.exterior, *p.interiors)]
        return {"type": "Feature", "properties": {"kind": kind, "name": name}, "geometry": {"type": "Polygon", "coordinates": rings}}

    if out:
        state, kept = outline().intersection(box(*areas.BOX).buffer(0.1)), []
        for f in out:
            g = shape(f["geometry"]).buffer(0)
            if not g.intersects(state):
                kept.append(f)
                continue
            kept += [feature(f["properties"]["kind"], f["properties"]["name"], p) for p in pieces(g.difference(state), True)]
        out[:] = kept

    forests = {}
    for f in fetch_land.page(fetch_land.FORESTS, {"where": "1=1", "geometry": areas.BOX_TEXT, "geometryType": "esriGeometryEnvelope", "inSR": 4326,
                                                  "outSR": 4326, "outFields": "forestname", "maxAllowableOffset": 0.0005, "f": "geojson"}):
        if f.get("geometry"):
            forests[f["properties"]["forestname"]] = shape(f["geometry"]).buffer(0)

    def forest(p):
        best = max(forests, key=lambda n: forests[n].intersection(p).area, default="")
        return best if best and forests[best].intersection(p).area > p.area / 2 else ""

    found = []                                        # (kind, name, polygon), the list that wins first
    shapes = dict(maxAllowableOffset=0.0003, geometryPrecision=5)

    def take(f, kind, name):
        for poly in fetch_land.clip((f.get("geometry") or {}).get("rings") or [], areas.BOX):
            for p in pieces(Polygon(poly[0], poly[1:]).buffer(0)):
                found.append((kind, forest(p) or name if kind == "National forest" else name, p))

    for f in everything(TRIBAL, "NAME,MANAGER", **shapes):
        a = f["attributes"]
        park = "Parks" in words(a["MANAGER"])
        take(f, "State park" if park else "Tribal land", words(a["NAME"]).replace("CTCR Trust", "Colville Tribes trust"))
    for f in everything(OWNED, "SURFACE_TRUST_CD", "PARCEL_TYPE_CD=1 AND SURFACE_RIGHTS_FLG='Y'", **shapes):
        take(f, "State land", TRUST.get(f["attributes"]["SURFACE_TRUST_CD"], "Washington DNR land"))
    for f in everything(OTHERS, "NAME,MANAGER,MANAGEMENT_TYPE", **shapes):
        a = f["attributes"]
        who, use, name = words(a["MANAGER"]), words(a["MANAGEMENT_TYPE"]), name_of(a["NAME"])
        kind = MANAGER.get(who)
        name = name if PLACE.search(name) and not name.upper().startswith(("UNITED STATES", "U S ", "USA")) else ""
        if kind == "Local government land" and use not in LOCAL or not kind:
            seen[f"{who}, {use}"] = seen.get(f"{who}, {use}", 0) + 1
            continue
        if kind == "US Fish and Wildlife Service land" and "Refuge" in name:
            kind = "National wildlife refuge"
        elif kind == "State land":
            kind, name = ("State wildlife area", name) if "Wildlife Area" in name else (kind, "Washington Department of Fish and Wildlife")
        elif kind == "Military land" and use in ("Park", "Recreation", "Wildlife"):
            kind = "Other federal land"
        take(f, kind, name)
    if not found:
        raise SystemExit("no public land at all in this area: ask again")
    tree, cut = STRtree([p for _, _, p in found]), 0
    for i, (kind, name, p) in enumerate(found):
        over = [found[j][2] for j in tree.query(p, predicate="intersects") if j < i]
        rest = p.difference(unary_union(over)) if over else p
        cut += rest.area < p.area * 0.99
        out += [feature(kind, name, q) for q in pieces(rest, bool(over))]
    print(f"Washington: {len(found)} pieces, {cut} cut where another list already had the ground")


# ---- Roads and trails
PRIVATE = ("Private", "City", "US BPA", "Utility Co", "WA DOT", "US DOD")
ACCESS = {        # DNR's word for public access -> (how the road is drawn, what a tap says)
    "Year-Round": ("other", ""), "Management Only": ("closed", "DNR: management use only, not open to public driving"),
    "Not Driveable": ("closed", "DNR: not driveable"), "Temporarily Gated": ("other", "DNR: gated part of the time, dates not listed")}


def roads():
    """DNR's active roads: (kind, number, geometry, {name, note}), as fetch_roads.py wants them."""
    out, left = [], {}
    for f in everything(ROADS, "ROAD_NM,ROAD_NO,ROAD_CONTROL_LBL,ROAD_PUBLIC_ACCESS_LBL", "ROAD_STATUS_LBL='Active'", 200):
        a, g = f["attributes"], lines(f)
        who = a["ROAD_CONTROL_LBL"]
        if not g or who in PRIVATE:
            left[who] = left.get(who, 0) + 1
            continue
        kind, note = ACCESS.get(a["ROAD_PUBLIC_ACCESS_LBL"], ("unclear", ""))
        name, number = name_of(a["ROAD_NM"]), words(a["ROAD_NO"])
        out.append((kind, number if re.fullmatch(r"[A-Za-z]{0,2}-?\d[\w.-]*", number) else "", g, {k: v for k, v in (("name", name), ("note", note)) if v}))
    print("DNR roads left out:", left)
    return out


NOT_A_TRAIL = re.compile(r"ski|snow|water|commuter|social|on road", re.I)
GENERIC = re.compile(r"(national forest system|county|state government|state|local government|city|national wildlife refuge system) trails?", re.I)
BY = "Washington State trails database"


def on_forest():
    """A test for trails the national forest looks after, by the land this area already has. The state records' own "agency" cannot
    be used: around Cle Elum they put BLM's name on forest trails. Forest and other land lie there like a checkerboard, so a
    tenth on forest land is enough, and so is a line mostly inside the forest's outer line that is not on state land."""
    from shapely.geometry import LineString, shape
    from shapely.ops import unary_union
    from shapely.prepared import prep
    import fetch_land
    path = os.path.join(areas.DATA, "land.geojson")
    if not os.path.exists(path):
        raise SystemExit("run fetch_land.py for this area first")
    with open(path) as f:
        have = json.load(f)["features"]
    owned = prep(unary_union([shape(p["geometry"]).buffer(0) for p in have if p["properties"]["kind"] == "National forest"]))
    state = prep(unary_union([shape(p["geometry"]).buffer(0) for p in have if p["properties"]["kind"].startswith("State")]))
    outer = prep(unary_union([shape(g["geometry"]).buffer(0) for g in fetch_land.page(fetch_land.FORESTS, {
        "where": "1=1", "geometry": areas.BOX_TEXT, "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326, "outFields": "forestname",
        "maxAllowableOffset": 0.0005, "f": "geojson"}) if g.get("geometry")]))

    def test(g):
        long = [LineString(line) for line in g["coordinates"]]
        pts = [p for p in (line.interpolate(i / 20, normalized=True) for line in long for i in range(21))]
        share = [sum(map(where.contains, pts)) / len(pts) for where in (owned, outer, state)]
        return share[0] >= 0.1 or share[1] > 0.5 and share[2] <= 0.8
    return test


def trails():
    """The state's trail records: (properties, geometry). use follows the words js/ride.js knows, and is given only where the record
    itself says motorcycles: without that the trail is a motor trail whose machines are not listed."""
    out, left, forest = [], {}, on_forest()
    for f in everything(TRAILS, "trail_name,trail_status,trail_type,primary_use,trail_surface,seasonality,season_notes,atv,motorcycle,"
                                "fourwd", "1=1", 200):
        a, g = f["attributes"], lines(f)
        status, use = words(a["trail_status"]).lower(), words(a["primary_use"])
        why = ("no line" if not g else status if status in ("planned", "closed", "unofficial", "construction", "under construction", "decomissioned") else
               next((words(a[k]) for k in ("trail_type", "primary_use", "trail_surface") if NOT_A_TRAIL.search(words(a[k]))), "") or
               ("winter" if words(a["seasonality"]).lower() == "winter" else ""))
        if why:
            left[why] = left.get(why, 0) + 1
            continue
        yes = {k: words(a[k]).lower() == "yes" for k in ("atv", "motorcycle", "fourwd")}
        yes["motorcycle"] |= "motorcycle" in use.lower() and words(a["motorcycle"]).lower() != "no"
        yes["atv"] |= bool(re.search("atv|quad", use, re.I)) and words(a["atv"]).lower() != "no"
        yes["fourwd"] |= use.upper().startswith("4WD") and words(a["fourwd"]).lower() != "no"
        motor = any(yes.values()) and not forest(g)
        kind = "" if not (motor and yes["motorcycle"]) else "ATV trail" if yes["atv"] else "Motorcycle single track"
        note, said = "", words(a["season_notes"])
        if re.fullmatch(r"apri?l? 1 ?- ?december 1", said, re.I):
            note = "Closed December 2 - March 31"
        elif re.fullmatch(r"open june-september", said, re.I):
            note = "Closed October 1 - May 31"
        elif said.lower().startswith("call or check"):
            note = "Closed part of the year, dates not listed: call DNR or check its website"
        elif words(a["seasonality"]).lower().startswith("three season"):
            note = "Closed part of the year, dates not listed"
        name = name_of(a["trail_name"])
        out.append(({"name": "" if GENERIC.fullmatch(name) else name, "motor": motor, "use": kind,
                     "note": "State record: " + note if note else "", "by": BY}, g))
    limits = {p["name"]: p["note"] for p, _ in out if p["name"] and p["note"]}
    for p, _ in out:                                  # some pieces of one trail carry the season and others do not: all of it has the limit
        p["note"] = p["note"] or (limits.get(p["name"], "") if p["motor"] else "")
    print("state trail records left out:", left)
    return out


def wilderness():
    """Wilderness in national parks and refuges, shaped like the Forest Service's records in fetch_trails.py."""
    out = []
    for f in everything(WILD, "NAME", "Agency IN ('NPS','FWS')", 5, maxAllowableOffset=0.00005, geometryPrecision=5):
        rings = (f.get("geometry") or {}).get("rings")
        if rings:
            out.append({"properties": {"name": words(f["attributes"]["NAME"])}, "geometry": {"type": "Polygon", "coordinates": rings}})
    return out


SKI = re.compile(r"\bxc\b|\bski\b|nordic|snowshoe", re.I)       # the map calls these snowmobile trails: a ski trail is none


def snow_trails(have):
    """State Parks' snowmobile trails, without the stretches the Forest Service list (have) already draws."""
    def cells(line):
        out = []
        for a, b in zip(line, line[1:]):
            n = max(1, int(max(abs(b[0] - a[0]) * 75000, abs(b[1] - a[1]) * 111000) / 20))
            out += [(round((a[0] + (b[0] - a[0]) * i / n) * 1500), round((a[1] + (b[1] - a[1]) * i / n) * 2200)) for i in range(n + 1)]
        return out                                    # a point every 20 m, in squares of about 50 m

    drawn = {c for f in have for g in [f["geometry"]] for line in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]) for c in cells(line)}
    out, twice, left = [], 0, {}
    for f in everything(SNOW, "ProperName,CommonName,Name,Type_of_Tr,Comments", "1=1", 200):
        a, g = f["attributes"], lines(f)
        kind = words(a["Type_of_Tr"])
        if not g or kind == "Not Approved" or SKI.search(" ".join(words(a[k]) for k in ("ProperName", "CommonName", "Name"))) or re.search(r"not a snowmobile|not approved|permanently closed", words(a["Comments"]), re.I):
            left[kind] = left.get(kind, 0) + 1
            continue
        for line in g["coordinates"]:
            at = cells(line)
            if sum(any((x + i, y + j) in drawn for i in (-1, 0, 1) for j in (-1, 0, 1)) for x, y in at) > 0.6 * len(at):
                twice += 1
                continue
            name = name_of(a["ProperName"]) or name_of(a["CommonName"]) or name_of(a["Name"])
            out.append(({"name": name}, {"type": "LineString", "coordinates": line}))
    print(f"State Parks snow trails: {len(out)} added, {twice} already on the Forest Service list, left out: {left}")
    return out


# ---- Hunting, sites, water
def units():
    """The map labels these "<name> unit <number>"."""
    out = []
    for f in everything(UNITS, "GMU_Num,GMU_Name", "LndH2O_Ind=1", 20, maxAllowableOffset=0.0002, geometryPrecision=5):
        import fetch_land
        polys = fetch_land.clip((f.get("geometry") or {}).get("rings") or [], (-180, 0, 180, 90))
        if polys:
            out.append(({"name": name_of(f["attributes"]["GMU_Name"]), "num": str(f["attributes"]["GMU_Num"])},
                        {"type": "MultiPolygon", "coordinates": polys}))
    if not out:
        raise SystemExit("WDFW sent no game management units: they cover the state, so ask again")
    return out


def safe(name, kind):
    """The sheets never print that word (see CLAUDE.md, privacy). "Cabin Creek" without it would be another place: then only the kind stays."""
    if re.search(r"\bcabins? (creek|springs?|gulch|lake)\b", name, re.I):
        return kind
    return words(re.sub(r"\bcabins?\b", "", name, flags=re.I))


def dates(note):
    """The sentences of a record's note that name a month: "No vehicle access Sept. 1 - March 15"."""
    note = re.sub(r"\b(Jan|Feb|Mar|Apr|Aug|Sept?|Oct|Nov|Dec)\.", r"\1", words(note))
    return ". ".join(x.strip(" .") for x in note.split(". ") if re.search(r"\b(Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sep|Oct|Nov|Dec)[a-z]* \d", x))[:160]


DNR_KIND = {"CG": "siteCamp", "DIS": "siteCamp", "TH": "siteTrailhead", "DUA": "sitePicnic", "POI": "siteInfo", "ES": "siteInfo"}
BLM_KIND = (("Campsite", "siteCamp"), ("Campground", "siteCamp"), ("Staging Area", "siteTrailhead"), ("Trail Head", "siteTrailhead"), ("Boat", "siteBoat"),
            ("Picnic", "sitePicnic"), ("Day Use", "sitePicnic"), ("Interpretive", "siteInfo"), ("Point of Interest", "siteInfo"),
            ("Scenic Overlook", "siteInfo"), ("Visitor Center", "siteInfo"))


def sites(out, seen, skipped):
    """DNR's recreation sites and BLM's."""
    def add(at, name, icon, **more):
        name = safe(name, "Site")
        key = (re.sub(r" (campground|campsites?|camp)$", "", name.lower()), icon)        # "Liberty" and "Liberty Campground" are one place
        if not at or not name or (name.lower(), icon) in seen or key in seen:
            return False
        seen.update((key, (name.lower(), icon)))
        out.append({"type": "Feature", "properties": {"name": name, "icon": icon, **{k: v for k, v in more.items() if v}},
                    "geometry": {"type": "Point", "coordinates": [round(at[0], 6), round(at[1], 6)]}})
        return True

    for f in everything(DNR_SITES, "NAME,SITE_TYPE,SITE_STATUS,TRAILS_MOTO,TOILET,BOAT_ACCESS,NOTES"):
        a = f["attributes"]
        icon = DNR_KIND.get(a["SITE_TYPE"]) if a["SITE_STATUS"] in ("O", "CT") else None
        if icon == "sitePicnic" and re.search("trailhead|motorized", words(a["NAME"]), re.I):
            icon = "siteTrailhead"
        icon = "siteOhv" if icon == "siteTrailhead" and a["TRAILS_MOTO"] == "Y" else icon
        if not icon or not add(spot(f), name_of(a["NAME"]), icon, status="Closed for now on DNR's list" if a["SITE_STATUS"] == "CT" else "",
                               toilets="yes" if a["TOILET"] == "Y" else "", boat="Boat access" if a["BOAT_ACCESS"] == "Y" else "",
                               season=dates(a["NOTES"]),
                               note="Washington DNR site. Seasons, passes and closures change: check before you go."):
            skipped["DNR " + words(a["SITE_TYPE"])] = skipped.get("DNR " + words(a["SITE_TYPE"]), 0) + 1
    for f in everything(BLM_SITES, "FET_SUBTYPE,FET_NAME,WEB_LINK", "WEB_DISPLAY='YES' AND ADMIN_ST IN ('OR','WA')"):
        a = f["attributes"]
        sub, name, url = words(a["FET_SUBTYPE"]), name_of(a["FET_NAME"]), words(a["WEB_LINK"])
        name = re.sub(r" campsite \w+( \(.*\))?$", " campsites", name, flags=re.I)         # each campsite is a point of its own
        icon = next((i for word, i in BLM_KIND if word.lower() in sub.lower()), None)
        if not icon and sub == "Parking Area" and re.search(r"\b(OHV|trailhead|staging)\b", name, re.I):
            icon = "siteTrailhead"
        fee = "No fee" if "No Fee" in sub else "Fee charged" if sub.endswith("- Fee") else ""
        if not icon or not add(spot(f), name, icon, fee=fee, url=url if url.startswith("https://www.blm.gov/") else "",
                               note="BLM site (%s). From BLM records. Seasons, fees and closures change: check before you go." % sub.split(" - ")[0].lower()):
            skipped[sub] = skipped.get(sub, 0) + 1


def access(add):
    """WDFW water access sites and State Parks sno-parks, for fetch_access.py, which joins them to the other sites."""
    for f in everything(WATER, "WaterAccessSiteName,ClosureType,OpenDates,BoatRamps,HandLaunches,Restrooms,Campgrounds,CampingAllowed"):
        a, at = f["attributes"], spot(f)
        ramps, hand = a["BoatRamps"] or 0, a["HandLaunches"] or 0
        boat = f"Boat ramp{f', {ramps} ramps' if ramps > 1 else ''}" if ramps else "Hand carry only" if hand else ""
        when = words(a["OpenDates"]).rstrip(".")
        if at:
            add(at, name_of(a["WaterAccessSiteName"]), "siteBoat" if boat else "siteInfo",
                "Washington Fish and Wildlife water access site. " + ("Its record lists camping. " if words(a["CampingAllowed"]).lower() == "yes" else "") +
                "Check rules, passes and closures before you go.", boat=boat, toilets="yes" if a["Restrooms"] else "",
                season="" if when.lower() == "year-round" else when[:160])
    with open(os.path.join(areas.DATA, "sites.geojson")) as f:
        forest = [(g["properties"]["name"].lower(), g["geometry"]["coordinates"]) for g in json.load(f)["features"] if g["properties"]["icon"] == "siteSno"]
    for f in everything(SNO_PARKS, "ProperName,Type,Permits,Amenities"):
        a, at = f["attributes"], spot(f)
        name = name_of(a["ProperName"])
        name = name if not name or re.search("sno-?park", name, re.I) else name + " Sno-Park"
        for other, there in forest:      # one sno-park with two points up to 1 km apart: the forest's point, and build_layers.py joins them
            if at and other == name.lower() and abs(at[0] - there[0]) < 0.013 and abs(at[1] - there[1]) < 0.009:
                at = there
        kind = {"Motorized": "For snowmobiles. ", "NonMotorized": "Not for snowmobiles. ", "Multi-Use": "For snowmobiles and others. "}.get(a["Type"], "")
        if re.search("non.?motorized", name, re.I) and a["Type"] != "NonMotorized":
            kind = ""                                 # its name and its record disagree: say nothing
        if at and name:
            permit = words(a["Permits"])
            add(at, safe(name, "Sno-Park"), "siteSno",
                "Washington State Parks sno-park. " + kind + "Plowing, grooming and permits change: check before you go.",
                fee="Sno-Park permit needed in season" if "ermit" in permit and not permit.startswith("No ") else "",
                toilets="yes" if re.search("restroom|outhouse", words(a["Amenities"]), re.I) else "")
