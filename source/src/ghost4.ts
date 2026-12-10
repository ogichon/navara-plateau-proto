import ThreeView, { Color } from "@navaramap/three";
import { DefaultPlugin } from "@navaramap/three-default-plugin";

// GHOST LINES range expansion, stage 1 (exp/ghost-expand): ghost3's
// staging on the FULL Yamanote ring. Buildings grow from 2 wards to 10
// (Chiyoda + Chuo + Minato + Shinagawa + Shibuya + Shinjuku + Toshima +
// Kita + Arakawa + Taito — Bunkyo, which only fills the ring's inside,
// is stage 2), all on the 2025 PLATEAU editions. The line data is the
// same pipeline re-clipped to the ring bbox (ghost-lines4.geojson:
// 3,119 features; Yamanote phased 456, closure 38; state counts
// 1900/1925/2025 = 1,039/1,985/3,119 — all cross-checked against
// docs/research/ghost-range-expansion.md).
//
// Staging changes vs ghost3 (the ring is now complete, so it is the
// subject, not the east arc):
//   - Home camera frames the whole ring: centre (139.739, 35.678),
//     distance 10,500 m (research estimate for the full-ring framing
//     was 9-11 km; the exact framing is for the owner's eyes).
//   - The B-segment "zoom" is weakened to a gentle push-in (10,500 ->
//     8,500 m, target nudged slightly east toward the closure corridor)
//     so the ring stays framed while the pulse runs the FULL circle.
//   - Everything else (segment timing, flash, pulse waveform with
//     Kanda origin / station order, suppression window, age decay,
//     residual) is ghost3's, unchanged.
// Known caveat carried from the research: phase accuracy on the west
// arc's large curves is coarser (vertex-to-chord distance p90 16.6 px
// vs 10.0 px for the old clip), which may show in the pulse path there.
//
// Expression modes (evaluator emissive vs layered fallback) are
// inherited from ghost3 unchanged — which one actually glows is still
// for the owner's eyes (visual assessment stays 未判定).
//
// Performance discipline is ghost3's: three role layers, forceUpdate
// only on quantized-signature change, bfcache clock freeze. Building
// tiles are ~6x ghost3's total, so diagnostics additionally expose the
// initial-load breakdown per ward (resource first/last completion ms)
// and the line-data load timing.

const tilesets = [
  { name: "千代田区", code: "13101", slug: "chiyoda-ku", url: "https://assets.cms.plateau.reearth.io/assets/72/e900e5-938c-4376-a9de-a124b270880c/13101_chiyoda-ku_pref_2025_citygml_1_op_bldg_3dtiles_13101_chiyoda-ku_lod2_no_texture/tileset.json" },
  { name: "中央区", code: "13102", slug: "chuo-ku", url: "https://assets.cms.plateau.reearth.io/assets/92/43303e-6eb5-44ad-b65f-e21e63bdf98a/13102_chuo-ku_pref_2025_citygml_1_op_bldg_3dtiles_13102_chuo-ku_lod2_no_texture/tileset.json" },
  { name: "港区", code: "13103", slug: "minato-ku", url: "https://assets.cms.plateau.reearth.io/assets/c7/1aabcb-eb54-4cfe-9b75-3a6458c9d29e/13103_minato-ku_pref_2025_citygml_1_op_bldg_3dtiles_13103_minato-ku_lod2_no_texture/tileset.json" },
  { name: "品川区", code: "13109", slug: "shinagawa-ku", url: "https://assets.cms.plateau.reearth.io/assets/be/403449-37a8-4dbb-a756-c3d4e6639f5d/13109_shinagawa-ku_pref_2025_citygml_1_op_bldg_3dtiles_13109_shinagawa-ku_lod2_no_texture/tileset.json" },
  { name: "渋谷区", code: "13113", slug: "shibuya-ku", url: "https://assets.cms.plateau.reearth.io/assets/4c/92c509-8082-47cb-9c0c-cab712d49dbd/13113_shibuya-ku_pref_2025_citygml_1_op_bldg_3dtiles_13113_shibuya-ku_lod2_no_texture/tileset.json" },
  { name: "新宿区", code: "13104", slug: "shinjuku-ku", url: "https://assets.cms.plateau.reearth.io/assets/2f/d4f9a7-13ad-43cb-b984-033803199eab/13104_shinjuku-ku_pref_2025_citygml_1_op_bldg_3dtiles_13104_shinjuku-ku_lod2_no_texture/tileset.json" },
  { name: "豊島区", code: "13116", slug: "toshima-ku", url: "https://assets.cms.plateau.reearth.io/assets/00/c773a5-1b08-48bc-9f65-958952afd4db/13116_toshima-ku_pref_2025_citygml_1_op_bldg_3dtiles_13116_toshima-ku_lod2_no_texture/tileset.json" },
  { name: "北区", code: "13117", slug: "kita-ku", url: "https://assets.cms.plateau.reearth.io/assets/31/7809c7-4856-4b02-9667-43769ada845b/13117_kita-ku_pref_2025_citygml_1_op_bldg_3dtiles_13117_kita-ku_lod2_no_texture/tileset.json" },
  { name: "荒川区", code: "13118", slug: "arakawa-ku", url: "https://assets.cms.plateau.reearth.io/assets/14/3bfbb7-a021-4fc4-95e7-7a4f6d8c4e2a/13118_arakawa-ku_pref_2025_citygml_1_op_bldg_3dtiles_13118_arakawa-ku_lod2_no_texture/tileset.json" },
  { name: "台東区", code: "13106", slug: "taito-ku", url: "https://assets.cms.plateau.reearth.io/assets/89/471b74-c5ca-4673-afaa-c194d18b5c8c/13106_taito-ku_city_2025_citygml_1_op_bldg_3dtiles_lod2_no_texture/tileset.json" },
];
const LINE_HEIGHT = 60;
const STATES = [1900, 1925, 2025] as const;
// Full-ring framing: centre of the ring, distance from the research
// estimate (9-11 km). The zoom target stays near the centre — the push
// is deliberately mild so the pulse's full circuit stays in frame.
const CAM_HOME = { lng: 139.739, lat: 35.678, distance: 10500, heading: 25, pitch: -48, roll: 0 };
const CAM_RING = { lng: 139.745, lat: 35.680, distance: 8500, heading: 25, pitch: -48, roll: 0 };

const STYLE = {
  net: { hex: 0xff9a3c, color: new Color().setHex(0xff9a3c), intensity: 1.35, width: 3 },
  ring: { hex: 0xffc06a, color: new Color().setHex(0xffc06a), intensity: 1.8, width: 3 },
  closure: { hex: 0xfff1cf, color: new Color().setHex(0xfff1cf), intensity: 2.4, width: 4 },
} as const;
type ClassKey = keyof typeof STYLE;

// Layered mode carries brightness in `color`, quantized to 1/16 steps of
// preallocated Color objects (no per-evaluate allocation). The SDK Color
// has no component getters / getHex — components come from toArray().
const COLOR_STEP = 16, COLOR_MAX = 3;
const colorCache: Record<ClassKey, Color[]> = { net: [], ring: [], closure: [] };
for (const key of Object.keys(STYLE) as ClassKey[]) {
  const [r, g, b] = STYLE[key].color.toArray();
  for (let i = 0; i <= COLOR_MAX * COLOR_STEP; i++)
    colorCache[key].push(new Color().setRGB(r * (i / COLOR_STEP), g * (i / COLOR_STEP), b * (i / COLOR_STEP)));
}
function colorFor(key: ClassKey, level: number) {
  const idx = Math.max(0, Math.min(COLOR_MAX * COLOR_STEP, Math.round(level * COLOR_STEP)));
  return colorCache[key][idx];
}

// Timeline: v2 frame counts at 30 fps, in seconds (ghost3, unchanged).
const SEGMENTS = [
  { name: "A 1872–1914", dur: 344 / 30 },
  { name: "B 1915–1924", dur: 270 / 30 },
  { name: "フラッシュ", dur: 30 / 30 },
  { name: "パルス", dur: 60 / 30 },
  { name: "D 1926–1960", dur: 210 / 30 },
  { name: "E 1961–2025", dur: 195 / 30 },
  { name: "保持", dur: 90 / 30 },
];
const TOTAL_SEC = SEGMENTS.reduce((a, s) => a + s.dur, 0);
const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

interface TlState { year: number; zoom: number; flashA: number; pulsePhi: number; residual: number; segment: string; ended: boolean }
function timelineState(t: number): TlState {
  let acc = 0;
  const seg = (i: number) => { const s = SEGMENTS[i]; const local = t - acc; acc += s.dur; return { ...s, local, f: local / s.dur }; };
  let s = seg(0);
  if (t < acc) return { year: 1872 + 43 * s.f, zoom: 0, flashA: 0, pulsePhi: -1, residual: 0, segment: s.name, ended: false };
  s = seg(1);
  if (t < acc) return { year: 1915 + 10 * s.f, zoom: smooth(s.f), flashA: 0, pulsePhi: -1, residual: 0, segment: s.name, ended: false };
  s = seg(2);
  if (t < acc) return { year: 1925, zoom: 1, flashA: Math.min(1, s.local / 0.4), pulsePhi: -1, residual: 0, segment: s.name, ended: false };
  s = seg(3);
  if (t < acc) return { year: 1925, zoom: 1, flashA: Math.max(0, 1 - s.local / 0.4), pulsePhi: Math.min(1, s.f), residual: 0, segment: s.name, ended: false };
  s = seg(4);
  if (t < acc) return {
    year: 1926 + 35 * s.f, zoom: 1 - smooth(Math.min(1, s.local / 4)),
    flashA: 0, pulsePhi: -1,
    residual: s.local < 1 ? 1 + (0.45 - 1) * smooth(s.local) : 0.45,
    segment: s.name, ended: false,
  };
  s = seg(5);
  if (t < acc) return { year: 1961 + 65 * s.f, zoom: 0, flashA: 0, pulsePhi: -1, residual: 0.45, segment: s.name, ended: false };
  return { year: 2025, zoom: 0, flashA: 0, pulsePhi: -1, residual: 0.45, segment: "保持", ended: t >= TOTAL_SEC };
}

const diagnostics = {
  initialized: false, stopped: false, frames: 0,
  mode: "emissive" as "emissive" | "layered",
  playback: { state: "停止", segment: "—", elapsedSec: 0, year: 1925 },
  anim: { yearFloat: 1925, suppress: true, flashA: 0, pulsePhi: -1, residual: 0, dim: 1 },
  load: { geojsonMs: null as number | null, geojsonBytes: 0, linesReadyMs: null as number | null },
  layers: {} as Record<ClassKey, {
    features: number; passes: number; evalCallbacks: number;
    lastVisible: number; expectedVisible: number; lastMatch: boolean | null;
    lastPassMs: number | null; maxPassMs: number | null;
  }>,
  totals: { forceUpdates: 0, materialUpdates: 0, materialUpdateErrors: 0, firstMaterialError: "" },
  camera: { lng: CAM_HOME.lng, lat: CAM_HOME.lat, distance: CAM_HOME.distance, phase: "初期" },
  tiles: tilesets.map(t => ({
    ...t, resourcesCompleted: 0, httpErrors: 0, featureSets: 0,
    firstResponseMs: null as number | null, lastResponseMs: null as number | null,
  })),
  errors: [] as string[], visualAssessment: "未判定",
};
(window as any).__ghost4 = diagnostics;
const status = document.getElementById("status")!;
const yearLabel = document.getElementById("year")!;
function fmt(n: number | null, unit = "ms") { return n === null ? "—" : `${n} ${unit}`; }
function report() {
  const L = diagnostics.layers, a = diagnostics.anim, p = diagnostics.playback;
  const layerLine = (k: ClassKey, label: string) => {
    const d = L[k];
    if (!d) return "";
    const match = d.lastMatch === null ? "" : d.lastMatch ? " ✓一致" : " ✗不一致";
    return `${label} ${d.features}件 / 評価パス ${d.passes}回（直近 ${fmt(d.lastPassMs)}・最大 ${fmt(d.maxPassMs)}）/ 表示 ${d.lastVisible}（期待 ${d.expectedVisible}）${match}`;
  };
  status.textContent =
    `${diagnostics.tiles.map(t => `${t.name}: 取得応答${t.resourcesCompleted}（初回 ${fmt(t.firstResponseMs)} / 最終 ${fmt(t.lastResponseMs)}）/ feature更新${t.featureSets} / HTTPエラー${t.httpErrors}`).join("\n")}\n` +
    `線データ: 取得+parse ${fmt(diagnostics.load.geojsonMs)} / ${(diagnostics.load.geojsonBytes / 1024).toFixed(0)} KB / レイヤー準備完了 ${fmt(diagnostics.load.linesReadyMs)}（ページ開始からの経過）\n` +
    `再生 ${p.state} / 区間 ${p.segment} / 経過 ${p.elapsedSec.toFixed(1)} s / 表示年 ${p.year}（内部 ${a.yearFloat.toFixed(2)}）/ 抑制 ${a.suppress ? "ON" : "OFF"} / フラッシュ ${a.flashA.toFixed(2)} / パルス位相 ${a.pulsePhi < 0 ? "—" : a.pulsePhi.toFixed(3)} / 残光 ${a.residual.toFixed(2)}\n` +
    `発光方式 ${diagnostics.mode === "emissive" ? "evaluator emissive（本線）" : "レイヤー分割（代替: color + layer.update）"} / 評価パス合計 ${diagnostics.totals.forceUpdates} 回 / マテリアル更新 ${diagnostics.totals.materialUpdates} 回（エラー ${diagnostics.totals.materialUpdateErrors}）\n` +
    [layerLine("net", "一般線"), layerLine("ring", "山手線"), layerLine("closure", "閉鎖区間")].join("\n") + "\n" +
    `カメラ 注視点 ${diagnostics.camera.lng.toFixed(4)},${diagnostics.camera.lat.toFixed(4)} / 距離 ${Math.round(diagnostics.camera.distance)} m / 状態 ${diagnostics.camera.phase}\n` +
    `描画イベント ${diagnostics.frames} / ${diagnostics.stopped ? "停止" : "稼働"} / エラー ${diagnostics.errors.length}${diagnostics.errors.length ? `: ${diagnostics.errors[0]}` : ""}\n` +
    `取得応答はwindowで観測できた分のみ（Worker内取得は観測外）。表示数はevaluatorが返したshow=trueの件数で、GPU描画成功数ではありません。見た目は未判定（emissiveがポリラインに効くかも含む）。`;
}
function recordError(error: unknown) {
  const message = String(error);
  if (!diagnostics.errors.includes(message)) diagnostics.errors.push(message);
  diagnostics.stopped = true;
  report();
}
window.addEventListener("error", event => recordError(event.message));
window.addEventListener("unhandledrejection", event => recordError(event.reason));

async function main() {
  // Shared state up front (TDZ rule): evaluators, the rAF loop and the
  // lifecycle handlers all read/mutate these while events stream in.
  const anim = diagnostics.anim;
  let yearFloor = 1925;
  let playing = false;
  let ended = false;
  let startStamp = 0;          // performance.now() corresponding to elapsed 0
  let elapsedAtPause = 0;
  let rafId = 0;
  let suspended = false;       // bfcache: page hidden while playing
  let hiddenAt = 0;
  let lastZoom = 0;
  let lastYearShown = -1;
  const sigs: Record<ClassKey, string> = { net: "", ring: "", closure: "" };
  let matSig = "";

  const view = new ThreeView({
    container: document.getElementById("app")!, shadow: false,
    backgroundColor: new Color().setHex(0x05070a),
    atmosphere: { date: new Date("2026-11-09T21:00:00+09:00") },
  } as any);
  view.addPlugin(new DefaultPlugin());
  (window as any).__view = view;
  await view.init();
  view.globe.color = new Color().setHex(0x0a0c0f);
  view.addLight({ ambient: { intensity: 0.5, color: new Color().setHex(0x8fa3c7) } });
  view.addLight({ sun: { intensity: 0.6, applyColor: true, castShadow: false } } as any);
  view.toneMappingExposure = 1.15;
  try {
    view.addEffect({ id: "ghost-bloom", selectiveBloom: { strength: 0.9, radius: 0.55, threshold: 0.5, smoothing: 0.2 } } as any);
  } catch (error) { recordError(`bloom追加失敗: ${error}`); }
  const terrain = view.addSource({ type: "quantized-mesh",
    url: "https://terrain.reearth.land/cesium-mesh/ellipsoid/{z}/{x}/{y}.terrain",
    maxZoom: 18, requestVertexNormals: true, requestWaterMask: true });
  view.addLayer({ type: "terrain", source: terrain,
    terrain: { lit: true, castShadow: false, receiveShadow: false } });
  for (const [index, tile] of tilesets.entries()) {
    const source = view.addSource({ type: "3d-tiles", url: tile.url } as any);
    const layer = view.addLayer({ type: "3d-tiles", source,
      model: { color: new Color().setHex(0x39404a), metalness: 0, roughness: 1,
        lit: true, castShadow: false, receiveShadow: false } } as any);
    layer.on("featureUpdated", () => { diagnostics.tiles[index].featureSets++; report(); });
  }

  // --- Lines: one fetch, three role layers -------------------------------
  const fetchStart = performance.now();
  const response = await fetch("./ghost-lines4.geojson");
  if (!response.ok) throw new Error(`ghost-lines4.geojson取得失敗: HTTP ${response.status}`);
  const geojsonText = await response.text();
  const geojson = JSON.parse(geojsonText);
  diagnostics.load.geojsonMs = Math.round(performance.now() - fetchStart);
  diagnostics.load.geojsonBytes = new TextEncoder().encode(geojsonText).length;
  const subsets: Record<ClassKey, any[]> = { net: [], ring: [], closure: [] };
  for (const f of geojson.features) {
    if (f.properties?.closure === true) subsets.closure.push(f);
    else if (f.properties?.yamanote === true) subsets.ring.push(f);
    else subsets.net.push(f);
  }

  const ageScale = (year: number) => 0.45 + 0.55 * Math.exp(-(yearFloor - year) / 22);

  // Per-feature brightness "level" (1 = class base). Effects compose here;
  // the two modes only differ in how the level is expressed.
  function levelFor(key: ClassKey, properties: any): { show: boolean; level: number; width: number } {
    const year = Number(properties?.year ?? 9999);
    const show = year <= yearFloor;
    const base = STYLE[key];
    let level = ageScale(year) * anim.dim;
    let width = base.width;
    if (key === "net") {
      if (anim.suppress && year >= 1915 && year <= 1927) level *= 0.35;
    } else if (key === "ring") {
      level += anim.residual * 0.30;
      if (anim.pulsePhi >= 0 && properties?.phase !== undefined) {
        const u = Number(properties.phase);
        const d = (((anim.pulsePhi - u) % 1) + 1) % 1;
        let pb = d < 0.35 ? Math.exp(-d / 0.045) : 0;
        if (u < anim.pulsePhi) pb = Math.max(pb, 0.38);
        level += pb * 1.25;
        width += pb * 1.5;
      }
    } else { // closure
      level *= 1 + 1.8 * anim.flashA;
      width += 3 * anim.flashA;
    }
    return { show, level, width };
  }

  interface LayerRig {
    layer: any;
    passInFlight: boolean; passStart: number; passCount: number; passVisible: number;
    passExpected: number;
  }
  const rigs = {} as Record<ClassKey, LayerRig>;

  function makeEvaluator(key: ClassKey) {
    const rig = () => rigs[key];
    return ({ properties }: any) => {
      const { show, level, width } = levelFor(key, properties);
      const d = diagnostics.layers[key];
      d.evalCallbacks++;
      const r = rig();
      if (r.passInFlight) {
        r.passCount++;
        if (show) r.passVisible++;
        if (r.passCount >= d.features) {
          const ms = Math.round(performance.now() - r.passStart);
          d.lastPassMs = ms;
          d.maxPassMs = d.maxPassMs === null ? ms : Math.max(d.maxPassMs, ms);
          d.lastVisible = r.passVisible;
          d.lastMatch = r.passVisible === r.passExpected;
          r.passInFlight = false;
        }
      }
      const base = STYLE[key];
      if (diagnostics.mode === "emissive")
        return { show, color: base.color, emissive: base.color, emissiveIntensity: base.intensity * level, width };
      return { show, color: colorFor(key, level), width };
    };
  }

  function requestPass(key: ClassKey) {
    const rig = rigs[key];
    rig.passInFlight = true;
    rig.passStart = performance.now();
    rig.passCount = 0;
    rig.passVisible = 0;
    diagnostics.layers[key].passes++;
    const expected = subsets[key].filter(f => Number(f.properties.year) <= yearFloor).length;
    diagnostics.layers[key].expectedVisible = expected;
    // The match flag belongs to the pass that is about to run: capture
    // the expectation in the rig and invalidate the previous verdict, so
    // the panel never shows a stale "✓一致" against a newer expectation.
    rig.passExpected = expected;
    diagnostics.layers[key].lastMatch = null;
    diagnostics.totals.forceUpdates++;
    rig.layer.forceUpdate();
  }

  for (const key of Object.keys(subsets) as ClassKey[]) {
    const features = subsets[key];
    diagnostics.layers[key] = {
      features: features.length, passes: 0, evalCallbacks: 0,
      lastVisible: 0, expectedVisible: features.filter(f => Number(f.properties.year) <= 1925).length,
      lastMatch: null,
      lastPassMs: null, maxPassMs: null,
    };
    const source = view.addSource({ type: "geojson",
      data: { type: "FeatureCollection", features } } as any);
    const base = STYLE[key];
    const layer = view.addLayer({
      type: "vector", source,
      polyline: {
        color: base.hex, emissiveColor: base.hex, emissiveIntensity: base.intensity,
        width: base.width, maxWidth: 7,
        clampToGround: false, height: LINE_HEIGHT, lit: false,
        castShadow: false, receiveShadow: false,
        effectIds: ["ghost-bloom"],
      },
    } as any);
    rigs[key] = { layer, passInFlight: false, passStart: 0, passCount: 0, passVisible: 0, passExpected: 0 };
    const evaluate = makeEvaluator(key);
    // Registration follows the facilities.ts pattern: featureUpdated only,
    // then one explicit forceUpdate (which itself fires featureUpdated).
    layer.on("featureUpdated", (params: any) => {
      const evaluator = params?.evaluator ?? params;
      if (!evaluator?.evaluate) return;
      try { evaluator.evaluate(evaluate); }
      catch (error) { recordError(`評価エラー(${key}): ${error}`); }
    });
    layer.forceUpdate();
    (window as any)[`__ghost4_${key}`] = layer;
  }
  diagnostics.load.linesReadyMs = Math.round(performance.now());

  // --- Layered-mode material drives ---------------------------------------
  function applyMaterialDrives(force = false) {
    if (diagnostics.mode !== "layered" && !force) return;
    const q = (v: number) => Math.round(v * 50);
    const sig = `${q(anim.dim)}|${q(anim.residual)}|${q(anim.flashA)}|${diagnostics.mode}`;
    if (!force && sig === matSig) return;
    matSig = sig;
    const drives: [ClassKey, number][] = diagnostics.mode === "layered"
      ? [["net", STYLE.net.intensity * anim.dim],
         ["ring", STYLE.ring.intensity * anim.dim * (1 + 0.6 * anim.residual)],
         ["closure", STYLE.closure.intensity * anim.dim * (1 + 1.8 * anim.flashA)]]
      : [["net", STYLE.net.intensity], ["ring", STYLE.ring.intensity], ["closure", STYLE.closure.intensity]];
    for (const [key, value] of drives) {
      try {
        rigs[key].layer.update({ polyline: { emissiveIntensity: value } });
        diagnostics.totals.materialUpdates++;
      } catch (error) {
        diagnostics.totals.materialUpdateErrors++;
        if (!diagnostics.totals.firstMaterialError) diagnostics.totals.firstMaterialError = String(error);
      }
    }
  }

  // --- Signature-driven re-evaluation --------------------------------------
  function applyAnimState() {
    yearFloor = Math.floor(anim.yearFloat);
    anim.suppress = yearFloor >= 1915 && yearFloor <= 1927;
    anim.dim = 1 - 0.18 * anim.flashA;
    const q = (v: number, n: number) => Math.round(v * n);
    const next: Record<ClassKey, string> = diagnostics.mode === "emissive"
      ? {
          net: `${yearFloor}|${anim.suppress}|${q(anim.dim, 40)}`,
          ring: `${yearFloor}|${anim.pulsePhi < 0 ? -1 : q(anim.pulsePhi, 60)}|${q(anim.residual, 20)}|${q(anim.dim, 40)}`,
          closure: `${yearFloor}|${q(anim.flashA, 24)}|${q(anim.dim, 40)}`,
        }
      : {
          net: `${yearFloor}|${anim.suppress}`,
          ring: `${yearFloor}|${anim.pulsePhi < 0 ? -1 : q(anim.pulsePhi, 60)}`,
          closure: `${yearFloor}|${q(anim.flashA, 24)}`,
        };
    for (const key of Object.keys(next) as ClassKey[])
      if (next[key] !== sigs[key]) { sigs[key] = next[key]; requestPass(key); }
    applyMaterialDrives();
    if (yearFloor !== lastYearShown) {
      lastYearShown = yearFloor;
      yearLabel.textContent = String(yearFloor);
      diagnostics.playback.year = yearFloor;
    }
  }

  function setCameraZoom(zoom: number) {
    if (Math.abs(zoom - lastZoom) < 0.0005 && zoom !== 0 && zoom !== 1) return;
    lastZoom = zoom;
    const lng = CAM_HOME.lng + (CAM_RING.lng - CAM_HOME.lng) * zoom;
    const lat = CAM_HOME.lat + (CAM_RING.lat - CAM_HOME.lat) * zoom;
    const distance = CAM_HOME.distance + (CAM_RING.distance - CAM_HOME.distance) * zoom;
    view.setCamera({ lng, lat, distance, heading: CAM_HOME.heading, pitch: CAM_HOME.pitch, roll: 0 });
    diagnostics.camera = {
      lng, lat, distance,
      phase: zoom <= 0 ? "初期" : zoom >= 1 ? "環" : (diagnostics.playback.segment.startsWith("B") ? "ズームイン" : "ズームアウト"),
    };
  }

  // --- Playback -------------------------------------------------------------
  const playButton = document.getElementById("play")!;
  function setPlayUI() {
    playButton.textContent = playing ? "⏸ 一時停止" : (ended ? "▶ 最初から再生" : "▶ 年送り再生");
    playButton.setAttribute("aria-pressed", String(playing));
  }
  function tick(now: number) {
    if (!playing) return;
    const elapsed = (now - startStamp) / 1000;
    const st = timelineState(elapsed);
    anim.yearFloat = st.year;
    anim.flashA = st.flashA;
    anim.pulsePhi = st.pulsePhi;
    anim.residual = st.residual;
    diagnostics.playback.segment = st.segment;
    diagnostics.playback.elapsedSec = Math.round(elapsed * 10) / 10;
    applyAnimState();
    setCameraZoom(st.zoom);
    if (st.ended || elapsed >= TOTAL_SEC) {
      playing = false;
      ended = true;
      diagnostics.playback.state = "終了（最終形保持）";
      setPlayUI();
      report();
      return;
    }
    rafId = requestAnimationFrame(tick);
  }
  function startPlayback(fromElapsed: number) {
    playing = true;
    ended = false;
    diagnostics.playback.state = "再生中";
    startStamp = performance.now() - fromElapsed * 1000;
    setPlayUI();
    rafId = requestAnimationFrame(tick);
    report();
  }
  function pausePlayback() {
    elapsedAtPause = (performance.now() - startStamp) / 1000;
    playing = false;
    cancelAnimationFrame(rafId);
    diagnostics.playback.state = "一時停止";
    setPlayUI();
    report();
  }
  playButton.addEventListener("click", () => {
    if (playing) pausePlayback();
    else startPlayback(ended ? 0 : elapsedAtPause);
  });

  // bfcache defence (repo-wide practice): freeze the clock while hidden,
  // resume the rAF loop on pageshow with the hidden span added back.
  window.addEventListener("pagehide", () => {
    if (!playing) return;
    suspended = true;
    hiddenAt = performance.now();
    cancelAnimationFrame(rafId);
  });
  window.addEventListener("pageshow", () => {
    if (!suspended) return;
    suspended = false;
    if (playing) {
      startStamp += performance.now() - hiddenAt;
      rafId = requestAnimationFrame(tick);
    }
  });

  // --- Manual year states & controls ---------------------------------------
  function setStaticYear(year: number) {
    if (playing) pausePlayback();
    ended = false;
    elapsedAtPause = 0;
    anim.yearFloat = year;
    anim.flashA = 0;
    anim.pulsePhi = -1;
    anim.residual = year >= 1961 ? 0.45 : 0;
    diagnostics.playback.state = "停止";
    diagnostics.playback.segment = "手動";
    diagnostics.playback.elapsedSec = 0;
    for (const button of document.querySelectorAll("nav button"))
      button.setAttribute("aria-pressed", String(button.id === `y${year}`));
    applyAnimState();
    view.forceUpdate();
    report();
  }
  for (const year of STATES)
    document.getElementById(`y${year}`)!.addEventListener("click", () => setStaticYear(year));

  function setMode(mode: "emissive" | "layered") {
    if (diagnostics.mode === mode) return;
    diagnostics.mode = mode;
    document.getElementById("mEmissive")!.setAttribute("aria-pressed", String(mode === "emissive"));
    document.getElementById("mLayered")!.setAttribute("aria-pressed", String(mode === "layered"));
    // Reset signatures so every layer re-evaluates under the new mode, and
    // restore/apply layer materials for the mode being entered.
    for (const key of Object.keys(sigs) as ClassKey[]) sigs[key] = "";
    matSig = "";
    applyMaterialDrives(true);
    applyAnimState();
    report();
  }
  document.getElementById("mEmissive")!.addEventListener("click", () => setMode("emissive"));
  document.getElementById("mLayered")!.addEventListener("click", () => setMode("layered"));
  document.getElementById("camReset")!.addEventListener("click", () => {
    lastZoom = 0;
    view.setCamera({ ...CAM_HOME });
    diagnostics.camera = { lng: CAM_HOME.lng, lat: CAM_HOME.lat, distance: CAM_HOME.distance, phase: "初期" };
    report();
  });

  // Resource Timing observes SDK/worker fetch completions without replacing fetch.
  const observer = new PerformanceObserver(list => {
    for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
      const tile = diagnostics.tiles.find(t => entry.name.startsWith(t.url.slice(0, t.url.lastIndexOf("/") + 1)));
      if (!tile) continue;
      tile.resourcesCompleted++;
      const endMs = Math.round(entry.responseEnd);
      if (tile.firstResponseMs === null) tile.firstResponseMs = endMs;
      tile.lastResponseMs = tile.lastResponseMs === null ? endMs : Math.max(tile.lastResponseMs, endMs);
      if (entry.responseStatus >= 400) { tile.httpErrors++; recordError(`HTTP ${entry.responseStatus}: ${entry.name}`); }
    }
    report();
  });
  // bfcache defence (same lifecycle pattern as the weather page): stop
  // observing on pagehide, resume on pageshow. Buffered only on the first
  // start — re-observing with buffered:true after a restore would
  // re-deliver old entries and double-count them. These listeners are
  // separate from the rAF clock's pagehide/pageshow handlers above.
  let observerStarted = false;
  let observing = false;
  const startObserver = () => {
    if (observing) return;
    observing = true;
    observer.observe({ type: "resource", buffered: !observerStarted });
    observerStarted = true;
  };
  const stopObserver = () => {
    if (!observing) return;
    observing = false;
    observer.disconnect();
  };
  startObserver();
  window.addEventListener("pagehide", stopObserver);
  window.addEventListener("pageshow", startObserver);
  view.on("postRender", () => { diagnostics.frames++; if (diagnostics.frames % 60 === 1) report(); });
  view.attribution?.add([
    ...tilesets.map(t => ({
      attribution: `Project PLATEAU ${t.name} (2025) — MLIT`,
      attributionUrl: `https://www.geospatial.jp/ckan/dataset/plateau-${t.code}-${t.slug}-2025`,
    })),
    { attribution: "© Re:Earth Terrain", attributionUrl: "https://terrain.reearth.land/" },
    { attribution: "Railway data © OpenStreetMap contributors (ODbL)", attributionUrl: "https://www.openstreetmap.org/copyright" },
  ]);
  view.setCamera({ ...CAM_HOME });
  applyAnimState();
  diagnostics.initialized = true;
  report();
}
main().catch(recordError);
