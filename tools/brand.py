"""Use in legend_strip before drawing title and warning."""
from pathlib import Path
import pymupdf

def add_brand(page, top, scale_left, title, warning, assets):
    """Return new left edge for title and warning. Stop on insufficient space."""
    x = 238
    for label, face, size in [(title, 'hebo', 26), (warning, 'helv', 11.5)]:
        if x + pymupdf.get_text_length(label, fontname=face, fontsize=size) + 24 > scale_left:
            raise ValueError('Brand would crowd scale. Review this sheet manually.')
    if top + 76 > page.rect.height:
        raise ValueError('Missing legend strip')
    with pymupdf.open(stream=(Path(assets) / 'trailcheat.svg').read_bytes(), filetype='svg') as svg:
        with pymupdf.open(stream=svg.convert_to_pdf(), filetype='pdf') as logo:
            page.show_pdf_page(pymupdf.Rect(24, top+9, 214, top+49), logo, 0)
    url = 'trailcheat.com'
    pos = 119 - pymupdf.get_text_length(url, fontname='hebo', fontsize=14)/2
    page.insert_text((pos,top+66),url,fontname='hebo',fontsize=14,color=(18/255,60/255,51/255))
    return x


def place_svg(page, name, box):
    """Draw one of assets/brand/*.svg into a box on the page, as shapes (it stays sharp at any zoom)."""
    path = Path(__file__).resolve().parent.parent / 'assets' / 'brand' / name
    with pymupdf.open(stream=path.read_bytes(), filetype='svg') as svg:
        with pymupdf.open(stream=svg.convert_to_pdf(), filetype='pdf') as art:
            page.show_pdf_page(box, art, 0)
