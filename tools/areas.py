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
    "eaglecap": {"name": "Eagle Cap Wilderness and the Wallowas", "box": (-117.90, 44.70, -116.45, 45.65), "shown_as": ("OR", "ID")},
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
    "challis": {"name": "Challis, Pahsimeroi and the Lemhi Range", "box": (-114.20, 44.485, -113.40, 45.065), "states": ("ID", "MT"), "shown_as": ("ID",)},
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
    # The rest of Idaho, same grid. The west edge stops at -117.05, near the Washington line, until Washington's sources are in.
    "coeurdalene": {"name": "Coeur d'Alene, Post Falls and Hayden Lake", "box": (-117.05, 47.385, -116.60, 47.965), "states": ("ID",)},
    "silvervalley": {"name": "Kellogg, Wallace and the Coeur d'Alene River", "box": (-116.60, 47.385, -115.80, 47.965), "states": ("ID", "MT"), "shown_as": ("ID",)},
    "thompsonfalls": {"name": "Thompson Falls, Trout Creek and Lookout Pass", "box": (-115.80, 47.385, -115.00, 47.965), "states": ("MT", "ID")},
    "priestriver": {"name": "Priest River, Spirit Lake and Priest Lake", "box": (-117.05, 47.965, -116.60, 48.545), "states": ("ID",)},
    "sandpoint": {"name": "Sandpoint, Clark Fork and Lake Pend Oreille", "box": (-116.60, 47.965, -115.80, 48.545), "states": ("ID", "MT")},
    "libby": {"name": "Libby, Noxon and the Cabinet Mountains", "box": (-115.80, 47.965, -115.00, 48.545), "states": ("MT",)},
    "upperpriest": {"name": "Upper Priest Lake and the Selkirk Crest", "box": (-117.05, 48.545, -116.60, 49.0), "states": ("ID",)},
    "bonnersferry": {"name": "Bonners Ferry, Moyie Springs and the Purcells", "box": (-116.60, 48.545, -115.80, 49.0), "states": ("ID", "MT")},
    "yaak": {"name": "Yaak, Eureka and Lake Koocanusa", "box": (-115.80, 48.545, -115.00, 49.0), "states": ("MT",)},
    "potlatch": {"name": "Potlatch, Plummer and the Palouse Range", "box": (-117.05, 46.805, -116.60, 47.385), "states": ("ID",)},
    "stmaries": {"name": "St. Maries, Clarkia and Bovill", "box": (-116.60, 46.805, -115.80, 47.385), "states": ("ID",)},
    "upperstjoe": {"name": "The upper St. Joe and the Bitterroot Divide", "box": (-115.80, 46.805, -115.00, 47.385), "states": ("ID", "MT")},
    "superior": {"name": "Superior, Alberton and the Ninemile", "box": (-115.00, 46.805, -114.20, 47.385), "states": ("MT", "ID")},
    "lewiston": {"name": "Lewiston, Moscow and Lapwai", "box": (-117.05, 46.225, -116.60, 46.805), "states": ("ID",)},
    "orofino": {"name": "Orofino, Dworshak Reservoir and Weippe", "box": (-116.60, 46.225, -115.80, 46.805), "states": ("ID",)},
    "northfork": {"name": "The North Fork Clearwater and Weitas Creek", "box": (-115.80, 46.225, -115.00, 46.805), "states": ("ID",)},
    "lolopass": {"name": "Lolo Pass, Powell and the Great Burn", "box": (-115.00, 46.225, -114.20, 46.805), "states": ("ID", "MT")},
    "craigmountain": {"name": "Craig Mountain and the lower Salmon River", "box": (-117.05, 45.65, -116.60, 46.225), "states": ("ID", "OR")},
    "grangeville": {"name": "Grangeville, White Bird and Kooskia", "box": (-116.60, 45.65, -115.80, 46.225), "states": ("ID", "OR"), "shown_as": ("ID",)},
    "elkcity": {"name": "Elk City, Lowell and the Selway River", "box": (-115.80, 45.645, -115.00, 46.225), "states": ("ID",)},
    "selway": {"name": "The Selway-Bitterroot Wilderness", "box": (-115.00, 45.645, -114.20, 46.225), "states": ("ID", "MT")},
    "riggins": {"name": "Riggins, Burgdorf and Marshall Mountain", "box": (-116.45, 45.065, -115.80, 45.65), "states": ("ID",)},
    "warren": {"name": "Warren, Big Creek and the Salmon River", "box": (-115.80, 45.065, -115.00, 45.645), "states": ("ID",)},
    "frankchurch": {"name": "The Frank Church Wilderness and Shoup", "box": (-115.00, 45.065, -114.20, 45.645), "states": ("ID", "MT"), "shown_as": ("ID",)},
    "leadore": {"name": "Leadore, Gilmore and the Beaverhead Mountains", "box": (-113.40, 44.485, -112.60, 45.065), "states": ("ID", "MT")},
    "centennial": {"name": "Lima, Monida and the Centennial Valley", "box": (-112.60, 44.485, -111.80, 45.065), "states": ("MT", "ID")},
    "islandpark": {"name": "West Yellowstone, Henrys Lake and Island Park", "box": (-111.80, 44.485, -111.05, 45.065), "states": ("MT", "ID")},
    "mackay": {"name": "Mackay and the Lost River Range", "box": (-114.20, 43.905, -113.40, 44.485), "states": ("ID",)},
    "birchcreek": {"name": "Birch Creek and the southern Lemhi Range", "box": (-113.40, 43.905, -112.60, 44.485), "states": ("ID", "MT"), "shown_as": ("ID",)},
    "dubois": {"name": "Dubois, Spencer and Camas Meadows", "box": (-112.60, 43.905, -111.80, 44.485), "states": ("ID", "MT"), "shown_as": ("ID",)},
    "ashton": {"name": "Ashton, St. Anthony and Big Springs", "box": (-111.80, 43.905, -111.05, 44.485), "states": ("ID",)},
    "copperbasin": {"name": "Copper Basin, Craters of the Moon and the Pioneer Mountains", "box": (-114.20, 43.325, -113.40, 43.905), "states": ("ID",)},
    "arco": {"name": "Arco, Howe and the Big Desert", "box": (-113.40, 43.325, -112.60, 43.905), "states": ("ID",)},
    "idahofalls": {"name": "Idaho Falls, Rigby and Menan", "box": (-112.60, 43.325, -111.80, 43.905), "states": ("ID",)},
    "driggs": {"name": "Rexburg, Driggs and the Big Hole Mountains", "box": (-111.80, 43.325, -111.05, 43.905), "states": ("ID",)},
    "gooding": {"name": "Gooding, Shoshone and Hagerman", "box": (-115.00, 42.745, -114.20, 43.325), "states": ("ID",)},
    "carey": {"name": "Carey, Richfield and the Great Rift", "box": (-114.20, 42.745, -113.40, 43.325), "states": ("ID",)},
    "aberdeen": {"name": "Aberdeen, American Falls Reservoir and the lava desert", "box": (-113.40, 42.745, -112.60, 43.325), "states": ("ID",)},
    "pocatello": {"name": "Pocatello, Blackfoot and Fort Hall", "box": (-112.60, 42.745, -111.80, 43.325), "states": ("ID",)},
    "grayslake": {"name": "Grays Lake, Caribou Mountain and Blackfoot Reservoir", "box": (-111.80, 42.745, -111.05, 43.325), "states": ("ID",)},
    "owyheewest": {"name": "The Owyhee canyonlands and the Little Owyhee", "box": (-117.40, 42.165, -116.60, 42.745), "states": ("ID", "OR")},
    "grasmere": {"name": "Grasmere, Riddle and Battle Creek", "box": (-116.60, 42.165, -115.80, 42.745), "states": ("ID",)},
    "bruneaucanyon": {"name": "The Bruneau and Jarbidge canyons", "box": (-115.80, 42.165, -115.00, 42.745), "states": ("ID",)},
    "twinfalls": {"name": "Twin Falls, Buhl and Salmon Falls Creek", "box": (-115.00, 42.165, -114.20, 42.745), "states": ("ID",)},
    "burley": {"name": "Burley, Oakley and the Albion Mountains", "box": (-114.20, 42.165, -113.40, 42.745), "states": ("ID",)},
    "malta": {"name": "Malta, Rockland and the Sublett Range", "box": (-113.40, 42.165, -112.60, 42.745), "states": ("ID",)},
    "malad": {"name": "Malad, Lava Hot Springs and the Bannock Range", "box": (-112.60, 42.165, -111.80, 42.745), "states": ("ID",)},
    "sodasprings": {"name": "Soda Springs, Montpelier and the Bear River Range", "box": (-111.80, 42.165, -111.05, 42.745), "states": ("ID",)},
    "cambridge": {"name": "Cambridge and Brownlee Reservoir", "box": (-117.40, 44.485, -116.45, 44.70), "states": ("ID", "OR")},      # the strip between weiser, eaglecap and mccall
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
TOWNS = (METRO, MISSOULA, (-117.05, 47.64, -116.72, 47.80), (-117.05, 46.37, -116.95, 46.44),       # Coeur d'Alene and Post Falls; Lewiston
         (-112.10, 43.43, -111.93, 43.56), (-112.52, 42.82, -112.38, 42.95),                        # Idaho Falls; Pocatello
         (-114.53, 42.52, -114.41, 42.61), (-111.83, 43.79, -111.75, 43.85))                        # Twin Falls; Rexburg


def in_metro(p):
    return any(m[0] < p[0] < m[2] and m[1] < p[1] < m[3] for m in TOWNS)


BOX_TEXT = ",".join(str(v) for v in BOX)
DATA = os.path.join(ROOT, "data") if AREA == "granite" else os.path.join(ROOT, "data", AREA)
LAYERS = os.path.join(ROOT, "layers", AREA)
os.makedirs(DATA, exist_ok=True)
