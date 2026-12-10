import ThreeView, { Color } from "@navaramap/three";
import { DefaultPlugin } from "@navaramap/three-default-plugin";

// SEAM CITY spike: can Navara's FeatureEvaluator read the PLATEAU batch
// attribute `_lod` on 3D Tiles buildings?
//
// Background (docs/research/seam-city-inventory.md, docs/experiments/
// seam-lod-map.md): the lod2_no_texture tilesets are NOT uniformly LOD2.
// The b3dm batch table carries a per-building `_lod` (BYTE) and
// `_lod_type` (string). Full-count 2D statistics:
//   Chiyoda (2023, v3): 12,293 buildings, LOD1 2,675 (21.8%), pockets in
//     the west (Kojimachi/Hanzomon), LOD2 dominant in the east.
//   Shinjuku (2023, v4): 57,507 buildings, LOD1 51,107 (88.9%),
//     `_lod_type` absent on every feature.
// The proven styling path (src/main.ts) reads `bldg:measuredHeight` etc.
// via layer.on("featureUpdated") + evaluator.evaluate(fn) and
// layer.forceUpdate() — but `_lod` itself has never been read through
// the evaluator. This page is that check, plus the first picture:
//   LOD1 = amber emissive, LOD2 = dark blue-grey (2D map colours).
// Fallback probes in the same pass: `_lod_type`, `city_code`.
//
// Diagnostics self-judge readability from evaluate-callback counts and
// the observed LOD1 share vs the 2D full-count share. Counts cover only
// tiles actually loaded/streamed and may double-count a feature when a
// featureSet is re-evaluated; shares, not absolutes, are the signal.
// Static spike: no timers, no playback.

const tilesets = [
  {
    name: "千代田区", code: "13101",
    url: "https://assets.cms.plateau.reearth.io/assets/db/070026-aa27-431b-8d53-7cc6b03244f8/13101_chiyoda-ku_pref_2023_citygml_1_op_bldg_3dtiles_13101_chiyoda-ku_lod2_no_texture/tileset.json",
    expected: { buildings: 12293, lod1: 2675 },
  },
  {
    name: "新宿区", code: "13104",
    url: "https://assets.cms.plateau.reearth.io/assets/f0/840fc4-114c-41e4-9a65-67768efd3629/13104_shinjuku-ku_pref_2023_citygml_2_op_bldg_3dtiles_13104_shinjuku-ku_lod2_no_texture/tileset.json",
    expected: { buildings: 57507, lod1: 51107 },
  },
];
// Initial framing: the Imperial Palace sits between the LOD1 pockets of
// Kojimachi/Hanzomon (west) and LOD2-dominant Marunouchi (east).
const CAM_HOME = { lng: 139.752, lat: 35.685, distance: 3000, heading: 25, pitch: -48, roll: 0 };

// Preallocated colours (no per-evaluate allocation).
const COL = {
  lod1: new Color().setHex(0xff9a3c),
  lod1Body: new Color().setHex(0xcc7a2a),
  lod2: new Color().setHex(0x39404a),
  lod2Type22: new Color().setHex(0x2e4a66),
  unknown: new Color().setHex(0x23272e),
  base: new Color().setHex(0x39404a),
  black: new Color().setHex(0x000000),
};
const LOD1_INTENSITY = 1.3;

interface Probe {
  callbacks: number;
  lodPresent: number; lod1: number; lod2: number; lodOther: number; lodMissing: number;
  lodValueType: string;
  lodTypePresent: number; lodType: Record<string, number>;
  cityCodePresent: number; cityCodes: Record<string, number>;
  keysSeen: string[];
}

const diagnostics = {
  initialized: false, stopped: false, frames: 0,
  mode: "lod" as "lod" | "normal",
  probes: {} as Record<string, Probe>,
  verdicts: {} as Record<string, string>,
  tiles: tilesets.map(t => ({ name: t.name, url: t.url, resourcesCompleted: 0, httpErrors: 0, featureSets: 0 })),
  errors: [] as string[], visualAssessment: "未判定",
};
(window as any).__seam = diagnostics;
const status = document.getElementById("status")!;

function lodShare(p: Probe): number | null {
  const denom = p.lod1 + p.lod2;
  return denom > 0 ? (p.lod1 / denom) * 100 : null;
}
function judge(name: string, p: Probe, expected: { buildings: number; lod1: number }): string {
  if (p.callbacks === 0) return "未評価（タイル未ロード）";
  if (p.lodPresent === 0)
    return `_lod 読めず（評価 ${p.callbacks} 回中キー出現 0）`;
  const share = lodShare(p);
  const expShare = (expected.lod1 / expected.buildings) * 100;
  const numeric = p.lod1 + p.lod2;
  const purity = numeric / p.lodPresent;
  const shareTxt = share === null ? "—" : `${share.toFixed(1)}%`;
  if (purity < 0.9)
    return `_lod は来ているが値が想定外（数値1/2は present の ${(purity * 100).toFixed(0)}%）`;
  return `_lod 読めた: LOD1 ${p.lod1} / LOD2 ${p.lod2}、LOD1比率 ${shareTxt}（2D全数 ${expShare.toFixed(1)}%、ロード範囲のみ・再評価の重複あり）`;
}
function report() {
  const lines = diagnostics.tiles.map((t, i) => {
    const p = diagnostics.probes[tilesets[i].name];
    const head = `${t.name}: 取得応答${t.resourcesCompleted} / feature更新${t.featureSets} / HTTPエラー${t.httpErrors}`;
    if (!p || p.callbacks === 0) return `${head} / 評価 0 回`;
    const share = lodShare(p);
    const lt = Object.entries(p.lodType).map(([k, v]) => `${k}:${v}`).join(" ");
    const cc = Object.entries(p.cityCodes).map(([k, v]) => `${k}:${v}`).join(" ");
    return head + "\n" +
      `  評価 ${p.callbacks} 回 / _lod 出現 ${p.lodPresent}（型 ${p.lodValueType}）LOD1 ${p.lod1} / LOD2 ${p.lod2} / その他 ${p.lodOther} / キーなし ${p.lodMissing}` +
      ` / LOD1比率 ${share === null ? "—" : share.toFixed(1) + "%"}\n` +
      `  判定: ${diagnostics.verdicts[tilesets[i].name]}\n` +
      `  _lod_type 出現 ${p.lodTypePresent}${lt ? `（${lt}）` : ""} / city_code 出現 ${p.cityCodePresent}${cc ? `（${cc}）` : ""}\n` +
      `  evaluator が見たキー: ${p.keysSeen.join(", ")}`;
  });
  status.textContent =
    lines.join("\n") + "\n" +
    `表示モード ${diagnostics.mode === "lod" ? "LOD（LOD1=琥珀発光 / LOD2=暗い青灰）" : "通常（全棟 暗色）"}\n` +
    `描画イベント ${diagnostics.frames} / ${diagnostics.stopped ? "停止" : "稼働"} / エラー ${diagnostics.errors.length}${diagnostics.errors.length ? `: ${diagnostics.errors[0]}` : ""}\n` +
    `件数はロード済みタイル範囲のみ（区の全数にはならない）。取得応答はwindowで観測できた分のみ（Worker内取得は観測外）。見た目は未判定。`;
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
  // Shared state up front (TDZ rule): evaluators and lifecycle handlers
  // read/mutate these while feature events stream in.
  let mode: "lod" | "normal" = "lod";
  const buildingLayers: any[] = [];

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
    const probe: Probe = {
      callbacks: 0,
      lodPresent: 0, lod1: 0, lod2: 0, lodOther: 0, lodMissing: 0,
      lodValueType: "—",
      lodTypePresent: 0, lodType: {},
      cityCodePresent: 0, cityCodes: {},
      keysSeen: [],
    };
    diagnostics.probes[tile.name] = probe;
    diagnostics.verdicts[tile.name] = "未評価（タイル未ロード）";
    const keySet = new Set<string>();

    const styleFeature = ({ properties }: any) => {
      probe.callbacks++;
      const p = properties ?? {};
      if (probe.callbacks <= 200) {
        for (const k of Object.keys(p)) keySet.add(k);
        probe.keysSeen = [...keySet].sort();
      }
      // --- probes: _lod (primary), _lod_type / city_code (fallbacks) ---
      const rawLod = p["_lod"];
      let lod: number | null = null;
      if (rawLod !== undefined && rawLod !== null) {
        probe.lodPresent++;
        if (probe.lodValueType === "—") probe.lodValueType = typeof rawLod;
        const n = typeof rawLod === "number" ? rawLod : Number(rawLod);
        if (n === 1) { probe.lod1++; lod = 1; }
        else if (n === 2) { probe.lod2++; lod = 2; }
        else probe.lodOther++;
      } else {
        probe.lodMissing++;
      }
      const rawType = p["_lod_type"];
      if (rawType !== undefined && rawType !== null && rawType !== "") {
        probe.lodTypePresent++;
        const k = String(rawType);
        probe.lodType[k] = (probe.lodType[k] ?? 0) + 1;
      }
      const rawCode = p["city_code"];
      if (rawCode !== undefined && rawCode !== null && rawCode !== "") {
        probe.cityCodePresent++;
        const k = String(rawCode);
        probe.cityCodes[k] = (probe.cityCodes[k] ?? 0) + 1;
      }
      diagnostics.verdicts[tile.name] = judge(tile.name, probe, tile.expected);
      // --- styling ---
      if (mode === "normal")
        return { color: COL.base, emissive: COL.black, emissiveIntensity: 0, opacity: 1 };
      if (lod === 1)
        return { color: COL.lod1Body, emissive: COL.lod1, emissiveIntensity: LOD1_INTENSITY, opacity: 1 };
      if (lod === 2) {
        const c = String(rawType ?? "") === "2.2" ? COL.lod2Type22 : COL.lod2;
        return { color: c, emissive: COL.black, emissiveIntensity: 0, opacity: 1 };
      }
      return { color: COL.unknown, emissive: COL.black, emissiveIntensity: 0, opacity: 1 };
    };

    const source = view.addSource({ type: "3d-tiles", url: tile.url } as any);
    const layer = view.addLayer({ type: "3d-tiles", source,
      model: { color: new Color().setHex(0x39404a), metalness: 0, roughness: 1,
        lit: true, castShadow: false, receiveShadow: false } } as any);
    buildingLayers.push(layer);
    layer.on("featureUpdated", (params: any) => {
      diagnostics.tiles[index].featureSets++;
      const ev = params?.evaluator ?? params;
      if (!ev?.evaluate) return;
      try { ev.evaluate(styleFeature); }
      catch (error) { recordError(`評価エラー(${tile.name}): ${error}`); }
      report();
    });
  }

  function setMode(next: "lod" | "normal") {
    if (mode === next) return;
    mode = next;
    diagnostics.mode = next;
    document.getElementById("mLod")!.setAttribute("aria-pressed", String(next === "lod"));
    document.getElementById("mNormal")!.setAttribute("aria-pressed", String(next === "normal"));
    for (const l of buildingLayers) {
      try { l.forceUpdate(); } catch { /* best effort, as in main.ts */ }
    }
    report();
  }
  document.getElementById("mLod")!.addEventListener("click", () => setMode("lod"));
  document.getElementById("mNormal")!.addEventListener("click", () => setMode("normal"));
  document.getElementById("camReset")!.addEventListener("click", () => {
    view.setCamera({ ...CAM_HOME });
    report();
  });

  // Resource Timing observes SDK/worker fetch completions without replacing fetch.
  const observer = new PerformanceObserver(list => {
    for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
      const tile = diagnostics.tiles.find(t => entry.name.startsWith(t.url.slice(0, t.url.lastIndexOf("/") + 1)));
      if (!tile) continue;
      tile.resourcesCompleted++;
      if (entry.responseStatus >= 400) { tile.httpErrors++; recordError(`HTTP ${entry.responseStatus}: ${entry.name}`); }
    }
    report();
  });
  // bfcache defence (repo practice from the weather page): disconnect on
  // pagehide, re-observe on pageshow; buffered only on the first start so
  // restored entries are not double-counted.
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
    { attribution: "Project PLATEAU 千代田区 (2023) — MLIT", attributionUrl: "https://www.geospatial.jp/ckan/dataset/plateau-13101-chiyoda-ku-2023" },
    { attribution: "Project PLATEAU 新宿区 (2023) — MLIT", attributionUrl: "https://www.geospatial.jp/ckan/dataset/plateau-13104-shinjuku-ku-2023" },
    { attribution: "© Re:Earth Terrain", attributionUrl: "https://terrain.reearth.land/" },
  ]);
  view.setCamera({ ...CAM_HOME });
  diagnostics.initialized = true;
  report();
}
main().catch(recordError);
