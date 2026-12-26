#!/usr/bin/env python3
"""Fetch where to park a trailer, launch a boat and camp, beyond the Forest Service and BLM sites of fetch_sites.py
-> sites_access.geojson, joined to the other sites by build_layers.py.

  Oregon State Marine Board, Boating Access Sites (terms: as is). Sites the Board marks "not for public display" are left out.
  Idaho Fish and Game, Fishing and Boating Access Sites (terms: best representation only).
  Washington: Fish and Wildlife water access sites and State Parks sno-parks (terms: see washington.py).
  Forest Service recreation opportunities: trailheads listed for OHV riding.
  OpenStreetMap: OHV parking, boat ramps, docks beside a ramp, marinas, campsites and RV parks. Private ones are left out.

    AREA=<id> python3 tools/fetch_access.py     then build_layers.py"""
import datetime
import json
import math
import re
import urllib.parse
import urllib.request

import areas
import fetch_osm_extra as osm

OSMB = "https://services.arcgis.com/uUvqNMGPm7axC2dD/arcgis/rest/services/Boating_Access_Sites_OA/FeatureServer/0"
IDFG = "https://gisportal-idfg.idaho.gov/hosting/rest/services/Access/IDFG_Fishing_and_Boating_Access_Sites_Public/FeatureServer/0"
FS = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RecreationOpportunities_01/MapServer/0"
OHV = re.compile(r"\b(ohv|atv|utv|orv|motorcycle trail)\b", re.I)
TODAY = datetime.date.today().strftime("%-d %b %Y")


def service(url, where="1=1"):
    q = dict(where=where, geometry=areas.BOX_TEXT, geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326, outFields="*", f="geojson")
    req = urllib.request.Request(url + "/query?" + urllib.parse.urlencode(q), headers={"User-Agent": "map-build/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        d = json.load(r)
    if "features" not in d or d.get("exceededTransferLimit") or (d.get("properties") or {}).get("exceededTransferLimit"):
        raise SystemExit("incomplete answer from " + url)
    if not d["features"]:                         # a busy server can send an empty answer: make sure it has nothing here
        q.update(returnCountOnly="true", f="json")
        with urllib.request.urlopen(urllib.request.Request(url + "/query?" + urllib.parse.urlencode(q), headers={"User-Agent": "map-build/1.0"}), timeout=60) as r:
            if json.load(r).get("count") != 0:
                raise SystemExit("nothing sent, but the service does not say it has nothing here: " + url)
    return [(f["properties"], f["geometry"]["coordinates"][:2]) for f in d["features"] if f.get("geometry")]


def metres(a, b):
    return math.hypot((a[0] - b[0]) * math.cos(math.radians(a[1])), a[1] - b[1]) * 111320


def safe(name):                                  # the sheets never print that word (see CLAUDE.md, privacy)
    return re.sub(r"\s*\bcabins?\b", "", " ".join(str(name or "").split()), flags=re.I).strip()


def yes(v):
    return str(v or "").strip().lower() == "yes"


def main():
    out = []

    def add(at, name, icon, note, **more):
        x, y = at
        w, s, e, n = areas.BOX
        if w <= x <= e and s <= y <= n and name:
            out.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(x, 6), round(y, 6)]},
                        "properties": {"name": safe(name) or "Site", "icon": icon, **{k: v for k, v in more.items() if v}, "note": note}})

    if areas.OREGON:
        for p, at in service(OSMB):
            if not yes(p.get("public_display")):
                continue
            hand = "hand" in str(p.get("launch_type")).lower()
            lanes = p.get("ramp_lanes")
            boat = "Trailer ramp" + (f", {lanes} lanes" if str(lanes).isdigit() and int(lanes) > 1 else "") if yes(p.get("RAMP")) else \
                "Hand carry only" if hand or yes(p.get("HAND")) else ""
            state = f"{p['oa_status'].capitalize()} on the Marine Board's list (checked {TODAY})" if p.get("oa_status") else ""
            add(at, p["name"], "siteBoat", "Oregon State Marine Board record. Water levels, fees and closures change: check before you go.",
                status=state, boat=boat, on=p.get("waterway_name"), fee="Use fee" if yes(p.get("USEFEE")) else "",
                toilets="yes" if yes(p.get("SANITATION")) else "", season=" ".join((p.get("operating_dates") or "").split())[:90])
    if areas.IDAHO:
        for p, at in service(IDFG):
            if str(p.get("status") or "").strip().lower() != "active":
                continue
            ramp, dock = str(p.get("ramp") or "").lower(), yes(p.get("dock"))
            boat = ", ".join(x for x in ({"yes": "Boat ramp", "non-motorized": "Ramp for boats without motors"}.get(ramp, ""), "dock" if dock else "") if x)
            rest = str(p.get("rest") or "").lower()
            add(at, p["site_name"], "siteBoat" if boat else "siteInfo",
                "Idaho Fish and Game access site. " + ("Its record lists camping. " if yes(p.get("camp")) else "") + "Check rules and closures before you go.",
                boat=boat[:1].upper() + boat[1:], toilets="" if rest in ("no", "", "none") else "yes" if rest in ("yes", "ada") else rest)
    if areas.WASHINGTON:
        import washington
        washington.access(add)
    for p, at in service(FS, "markeractivity LIKE '%OHV%'"):
        p = {k.lower(): v for k, v in p.items()}
        url = p.get("recareaurl") or ""
        add(at, p.get("recareaname"), "siteOhv", "Forest Service lists it for OHV riding. Check that it is open before you go.",
            url=url if url.startswith("https://www.fs.usda.gov/") else "")

    ramps, piers = [], []
    body = "".join(f"nwr{t};" for t in ('["leisure"="slipway"]', '["leisure"="marina"]', '["man_made"="pier"]',
                                        '["tourism"~"^(camp_site|caravan_site)$"]', '["amenity"="parking"]["name"]'))
    for el in osm.ask(f"({body});out center;"):
        t, at = el.get("tags", {}), osm.spot(el)
        if not at or t.get("access") in ("private", "no", "customers", "permit") or t.get("disused") == "yes" or t.get("abandoned") == "yes":
            continue
        name = t.get("name")
        if t.get("man_made") == "pier":
            piers.append(at)
        elif t.get("leisure") == "slipway":
            ramps.append((at, name))
        elif t.get("leisure") == "marina":
            add(at, name or "Marina", "siteBoat", osm.NOTE, boat="Marina")
        elif t.get("amenity") == "parking":
            if OHV.search(name or "") or "atv" in t or "ohv" in t:
                add(at, name or "OHV parking", "siteOhv", osm.NOTE)
        else:
            rv = t["tourism"] == "caravan_site"
            fee = {"yes": "Fee charged", "no": "No fee"}.get(t.get("fee"), "")
            add(at, name or ("RV park" if rv else "Campsite"), "siteCamp", osm.NOTE, fee=fee, toilets={"yes": "yes", "no": "no"}.get(t.get("toilets"), ""),
                water={"yes": "yes", "no": "no"}.get(t.get("drinking_water"), ""))
    for at, name in ramps:
        dock = any(metres(at, q) < 120 for q in piers)      # a lone pier may be for fishing or private: only one beside a ramp counts
        add(at, name or "Boat ramp", "siteBoat", osm.NOTE, boat="Boat ramp" + (", dock beside it" if dock else ""))
    osm.save("sites_access", out)


if __name__ == "__main__":
    main()
