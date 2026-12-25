# Locked rules for every map sheet

The size skills (`map-3x3`, `map-6x6`, `map-12x12`) all use this list. Change a rule here, once.
This file is public: never write a personal name or a private place in it.

## Before making a sheet
1. The owner must have approved the Granite 3x3 satellite sheet. Until then, make no other sheet.
   Status: APPROVED 24 Dec 2026 as the template for every size and area.
2. Center the sheet on the grid anchored to the town point in `js/map.js`. Never center on, mark
   or name a private place.
3. Refresh public data for the area, from every source, not just one:
   - Roads: `tools/fetch_roads.py` (Forest Service road database, USGS, OpenStreetMap).
   - Hiking trails: Forest Service trails, USGS trails, OpenStreetMap paths, BLM trails, and a
     search of ArcGIS Online for county, state and local layers.
   - Streets and names: `tools/fetch_osm_names.py`. Creeks: `tools/fetch_creeks.py`.
   - Hunting: ODFW units, deer areas, travel management areas, access and habitat areas.
   - Say which sources had nothing. Leave a thing out rather than guess. A path seen only in the
     photo is "unconfirmed", never an official trail.

## How it must look
4. The satellite photo is the guide. Where a line and the photo disagree, check the photo.
5. Property lines only: no lot numbers, no owner names. Keep the lines thin. In a town, run
   `tools/fit_streets.py`, then `tools/fit_lots.py`. Then check the lines against fences in several
   yards in every part of town. Fences beat road centers when they disagree. Check north-south as well as east-west.
   `fit_lots.py` prints its own checks: shared lines that came apart, lots lying over each other and
   changed proportions must all be zero (apart from edges changed on the owner's word) before a sheet is made.
   Never stretch or bend lots: the county draws them to scale, so each street block moves as one stiff piece.
   Old houses should stand inside one lot. Convert coordinates only through `tools/grid.py`, or the lines
   sit 3 feet off the photo on the website or on paper. Fence measurements go in
   `private/lot_ties.json` only: never commit where anyone's yard was measured, and never let a
   single property stand out in public files, code or notes.
6. Every road, not only town streets, follows the road in the photo: run `tools/fit_roads.py` after
   `fit_streets.py`. A road stops at the road it meets, never past it or short of it. Look at every
   connection it lists; put wrong ones in `leave_loose` and long gaps the photo fills in `links`, both in
   `data/road_links.json`. Never draw a link the photo does not show.
   Roads are see-through with thin dark edges, so the road in the photo shows under the line.
   Streets are drawn whole. No partial stubs that start or stop for no reason.
7. Street names sit centered on their streets. Other names sit beside the line. No name covers
   another name, and no boxes over roads.
8. Colors and wording come from `js/legend.js` only, the same on the site and every sheet.
9. All text is real, searchable text. Lines are vector. The photo is cut into small tiles.
10. The property, Forest Service (541-523-4476) and imagery notes are printed on every sheet.

## Checks before showing it to the owner
11. `python3 tools/check_sheet.py <pdf> --miles <n> --ft <n>` must show no FAIL.
12. Look at the rendered sheet yourself: whole sheet, town or busiest part, all four corners, and
    the legend. The script cannot see bad placement.
13. Say plainly what was not checked. Avenza and NomadTracks need a real phone.

## Publishing
14. Publish only after the owner approves that sheet. New sheets go on a new release tag, linked
    from `downloads.html` with size, area and type. PDFs are never committed.
