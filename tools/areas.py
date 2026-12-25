"""The areas the site covers. Each has its own source files and its own layer files, so a phone loads only
the area being looked at. Pick one with the AREA environment variable:

    AREA=eaglecap python3 tools/fetch_roads.py        (no AREA means granite)

Granite keeps its source files directly in data/; every other area has data/<area>/.
The site reads layers/areas.json, which build_layers.py writes from this list.
"""
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AREAS = {     # west, south, east, north
    "granite": {"name": "Granite, Oregon", "box": (-118.8321, 44.5136, -118.0041, 45.1030)},
    "winom": {"name": "Winom-Frazier OHV trails (north of the Granite area)", "box": (-118.8321, 45.1030, -118.45, 45.20), "beside": "granite"},
    "eaglecap": {"name": "Eagle Cap Wilderness and the Wallowas", "box": (-117.90, 44.70, -116.45, 45.65)},
    # Boise, Idaho, 60 miles each way, in nine squares of about 40 miles so a phone holds one or two at a time.
    # "states" picks the sources: Idaho agencies, and Oregon's as well where a square reaches over the line.
    "weiser": {"name": "Weiser, Ontario and Payette", "box": (-117.40, 43.905, -116.60, 44.485), "states": ("ID", "OR")},
    "cascade": {"name": "Cascade, Garden Valley and Emmett", "box": (-116.60, 43.905, -115.80, 44.485), "states": ("ID",)},
    "lowman": {"name": "Lowman, Deadwood and Bear Valley", "box": (-115.80, 43.905, -115.00, 44.485), "states": ("ID",)},
    "homedale": {"name": "Caldwell, Homedale and Succor Creek", "box": (-117.40, 43.325, -116.60, 43.905), "states": ("ID", "OR")},
    "boise": {"name": "Boise, the foothills and Idaho City", "box": (-116.60, 43.325, -115.80, 43.905), "states": ("ID",)},
    "atlanta": {"name": "Atlanta, Pine and Anderson Ranch", "box": (-115.80, 43.325, -115.00, 43.905), "states": ("ID",)},
    "silvercity": {"name": "Silver City, Jordan Valley and the Owyhee Mountains", "box": (-117.40, 42.745, -116.60, 43.325), "states": ("ID", "OR")},
    "murphy": {"name": "Murphy, Grand View and the Owyhee Front", "box": (-116.60, 42.745, -115.80, 43.325), "states": ("ID",)},
    "bruneau": {"name": "Mountain Home, Bruneau and Glenns Ferry", "box": (-115.80, 42.745, -115.00, 43.325), "states": ("ID",)},
    # On from there toward the Sawtooths, Salmon and Lost Trail Pass, on the same grid (squares 0.80 by 0.58 degrees).
    "mccall": {"name": "McCall, Brundage and New Meadows", "box": (-116.45, 44.485, -115.80, 45.065), "states": ("ID",)},      # beside eaglecap
    "yellowpine": {"name": "Yellow Pine, Warm Lake and Johnson Creek", "box": (-115.80, 44.485, -115.00, 45.065), "states": ("ID",)},
    "middlefork": {"name": "Middle Fork of the Salmon and Seafoam", "box": (-115.00, 44.485, -114.20, 45.065), "states": ("ID",)},
    "challis": {"name": "Challis, Pahsimeroi and the Lemhi Range", "box": (-114.20, 44.485, -113.40, 45.065), "states": ("ID",)},
    "stanley": {"name": "Stanley, the Sawtooths and White Clouds", "box": (-115.00, 43.905, -114.20, 44.485), "states": ("ID",)},
    "ketchum": {"name": "Ketchum, Fairfield and the Smoky Mountains", "box": (-115.00, 43.325, -114.20, 43.905), "states": ("ID",)},
    "salmon": {"name": "Salmon, Leesburg and Lemhi Pass", "box": (-114.20, 45.065, -113.40, 45.645), "states": ("ID", "MT")},
    "losttrail": {"name": "Lost Trail Pass, Gibbonsville and the upper Bitterroot", "box": (-114.20, 45.645, -113.40, 46.225), "states": ("ID", "MT")},
    # Northern Nevada, the same grid carried on south. The top row starts at 42.165, so it holds a strip of Idaho or Oregon.
    "santarosa": {"name": "McDermitt and the Santa Rosa Range", "box": (-118.20, 41.585, -117.40, 42.165), "states": ("NV", "OR")},
    "mountaincity": {"name": "Mountain City, Owyhee and the Bull Run Mountains", "box": (-116.60, 41.585, -115.80, 42.165), "states": ("NV", "ID")},
    "jarbidge": {"name": "Jarbidge, Charleston and the Jarbidge Mountains", "box": (-115.80, 41.585, -115.00, 42.165), "states": ("NV", "ID")},
    "paradise": {"name": "Paradise Valley and the south Santa Rosa Range", "box": (-118.20, 41.005, -117.40, 41.585), "states": ("NV",)},
    "tuscarora": {"name": "Tuscarora and the Independence Mountains", "box": (-116.60, 41.005, -115.80, 41.585), "states": ("NV",)},
    "elko": {"name": "Elko, Lamoille and the Ruby Mountains", "box": (-115.80, 40.425, -115.00, 41.005), "states": ("NV",)},
    # Western Montana, on the same grid. "MT" picks Montana's sources (tools/montana.py).
    "bitterroot": {"name": "Hamilton, Stevensville and the Sapphire Mountains", "box": (-114.20, 46.225, -113.40, 46.805), "states": ("MT",)},
    "missoula": {"name": "Missoula, the Rattlesnake and Seeley Lake", "box": (-114.20, 46.805, -113.40, 47.385), "states": ("MT",)},
    "philipsburg": {"name": "Philipsburg, Drummond and the Flint Creek Range", "box": (-113.40, 46.225, -112.60, 46.805), "states": ("MT",)},
    "anaconda": {"name": "Anaconda, Georgetown Lake and the Pintlers", "box": (-113.40, 45.645, -112.60, 46.225), "states": ("MT",)},
    "butte": {"name": "Butte, Whitehall and Pipestone", "box": (-112.60, 45.645, -111.80, 46.225), "states": ("MT",)},
    "pioneer": {"name": "Pioneer Mountains, Dillon and Wise River", "box": (-113.40, 45.065, -112.60, 45.645), "states": ("MT",)},
}
# Boise, Meridian, Nampa, Caldwell, Eagle, Kuna and Star: inside this box town streets are left to the base map
# (a quarter of a million of them would swamp a phone). Tracks, main roads and back roads are still drawn.
METRO = (-116.80, 43.42, -116.05, 43.78)
AREA = os.environ.get("AREA", "granite")
if AREA not in AREAS:
    raise SystemExit(f"unknown area {AREA!r}: one of {', '.join(AREAS)}")
BOX = AREAS[AREA]["box"]
STATES = AREAS[AREA].get("states", ("OR",))
IDAHO, OREGON = "ID" in STATES, "OR" in STATES
NEVADA = "NV" in STATES           # its sources are in nevada.py
MONTANA = "MT" in STATES
MISSOULA = (-114.12, 46.80, -113.92, 46.93)          # town streets are left to the base map here too


def in_metro(p):
    return any(m[0] < p[0] < m[2] and m[1] < p[1] < m[3] for m in (METRO, MISSOULA))


BOX_TEXT = ",".join(str(v) for v in BOX)
DATA = os.path.join(ROOT, "data") if AREA == "granite" else os.path.join(ROOT, "data", AREA)
LAYERS = os.path.join(ROOT, "layers", AREA)
os.makedirs(DATA, exist_ok=True)
