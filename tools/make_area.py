#!/usr/bin/env python3
"""Fetch and build whole areas, start to finish, and pick up where a stopped run left off.

    python3 tools/make_area.py moscow orofino        these areas, in this order
    python3 tools/make_area.py --at-once 3 a b c d   three areas at a time

Each finished step leaves a mark in ~/.cache/trailcheat/steps/<area>/, with what the tool printed. A step that fails is
tried twice more, then the area is reported and left; run the same command again to go on from there. OpenStreetMap is
asked by one program at a time (fetch_roads.one_at_a_time). Washington needs shapely: start this with ~/.cache/trailcheat/venv/bin/python. Cell coverage is separate: run build_cell.py once at the end.
"""
import argparse
import fcntl
import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
STEPS = os.path.expanduser("~/.cache/trailcheat/steps")
AGENCIES = "fetch_land fetch_lakes fetch_sites fetch_places fetch_creeks fetch_mvum fetch_extra fetch_plss fetch_springs fetch_lots".split()
IN_ORDER = "fetch_trails fetch_osm_names fetch_osm_extra fetch_access fetch_roads".split()
ONLY = []
BUILD = "build_layers build_routes".split()          # these write layers/areas.json: one area at a time


def step(area, tool):
    folder = os.path.join(STEPS, area)
    os.makedirs(folder, exist_ok=True)
    done, log = os.path.join(folder, tool + ".done"), os.path.join(folder, tool + ".log")
    if os.path.exists(done):
        return True
    for n in range(3):
        start = time.time()
        with open(log, "w") as f:
            code = subprocess.run([sys.executable, os.path.join(HERE, tool + ".py")], env={**os.environ, "AREA": area},
                                  stdout=f, stderr=subprocess.STDOUT).returncode
        print(f"{time.strftime('%H:%M')} {area} {tool}: {'done' if not code else 'FAILED'} in {time.time() - start:.0f} s", flush=True)
        if not code:
            os.replace(log, done)
            return True
        time.sleep(30 * (n + 1))
    return False


def area(name):
    if ONLY:                                             # just these, also when they were done before
        for t in ONLY:
            if os.path.exists(os.path.join(STEPS, name, t + ".done")):
                os.remove(os.path.join(STEPS, name, t + ".done"))
        good = all(step(name, t) for t in ONLY)
        print(f"{time.strftime('%H:%M')} {name}: {'BUILT' if good else 'STOPPED, see ' + os.path.join(STEPS, name)}", flush=True)
        return good
    with ThreadPoolExecutor(4) as pool:
        good = step(name, "fetch_land") and all(list(pool.map(lambda t: step(name, t), AGENCIES)))      # the lots read the land
    good = good and all(step(name, t) for t in IN_ORDER)
    if good:
        with open(os.path.join(STEPS, "build.lock"), "w") as f:
            fcntl.flock(f, fcntl.LOCK_EX)
            good = all(step(name, t) for t in BUILD)
    print(f"{time.strftime('%H:%M')} {name}: {'BUILT' if good else 'STOPPED, see ' + os.path.join(STEPS, name)}", flush=True)
    return good


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("areas", nargs="+")
    ap.add_argument("--at-once", type=int, default=1)
    ap.add_argument("--only", nargs="+", default=[], help="run just these tools again, such as build_layers build_routes")
    a = ap.parse_args()
    ONLY = a.only
    os.makedirs(STEPS, exist_ok=True)
    with ThreadPoolExecutor(a.at_once) as pool:
        sys.exit(0 if all(list(pool.map(area, a.areas))) else 1)
