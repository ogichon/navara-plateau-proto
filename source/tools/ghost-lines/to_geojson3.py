# -*- coding: utf-8 -*-
"""Add Yamanote ring phase to the GHOST LINES GeoJSON for ghost3.

Input:  public/ghost-lines.geojson (the to_geojson.py product)
Output: public/ghost-lines3.geojson — same features, plus for every
        yamanote feature a `phase` property: the arc-length phase
        u in [0,1) of the way's midpoint along the Yamanote ring,
        computed with EXACTLY the 2D v2 convention (anim2.py):

        - 29-station polygon from OSM station nodes (ring-input.json
          next to this script, extracted from work/osm_raw.json),
          stations averaged per name, in anim2's pixel space
          (LON 139.53-139.97 -> 2520 px, LAT 35.53-35.87 -> 2400 px).
        - Each vertex is projected onto the nearest station-to-station
          chord; u is the polygon arc length at the projection / total.
        - Origin is Kanda (station index 28), direction is station
          order (Kanda -> Tokyo -> Yurakucho -> ... -> Akihabara ->
          Kanda), i.e. u = (u_raw - u_kanda) mod 1.
        - A way's phase is the mean of its segment-midpoint phases
          (segments unwrapped across the 0/1 seam like anim2.py).

        Non-yamanote features get no `phase` property.

Usage: python3 tools/ghost-lines/to_geojson3.py [in.geojson] [out.geojson]
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "public", "ghost-lines.geojson")
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, "public", "ghost-lines3.geojson")
RING_INPUT = os.path.join(HERE, "ring-input.json")

# --- anim2.py constants / ring definition (copied, do not drift) -----------
LON0, LAT0, LON1, LAT1 = 139.53, 35.53, 139.97, 35.87
W, H = 2520, 2400
RING_ST = ["東京", "有楽町", "新橋", "浜松町", "田町", "高輪ゲートウェイ", "品川", "大崎", "五反田",
           "目黒", "恵比寿", "渋谷", "原宿", "代々木", "新宿", "新大久保", "高田馬場", "目白", "池袋",
           "大塚", "巣鴨", "駒込", "田端", "西日暮里", "日暮里", "鶯谷", "上野", "秋葉原", "神田"]


def px(lon, lat):
    return ((lon - LON0) / (LON1 - LON0) * W, (LAT1 - lat) / (LAT1 - LAT0) * H)


def build_ring():
    obj = json.load(open(RING_INPUT))
    # ring-input.json holds exactly what this function used to filter out
    # of the 17 MB osm_raw.json: [lon, lat] per station node, grouped by
    # name in original element order, so the averaging below sums the
    # same floats in the same order and stays bit-identical.
    by_name = {k: [tuple(c) for c in v] for k, v in obj["stations"].items()}
    stations = {k: (sum(x for x, _ in v) / len(v), sum(y for _, y in v) / len(v))
                for k, v in by_name.items()}
    missing = [s for s in RING_ST if s not in stations]
    if missing:
        raise SystemExit(f"ring stations missing from ring-input.json: {missing}")
    poly = [px(*stations[s]) for s in RING_ST]
    seg_len = []
    for k in range(29):
        a, b = poly[k], poly[(k + 1) % 29]
        seg_len.append(math.hypot(b[0] - a[0], b[1] - a[1]))
    cum = [0.0]
    for length in seg_len:
        cum.append(cum[-1] + length)
    total = cum[-1]
    u_kanda = cum[28] / total
    return poly, seg_len, cum, total, u_kanda


def vertex_u(p, poly, seg_len, cum, total, u_kanda):
    best_d, best_u = 1e18, 0.0
    for k in range(29):
        ax, ay = poly[k]
        bx, by = poly[(k + 1) % 29]
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy
        t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / l2))
        qx, qy = ax + t * dx, ay + t * dy
        d = math.hypot(p[0] - qx, p[1] - qy)
        if d < best_d:
            best_d, best_u = d, (cum[k] + t * seg_len[k]) / total
    return (best_u - u_kanda) % 1.0, best_d


def main() -> None:
    poly, seg_len, cum, total, u_kanda = build_ring()
    collection = json.load(open(SRC))
    dists = []
    spans = []          # (start, end) unwrapped phase span per yamanote feature
    phased = 0
    for feature in collection["features"]:
        props = feature["properties"]
        if not props.get("yamanote"):
            continue
        pts = [px(lon, lat) for lon, lat in feature["geometry"]["coordinates"]]
        us = []
        for p in pts:
            u, d = vertex_u(p, poly, seg_len, cum, total, u_kanda)
            us.append(u)
            dists.append(d)
        # Cumulative unwrap: anim2.py unwraps per segment (it draws segment
        # by segment, so a seam jump only affects that segment's mid). A
        # feature-level phase needs the whole way on one branch — yard
        # fragments at the Kanda seam alternate between chords 28 and 0,
        # and pairwise unwrapping leaves their mids split across 0/1.
        un = []
        offset = 0.0
        for u in us:
            v = u + offset
            if un and v - un[-1] > 0.5:
                offset -= 1.0
                v = u + offset
            elif un and v - un[-1] < -0.5:
                offset += 1.0
                v = u + offset
            un.append(v)
        mids = [(un[i] + un[i + 1]) / 2 for i in range(len(un) - 1)]
        if not mids:
            continue
        phase = (sum(mids) / len(mids)) % 1.0
        props["phase"] = round(phase, 5)
        # Unwrapped span: start on the circle, length from the unwrapped
        # mids (do NOT mod the end back into [0,1) — that would fake a
        # near-full-circle span for ways crossing the Kanda seam).
        spans.append((min(mids) % 1.0, max(mids) - min(mids)))
        phased += 1
    with open(OUT, "w") as f:
        json.dump(collection, f, separators=(",", ":"), ensure_ascii=False)
    dists.sort()
    median = dists[len(dists) // 2] if dists else 0.0
    p90 = dists[int(len(dists) * 0.9)] if dists else 0.0
    # Ring coverage: union length of feature spans on the u circle.
    covered = 0.0
    intervals = sorted((s, s + length) for s, length in spans)
    cur_s = cur_e = None
    for s, e in intervals:
        if cur_s is None:
            cur_s, cur_e = s, e
        elif s <= cur_e:
            cur_e = max(cur_e, e)
        else:
            covered += cur_e - cur_s
            cur_s, cur_e = s, e
    if cur_s is not None:
        covered += cur_e - cur_s
    print(f"features={len(collection['features'])} phased={phased} "
          f"vertex_dist_px median={median:.1f} p90={p90:.1f} "
          f"ring_coverage={covered:.3f} bytes={os.path.getsize(OUT)}")


if __name__ == "__main__":
    main()
