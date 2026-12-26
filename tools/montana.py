"""Montana's sources, used by the fetch tools for an area marked "states": ("MT",). Checked 25 Dec 2026.

- Land: Montana Public Lands, and parcels: Montana Parcels, both in the Montana State Library's Cadastral Framework.
  Terms: for information only, not a legal survey, no warranty; not to be used to make a mailing list (Montana Code
  2-6-1017). The parcel layer has owner fields: never ask for them. Only the shape and the record number are asked for.
- Tribal land: the State Library's public land layer has none, so it comes from BLM's national Surface Management Agency map
  (its Bureau of Indian Affairs layer): land held in trust, not the private lots inside a reservation. Checked 26 Dec 2026.
- Roads and trails: BLM's national Ground Transportation layers. Terms: "as is", not a legal record, cite BLM and say what
  was changed (here: lines thinned, limits put into the site's own words). They hold the routes BLM lists for the public,
  so a road that is missing may be closed or just not listed.
- Hunting districts: Montana Fish, Wildlife & Parks, deer and elk, 2026 and 2027 seasons. Terms: "as is", credit
  "Montana Fish, Wildlife & Parks" with the date. Check for a new version when the seasons change.
- Recreation sites: BLM's national recreation points.
"""
import json
import re
import time
import urllib.parse
import urllib.request

import areas

CADASTRAL = "https://services.arcgis.com/qnjIrwR8z5Izc0ij/arcgis/rest/services/Montana_Cadastral_Framework/FeatureServer/"
PARCELS, LANDS = CADASTRAL + "1", CADASTRAL + "2"
PARCEL_WHERE = "GISAcres>=10"
TRIBAL = "https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_LimitedScale/MapServer/27"
GTLF = "https://services1.arcgis.com/KbxwQRRfWyEYLgp4/arcgis/rest/services/BLM_Natl_GTLF_"
ROADS = ("Public_Motorized_Roads/FeatureServer/3", "Limited_Public_Motorized_Roads/FeatureServer/0")
TRAILS = ("Public_Managed_Trails/FeatureServer/2", "Public_Not_Assessed_Trails/FeatureServer/7")
DISTRICTS = "https://services3.arcgis.com/Cdxz8r11hT0MGzg1/arcgis/rest/services/ADMBND_HD_DEERELKLION/FeatureServer/0"
SITES = "https://gis.blm.gov/arcgis/rest/services/recreation/BLM_Natl_Recs_pts/MapServer/23/query"

# owner as the State Library words it -> (kind on the map, name). What is not here is left out and counted.
OWNER = {
    "US Forest Service": ("National forest", ""),
    "US Bureau of Land Management": ("BLM land", ""),
    "US Bureau of Reclamation": ("Bureau of Reclamation land", ""),
    "US Army Corps of Engineers": ("Army Corps of Engineers land", ""),
    "US Department of Defense": ("Military land", ""),
    "US Fish and Wildlife Service": ("US Fish and Wildlife Service land", ""),
    "National Park Service": ("National Park Service land", ""),
    "US Government": ("Other federal land", ""),
    "US Department of Agriculture": ("Other federal land", "US Department of Agriculture"),
    "Montana State Trust Lands": ("State land", "Montana State Trust Lands"),
    "Montana Department of Natural Resources and Conservation": ("State land", "Montana DNRC"),
    "Montana Fish, Wildlife, and Parks": ("State land", "Montana Fish, Wildlife & Parks"),
    "Montana University System": ("State land", "Montana University System"),
    "State of Montana": ("State land", ""),
    "City Government": ("Local government land", ""),
    "County Government": ("Local government land", ""),
    "Local Government": ("Local government land", ""),
}
# prisons and highway yards are left out on purpose; so are pieces of town and county land under 10 acres
MONTHS = "January February March April May June July August September October November December".split()


def ask(url, **q):
    """The State Library's service allows about 60 requests for shapes a minute, and says so: wait, then go on."""
    for n in range(12):
        try:
            req = urllib.request.Request(url + "/query", data=urllib.parse.urlencode(dict(q, f="json")).encode())
            with urllib.request.urlopen(req, timeout=180) as r:
                d = json.load(r)
        except OSError as e:
            d = {"error": str(e)}
        if "error" not in d:
            return d
        time.sleep(min(65, 10 + 15 * n))
    raise SystemExit(f"{url}: {d['error']}")


def everything(url, fields, where="1=1", batch=40, **more):
    """Every record in the area's box, checked against the service's own count: an empty or short answer stops the
    fetch instead of leaving data out without a word."""
    box = dict(where=where, geometry=areas.BOX_TEXT, geometryType="esriGeometryEnvelope", inSR=4326)
    for n in range(4):
        ids = ask(url, returnIdsOnly="true", **box).get("objectIds") or []
        count = ask(url, returnCountOnly="true", **box).get("count")
        if count is not None and (len(ids) == count or n == 3 and len(ids) > count > 0):     # listing more than it counts loses nothing
            break
        time.sleep(3 + 5 * n)
    else:
        raise SystemExit(f"{url} counts {count} records but lists {len(ids)}")
    for k in range(0, len(ids), batch):
        some = ids[k:k + batch]
        for n in range(4):
            got = ask(url, objectIds=",".join(map(str, some)), outFields=fields, outSR=4326, returnGeometry="true", **more)["features"]
            if len(got) == len(some):
                break
            time.sleep(3 + 5 * n)
        else:
            raise SystemExit(f"{url} sent {len(got)} of {len(some)} records")
        yield from got


def limits(text, kind, season):
    """BLM's words for a limit -> (kind of motor trail, note). Dates are written the way BLM Idaho writes them
    ("Closed October 15 - May 15"), which js/ride.js reads. What cannot be read stays a note, so it is not called open."""
    use, notes = "", []
    for bit in (text or "").split(";"):
        bit = " ".join(bit.split())
        m = re.fullmatch(r"Closed (\d+)/(\d+) to (\d+)/(\d+)", bit, re.I)
        if m:
            a, b, c, d = map(int, m.groups())
            notes.append(f"Closed {MONTHS[a - 1]} {b} - {MONTHS[c - 1]} {d}")
        elif re.search(r"veh\w* *<= *50", bit, re.I):
            use = "ATV trail"
        elif re.search(r"motorcycles? (use )?only", bit, re.I):
            use = "Motorcycle single track"
            notes.append("Motorcycles only")
        elif bit and not re.fullmatch(r"open to snowmobile travel", bit, re.I):       # said of the snow season, not of wheels
            notes.append(bit[:120])
    if "eason" in (kind or "") + season and not any(n.startswith("Closed ") for n in notes):
        notes.append("Closed part of the year, dates not listed")
    if "ype of Vehicle" in (kind or "") and not use:
        notes.append("Limited to some vehicles, not listed")
    return use, ("BLM: " + ". ".join(notes)) if notes else ""


def routes():
    """The same three things fetch_roads.idaho_routes() gives: (is a trail, properties, geometry) for each line."""
    import fetch_roads
    out, left = [], {}
    for trail, layers in ((False, ROADS), (True, TRAILS)):
        for layer in layers:
            for f in fetch_roads.arcgis(GTLF + layer, 0.4):
                p = f["properties"]
                if p.get("ADMIN_ST") != "MT":
                    continue
                text, plan = p.get("OHV_DSGNTN_LIM_EXPLAIN") or "", p.get("PLAN_OHV_ROUTE_DSGNTN") or ""
                allow, seen = p.get("PLAN_ALLOW_MODE_TRNSPRT") or "", (p.get("OBSRVE_ROUTE_USE_CLASS") or "").upper()
                if re.search("snowmobile use only|decommission", text, re.I) or allow == "SNOW_MOTO_ONLY":
                    left[text] = left.get(text, 0) + 1       # over snow only, or taken out: not a trail to follow
                    continue
                name = " ".join((p.get("ROUTE_PRMRY_NM") or "").split())
                name = re.sub(r"^\d+: *|( primitive)? (road|route|trail) segment$", "", name, flags=re.I)
                name = "" if name.lower() in ("unknown", "unnamed", "none", "n/a", "<null>") else name.title() if name.isupper() else name
                shut = plan.upper() == "CLOSED" or (p.get("PLAN_ACCESS_RSTRCT") or "").startswith("Authorized")
                season = "Season" if (p.get("PLAN_SEASON_RSTRCT_CODE") or "").upper() == "YES" else ""
                use, note = limits(text, p.get("OHV_ROUTE_DSGNTN_LIM"), season)
                if plan == "Limited" and not use and not note:
                    note = "BLM: Limited, details not listed"
                if seen == "ATV" or allow == "MTC_ONLY" or seen == "MOTORIZED SINGLE TRACK":
                    use = use or ("ATV trail" if seen == "ATV" else "Motorcycle single track")
                motor = trail and plan in ("Open", "Limited") and (p.get("PLAN_MODE_TRNSPRT") or "").upper() == "MOTORIZED"
                if trail and plan.upper() == "UNKNOWN":
                    use, note = "", "BLM: not assessed yet, whether motor vehicles are allowed is not recorded"
                elif trail and not motor:
                    use, note = "", "BLM: closed to motor vehicles" if shut else note
                out.append((trail, {"name": name, "use": use if motor else "", "motor": motor, "closed": shut, "note": note[:160]}, f["geometry"]))
    if left:
        print("BLM routes left out:", left)
    return out


def land(out, seen):
    """Who manages the public land. Montana publishes no private land here: a private lot is told by its parcel."""
    import fetch_land
    forests = []
    for f in fetch_land.page(fetch_land.FORESTS, {"where": "1=1", "geometry": areas.BOX_TEXT, "geometryType": "esriGeometryEnvelope",
                                                  "inSR": 4326, "outSR": 4326, "outFields": "forestname",
                                                  "maxAllowableOffset": 0.0005, "f": "geojson"}):
        g = f.get("geometry")
        if g:
            forests.append((f["properties"]["forestname"],
                            [r for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]) for r in poly]))

    if not forests:
        raise SystemExit("the Forest Service sent no forest names: every one of these areas has national forest, so ask again")
    for f in everything(LANDS, "OWNER,Acreage", maxAllowableOffset=0.0003, geometryPrecision=4):
        who, acres = f["attributes"]["OWNER"], f["attributes"].get("Acreage") or 0
        kind, name = OWNER.get(who, ("", ""))
        rings = (f.get("geometry") or {}).get("rings") or []
        if not kind or not rings or (kind == "Local government land" and acres < 10):
            seen[who] = seen.get(who, 0) + 1
            continue
        for ring in fetch_land.clip(rings, areas.BOX):
            out.append({"type": "Feature", "properties": {"kind": kind, "name": fetch_land.forest_name(ring, forests) if who == "US Forest Service" else name},
                        "geometry": {"type": "Polygon", "coordinates": ring}})
    for f in everything(TRIBAL, "OBJECTID", "ADMIN_ST='MT'", 5, maxAllowableOffset=0.0003, geometryPrecision=4):
        for ring in fetch_land.clip((f.get("geometry") or {}).get("rings") or [], areas.BOX):
            out.append({"type": "Feature", "properties": {"kind": "Tribal land", "name": ""}, "geometry": {"type": "Polygon", "coordinates": ring}})


def districts():
    """Deer and elk hunting districts: (properties, geometry). Reservations and preserves have no number: left out."""
    import fetch_extra
    out = []
    for f in fetch_extra.ask(DISTRICTS, fields="DISTRICT,EMU_NAME", offset_deg=0.0002):
        p = f["properties"]
        if f.get("geometry") and p.get("DISTRICT"):
            out.append(({"name": p["EMU_NAME"] + " elk management unit", "num": p["DISTRICT"]}, f["geometry"]))
    if not out:
        raise SystemExit("Montana FWP sent no hunting districts: they cover the state, so ask again")
    return out


SITE_KIND = (("Campground", "siteCamp"), ("Trail Head", "siteTrailhead"), ("Boat Ramp", "siteBoat"))


def site_name(name):
    """Single campsites, and each building of the Garnet ghost town, are points of their own at BLM: not wanted here."""
    if re.fullmatch(r"site \d+", name, re.I):
        return ""
    name = "Garnet Ghost Town" if name.lower().startswith("garnet ghost town") else name
    return "" if "cabin" in name.lower() else name
