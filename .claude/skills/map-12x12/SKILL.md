---
name: map-12x12
description: Make or check a 12x12 mile Backroad Country Maps sheet. Use whenever a 12x12 map is asked for, changed, reviewed or published.
---

# 12x12 mile sheet

1. Read `.claude/map-rules.md` and follow every rule in it.
2. Versions: satellite at 4 ft detail, and topo. The topo maker is not written yet.
3. Satellite build and check (Python needs pymupdf, pyproj, pillow, numpy):

   ```bash
   python3 tools/make_sheet.py --miles 12 --ft 4 --out maps/<Area>_12x12_Satellite.pdf
   python3 tools/check_sheet.py maps/<Area>_12x12_Satellite.pdf --miles 12 --ft 4
   ```

## Extra checks for this size
First 12x12 made 24 Dec 2026 (Granite, 125 MB, 466 names, 18 of 18 checks). Learned:
- Roads are fitted to the photo only for 9 x 9 miles around town; the outer ring has the agencies' lines.
- Wilderness edges are not labeled yet and there is no hunting layer.
- The photo download is 1,024 tiles, about 15 minutes.
Still to check on every one:
- Main roads, forest road numbers, trails and wilderness edges matter most; town street names can go.
- Wilderness and hunting unit edges must be labeled where they cross the sheet.
- It must agree with the 6x6 sheets it covers, and both versions must cover the same ground.
