"""Put the Trailcheat logo on a finished PDF that make_sheet.py does not make: the four older route maps and the ski map.

It goes in the empty white space beside the title, on a copy. Nothing already in the file is redrawn or compressed again,
so the map, its size and its position data stay as they are.

    python3 tools/stamp_logo.py in.pdf out.pdf --x 0.45 --y 0.862 --height 40      (x, y: share of the page; height in points)
"""
import argparse
import os
import shutil

import pymupdf

LOGO = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets", "brand", "trailcheat.svg")
PINE = (0x12 / 255, 0x3C / 255, 0x33 / 255)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("out")
    ap.add_argument("--x", type=float, required=True)
    ap.add_argument("--y", type=float, required=True)
    ap.add_argument("--height", type=float, required=True)
    a = ap.parse_args()
    if os.path.abspath(a.src) == os.path.abspath(a.out):
        raise SystemExit("write to a copy, never over the original")
    svg = pymupdf.open(LOGO)
    logo = pymupdf.open("pdf", svg.convert_to_pdf())
    w = a.height * logo[0].rect.width / logo[0].rect.height
    shutil.copyfile(a.src, a.out)
    doc = pymupdf.open(a.out)
    page = doc[0]
    x, y = a.x * page.rect.width, a.y * page.rect.height
    size = a.height * 0.42
    text = pymupdf.get_text_length("trailcheat.com", fontname="hebo", fontsize=size)
    box = pymupdf.Rect(x - 4, y - 4, x + w + size + text + 4, y + a.height + 4)
    pix = page.get_pixmap(clip=box, alpha=False)
    if min(pix.samples) < 250:
        raise SystemExit("that spot is not empty: choose another")
    page.show_pdf_page(pymupdf.Rect(x, y, x + w, y + a.height), logo, 0)
    page.insert_text((x + w + size, y + a.height * 0.66), "trailcheat.com", fontname="hebo", fontsize=size, color=PINE)
    doc.set_metadata({**doc.metadata, "producer": "Trailcheat"})
    doc.saveIncr()


if __name__ == "__main__":
    main()
