---
name: map-3x3
description: Make or check a 3x3 mile Backroad Country Maps sheet. Use whenever a 3x3 map is asked for, changed, reviewed or published.
---

# 3x3 mile sheet

1. Read `.claude/map-rules.md` and follow every rule in it.
2. Versions: satellite only, at 1 ft detail. No topo at this size.
3. Satellite build and check (Python needs pymupdf, pyproj, pillow, numpy):

   ```bash
   python3 tools/make_sheet.py --miles 3 --ft 1 --out maps/<Area>_3x3_Satellite.pdf
   python3 tools/check_sheet.py maps/<Area>_3x3_Satellite.pdf --miles 3 --ft 1
   ```

## Extra checks for this size
- Property lines and street names matter most here. Compare every street in town with the photo.
- Short side roads and driveways in public data should appear; compare against the photo.
- The approved Granite sheet is the template for every other size.
