"""Write sitemap.xml: the pages search engines may list. Run it after a page or a ski map is added or taken away.

    python3 tools/make_sitemap.py

Only public pages with their clean address: no map positions, no visitor links (they sit after a # and never reach a server).
"""
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://trailcheat.com/"


def main():
    ski = sorted(d for d in os.listdir(os.path.join(ROOT, "ski")) if os.path.exists(os.path.join(ROOT, "ski", d, "index.html")))
    pages = ["", "map", "downloads"] + ["ski/" + d for d in ski]
    with open(os.path.join(ROOT, "sitemap.xml"), "w") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                + "".join(f"  <url><loc>{SITE}{p}</loc></url>\n" for p in pages) + "</urlset>\n")
    print(len(pages), "pages")


if __name__ == "__main__":
    main()
