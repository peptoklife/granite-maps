#!/usr/bin/env python3
"""Fetch the reference layers for an area: hunting units and hunting access areas (ODFW), past wildfires
(interagency fire perimeter history), old mines (USGS mineral records) and snowmobile trails (Forest Service).
Standard library only. Each source that has nothing for the area is left out, never guessed.

    python3 tools/fetch_extra.py      then      python3 tools/build_layers.py

Writes hunt_units, hunt_areas, burns, mines and snow_trails .geojson in the area's data folder.
"""
import json
import os
import re
import urllib.parse
import urllib.request

import areas
import nevada

ODFW = "https://nrimp.dfw.state.or.us/arcgis/rest/services/"
UNITS = ODFW + "ODFW_Admin/WildlifeManagementUnits/MapServer/0"
TRAVEL = ODFW + "ORHAM/Travel_Management_Areas/MapServer/0"
ACCESS = ODFW + "ORHAM/Access_and_Habitat_Areas/MapServer/0"
IDFG = "https://services.arcgis.com/FjJI5xHF2dUPVrgK/arcgis/rest/services/"       # Idaho Fish and Game
ID_UNITS = IDFG + "GameManagementUnits/FeatureServer/0"
ID_MOTOR = IDFG + "GMUsWithMotorizedHuntingRules/FeatureServer/0"
# That layer lags behind the rule book. Units and dates here are from the Idaho Big Game 2026 Seasons & Rules, pages 7 and 105:
# check them against the new booklet every year.
# Checked again 26 Dec 2026 for the whole state: the booklet's page 105 and its map list the same 22 units, all with these dates.
ID_MOTOR_UNITS = set("29 32 32A 37A 45 50 51 52 52A 53 56 58 59 59A 66 66A 69 73 75 76 77 78".split())
ID_MOTOR_DATES = "Aug 30 to Nov 14 (2026 rules)"
BURNS = ("https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/"
         "InterAgencyFirePerimeterHistory_All_Years_View/FeatureServer/0")
MINES = ("https://services.arcgis.com/v01gqwM5QqNysAAi/arcgis/rest/services/"
         "Mineral_Resources_Data_System_MRDS_Compact_Version/FeatureServer/0")
SNOW = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_TrailNFSPublish_01/MapServer/0"

BURN_SINCE, BURN_ACRES = 1985, 100          # older or smaller burns have grown back or are too small to matter
MINE_KINDS = {"Past Producer": "Old mine (produced)", "Producer": "Mine (the USGS record lists it as a producer; may be out of date)", "Prospect": "Prospect"}
ORE = {"AU": "gold", "AG": "silver", "CU": "copper", "PB": "lead", "ZN": "zinc", "HG": "mercury", "SB": "antimony",
       "MO": "molybdenum", "W": "tungsten", "CR": "chromium", "MN": "manganese", "FE": "iron", "NI": "nickel",
       "CO": "cobalt", "U": "uranium", "PGE": "platinum group", "STN": "stone", "SDG": "sand and gravel",
       "LST": "limestone", "CLY": "clay", "GEM": "gemstones", "SIL": "silica", "BA": "barite", "PUM": "pumice"}

PITS = {"stone", "sand and gravel", "limestone", "clay", "silica", "pumice"}


def ask(url, where="1=1", fields="*", offset_deg=None):
    """Every feature in the area's box, a page at a time."""
    with urllib.request.urlopen(url + "?f=json", timeout=60) as r:
        order = json.load(r).get("objectIdField") or "OBJECTID"      # a fixed order, so pages cannot overlap
    out, start = [], 0
    while True:
        q = dict(where=where, geometry=areas.BOX_TEXT, geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326,
                 outFields=fields, geometryPrecision=6, orderByFields=order, resultOffset=start, resultRecordCount=1000, f="geojson")
        if offset_deg:
            q["maxAllowableOffset"] = offset_deg
        with urllib.request.urlopen(url + "/query?" + urllib.parse.urlencode(q), timeout=180) as r:
            d = json.load(r)
        if "features" not in d:
            raise SystemExit(f"{url} did not answer: {str(d)[:200]}")
        out += d["features"]
        if len(d["features"]) < 1000 and not d.get("exceededTransferLimit") and \
                not (d.get("properties") or {}).get("exceededTransferLimit"):
            if not out:                       # nothing at all: make sure the service agrees, a busy one can send an empty answer
                q = dict(where=where, geometry=areas.BOX_TEXT, geometryType="esriGeometryEnvelope", inSR=4326, returnCountOnly="true", f="json")
                with urllib.request.urlopen(url + "/query?" + urllib.parse.urlencode(q), timeout=60) as r:
                    if json.load(r).get("count") != 0:
                        raise SystemExit(f"{url} sent nothing, but does not say it has nothing here")
            return out
        if not d["features"]:
            raise SystemExit(f"{url} says there is more but sent nothing")
        start += len(d["features"])


def tidy(name):
    name = re.sub(r"\s+", " ", name or "").strip()
    return name.title() if name.isupper() else name


def save(name, feats):
    path = os.path.join(areas.DATA, name + ".geojson")
    if not feats:
        if os.path.exists(path):
            os.remove(path)
        print(f"{name}: nothing for this area, left out")
        return
    with open(path, "w") as fh:
        json.dump({"type": "FeatureCollection", "features": feats}, fh, separators=(",", ":"))
    print(f"{name}: {len(feats)}, {os.path.getsize(path) / 1e6:.2f} MB")


def feature(props, geometry):
    return {"type": "Feature", "properties": {k: v for k, v in props.items() if v not in (None, "")}, "geometry": geometry}


def main():
    # Hunting units: big shapes, so the service thins them to about 20 m.
    units = [feature({"name": tidy(f["properties"].get("UNIT_NAME")), "num": f["properties"].get("UNIT_NUM")}, f["geometry"])
             for f in ask(UNITS, fields="UNIT_NUM,UNIT_NAME", offset_deg=0.0002) if f.get("geometry")] if areas.OREGON else []
    spots = []
    if areas.IDAHO:        # Idaho game management units, named by their elk zone, and the units with the motorized hunting rule
        units += [feature({"name": tidy(f["properties"].get("Elk_Zone")) + " zone", "num": f["properties"].get("NAME")}, f["geometry"])
                  for f in ask(ID_UNITS, fields="NAME,Elk_Zone", offset_deg=0.0002) if f.get("geometry")]
        spots += [feature({"kind": "travel", "num": f["properties"].get("NAME"),
                           "name": "Unit %s: motorized hunting rule, %s" % (f["properties"].get("NAME"), ID_MOTOR_DATES)}, f["geometry"])
                  for f in ask(ID_MOTOR, fields="NAME", offset_deg=0.0002)
                  if f.get("geometry") and f["properties"].get("NAME") in ID_MOTOR_UNITS]
    if areas.NEVADA:
        units += nevada.hunt_units(ask, feature)
    if areas.MONTANA:      # deer and elk hunting districts, named by their elk management unit
        import montana
        units += [feature(p, g) for p, g in montana.districts()]
    if areas.WASHINGTON:
        import washington
        units += [feature(p, g) for p, g in washington.units()]
    save("hunt_units", units)

    for f in (ask(TRAVEL, where="Display=1", fields="AREA_NUM,CLOSURE_NAME,HUNT_UNIT", offset_deg=0.00005) if areas.OREGON else []):
        p = f["properties"]
        if f.get("geometry"):
            spots.append(feature({"kind": "travel", "name": tidy(p.get("CLOSURE_NAME")), "num": p.get("AREA_NUM"),
                                  "unit": tidy(p.get("HUNT_UNIT"))}, f["geometry"]))
    for f in (ask(ACCESS, where="Display=1", fields="NAME,Full_name", offset_deg=0.00005) if areas.OREGON else []):
        p = f["properties"]
        if f.get("geometry"):
            spots.append(feature({"kind": "access", "name": tidy(p.get("Full_name") or p.get("NAME"))}, f["geometry"]))
    save("hunt_areas", spots)
    def box(g):
        pts = [p for part in (g["coordinates"] if g["type"] == "Polygon" else [r for poly in g["coordinates"] for r in poly])
               for p in part]
        return min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts)

    burns, seen = [], {}
    rows = ask(BURNS, where=f"FIRE_YEAR_INT>={BURN_SINCE} AND GIS_ACRES>={BURN_ACRES}",
               fields="INCIDENT,GIS_ACRES,FIRE_YEAR_INT", offset_deg=0.00005)
    for f in sorted(rows, key=lambda f: -(f["properties"].get("GIS_ACRES") or 0)):
        p = f["properties"]
        name, year = tidy(p.get("INCIDENT")), p.get("FIRE_YEAR_INT")
        key = (year, re.sub(r"s\b|\W", "", name.lower()))        # the history lists some fires twice
        if not f.get("geometry"):
            continue
        b = box(f["geometry"])       # the same fire twice overlaps itself; two fires of one name do not
        if any(b[0] < o[2] and b[2] > o[0] and b[1] < o[3] and b[3] > o[1] for o in seen.get(key, [])):
            continue
        seen.setdefault(key, []).append(b)
        burns.append(feature({"name": name, "year": year, "acres": round(p.get("GIS_ACRES") or 0)}, f["geometry"]))
    save("burns", burns)

    mines = []
    for f in ask(MINES, fields="SITE_NAME,DEV_STAT,CODE_LIST,URL"):
        p = f["properties"]
        kind = MINE_KINDS.get(p.get("DEV_STAT"))        # bare "occurrences" of a mineral are not mines: left out
        if not kind or not f.get("geometry"):
            continue
        ore = [ORE[c] for c in (p.get("CODE_LIST") or "").split() if c in ORE]
        if ore and all(o in PITS for o in ore):          # a gravel pit or quarry, not a mine
            continue
        url = p.get("URL") or ""
        name = tidy(p.get("SITE_NAME"))
        mines.append(feature({"name": "" if name.lower().startswith("unnamed") else name, "kind": kind,
                              "ore": ", ".join(ore[:4]),
                              "url": url if url.startswith("https://mrdata.usgs.gov/") else ""}, f["geometry"]))
    save("mines", mines)

    snow = []
    for f in ask(SNOW, where="trail_type='SNOW'", fields="trail_name,trail_no"):
        p = f["properties"]
        if f.get("geometry"):
            name = tidy(p.get("trail_name"))
            name = re.sub(r"\bSnomo\b", "Snowmobile trail", name)
            snow.append(feature({"name": name, "id": p.get("trail_no")}, f["geometry"]))
    if areas.WASHINGTON:
        snow = [f for f in snow if not washington.SKI.search(f["properties"]["name"] or "")]      # the forest's list holds ski trails too
        snow += [feature(p, g) for p, g in washington.snow_trails(snow)]
    save("snow_trails", snow)


if __name__ == "__main__":
    main()
