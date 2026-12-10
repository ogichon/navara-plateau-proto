#!/usr/bin/env python3
"""Extract per-building _lod / _lod_type / centroid (_x,_y) from PLATEAU b3dm tilesets.

Uses HTTP Range requests: fetches only the b3dm header + feature table JSON +
batch table JSON/binary (geometry is never downloaded).
Output: CSV with columns ward,x,y,lod,lod_type
"""
import csv, json, struct, sys, threading
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin
import requests

TILESETS = {
    "chiyoda": "https://assets.cms.plateau.reearth.io/assets/db/070026-aa27-431b-8d53-7cc6b03244f8/13101_chiyoda-ku_pref_2023_citygml_1_op_bldg_3dtiles_13101_chiyoda-ku_lod2_no_texture/tileset.json",
    "chuo": "https://assets.cms.plateau.reearth.io/assets/4c/f2436a-e2be-40e2-83da-f1781f36e30b/13102_chuo-ku_pref_2023_citygml_1_op_bldg_3dtiles_13102_chuo-ku_lod2_no_texture/tileset.json",
    "shinjuku": "https://assets.cms.plateau.reearth.io/assets/f0/840fc4-114c-41e4-9a65-67768efd3629/13104_shinjuku-ku_pref_2023_citygml_2_op_bldg_3dtiles_13104_shinjuku-ku_lod2_no_texture/tileset.json",
}

CT = {5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2), 5123: ("H", 2),
      5124: ("i", 4), 5125: ("I", 4), 5126: ("f", 4), 5127: ("d", 8),
      "BYTE": ("b", 1), "UNSIGNED_BYTE": ("B", 1), "SHORT": ("h", 2),
      "UNSIGNED_SHORT": ("H", 2), "INT": ("i", 4), "UNSIGNED_INT": ("I", 4),
      "FLOAT": ("f", 4), "DOUBLE": ("d", 8)}
_tls = threading.local()

def session():
    if not hasattr(_tls, "s"):
        _tls.s = requests.Session()
    return _tls.s

def collect_tiles(url, seen=None):
    """Recursively walk tileset.json tree; return leaf .b3dm URLs."""
    if seen is None: seen = set()
    if url in seen: return []
    seen.add(url)
    ts = session().get(url, timeout=60).json()
    out = []
    def rec(node, base):
        c = node.get("content") or node.get("contents")
        uri = None
        if isinstance(c, dict): uri = c.get("uri") or c.get("url")
        elif isinstance(c, list) and c: uri = c[0].get("uri") or c[0].get("url")
        children = node.get("children") or []
        if uri:
            full = urljoin(base, uri)
            if full.endswith(".json"):
                out.extend(collect_tiles(full, seen))
            elif not children:
                out.append(full)
        for ch in children: rec(ch, base)
    rec(ts["root"], url)
    return out

def decode_binary(bt_json, bt_bin, key, n):
    """Decode a batch-table property that may be a JSON list or a binary accessor."""
    v = bt_json.get(key)
    if v is None: return [None] * n
    if isinstance(v, list): return v
    if isinstance(v, dict) and "byteOffset" in v:
        fmt, size = CT[v["componentType"]]
        off = v["byteOffset"]
        return list(struct.unpack_from(f"<{n}{fmt}", bt_bin, off))
    return [None] * n

def fetch_tile(url):
    s = session()
    for attempt in range(3):
        try:
            r = s.get(url, headers={"Range": "bytes=0-27"}, timeout=60)
            magic, ver, blen, ftj, ftb, btj, btb = struct.unpack("<4s6I", r.content[:28])
            if magic != b"b3dm": return url, []
            end = 28 + ftj + ftb + btj + btb
            r2 = s.get(url, headers={"Range": f"bytes=28-{end-1}"}, timeout=120)
            body = r2.content
            ft = json.loads(body[:ftj])
            n = ft.get("BATCH_LENGTH", 0)
            if n == 0: return url, []
            bt = json.loads(body[ftj + ftb: ftj + ftb + btj])
            bt_bin = body[ftj + ftb + btj: ftj + ftb + btj + btb]
            lod = decode_binary(bt, bt_bin, "_lod", n)
            x = decode_binary(bt, bt_bin, "_x", n)
            y = decode_binary(bt, bt_bin, "_y", n)
            lt = bt.get("_lod_type")
            lt = lt if isinstance(lt, list) else [None] * n
            return url, list(zip(x, y, lod, lt))
        except Exception:
            if attempt == 2: raise
    return url, []

def main():
    ward = sys.argv[1]
    tiles = collect_tiles(TILESETS[ward])
    print(f"{ward}: {len(tiles)} leaf tiles", flush=True)
    rows, failed = [], 0
    with ThreadPoolExecutor(max_workers=16) as ex:
        for i, (url, feats) in enumerate(ex.map(fetch_tile, tiles)):
            if feats is None: failed += 1
            else: rows.extend((ward, *f) for f in feats)
            if (i + 1) % 200 == 0: print(f"  {i+1}/{len(tiles)} tiles, {len(rows)} buildings", flush=True)
    out = f"/tmp/seam/{ward}.csv"
    with open(out, "w", newline="") as f:
        w = csv.writer(f); w.writerow(["ward", "x", "y", "lod", "lod_type"]); w.writerows(rows)
    print(f"{ward}: {len(rows)} buildings -> {out} (failed tiles: {failed})")

if __name__ == "__main__":
    main()
