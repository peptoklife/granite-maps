#!/usr/bin/env python3
"""Fetch the small things riders, hikers and hunters ask for that no agency layer holds, from OpenStreetMap:
fuel, hospitals and clinics, ranger stations, fire lookouts, hot springs (-> sites_osm.geojson, drawn as site badges),
and gates and cattle guards (-> gates.geojson). Springs come from USGS: fetch_springs.py.

    AREA=<id> python3 tools/fetch_osm_extra.py     then build_layers.py

OpenStreetMap is made by volunteers: every popup says so, and a missing gate does not mean an open road."""
import json
import os
import time
import urllib.parse
import urllib.request

import areas
import fetch_roads

NOTE = "From OpenStreetMap volunteers, not an agency record: it may be out of date. Check before you rely on it."
KINDS = (   # tag test, icon, what to call one with no name
    ('["amenity"="fuel"]', "siteFuel", "Fuel"),
    ('["amenity"~"^(hospital|clinic)$"]', "siteMedical", "Hospital or clinic"),
    ('["amenity"="ranger_station"]', "siteRanger", "Ranger station"),
    ('["man_made"="tower"]["tower:type"="observation"]', "siteLookout", "Lookout tower"),
    ('["natural"="hot_spring"]', "siteHotSpring", "Hot spring"),
)


# The main public server is often full; the second is a public copy, current to the hour when checked on 25 Dec 2026.
HOSTS = ("https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter")


def ask(body):
    w, s, e, n = areas.BOX
    q = f"[out:json][timeout:180][bbox:{s},{w},{n},{e}];{body}"
    for n in range(8):                       # a busy public server: wait and ask again
        try:
            host = HOSTS[n % len(HOSTS)]
            req = urllib.request.Request(host, urllib.parse.urlencode({"data": q}).encode(),
                                         {"User-Agent": "backroad-country-maps/1.0"})
            with fetch_roads.one_at_a_time(), urllib.request.urlopen(req, timeout=200) as r:
                d = json.load(r)
            if "error" in d.get("remark", ""):
                raise RuntimeError(d["remark"])
            return d["elements"]
        except Exception as e:
            err = e
            time.sleep(10 + 10 * n)
    raise SystemExit(f"OpenStreetMap did not answer: {err}")


def spot(el):
    c = el.get("center") or el
    if "lon" not in c:
        return None
    return [round(c["lon"], 6), round(c["lat"], 6)]


def save(name, feats):
    path = os.path.join(areas.DATA, name + ".geojson")
    if feats:
        with open(path, "w") as fh:
            json.dump({"type": "FeatureCollection", "features": feats}, fh)
    elif os.path.exists(path):
        os.remove(path)
    print(f"{name}: {len(feats)}")


def main():
    sites, seen = [], set()
    for test, icon, plain in KINDS:
        for el in ask(f"(node{test};way{test};);out center;"):
            t = el.get("tags", {})
            if t.get("access") in ("private", "no") or t.get("disused") == "yes" or t.get("abandoned") == "yes":
                continue
            if icon == "siteLookout" and "ookout" not in (t.get("name") or ""):
                continue                                  # only towers named as lookouts: other towers are radio masts
            p = spot(el)
            if not p:
                continue
            key = (icon, round(p[0], 3), round(p[1], 3))
            if key in seen:
                continue
            seen.add(key)
            sites.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": p},
                          "properties": {"name": t.get("name") or plain, "icon": icon, "note": NOTE}})
    save("sites_osm", sites)
    gates = []
    for el in ask('node["barrier"~"^(gate|lift_gate|swing_gate|cattle_grid)$"];out;'):
        t = el.get("tags", {})
        kind = "Cattle guard" if t.get("barrier") == "cattle_grid" else "Gate"
        locked = {"yes": "Locked when mapped", "no": "Not locked when mapped"}.get(t.get("locked"), "")
        access = {"private": "Marked private", "no": "Marked no access", "permissive": "Open by the owner's leave",
                  "yes": "Marked open to the public"}.get(t.get("access"), "")
        if not spot(el):
            continue
        gates.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": spot(el)},
                      "properties": {"kind": kind, **({"name": t["name"]} if t.get("name") else {}),
                                     **({"state": ". ".join(x for x in (access, locked) if x)} if access or locked else {})}})
    if areas.IDAHO:                          # city gates, like city driveways, are left to the base map
        m = areas.METRO
        gates = [g for g in gates if not (m[0] <= g["geometry"]["coordinates"][0] <= m[2] and m[1] <= g["geometry"]["coordinates"][1] <= m[3])]
    if areas.MONTANA:
        gates = [g for g in gates if not areas.in_metro(g["geometry"]["coordinates"])]
    save("gates", gates)


if __name__ == "__main__":
    main()
