#!/usr/bin/env python3
"""Draw the SEAM CITY _lod distribution map (black background, point mosaic).
Input: /tmp/seam/{chiyoda,chuo,shinjuku}.csv from extract_lod.py
Output: docs/experiments/seam-lod-map.png
"""
import csv, math
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager
from matplotlib.lines import Line2D

for cand in ["Noto Sans CJK JP", "Noto Serif CJK JP"]:
    try:
        font_manager.findfont(cand, fallback_to_default=False)
        plt.rcParams["font.family"] = cand
        break
    except Exception:
        continue

WARDS = [("chiyoda", "千代田区"), ("chuo", "中央区"), ("shinjuku", "新宿区")]
C_L1 = "#ffb340"; C_L1_CORE = "#ffdf9e"
C_22 = "#4b8bbe"; C_20 = "#49596e"; C_L2N = "#49596e"
ASPECT = 1.2198  # 1 deg lat (111.32km) vs 1 deg lon (90.4km at 35.7N) -> y/x display ratio

def load(w):
    rows = list(csv.DictReader(open(f"/tmp/seam/{w}.csv")))
    return (np.array([float(r["x"]) for r in rows]), np.array([float(r["y"]) for r in rows]),
            np.array([int(float(r["lod"])) for r in rows]), np.array([r["lod_type"] for r in rows]))

def draw(ax, d, cx=None, cy=None, span=None, zoom=False):
    x, y, lod, lt = d
    if span is not None:
        m = (np.abs(x - cx) <= span[0] / 2) & (np.abs(y - cy) <= span[1] / 2)
        x, y, lod, lt = x[m], y[m], lod[m], lt[m]
        ax.set_xlim(cx - span[0] / 2, cx + span[0] / 2)
        ax.set_ylim(cy - span[1] / 2, cy + span[1] / 2)
    s2 = 2.4 if zoom else 0.8
    s1 = (46, 15, 3.6) if zoom else (15, 5.5, 1.7)
    a2 = 0.75 if zoom else 0.6
    m20 = (lod == 2) & (lt == "2.0"); m22 = (lod == 2) & (lt == "2.2")
    # _lod_type is empty on LOD1 rows (v3) and on every row in Shinjuku (v4).
    m2n = (lod == 2) & (lt == "")
    ax.scatter(x[m20], y[m20], s=s2, c=C_20, alpha=a2, linewidths=0, rasterized=True)
    ax.scatter(x[m2n], y[m2n], s=s2, c=C_L2N, alpha=a2, linewidths=0, rasterized=True)
    ax.scatter(x[m22], y[m22], s=s2, c=C_22, alpha=a2, linewidths=0, rasterized=True)
    m1 = lod == 1
    ax.scatter(x[m1], y[m1], s=s1[0], c=C_L1, alpha=0.05, linewidths=0, rasterized=True)
    ax.scatter(x[m1], y[m1], s=s1[1], c=C_L1, alpha=0.13, linewidths=0, rasterized=True)
    ax.scatter(x[m1], y[m1], s=s1[2], c=C_L1_CORE, alpha=0.95, linewidths=0, rasterized=True)
    ax.set_aspect(ASPECT)
    ax.set_xticks([]); ax.set_yticks([])
    for sp in ax.spines.values(): sp.set_color("#333333")

fig, axes = plt.subplots(2, 3, figsize=(16, 10.6), dpi=200)
fig.patch.set_facecolor("black")
data = {}
for j, (w, name) in enumerate(WARDS):
    d = load(w); data[w] = d
    x, y, lod, lt = d
    n = len(x); n1 = int((lod == 1).sum())
    ax = axes[0][j]; ax.set_facecolor("black")
    draw(ax, d, zoom=False)
    ax.set_title(f"{name}（全体）  n={n:,}  LOD1 {n1/n*100:.1f}%", color="white", fontsize=13, pad=8)
    cx, cy = float(np.median(x)), float(np.median(y))
    ax2 = axes[1][j]; ax2.set_facecolor("black")
    draw(ax2, d, cx=cx, cy=cy, span=(0.020, 0.0164), zoom=True)
    ax2.set_title(f"{name}（中心部 1.8km 四方）", color="white", fontsize=13, pad=8)

legend = [Line2D([0], [0], marker="o", color="none", markerfacecolor=C_L1, markersize=8, label="LOD1"),
          Line2D([0], [0], marker="o", color="none", markerfacecolor=C_22, markersize=6, label="LOD2 (_lod_type 2.2)"),
          Line2D([0], [0], marker="o", color="none", markerfacecolor=C_20, markersize=6, label="LOD2 (_lod_type 2.0 / 種別なし)")]
fig.legend(handles=legend, loc="lower center", ncol=3, frameon=False, labelcolor="white", fontsize=11, bbox_to_anchor=(0.5, 0.005))
fig.suptitle("SEAM CITY — _lod 分布マップ（PLATEAU lod2_no_texture タイルセット全数・建物重心の点描）",
             color="white", fontsize=16, y=0.985)
fig.text(0.5, 0.035, "出典: 千代田区（2023・v3）/ 中央区（2023・v3）/ 新宿区（2023・v4）の配信 tileset.json から葉タイル全数を実読し、バッチテーブルの _lod / _lod_type / 重心を抽出（2026-12-10）",
         color="#999999", fontsize=9.5, ha="center")
fig.tight_layout(rect=(0, 0.05, 1, 0.965))
out = "/home/hatch/workspace/navara-tocho-proto/docs/experiments/seam-lod-map.png"
fig.savefig(out, facecolor="black")
print("saved", out)
