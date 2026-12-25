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
None proven yet: no 12x12 has been made. When the first one is made, check these and record what is learned:
- Main roads, forest road numbers, trails and wilderness edges matter most; town street names can go.
- Wilderness and hunting unit edges must be labeled where they cross the sheet.
- It must agree with the 6x6 sheets it covers, and both versions must cover the same ground.
