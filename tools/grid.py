"""One conversion between longitude/latitude and the metre grid (UTM 11N) of the print photo.

The state image server puts its photo 1.0 m farther west and 0.75 m farther north when asked for web map
tiles than when asked for UTM (a datum shift it applies and pyproj's plain 4326 -> 26911 does not).
Measured by matching the two photos at five places in town, all the same. Without this, lines fitted on
the print photo sit about 3 feet east of it on the website.
"""
from pyproj import Transformer

EAST, NORTH = 1.0, -0.75
_utm = Transformer.from_crs(4326, 26911, always_xy=True)
_geo = Transformer.from_crs(26911, 4326, always_xy=True)
plain = _utm.transform                    # for the town point and sheet corners: the grid itself never moves


class _ToUtm:
    @staticmethod
    def transform(lon, lat):
        e, n = _utm.transform(lon, lat)
        return e + EAST, n + NORTH


class _ToGeo:
    @staticmethod
    def transform(e, n):
        return _geo.transform(e - EAST, n - NORTH)


to_utm, to_geo = _ToUtm, _ToGeo
