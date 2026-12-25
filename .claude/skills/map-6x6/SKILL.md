---
name: map-6x6
description: Make or check a 6x6 mile Backroad Country Maps sheet. Use whenever a 6x6 map is asked for, changed, reviewed or published.
---

# 6x6 mile sheet

1. Read `.claude/map-rules.md` and follow every rule in it.
2. Versions: satellite at 2 ft detail, and topo. The topo maker is not written yet.
3. Satellite build and check (Python needs pymupdf, pyproj, pillow, numpy):

   ```bash
   python3 tools/make_sheet.py --miles 6 --ft 2 --out maps/<Area>_6x6_Satellite.pdf
   python3 tools/check_sheet.py maps/<Area>_6x6_Satellite.pdf --miles 6 --ft 2
   ```

## Extra checks for this size
First 6x6 made 24 Dec 2026 (Granite, 115 MB, 195 names, 18 of 18 checks). Learned:
- Town street names come out very small; the owner has not yet said whether to drop them.
- The photo download is 1,024 tiles, about 12 minutes.
Still to check on every one:
- Street names may be too crowded at this scale; drop the smallest before letting them overlap.
- It must agree with the 3x3 sheets it covers: same roads, same names, same colors.
- Topo and satellite versions must cover exactly the same ground.
