# -*- coding: utf-8 -*-
"""Convert public/ghost-lines.json into a GeoJSON FeatureCollection.

Input: the extract.py product (public/ghost-lines.json) —
[{"y": opening_year, "l": line_id, "g": [[lng, lat], ...]}, ...]

Output: public/ghost-lines.geojson — one LineString feature per way, with
properties the vector-layer evaluator needs for year-state styling:

  year     opening year (int)
  line     line id (string, same ids as the years table / 2D pipeline)
  yamanote true when line == "yamanote"
  closure  true for the 1925 Yamanote closure segments (the ring's last
           link, Ueno–Tokyo) — the ways ghost.ts styles near-white

Usage: python3 tools/ghost-lines/to_geojson.py [in.json] [out.geojson]
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "..", "public", "ghost-lines.json")
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "..", "..", "public", "ghost-lines.geojson")


def main() -> None:
    ways = json.load(open(SRC))
    features = []
    for w in ways:
        year = int(w["y"])
        line = w["l"]
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": w["g"]},
            "properties": {
                "year": year,
                "line": line,
                "yamanote": line == "yamanote",
                "closure": line == "yamanote" and year == 1925,
            },
        })
    collection = {"type": "FeatureCollection", "features": features}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(collection, f, separators=(",", ":"), ensure_ascii=False)
    by_state = {yr: sum(1 for ft in features if ft["properties"]["year"] <= yr)
                for yr in (1900, 1925, 2025)}
    print(f"features={len(features)} "
          f"closure={sum(1 for ft in features if ft['properties']['closure'])} "
          f"states={by_state} bytes={os.path.getsize(OUT)}")


if __name__ == "__main__":
    main()
