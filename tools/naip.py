"""The newest federal farm photos (USDA NAIP, public domain) for sheets outside Oregon, read straight from the open
copies Microsoft's Planetary Computer hosts: no key, no account. Idaho's 2025 flight is about 1 foot a pixel, twice as
sharp and many times quicker than the USGS image server.

    pip install rasterio
"""
import json
import threading
import time
import urllib.request

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds

API = "https://planetarycomputer.microsoft.com/api/"
GDAL = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY=6, GDAL_HTTP_RETRY_DELAY=2, GDAL_CACHEMAX=512,
            VSI_CACHE=True, CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif")


class Naip:
    def __init__(self, box):
        """box: west, south, east, north in degrees"""
        body = {"collections": ["naip"], "bbox": list(box), "limit": 250, "sortby": [{"field": "datetime", "direction": "desc"}]}
        found, url = [], API + "stac/v1/search"
        while url:
            r = json.load(urllib.request.urlopen(urllib.request.Request(url, json.dumps(body).encode(), {"Content-Type": "application/json"}), timeout=60))
            found += r["features"]
            nxt = [k for k in r.get("links", []) if k["rel"] == "next"]
            url = nxt[0]["href"] if nxt else None
            body = nxt[0].get("body", body) if nxt else body
        self.items = sorted(((f["properties"]["datetime"][:10], f["bbox"], f["assets"]["image"]["href"]) for f in found), key=lambda t: t[0], reverse=True)
        self.token, self.asked, self.lock = None, 0, threading.Lock()
        self.local, self.years = threading.local(), {}

    def pass_(self):
        """The free read pass everyone gets; it runs out after a while, so ask again every 20 minutes."""
        with self.lock:
            if time.time() - self.asked > 1200:
                self.token = json.load(urllib.request.urlopen(API + "sas/v1/token/naip", timeout=60))["token"]
                self.asked = time.time()
            return self.token

    def open(self, href):
        held = self.local.__dict__.setdefault("held", {})       # each thread keeps its own files open
        if href not in held:
            if len(held) > 24:
                _, (vrt, src) = held.popitem()
                vrt.close()
                src.close()             # (closing twice is harmless)
            src = rasterio.open(href + "?" + self.pass_())
            same = src.crs and src.crs.to_epsg() == 26911      # nearly always: then the photo is read as it is, no warping
            held[href] = (src if same else WarpedVRT(src, crs="EPSG:26911", resampling=Resampling.bilinear), src)
        return held[href][0]

    def tile(self, x0, y0, x1, y1, px, box):
        """RGB picture (px, px, 3) of one square in UTM 11N metres; box is the same square in degrees, with a little room."""
        out, need = np.zeros((3, px, px), np.uint8), np.ones((px, px), bool)
        with rasterio.Env(**GDAL):
            for date, b, href in self.items:
                if b[0] > box[2] or b[2] < box[0] or b[1] > box[3] or b[3] < box[1]:
                    continue
                v = self.open(href)
                w = from_bounds(x0, y0, x1, y1, v.transform)
                if w.col_off + w.width <= 0 or w.row_off + w.height <= 0 or w.col_off >= v.width or w.row_off >= v.height:
                    continue
                # a warped file cannot be read past its own edge: read the part it has and lay it in place
                bx0, by0 = max(x0, v.bounds.left), max(y0, v.bounds.bottom)
                bx1, by1 = min(x1, v.bounds.right), min(y1, v.bounds.top)
                k = px / (x1 - x0)
                c0, c1, r0, r1 = round((bx0 - x0) * k), round((bx1 - x0) * k), round((y1 - by1) * k), round((y1 - by0) * k)
                if c1 <= c0 or r1 <= r0:
                    continue
                d = v.read([1, 2, 3], window=from_bounds(bx0, by0, bx1, by1, v.transform), out_shape=(3, r1 - r0, c1 - c0),
                           resampling=Resampling.average)
                have = d.max(0) > 0                             # past a photo's edge the file is pure black
                spot = need[r0:r1, c0:c1] & have
                if spot.any():
                    out[:, r0:r1, c0:c1][:, spot] = d[:3][:, spot]
                    need[r0:r1, c0:c1] &= ~spot
                    self.years[date[:4]] = self.years.get(date[:4], 0) + int(spot.sum())
                if need.mean() < 0.0005:
                    break
        return out.transpose(1, 2, 0), float(need.mean())
