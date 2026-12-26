#!/usr/bin/env python3
"""Fetch Forest Service recreation sites (campgrounds, trailheads, cabins and lookouts, picnic and boating
sites, sno-parks, interpretive sites) for the area the other layers reach -> data/sites.geojson.
Standard library only. Private recreation residences are left out.

    python3 tools/fetch_sites.py      then      python3 tools/build_layers.py
"""
import json
import os

import areas
import nevada
import re
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_InfraRecreationSites_01/MapServer/0/query"
BOX = areas.BOX_TEXT
KIND = {        # Forest Service subtype -> legend key in js/legend.js
    "CAMPGROUND": "siteCamp", "TRAILHEAD": "siteTrailhead", "LOOKOUT/CABIN": "siteCabin",
    "PICNIC SITE": "sitePicnic", "DAY USE AREA": "sitePicnic", "BOATING SITE": "siteBoat",
    "SNOWPARK": "siteSno", "INTERPRETIVE SITE": "siteInfo", "INTERPRETIVE VISITOR CENTER (MINOR)": "siteInfo",
    "INTERPRETIVE VISITOR CENTER (MAJOR)": "siteInfo",
    "SKI AREA ALPINE": "siteInfo", "SKI AREA NORDIC": "siteInfo", "OHV STAGING AREA": "siteOhv", "HOTEL, LODGE, RESORT": "siteInfo", "OBSERVATION SITE": "siteInfo",
    "HORSE CAMP": "siteCamp", "GROUP CAMPGROUND": "siteCamp", "CAMPING AREA": "siteCamp", "GROUP PICNIC SITE": "sitePicnic",
    "FISHING SITE": "siteInfo", "WILDLIFE VIEWING SITE": "siteInfo",
}
# BLM Idaho recreation sites, for an Idaho area: its kinds -> the same badges
BLM_ID = "https://gis.blm.gov/idarcgis/rest/services/recreation/BLM_ID_Recreation_Site_Point/MapServer/0/query"
BLM_KIND = (("Campsite", "siteCamp"), ("Staging Area", "siteTrailhead"), ("Access Point", "siteTrailhead"),
            ("Parking Area", "siteTrailhead"), ("Trailhead", "siteTrailhead"), ("OHV", "siteTrailhead"),
            ("Boat", "siteBoat"), ("Picnic", "sitePicnic"), ("Group Shelter", "sitePicnic"), ("Day Use", "sitePicnic"),
            ("Point of Interest", "siteInfo"), ("Interpretive", "siteInfo"), ("Scenic Overlook", "siteInfo"),
            ("Visitor Center", "siteInfo"))
FIELDS = ("site_name,public_site_name,site_subtype,fee_charged,fee_description,restroom_availability,"
          "water_availability,usda_portal_url,rec1stop_url,development_status,development_scale")


def tidy(text, most=140):
    text = re.sub(r"\s+", " ", text or "").strip()
    return text if len(text) <= most else text[:most].rsplit(" ", 1)[0] + "…"


def main():
    q = dict(where="1=1", geometry=BOX, geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326,
             outFields=FIELDS, geometryPrecision=6, f="geojson")
    with urllib.request.urlopen(URL + "?" + urllib.parse.urlencode(q), timeout=120) as r:
        d = json.load(r)
    if d.get("exceededTransferLimit") or "features" not in d:
        raise SystemExit("the service did not send everything")
    out, seen, skipped = [], set(), {}
    for f in d["features"]:
        p, g = f["properties"], f.get("geometry")
        icon = KIND.get(p.get("site_subtype"))
        name = (p.get("public_site_name") or (p.get("site_name") or "").title()).strip()
        for short, full in ((r"\bCg\b", "Campground"), (r"\bTh\b", "Trailhead"), (r"\bRc\b", "Rental"),
                            (r"\bGs\b", "Guard Station"), (r"\bMc([a-z])", lambda m: "Mc" + m.group(1).upper())):
            name = re.sub(short, full, name)
        if areas.WASHINGTON and re.search(r"\bcabins? creek\b", name, re.I):
            name = "Sno-Park" if icon == "siteSno" else "Site"       # not "Creek Snow Park": that would be another place
        if re.search(r"\bcabins?\b", name, re.I):       # the sheets never print that word (see CLAUDE.md, privacy); "Cabinet Creek" is no such word
            name = re.sub(r"\s*\b(Rental )?Cabins?\b", "", name, flags=re.I).strip() + (" Rental" if icon == "siteCabin" else "")
        if p.get("site_subtype") == "OHV STAGING AREA" and (str(p.get("development_scale")) == "0" or not re.search("[A-Za-z]{3}", name)):
            icon = None       # roadside spots with a number for a name (Butte has 32)
        if p.get("site_subtype") == "CAMPING AREA" and str(p.get("development_scale")) == "0":
            icon = None       # hundreds of informal roadside spots with no facilities (Bitterroot, Beaverhead): not campgrounds
        if areas.IDAHO and p.get("site_subtype") == "CAMPING AREA" and re.search(r"\d|\b[A-Z]$|[Oo]utfi|OUTFI", name):
            icon = None       # numbered or lettered spots beside a road ("PAL382RD-004-CP", "President Flats N") and outfitters' camps
        if areas.MONTANA and p.get("site_subtype") == "CAMPING AREA" and "campground" not in name.lower():
            icon = None              # here the Forest Service lists every numbered spot beside a road as a camping area
        if not icon or not g or not name or (p.get("development_status") or "EXISTING") != "EXISTING":
            skipped[p.get("site_subtype")] = skipped.get(p.get("site_subtype"), 0) + 1
            continue
        key = (name.lower(), icon)
        if key in seen:
            continue
        seen.add(key)
        url = p.get("usda_portal_url") or ""
        props = {"name": name, "icon": icon,
                 "fee": tidy(p.get("fee_description")) or ("Fee charged" if p.get("fee_charged") == "Y" else ""),
                 "toilets": tidy(p.get("restroom_availability"), 80), "water": tidy(p.get("water_availability"), 80),
                 "url": url if url.startswith("https://www.fs.usda.gov/") else "",
                 "reserve": (p.get("rec1stop_url") or "") if (p.get("rec1stop_url") or "").startswith("https://www.recreation.gov/") else ""}
        out.append({"type": "Feature", "properties": {k: v for k, v in props.items() if v}, "geometry": g})
    if areas.IDAHO:
        q = dict(where="WEB_DISPLAY='YES'", geometry=BOX, geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326,
                 outFields="FET_SUBTYPE,FET_NAME,WEB_LINK", geometryPrecision=6, f="geojson")
        with urllib.request.urlopen(BLM_ID + "?" + urllib.parse.urlencode(q), timeout=120) as r:
            d = json.load(r)
        if d.get("exceededTransferLimit") or "features" not in d:
            raise SystemExit("BLM Idaho did not send everything")
        for f in d["features"]:
            p, g = f["properties"], f.get("geometry")
            sub, name = p.get("FET_SUBTYPE") or "", " ".join((p.get("FET_NAME") or "").split())
            icon = next((i for word, i in BLM_KIND if word.lower() in sub.lower()), None)
            if not icon or not g or not name or (name.lower(), icon) in seen:
                skipped[sub] = skipped.get(sub, 0) + 1
                continue
            seen.add((name.lower(), icon))
            fee = "Fee charged" if sub.endswith("- Fee") else "No fee" if "No Fee" in sub else ""
            url = p.get("WEB_LINK") or ""
            props = {"name": name.title() if name.isupper() else name, "icon": icon, "fee": fee,
                     "url": url if url.startswith("https://www.blm.gov/") else "",
                     "note": "BLM site (%s). From BLM records. Seasons, fees and closures change: check before you go." % sub.split(" - ")[0].lower()}
            out.append({"type": "Feature", "properties": {k: v for k, v in props.items() if v}, "geometry": g})
    if areas.NEVADA:
        nevada.sites(out, seen, skipped)
    if areas.MONTANA:            # BLM's national recreation points
        import montana
        q = dict(where="WEB_DISPLAY='YES' AND ADMIN_ST='MT'", geometry=BOX, geometryType="esriGeometryEnvelope", inSR=4326,
                 outSR=4326, outFields="FET_SUBTYPE,FET_NAME,WEB_LINK", geometryPrecision=6, f="geojson")
        with urllib.request.urlopen(montana.SITES + "?" + urllib.parse.urlencode(q), timeout=120) as r:
            d = json.load(r)
        if d.get("exceededTransferLimit") or "features" not in d:
            raise SystemExit("BLM did not send every Montana site")
        for f in d["features"]:
            p, g = f["properties"], f.get("geometry")
            sub, name = p.get("FET_SUBTYPE") or "", montana.site_name(" ".join((p.get("FET_NAME") or "").split()))
            icon = next((i for word, i in montana.SITE_KIND + BLM_KIND if word.lower() in sub.lower()), None)
            if not icon or not g or not name or (name.lower(), icon) in seen:
                skipped[sub] = skipped.get(sub, 0) + 1
                continue
            seen.add((name.lower(), icon))
            url = p.get("WEB_LINK") or ""
            props = {"name": name.title().replace("'S", "'s").replace("Ohv", "OHV") if name.isupper() else name, "icon": icon,
                     "url": url if url.startswith("https://www.blm.gov/") else "",
                     "note": "BLM site (%s). From BLM records. Seasons, fees and closures change: check before you go." % sub.split(" - ")[0].lower()}
            out.append({"type": "Feature", "properties": {k: v for k, v in props.items() if v}, "geometry": g})
    if areas.WASHINGTON:
        import washington
        washington.sites(out, seen, skipped)
    with open(os.path.join(areas.DATA, "sites.geojson"), "w") as fh:
        json.dump({"type": "FeatureCollection", "features": out}, fh, separators=(",", ":"))
    kinds = {}
    for f in out:
        kinds[f["properties"]["icon"]] = kinds.get(f["properties"]["icon"], 0) + 1
    print(len(out), "sites:", kinds, "| left out:", skipped)


if __name__ == "__main__":
    main()
