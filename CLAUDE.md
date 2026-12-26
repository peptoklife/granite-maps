# Trailcheat: rules for anyone (or any AI) working on this site

A free, public trail map website: "Off road. Offline. On track." It is not about one town (the owner, 26 Dec 2026): never describe
the site as maps of Granite, Oregon. Granite is one place on it. People open it on a phone, see where they are, switch between topo and
satellite, turn layers on and off, and download maps for offline use. Public service: no ads,
no charge. This repository is PUBLIC: everything committed here can be read by anyone.

## Privacy (hard rules)
- The map centers on the TOWN of Granite (the point in `js/map.js`). It opens there unless the visitor's browser gives their own position (asked for as the map opens, 25 Dec 2026, the owner's ask; links `#at=` and `#go=` win). Never publish the owner's
  name, any private address or private location, and never label any point as someone's home
  or cabin. Do not add such a point "just for testing".
- Never commit `private/`, `maps/` or `PLAN.md`. They exist only on the owner's computer and
  are in `.gitignore`. Run `git status` before every commit and check nothing from them is staged.
- Property data: lines only. No owner names, no lot numbers (the owner asked for lines only).
- A visitor's location stays on their device. No analytics, no tracking, no storing or sending
  of location. `localStorage` holds only the base map, the layer switches, the switches of their parts (`part:<key>`) and
  the carrier and own icon picked, the visitor's own markers, way back spot and recorded track (added 24 and 25 Dec 2026 at the owner's request: on the device only, no login, never sent;
  a track is recorded only after the visitor taps "Record my track"), and the trips they plan with the one being followed (`trips`, `trip-now`: 25 Dec 2026, on the device only).
- Every downloadable sheet is laid out on a grid anchored to the town point. Before publishing
  any map, check where its center falls, not only its labels. Publish only maps that are
  linked from `downloads.html`; ask the owner before publishing any other existing file.
- Work-log entries here are public too: write "the owner", never a personal name.

## Making a map sheet
Sizes (the owner's plan, 25 Dec 2026): 24x24 mile sheets for everywhere on the map (topo: it stays sharp at that size; not built yet), 12x12 for OHV and
other good riding areas, 3x3 only for places the owner picks. No sheets over cities like Boise.
Use the skill for its size: `map-3x3`, `map-6x6` or `map-12x12` (in `.claude/skills/`). They share
the locked rules in `.claude/map-rules.md`; `tools/check_sheet.py` tests a finished sheet.
`tools/fetch_roads.py` fills in roads from the Forest Service, USGS and OpenStreetMap.
`tools/check_roads.py` lists orphaned roads and trails (groups joined to nothing, ends that stop short):
run it after `build_layers.py` and look at what it lists against the photo. `roads.meet()` carries a road end straight on to a road it points at within 30 m.
`data/road_joins.json` holds short joins checked one by one against the photo (7 on 25 Dec 2026; `roads.by_hand()` adds them).
Inside the Granite 12x12, 23 cut-off groups remain (9 over 1 km): trees or a creek hide how they join, so they are left as the agencies drew them.
Still open: about 330 road groups over 1 km are cut off where two agencies draw a junction 10 to 50 m apart;
they need fitting to the photo area by area, as was done for the Granite 3x3.

## How the site is built
- Static files only: no build step, no database, no keys, no server code.
- The front page shows the live map first, in a window (`map.html?embed=1` in a frame, `js/front.js`): tap to use it,
  "Full screen" to open it over the page. The CSP therefore says `frame-ancestors 'self'`. Until tapped, the page scrolls over it.
- `index.html`: the front page (what the site is, apps that open the PDFs, where the data comes from, every
  disclaimer). `map.html` + `js/map.js` + `css/site.css`: the map. `downloads.html`: the offline maps.
- `js/legend.js` is the ONE legend: colors and wording for the site and every PDF sheet.
  `tools/make_sheet.py` makes the sheets from it. The owner approved the Granite 3x3 mile
  satellite sheet as the template on 24 Dec 2026. Other sizes and areas may be made once the remaining
  layers (Next steps, 1) are loaded; ask before the merge that puts them on the live site.
- The satellite photo is the guide. `tools/fit_streets.py` moves town streets onto the road in the
  photo; `tools/fit_roads.py` does the same for main and forest roads and joins their ends (done for the 3x3
  and one junction on Red Boy Road; the rest of the site still has the agencies' lines);
  `tools/fit_lots.py` then moves the county lots, one stiff block at a time (never stretched), to fit buildings, streets and fences, and writes `data/tax_lots_fitted.geojson`, which the
  site and sheets use. `data/tax_lots.geojson` stays as the county made it. Street names sit
  centered on their streets.
- MapLibre GL JS is vendored at a pinned version (4.7.1) in `vendor/maplibre-gl/`. Label font
  glyphs are vendored in `vendor/fonts/` (Latin range only).
- The site covers several areas, listed in `tools/areas.py`. Pick one with `AREA=<id>` before any fetch or
  build tool (no AREA means granite). Granite's sources sit in `data/`, every other area's in `data/<id>/`;
  layer files go to `layers/<id>/` and `layers/areas.json` lists them. The map loads an area's files only
  while that area is on screen, lets them go when it leaves, and loads property lines only when zoomed in.
  An area may be marked `"beside": "<other>"` (the `winom` strip north of Granite, added 25 Dec 2026 for the rest of the
  Winom-Frazier OHV trails): its build leaves out what the other area's files already draw, and the map loads the two together.
  `tools/fetch_mvum.py` fetches Forest Service motor routes for a new area; `tools/rate_trails.py` copies BLM's difficulty
  ratings onto trails (Virtue Flat OHV area, inside `eaglecap`); `data/<id>/sites_more.geojson` holds sites added by hand
  from an agency's own map (the Virtue Flat staging area).
  A new area: add it to `areas.py`, run `fetch_trails`, `fetch_land`, `fetch_lakes`, `fetch_sites`,
  `fetch_places`, `fetch_osm_names`, `fetch_creeks`, `fetch_roads`, `fetch_lots`, then `build_layers`, and
  widen `AREA` (the map's limits) in `js/map.js`. The fit tools (`fit_*.py`) are for Granite only so far.
- Boise, Idaho, 60 miles each way (added 25 Dec 2026): nine areas of about 40 x 40 miles in `areas.py`
  (`weiser`, `cascade`, `lowman`, `homedale`, `boise`, `atlanta`, `silvercity`, `murphy`, `bruneau`), each marked
  `"states": ("ID",)` or `("ID", "OR")`. `areas.IDAHO` / `areas.OREGON` make the fetch tools pick Idaho sources, Oregon sources
  or both; an area with no `states` is Oregon and is fetched exactly as before. Inside `areas.METRO` (Boise to Caldwell)
  town streets, driveways and unnamed paths are left to the base map; main roads, back roads, tracks and named trails stay.
  For an Idaho area run the same tools as any new area plus `fetch_mvum` and `fetch_extra`; the fit tools are not used there.
  Sizes on 25 Dec 2026: 5.7 to 9.9 MB an area, `boise` 12.5 MB (7.8 MB loads at once; parcels and reference layers load when wanted).
  OpenStreetMap's Overpass server is often full: `fetch_roads.overpass()` waits and asks again for about 20 minutes, then fails loudly.
  In Idaho: `fetch_land.py` keeps BLM's "Private land" so a tap can say so (never shaded; `fetch_lots.py` and anything that
  draws `land` must skip that kind) and "Military land"; `fetch_lots.py` takes only parcels of about 10 acres or more, shape only;
  BLM routes carry `use` (single track, ATV, UTV) and `note` (BLM's own limit, such as "Closed January 15 - July 31").
- More Idaho, western Montana and northern Nevada (25 Dec 2026): 20 more areas on the same grid, squares of 0.80 x 0.58 degrees (column edges from -117.40, row edges
  42.165, 42.745, 43.325 and so on), never overlapping `eaglecap`. Idaho: `mccall`, `yellowpine`, `middlefork`, `challis`, `stanley`, `ketchum`, `salmon`, `losttrail` (the last two
  are `("ID", "MT")`). Montana: `bitterroot`, `missoula`, `philipsburg`, `anaconda`, `butte`, `pioneer` (`tools/montana.py`). Nevada: `santarosa`, `mountaincity`, `jarbidge`,
  `paradise`, `tuscarora`, `elko` (`tools/nevada.py`). 21 squares of northern Nevada are still to do.
  - A server can send an empty answer without an error: every fetch must check it against the server's own count.
  - The MVUM service has almost no routes for the Beaverhead-Deerlodge National Forest (`philipsburg`, `anaconda`, `butte`, `pioneer`): keep the warning.
  - Nevada has no property lines (the state's parcel layer forbids copying; no public county service found) and no BLM route records.
  - "Tribal land" has its own color and tells people to ask the tribe. It is not in the printed legend yet: add it there before the first sheet that touches a reservation.
  - USGS lists routes over snow among its trails (`trailtype` "Snow Trail"): `fetch_trails.py` leaves them out, or they would show as hiking trails.
  - A route can have two seasons (`01/01-10/14,12/02-12/31`): `js/ride.js` reads one or two. Checked for all 366 days.
  - Names with marks the map font lacks (many Indigenous creek names) are drawn without the mark; `vendor/fonts/.../768-1023.pbf` and `8192-8447.pbf` are empty on purpose, so the request does not fail.
- The rest of Idaho and the Montana beside it (26 Dec 2026): 49 more areas, 81 in all, on the same grid (`cambridge` fills the strip between `weiser`, `eaglecap` and `mccall`). Still missing in Idaho: the strip south of 42.165.
  - Build an area with `python3 tools/make_area.py <ids>` (`--at-once 4`; it goes on where it stopped; marks in `~/.cache/trailcheat/steps/<area>/`: delete a mark to run that tool again, and then `build_layers` and `build_routes` too).
    `--only build_layers build_routes` builds again without fetching. Then `build_names.py`, `build_cell.py`, `make_sitemap.py` if a page was added, and `check_area.py <ids>`: a FAIL must be fixed, a LOOK read.
  - OpenStreetMap is read from state files on the computer (`tools/osm_local.py`, Geofabrik, all of one day), not from the crowded Overpass servers: same answers, checked on one area. `OSM=overpass` asks the server.
  - Python with shapely and the rest: `~/.cache/trailcheat/venv/bin/python`.
  - `"states"` picks an area's sources; `"shown_as"` says under which states the list of places shows it when that differs.
  - Idaho land held in trust (most of Fort Hall) is marked "OTHER / BIA" in BLM Idaho's records; Montana's land source has no tribal entry, so BLM's national map fills it in. Idaho National Laboratory is "access restricted": the planner warns there as on military land.
  - Motor route records are missing, not closed, for the Nez Perce side (`grangeville`, `craigmountain`, `elkcity`, `riggins`, `warren`, `selway`) and for Beaverhead-Deerlodge roads. 27 Idaho counties have no public parcels here.
- Washington (26 Dec 2026): 56 squares listed in `areas.py`, none built yet. Its sources, with their terms and what was left out, are at the top of `tools/washington.py`.
  - Start `make_area.py` with `~/.cache/trailcheat/venv/bin/python`: `washington.py` needs shapely. It cuts the land records at the state line, because BLM Oregon's list holds Washington's too.
  - East of -117.05 the ground belongs to Idaho's squares: `lewiston` and `craigmountain` need `"WA"` added to their states (Clarkston, Asotin, the Snake's west bank), and `priestriver` holds Newport.
  - The state trail records say "not intended to be used for route-finding": they are a record only, and on national forest land the MVUM decides about motors. The MVUM has almost no roads for the
    Okanogan-Wenatchee National Forest (8 in all, 323 trails): add it to the warning. Many trails there that the state lists for motorcycles are drawn as plain trails.
  - "Tribal land" is the reservation's outer line, so towns inside one are shaded too (the Puyallup Reservation covers part of Tacoma).
  - Before the first square goes live: imagery for Washington and the map's limits in `js/map.js` (OSIP stops at the Oregon line), the MVUM warning, the credits in `map.html` and `index.html`
    (Washington DNR, Fish and Wildlife, State Parks, RCO, the state's parcels, Wilderness Connect), and the FCC's three Washington files for cell coverage.
- `data/` holds source GeoJSON (WGS84). `python3 tools/build_layers.py` writes the trimmed
  files the site loads from `layers/`. Edit `data/`, rerun the tool, commit both.
- Visitors' phones must not query agency servers for vector layers. Fetch once, simplify,
  save as static files (GeoJSON, or PMTiles when a layer gets big).
- Base maps are loaded straight from public servers: USGS National Map topo tiles and Oregon
  OSIP 2024 one-foot imagery (`exportImage`, small requests only: large ones come back partly
  black). If OSIP fails, the map falls back to USGS imagery.
  OSIP is asked for `format=jpgpng` so it is see-through past the Oregon line (plain jpg comes back black there).
  Idaho (east of -117.25), zoomed in, since 25 Dec 2026: USDA NAIP 2025 at 1 ft from Microsoft Planetary Computer (`askNaip()` in `js/map.js` first asks for a mosaic number, no key), and in Ada County from zoom 17 the 2025 3-inch photo of the Ada County Highway District (its service states no terms). The State of Idaho copy (ISU) and insideidaho.org were too slow or older. Backup when Microsoft does not answer: USGS NAIP Plus (about 2 ft, `imagery.nationalmap.gov`, added 25 Dec 2026)
  fills in; it refuses pieces in bursts, so `js/map.js` retries gently.
- `vercel.json` sets a strict Content-Security-Policy. A new outside host (tiles, fonts) must
  be added there or the browser will block it.
- Offline PDFs are assets on the GitHub releases `maps-v1` (the four route maps) and `maps-v3` (Granite 3x3, 6x6
  and 12x12 satellite, 6x6 and 12x12 topo, published 25 Dec 2026 with the owner's yes; `maps-v2` holds the older satellite three), never committed (GitHub
  blocks files over 100 MB). New sheets go on a new release tag and get linked from
  `downloads.html` with file size, area covered and type. Every download must be a geotagged
  PDF or TIFF.
- Release `maps-v4` (25 Dec 2026) holds the live sheets: 34 for the Boise riding areas and the five Granite sheets, rebuilt because
  the old ones shaded private inholdings as national forest. Places, centers, sizes and phone numbers are in `tools/sheet_places.py`:
  `make_sheet.py --place <id>`, then `check_sheet.py --place <id>`. Idaho photos come from `tools/naip.py` (USDA NAIP 2025, 1 ft, public
  domain, Microsoft Planetary Computer, no account). Idaho sheets carry a table of routes open part of the year. Gates were filled in for every area on 25 Dec 2026 (inside `areas.METRO` they are left out).
- Hosting: Vercel, linked to this repo. Both are named `trailcheat` since 26 Dec 2026 (before: `granite-maps`; the old GitHub links and granite-maps.vercel.app still work). The folder on the owner's computer is `trailcheat` too; a link stays at the old folder name. `workshop/` (never committed) holds the ski map projects, the finished ski maps (`workshop/ski-maps-overnight/finished/<slug>`) and the side copies of this repo. Never make a new repository with the old name: that breaks its redirects. Every merge to `main` goes live. The address is trailcheat.com (bought by the owner 25 Dec 2026 at Namecheap, connected in Vercel; `www` redirects to it).

## Design rules
- The map draws a shape once when neighbouring areas hold the identical one, and holds at most 16 areas (`AT_MOST` in `js/map.js`).
- Phone first. Test at 375 px wide before merging. Touch targets at least 44 px.
- Uncluttered: icons for food, toilets, campgrounds and so on. Small names set off to the side
  of a line, never boxes over roads.
- Hiking-only trails in green, stronger inside wilderness. BLM motor trails solid brown.
- The owner said on 24 Dec 2026: finish the Granite area first; other areas wait.
- Property shading very light.
- Every layer has a switch, and its samples in the panel are the legend. Keep them in step: a sample
  is drawn the way the line is drawn on the map, and no line may appear that has no sample.
- A route is drawn once. A trail that the MVUM shows as a motor route is left out of the hiking trails
  (`tools/build_layers.py`), or the green line hides the motor color.
- Public land is shaded by who manages it (national forest, BLM, state, other federal), with its own switch.
- Campgrounds, trailheads, rental cabins, picnic and boating sites and sno-parks are badges (a colored disc with a
  white picture). The pictures live in `js/legend.js` as plain shapes so the site, the panel and the PDFs draw the
  same badge (`tools/fetch_sites.py`, Forest Service recreation sites; private recreation residences are left out).
  Forest Service rentals are named "... Rental": the word "cabin" is never printed, and `check_sheet.py` fails a sheet that has it.
- OHV parking, boats and camping (the owner's ask, 25 Dec 2026): `tools/fetch_access.py` -> `data/<id>/sites_access.geojson` (Oregon State Marine Board, Idaho Fish and Game,
  Forest Service OHV trailheads, OpenStreetMap), joined by `parking_and_boats()` in `build_layers.py`: one badge where two sources know a place, `siteOhv` for OHV parking,
  and the distance from a camp to the nearest motor trail (a distance, never "you may ride from camp"). Run it for every new area. Closed ramps carry the date they were checked: refetch now and then.
- Parts of a layer (`js/layers.js`, 26 Dec 2026, asked for by the owner): every sample in the legend with company in its layer has its own switch. Buttons and menus call only `BCM.layers`
  (`get`, `set`, `parts`, `part`, `only`, `all`, `hidden`; the event `bcm:layers` after any change): the list is at the top of the file. `B.setGroup` is the one way to switch a layer; `B.drawn` holds the map layers of each.
  - `KINDS` there sorts each line into a part, by the same rules as the colors in `js/map.js` and `js/around.js`: change them together. A new source needs an entry, or its parts get no switches.
  - The condition goes on every map layer of a source (casing, line, name, the green ride lines) through `B.limit('parts', ...)`. So never call `map.setFilter` on such a layer: use `B.limit` with a name of your own.
  - Seasonal (dashed) crosses the colors: a dashed route needs both its color and "seasonal" on. `only('mvumSeasonal')` hides the routes open all year.
  - Land and lots still answer a tap when their shading or lines are off. A road tapped where a hidden MVUM route runs says so: its own record must not stand in for the rule.
  - Parts off must be shown as off ("3 of 5"), never look like "nothing here". A layer set makes the layers it names whole again. Search, routes and offline saving never look at the parts.
- "Directions" (`js/trip.js`): opens Apple Maps on iPhones, Google Maps elsewhere, only on a tap. No routing of our own: the roads still have gaps where two agencies' lines do not meet.
- Reference layers, added 25 Dec 2026 and OFF until switched on: hunting units with travel management and access
  areas (ODFW), past wildfires (100 acres or more since 1985), old mines and prospects (USGS MRDS; bare mineral
  "occurrences" and gravel pits left out), snowmobile trails (Forest Service snow trails). `tools/fetch_extra.py`
  fetches all four; an area with none of one kind gets no file. With hunting on, a tap also names the hunting unit.
  The sheets draw them too (steep ground excepted).
- Tools sheet (`js/tools.js`, 25 Dec 2026): layer sets (riding, hiking, hunting, snow, everything), measure, record my track,
  GPX out and in. All on the device. The popup's "More about this spot" adds UTM, section, a link to the spot (after the `#`,
  so it never reaches the server) and the National Weather Service forecast link.
- Also off until switched on: gates (`tools/fetch_osm_extra.py`, OpenStreetMap, with fuel, clinics, ranger stations, lookouts and hot
  springs as site badges), springs (`tools/fetch_springs.py`, USGS), township and section grid (`tools/fetch_plss.py`, BLM). A switch
  whose layer no area has stays hidden.
- 3D view (`js/map3d.js`, 25 Dec 2026): the "3D" button under the zoom buttons, off on every visit; nothing is asked of the
  elevation server until it is tapped. Heights come from Terrain Tiles on AWS Open Data (Mapzen, `encoding: terrarium`, no key),
  made from USGS 3DEP here. Chosen over the USGS elevation server, which is sharper only past zoom 14 and took 2 to 10 seconds
  a piece when asked for new ground (AWS about half a second). Zoom 13 tiles are the finest used: the data is about 10 m apart.
  `EXAGGERATION` is 1.5 (the owner chose it after seeing 2.5), the tilt stops at 60 degrees; if the number changes, change it in the note in `map.html` too.
  Turning and tilting are locked in flat mode. The scale bar hides in 3D (near and far differ). `flatBounds()` in `js/map.js` makes a tilted
  view load only the areas a flat map would. No heights within 20 seconds, or graphics memory lost: back to flat with a message.
  The CSP allows only the `elevation-tiles-prod/` bucket on `s3.amazonaws.com`.
- Buildings in 3D (`tools/fetch_buildings.py` -> `layers/granite/buildings.json`, 25 Dec 2026, asked for by the owner): the town of Granite only,
  drawn only in the 3D and standing views, on by default, loaded with the first look at 3D. Outlines: USA Structures (FEMA, CC BY 4.0, keep the credit).
  Heights and roof shapes: state lidar (DOGAMI, 2020). Roof colors: the 2024 photo; the wall color is one made-up tan. An outline with no roof in the lidar is left out (9 of 114).
  A pitched roof is a stack of slabs that share one middle, because the map seats each block on the ground under its middle: keep it so, and keep the
  source's tolerance near zero. The light is soft on purpose (`setLight`), or the slabs show as stripes. Buildings are at real height, also when hills are at 1.5.
  Never name a building or say whose it is. Not on the sheets.
- Ski maps (`ski/`, 25 Dec 2026, asked for by the owner): Bogus Basin at `/ski/bogus-basin`, a 3D page with runs, lifts, directions and its own offline saving.
  It is made in a separate project on the owner's computer and brought in by `tools/import_ski.py`: never edit `ski/` by hand. `ski/app/` is the code all ski maps share.
  One map leads to everything (the owner's rule, 25 Dec 2026): the main map draws the runs on the resort's own map and the lifts (`ski_runs`, `ski_lifts`, group `ski`, on by default,
  written by the import tool, then `build_layers.py`), a badge shows from far out, and its popup opens the 3D map, whose header leads back (`map#go=<id>`). The place name in the map's
  header opens the list of places (`#area-open`), and `map#go=<area or resort id>` links straight to one. A new kind of map must be reachable this way too.
  Each new resort goes in `SKI` in `js/map.js`. Fourteen are in (26 Dec 2026): Bogus Basin and Brundage have a PDF, the twelve added that day do not. 82 more are finished in the ski project (2 GB) and wait for two things: their map area must exist here first, and that much data should not go into this repository (it needs file storage). A snow station goes in `SNOTEL` only when it is near and about as high as the hill. Its worker (`ski/<slug>-sw.js`) reaches only its own page;
  like `sw.js`, never delete one that has been published. It needs the same MapLibre as the site (4.7.1). Each resort needs the owner's yes, and so does any PDF. The owner made the Bogus Basin PDF free (release `ski-v1`, never in the repository): import with `--pdf <its address>` or its buttons vanish. `.vercelignore` must keep the slash in `/data`: without it the ski data is not published.
  Keep: unofficial, follow ski patrol, ropes and signs; credits to OpenStreetMap (run and lift data stays under the ODbL), USGS / USDA NAIP, Meta / World Resources Institute.
- Lift towers on the 3D ski maps (25 Dec 2026, asked for by the owner): `tools/import_ski.py` gives each lift its real towers from the resort's OpenStreetMap file (`towers` in `data/lifts.geojson`; nodes marked
  `aerialway=pylon`), and `tools/ski_cable.js` hangs the cable from them and draws the posts. Their places are real, their heights are not mapped: a usual height is drawn. A lift with no mapped towers gets the older guess and no posts.
  After a change to `ski_cable.js`: `python3 tools/import_ski.py --towers` (refreshes every ski page and its worker's version).
- Weather radar (`js/radar.js`, 25 Dec 2026, asked for by the owner): layer `radar`, off until switched on, also under Tools. National Weather Service pictures (`radar_base_reflectivity_time`), the last
  hour to play, each picture locked to one moment by its number. The time stays on screen; a failure must never look like dry weather. While it is on, the map zooms out to the whole Northwest.
- Cell coverage (`tools/build_cell.py` -> `layers/<id>/cell.json`, 25 Dec 2026, asked for by the owner): layer `cell`, off until switched on, with a carrier picker. From the FCC National Broadband Map: 4G LTE hexagon files
  for each carrier and state, no account, but the site refuses scripts, so they are downloaded in a browser into `private/fcc/`. New every six months. It is what carriers report: always say so. Esri's copy of it is under Esri's license: do not use it.
  A new area: get its state's three files, add the state to `STATES`, run the tool. Run it again after `build_layers.py` only if an area's `cell.json` is gone.
- The visitor's own icon (`js/me.js`, 25 Dec 2026, the owner's idea): the location dot as a jeep, UTV, ATV, dirt bike, bicycle, walker or snowmobile; picking a machine in "What are you driving?" sets it too. Only the icon's name is kept, on the device.
- Tablets (25 Dec 2026, asked for by the owner): touch screens 700 px and wider get menus docked at the right edge and bigger buttons (last rules in `css/site.css`). Test 820x1180 and 1180x820 as well as 375 px.
- Card over a ski area (`js/ski.js`, 25 Dec 2026, asked for by the owner): shows when the middle of the map is inside a resort's box, with "3D ski map", the PDF when the
  resort has a free one, and Ski / Trails & roads / Both. Ski is chosen November to April, otherwise trails and roads. It only filters lines wholly inside the resort (`within`); main roads always stay.
  Lifts are plain red lines of one width with "Lift:" names and, along the line, a chair with as many riders on it as it carries (never run-style arrows, the owner's ask; the 3D ski map gets the same from `tools/import_ski.py`, where `tools/ski_cable.js` hangs them in the air as straight cables); runs have downhill arrows (checked against elevations; none under 20 ft of drop). The choice is not stored.
- Compass (`js/compass.js`, 25 Dec 2026): one button. In 3D a tap turns north up and a double tap looks straight down (again: tilts back),
  as the owner asked. On the flat map, touch devices only, a tap shows the way the device faces (iPhones ask permission first). North is always up on the flat map: it never turns with the phone. An arrow on the location dot shows the way the visitor faces. Readings are
  corrected from magnetic to true north on the device, from a curve fitted to NOAA's World Magnetic Model 2025 (38 to 50 N, 125 to 104 W);
  fit it again if the site grows past that box or when the 2030 model is out.
- Saving an area for offline (`js/offline.js`, `sw.js`, 25 Dec 2026): Tools, "Save this area for offline", 3, 6 or 12 miles square, on the device only.
  Saved: USGS topo and imagery to zoom 16, 3D heights, wider views out to 50 miles (`REACH`, so the standing view has its far hills), the areas' layer files and the site's own files. Not saved: OSIP (its service states no
  license and has tile export off; the state's terms were not found: ask the Oregon GEO office before changing this) and NAIP Plus (its server refuses bursts). Limits: 6,500 pictures an area, 5 areas,
  4 requests at a time, 25 a second. The worker is registered only when someone saves and goes when the last area is deleted. Site files come
  from the network first; the saved copy is the fallback, renewed at each visit with signal. The copy takes the files named in the HTML
  (`script`, `link`, `img`): a file that only a script loads must be added to `copySite()`. NEVER delete `sw.js` from the site (browsers would keep
  the old worker): to switch it off everywhere set `KILL` in it and publish. A new map picture server must be added to `kindOf()` in `sw.js`.
- "Stand here and look around" (`js/stand.js`, 25 Dec 2026, asked for by the owner): a button in the popup, and a switch at the top right with 3D and the compass
  (the owner wants all the view choices together; the switch is the only way back besides Escape and 3D off). The camera stands on the spot and
  only turns, so the hills can be matched with the real ones. Heights at 1x while standing (1.5 again after). Eye height `EYE` is 5 m (16 ft):
  1.7 m draws without holes too, but the heights are 10 m apart and a bump in them then blocks the view; say the height on screen if it changes.
  MapLibre 4.7.1 stops at 85 degrees of tilt, so looking level or up slides the picture (padding), and the near and far limits and the ground
  under a tap are worked out in our file. It leans on MapLibre's inner names: test it again before changing the version.
  Compass on: the view turns with the phone, and a drag to the side is kept as a correction. Up and down is always by hand.
  To spare the servers, the OSIP, NAIP and steepness pictures, hill shading, names and property lines are off while standing (USGS photo instead).
  About 65 pictures (1.5 MB) to start and 550 to 650 (about 13 MB with the photo) for a full turn. Summits come from `places.json`, up to 35 miles, only when no ground hides them; no heights are printed.
- Dial and small map while standing (`js/around.js`, 25 Dec 2026, asked for by the owner): a dial at the top right (up is the way you look, true north) and a round map in the
  standing card that turns with the view, with the real width of the view as a wedge. `js/stand.js` calls `B.around(view)` at every change and `B.around(null)` at the end; `B.stand.turn(degrees, done)` turns
  the view (a tap on the small map uses it, not while the phone turns the view). It is a plain canvas turned by CSS, not a second MapLibre: no second graphics context to lose. Made when standing starts, removed when it ends.
  USGS topo only, at most nine pictures a zoom, zoom 8 to 16, same addresses as the map, so it works in a saved area. Own roads and trails from zoom 11.5, in the legend's colors and only where their
  switches are on; left out while "What are you driving?" or the ski card thins the lines. Keep "USGS topo" on it: with the satellite base, the credits do not name the topo map. Its zoom and whether it is folded are not stored.
- Five tools, added 25 Dec 2026 (the owner picked them): under Tools, and as buttons in every popup (`B.actions` in `js/map.js`: a script adds one with `B.actions.push`).
  They run off the layer files every area has, so a new area gets them by itself. One bar at the bottom at a time (`B.only(id)`, `B.bars`); the way back, the track and the chosen ride sit in
  `#top-bars` so the map's own buttons stay free.
  - `js/ride.js`, "What are you driving?" (the owner's ask, 25 Dec 2026; also a button in Layers): Jeep, UTV over 50 in, ATV, dirt bike, bicycle. Listed open turns green, listed closed is hidden, no record keeps its own color and says so. Bicycle only hides wilderness trails (no agency record on bicycles). It stays on while other tools are used. Layers shared with the ski card are thinned only through `B.limit(who, layer, condition)`. MVUM dates by vehicle and day; UTVs (the owner's rule): a 50 inch route type (`WIDTH50` in `js/map.js`) is closed to a UTV over 50 in, any other route follows the ATV dates; a BLM "ATV trail" shows as not listed for UTVs, because BLM has its own UTV class. The popup and the filter must agree, and share the machine icons (`data-icon`); BLM trails by `use`; a BLM limit it cannot read is left out, a BLM motor trail with
    no `use` is dashed. Green is "listed open", never "legal": keep the warnings. A new date or note format in the data must be handled there.
  - `js/trip.js`: way back (straight line, own GPS watch, kept in `localStorage` as `wayback` and `truck`), share (the visitor's own share sheet or text message, spot after the `#`), climb (whole road or trail
    joined by name, a measured line, the track, a GPX file; heights averaged over about 300 ft, checked against ski runs with known drops: 2 to 5 percent low).
  - `js/sun.js`: sun position (matches the astral library within 0.01 degree on four dates), sun times at the pin (hills to 30 km), shade map (hills to 20 km). No trees.
  - `js/heights.js` reads the 3D view's height tiles on the device, only when climb or sun is opened. Works offline inside a saved area.
- Plan a trip (`js/plan.js`, `js/plan-worker.js`, `tools/build_routes.py` -> `layers/<id>/routes.json`, 25 Dec 2026, the owner's ask): start, end and points between, one route along
  real roads and trails, saved trips, GPX, a link (`#trip=`, after the `#`), and following it with distances. Tools, "Plan a trip"; "Add to trip" in every popup.
  - Built for all 32 areas on 25 Dec 2026: 0.04 to 1.1 MB an area, `boise` 1.5 MB (0.8 MB sent).
  - The roads are OpenStreetMap's, because they share points at junctions (the agencies' lines do not). The file is a derived database under the ODbL: keep the license line in it and in the credits.
    Forest Service (MVUM, level 1 closed) and BLM records are matched onto it by position, heading and road number; a match under 80 percent, or with another number, only warns. Run it LAST for an area (it reads
    that area's `mvum_*`, `trails`, `roads_added`, `land` and `wilderness`), then `--list` puts `routes` back in `areas.json` (`build_layers.py` also finds it by itself).
  - `OSM_CACHE` keeps the Overpass answers; delete an area's file there to fetch it again. Areas join at shared points one step past the border. `WIDER` (in the tool and in `js/plan.js`: keep them the same)
    carries Granite's and Eagle Cap's roads over the gaps to the next area. A new area not on the grid may need the same.
  - Never say a route is open or legal. No record, private-looking ground, highways for off-highway vehicles, gates and fords are said; a road marked private, closed or not for the vehicle is left out.
    No route: say so and offer a straight line, never invent a road. The warning words under the route, in the GPX and while following must stay.
  - Driving time is a range for cars only: OSRM's published speeds by class, surface and grade, and one and a half times that. No time for other machines or on foot: nothing to base it on.
  - The worker is loaded by a script, so it is named in `copySite()`; `routes.json` is saved with an area's other layers. `B.pick` hands a Search result to the trip, `B.busy` keeps taps for adding points.
- Radar and Cell buttons on the map, "Only" and "Show all" beside the kinds in Layers (`js/layer-controls.js`, Codex, 26 Dec 2026): they only call `BCM.layers` (`js/layers.js`). What is switched off must never look like
  "nothing here": the count of hidden kinds stays on the map, in the front page's window and on the standing card, and a tap says when a closed road, a motor route or a trail there is switched off (`hiddenHere()` in `js/map.js`).
- Motor route colors by MVUM code: roads 1, 2 all vehicles; 3, 4 highway-legal; 11, 12 special. Trails 5, 6 all vehicles; 7, 8, 16, 17 50 inches or less; 9, 10 motorcycles; 11, 12 special. The same in `js/map.js`, `js/layers.js`, `js/around.js` and `tools/make_sheet.py`.
- Steep ground (25 Dec 2026, off until switched on): pictures from the USGS elevation server, like the base maps. Not on the sheets:
  it would hide the photo.
- Wilderness is shaded, not only outlined. Rivers, creeks and lakes have their own switch
  (`tools/fetch_creeks.py`, `tools/fetch_lakes.py`, both USGS hydrography).
- One popup for a tap, a right-click or a press and hold: what is there, the land it is on, GPS
  coordinates with Copy, "Drop a marker here", and the maps to download. Never one without the others.
- A tap names the land: private property, wilderness, national forest, BLM or state land
  (`tools/fetch_land.py` -> `data/land.geojson`, not drawn). Never "public lot".
- Right-click, or press and hold on a phone, gives the spot's coordinates with a Copy button and the
  maps to download that cover it (the `SHEETS` list in `js/map.js`: keep it in step with `downloads.html`).
- Search works on the visitor's device: `layers/names.json` (landmarks of every area, `tools/build_names.py`) and `layers/<id>/places.json` (every name drawn on the map plus USGS
  place names, `tools/fetch_places.py`) of the 9 areas nearest the middle of the map; "Look farther out" loads 12 more. Pasted GPS coordinates work too. Nothing typed is sent anywhere, and what is loaded never depends on it.
- Live data (the owner asked for snow and weather on 25 Dec 2026; still no live fire or road feeds). It loads only when used, shows its source and time, and a failure never looks like "no snow" or "no warning".
  - `js/weather.js`: "Weather and snow" in every popup and under Tools. National Weather Service forecast and active warnings (`api.weather.gov`), snow depth at the spot (NOAA NOHRSC `identify`, metres). The spot goes out rounded to 3 decimals.
  - Layer `snowdepth` ("Snow depth today", off; on in the Snow set): NOAA's daily analysis, 1 km squares, colors as in its own legend (inches).
  - `js/snow.js`: hourly depth and temperature at the USDA SNOTEL station at a ski area (`snotel` and `zone` in `SKI`, and `SNOTEL` in `tools/import_ski.py`). Shown on the ski card and the 3D ski page. Bogus Basin publishes no feed: open lifts and runs are a link to its own page.

## Warnings the site must always show
- Property lines are approximate, not a survey.
- Forest Service motor vehicle use maps are the legal authority. The MVUM data has NO routes
  for the Whitman or Malheur sides, so a missing route there does not mean open or closed.
  Whitman Ranger District: 541-523-4476.
- Hunting layers are for reference; ODFW regulations decide. (When those layers are added.)
- Old mines are dangerous: stay out. (When that layer is added.)
- Credits: USFS, USGS, BLM, ODFW, Oregon Explorer / OSIP 2024, Grant and Baker counties,
  © OpenStreetMap contributors.

## What is done (version 1)
Topo and satellite base maps, town-centered view, "Show my location", layers and legend panel,
tap for details, coordinates on right-click or long press, hunting, burns, mines and snow trails (off by default), and these layers: roads, MVUM routes with
seasons, hiking trails, wilderness, rivers and lakes, property lines. Downloads page with four route maps (Sumpter and Olive Lake). The current layers reach roughly 20 miles
from town (property lines less).

## Next steps
1. Remaining layers, one at a time, for the 50 mile box (west -119.42, south 44.08,
   east -117.42, north 45.54): cell coverage (no source found yet). Done for the layer area: hunting units
   and access areas, campgrounds, trailheads, rentals, snowmobile trails, sno-parks, past burns, old mines, BLM land. Also extend roads, trails, MVUM and wilderness to the full box.
2. New offline sheets, agreed with the owner on 24 Dec 2026. Every area gets both a topo and
   a satellite version:
   - Satellite: 3x3 mile sheets at 1 ft detail, 6x6 mile at 2 ft, 12x12 mile at 4 ft.
   - Topo: 6x6 and 12x12 mile sheets only (topo is line work and stays sharp).
   - About 95 MB per satellite sheet (an estimate scaled from the first maps, not measured).
   - Then a tap-a-square download grid on the map.
   `tools/make_sheet.py --base topo` makes topo sheets on the USGS topo (6x6 at `--ft 4`, 12x12 at `--ft 8`; published for Granite
   on 25 Dec 2026).
3. Field-test the PDFs in Avenza and NomadTracks: not done yet.
4. The site is named "Trailcheat", one word everywhere (the owner's choice, 25 Dec 2026; it was "Trail Cheat" for a day and "Backroad Country Maps" before), because it may grow beyond
   Granite, possibly to Idaho BLM land. "Granite, Oregon" is the first area. OSIP imagery
   stops at the Oregon line, so an Idaho area needs another imagery source.

5. More areas, asked for by the owner on 24 Dec 2026, in this order. Each gets the same layers, legend and sheets:
   Eagle Cap Wilderness with the towns around it (Joseph, Enterprise, Lostine, Wallowa, Halfway) east to the Snake
   River; Malheur National Forest; east of the current map; BLM land in the region; Silver City, Idaho, north to
   Lost Trail Pass; ATV and UTV riding areas within 50 miles of Boise.
   - Done 24 Dec 2026: per-area loading, and Eagle Cap's layers (area id `eaglecap`, 23 MB: split it into
     smaller areas or PMTiles if phones struggle). Still to do there: Union County lots (no public source
     found), offline sheets, road fitting, a check of the OpenStreetMap trails against the photo.
   - Checked 24 Dec 2026 for Eagle Cap: OSIP imagery covers it; the Forest Service trail service returns
     nothing there (its MVUM service does have the Payette side: a silent empty answer hid it until 25 Dec 2026, so `fetch_roads.arcgis()` now checks empty answers against the server's own count), so trails come from USGS (carto.nationalmap.gov transportation layer 37, 949 segments) and
     OpenStreetMap; Wallowa County publishes tax lots as geometry only
     (services8.arcgis.com/IMdJDKFYUN1k5T2P, Taxlots_Public, no terms stated).
   - Idaho has no OSIP: check for state imagery, else NAIP (about 2 ft).
   - Done 25 Dec 2026: the Boise region in nine areas (see "How the site is built"). Still to do there: the
     parcels of the counties left out, a check of roads against the photo (nothing is fitted or checked with `check_roads.py`),
     offline sheets, Silver City north to Lost Trail Pass.
6. Roads: fitting to the photo (9 x 9 miles around town, 24 Dec 2026) moves lines onto the road but does not join
   the cut-off groups; those come from two agencies drawing one junction apart and need a junction rule.

## Data sources (checked 24 Dec 2026 unless noted)
- Satellite: https://imagery.oregonexplorer.info/arcgis/rest/services/OSIP_2024/OSIP_2024_WM/ImageServer
- Topo: USGS National Map, https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer
- Forest Service: https://apps.fs.usda.gov/arcx/rest/services/EDW/ then
  EDW_InfraRecreationSites_01/MapServer/0, EDW_RecreationOpportunities_01/MapServer/0,
  EDW_FireOccurrenceAndPerimeter_01/MapServer/10, EDW_TrailNFSPublish_01 (hiking and snow
  trails), and the MVUM service.
- Burns: https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/InterAgencyFirePerimeterHistory_All_Years_View/FeatureServer/0
- BLM land: https://gis.blm.gov/orarcgis/rest/services/Land_Status/BLM_OR_Ownership/MapServer/0 (filter to BLM)
- Old mines: https://services.arcgis.com/v01gqwM5QqNysAAi/arcgis/rest/services/Mineral_Resources_Data_System_MRDS_Compact_Version/FeatureServer
- Hunting (ODFW): https://nrimp.dfw.state.or.us/arcgis/rest/services/ then
  ODFW_Admin/WildlifeManagementUnits, ORHAM/ODFW_Eastern_Oregon_Deer_Hunt_Areas,
  ORHAM/Travel_Management_Areas, ORHAM/Access_and_Habitat_Areas. Granite is in the Desolation
  unit (#50), deer area EH-01.
- BLM Oregon road and trail inventory (added 24 Dec 2026, used by `fetch_roads.py` and `fetch_trails.py`):
  https://gis.blm.gov/orarcgis/rest/services/Facility/ then BLM_OR_GTRN_PUB_Roads/MapServer (3 roads, 4 closed)
  and BLM_OR_GTRN_PUB_Trails/MapServer/0. It also holds county roads and Forest Service trails the other
  services leave out. Granite was refetched with it on 24 Dec 2026. A trail BLM lists for ATV or OHV use is a
  "motor trail" (solid brown, its own sample). `fetch_trails.py` adds USGS, BLM and OpenStreetMap trails that
  an area lacks; for Granite it never changes the trails already there.
- After `fetch_roads.py` the lines change, so the photo fit must be run again: `fit_roads.py --miles 3`, then
  `--at` for each of the eight squares around it (east,north in steps of 4828.03 m), then `build_layers.py`.
  The fit now covers 15 x 15 miles (25 squares, steps -2 to 2). `roads.rejoin()` then joins a cut-off road group
  to the nearest line within 60 m (never across a creek or lake; over 40 m only along the road's heading).
- Tax lots: `tools/fetch_lots.py` adds every lot the two counties publish for the layer area (3,154 on
  24 Dec 2026) without touching lots already in the file. The state ORMAP map service refuses direct
  requests (it answers only its own website), so the county services are the source; ORMAP's plat-map
  PDFs are the reference to check a lot against.
- Tax lots: Grant and Baker county public services. Neither states use terms on its service
  page (checked 24 Dec 2026); recheck before adding more counties. Never publish owner names.
- Idaho sources (checked 25 Dec 2026):
  - BLM Idaho, https://gis.blm.gov/idarcgis/rest/services/ : transportation/BLM_ID_Ground_Transportation_Linear_Features_GTLF
    (roads and trails in one layer), lands/BLM_ID_Surface_Management_Agency (who manages the land, private included),
    recreation/BLM_ID_Recreation_Site_Point. Terms: provided "as is", not a legal record. BLM's own wilderness (Owyhee canyons):
    https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_NLCS_WLD_WSA/MapServer/0.
  - Forest names: Forest Service EDW_ForestSystemBoundaries_01. MVUM, roads, sites, snow trails: the same national services as Oregon
    (the MVUM service does have Boise, Payette and Sawtooth routes).
  - Idaho Fish and Game, https://services.arcgis.com/FjJI5xHF2dUPVrgK/arcgis/rest/services/ : GameManagementUnits and
    GMUsWithMotorizedHuntingRules. Terms: best representation only, the regulation booklet decides.
    The motorized rule layer lags behind the booklet: units and dates are set in `fetch_extra.py` from the 2026 booklet (Aug 30 to Nov 14). Recheck yearly.
  - Parcels: State of Idaho "Public Idaho Parcels", https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7
    (counties that share with the state; in the Boise box Ada, Boise, Washington, Valley, Camas, Gooding). Terms: no warranty, not for
    mailing lists (Idaho Code 74-120). The layer has owner fields: never ask for them.
  - Left out: Gem, Elmore, Owyhee, Payette and Adams county parcels (their services are locked, "for reference only"); Canyon County
    (no public service found); Malheur County, Oregon (not checked); an Idaho Transportation Department copy of several counties'
    parcels (no terms, not the counties' own). Idaho Parks and Recreation's "Idaho Trails" app and its Idaho_Recreation_Trails
    service (the owner's pointer): its terms allow reuse only for permit holders' personal use, "no third-party use without prior
    approval": ask maps@idpr.idaho.gov before using it. It is the only source found with Idaho trail difficulty and vehicle-width
    classes, so Idaho trails carry no difficulty rating. BLM Idaho recreation areas (management-area outlines) are not drawn.
- Montana sources (checked 25 Dec 2026, addresses in `tools/montana.py`): State Library cadastral (parcels of 10 acres or more, shape only, never ask for the owner fields; land managers;
  "not a survey", not for mailing lists); Fish, Wildlife & Parks hunting districts (credit them, with the date); BLM's national roads, trails and recreation sites.
- Nevada sources (checked 25 Dec 2026, addresses in `tools/nevada.py`): BLM Nevada land records (asks to be credited; known to be off in places); Department of Wildlife hunt units.
- Trip planner roads: OpenStreetMap through Overpass, ODbL 1.0, asked one area at a time (`tools/build_routes.py`). Speeds: OSRM's `profiles/car.lua` (read 25 Dec 2026).
- Not found yet: a sno-park list (try ODOT) and cell coverage (try the FCC broadband map).
  Leave a layer out rather than guess.

## Working here
- Ask the owner one short question at a time, and only for decisions they alone can make.
- Before going live with a real change, get an outside code review (GPT and Grok via the
  Second Opinion connector when it is available) and fix what matters.
- Log each work session. On the owner's own computers follow the global work-log rule. In a
  cloud session, append one entry to `AI-WORKLOG.md` in this repo, using the format at the top
  of that file. Remember that file is public.
