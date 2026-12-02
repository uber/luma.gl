# luma.gl
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
"""Spike: write test points and PROJ (pyproj) UTM reference coordinates as raw float64 files.

Usage: python -I make-reference.py <output-directory> [point-count]
Writes <case>.bin per case: lon[N], lat[N], easting[N], northing[N] as little-endian float64.
"""
import json
import sys

import numpy as np
import pyproj

CASES = [
    # name, EPSG, origin lon, origin lat, lon range, lat range
    ("utm20n", 32620, -64.0, 18.0, (-69.0, -57.0), (15.0, 21.0)),
    ("utm32n", 32632, 6.0, 61.0, (3.0, 15.0), (58.0, 64.0)),
]


def main():
    output = sys.argv[1]
    count = int(sys.argv[2]) if len(sys.argv) > 2 else 1_000_000
    rng = np.random.default_rng(20261202)
    manifest = {"proj": pyproj.proj_version_str, "pyproj": pyproj.__version__, "count": count, "cases": []}
    for name, epsg, origin_lon, origin_lat, lon_range, lat_range in CASES:
        lon = rng.uniform(*lon_range, count)
        lat = rng.uniform(*lat_range, count)
        # 10 % of the points cluster within 0.05 degrees of the origin (a city-sized area).
        near = count // 10
        lon[:near] = origin_lon + rng.uniform(-0.05, 0.05, near)
        lat[:near] = origin_lat + rng.uniform(-0.05, 0.05, near)
        transformer = pyproj.Transformer.from_crs(4326, epsg, always_xy=True)
        easting, northing = transformer.transform(lon, lat)
        origin_easting, origin_northing = transformer.transform(origin_lon, origin_lat)
        np.concatenate([lon, lat, easting, northing]).astype("<f8").tofile(f"{output}/{name}.bin")
        manifest["cases"].append({
            "name": name, "epsg": epsg, "zone": epsg - 32600,
            "originLongitude": origin_lon, "originLatitude": origin_lat,
            "originEasting": origin_easting, "originNorthing": origin_northing,
            "nearCount": near,
        })
    with open(f"{output}/manifest.json", "w") as handle:
        json.dump(manifest, handle, indent=2)


if __name__ == "__main__":
    main()
