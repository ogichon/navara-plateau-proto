import ThreeView, { Color } from "@navaramap/three";
import { DefaultPlugin } from "@navaramap/three-default-plugin";

// GHOST LINES production spike: can the mesh-per-way approach of ghost.ts
// (1,090 PolylineMeshDesc meshes) be replaced by ONE GeoJSON source + ONE
// vector layer, with year-state styling done by the FeatureEvaluator?
// Questions, in order:
//   1. GeoJSON LineStrings floated at +60 m with a glow on a vector layer
//      -> addSource({type:"geojson"}) + addLayer({type:"vector", polyline:
//         {clampToGround:false, height:60, lit:false, emissive, effectIds}}).
//   2. Per-year show/style switching without regeneration
//      -> evaluator returns {show, color, emissive, emissiveIntensity,
//         width} from feature properties (year / yamanote / closure);
//         a year switch only changes a closure variable + layer.forceUpdate().
//   3. Measured cost: addLayer time, evaluation-pass time and callback
//      counts, switch response — comparable to the mesh version's numbers.
// Scene recipe is identical to ghost.ts (dark city, same camera) so the
// two approaches stay comparable. Visual balance is NOT judged here.

const tilesets = [
  { name: "千代田区", url: "https://assets.cms.plateau.reearth.io/assets/db/070026-aa27-431b-8d53-7cc6b03244f8/13101_chiyoda-ku_pref_2023_citygml_1_op_bldg_3dtiles_13101_chiyoda-ku_lod2_no_texture/tileset.json" },
  { name: "中央区", url: "https://assets.cms.plateau.reearth.io/assets/4c/f2436a-e2be-40e2-83da-f1781f36e30b/13102_chuo-ku_pref_2023_citygml_1_op_bldg_3dtiles_13102_chuo-ku_lod2_no_texture/tileset.json" },
];
const LINE_HEIGHT = 60;
const STATES = [1900, 1925, 2025] as const;

const diagnostics = {
  initialized: false, stopped: false, frames: 0, idleObserved: false,
  state: 1925,
  data: { features: 0, fetchMs: 0, bytes: 0, perState: {} as Record<number, number> },
  vector: {
    addLayerMs: 0, featureSetsCreated: 0, featureSetsRemoved: 0,
    featureUpdatedEvents: 0, evalCallbacks: 0, evalErrors: 0, firstEvalError: "",
    firstPassMs: null as number | null, visibleByEvaluator: 0,
  },
  switching: { count: 0, lastMs: null as number | null, evalCallbacks: 0, visibleByEvaluator: 0 },
  tiles: tilesets.map(t => ({ ...t, resourcesCompleted: 0, httpErrors: 0, featureSets: 0 })),
  errors: [] as string[], visualAssessment: "未判定",
};
(window as any).__ghost2 = diagnostics;
const status = document.getElementById("status")!;
const yearLabel = document.getElementById("year")!;
function report() {
  const v = diagnostics.vector, s = diagnostics.switching;
  status.textContent = `${diagnostics.tiles.map(t => `${t.name}: 取得応答${t.resourcesCompleted} / feature更新${t.featureSets} / HTTPエラー${t.httpErrors}`).join("、")}\nベクタレイヤー 追加 ${v.addLayerMs} ms / feature ${diagnostics.data.features} 件（GeoJSON ${diagnostics.data.bytes} B / 取得 ${diagnostics.data.fetchMs} ms）/ featureSet生成 ${v.featureSetsCreated} / 評価 ${v.evalCallbacks} 回 / 評価エラー ${v.evalErrors}${v.firstEvalError ? ` / 初回評価エラー ${v.firstEvalError}` : ""}\n初回評価パス ${v.firstPassMs === null ? "未完了" : `${v.firstPassMs} ms`} / evaluator判定の表示数 ${v.visibleByEvaluator} 本（状態 ${diagnostics.state} 年）/ 状態別 ${STATES.map(y => `${y}:${diagnostics.data.perState[y] ?? 0}`).join(" ")}\n切替 ${s.count} 回 / 直近 ${s.lastMs === null ? "—" : `${s.lastMs} ms`}（評価 ${s.evalCallbacks} 回 / 表示判定 ${s.visibleByEvaluator} 本）\n描画イベント ${diagnostics.frames} / ${diagnostics.stopped ? "停止" : "稼働"} / エラー ${diagnostics.errors.length}${diagnostics.errors.length ? `: ${diagnostics.errors[0]}` : ""}\n取得応答はwindowで観測できた分のみ（Worker内取得は観測外）。表示数はevaluatorが返したshow=trueの件数で、GPU描画成功数ではありません。見た目は未判定。`;
}
function recordError(error: unknown) {
  const message = String(error);
  if (!diagnostics.errors.includes(message)) diagnostics.errors.push(message);
  diagnostics.stopped = true;
  report();
}
window.addEventListener("error", event => recordError(event.message));
window.addEventListener("unhandledrejection", event => recordError(event.reason));

// Same style hierarchy as ghost.ts / the 2D animation: amber network,
// Yamanote a step brighter, the 1925 closure segments near-white + wider.
const STYLE = {
  normal: { color: new Color().setHex(0xff9a3c), intensity: 1.35, width: 3 },
  yamanote: { color: new Color().setHex(0xffc06a), intensity: 1.8, width: 3 },
  closure: { color: new Color().setHex(0xfff1cf), intensity: 2.4, width: 4 },
};

async function main() {
  // Shared state is declared up front (TDZ rule): the evaluator closure and
  // the pass counters below read/mutate these while events stream in.
  let currentYear: number = diagnostics.state;
  let layerStart = 0;
  let passStart = 0;      // performance.now() when the current eval pass began
  let passEval = 0;       // evaluate() callbacks seen in the current pass
  let passVisible = 0;    // of those, how many returned show=true
  let passIsSwitch = false;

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

  // --- Lines: one GeoJSON source + one vector layer ----------------------
  const styleFeature = ({ properties }: any) => {
    const year = Number(properties?.year ?? 9999);
    const style = properties?.closure === true ? STYLE.closure
      : properties?.yamanote === true ? STYLE.yamanote : STYLE.normal;
    const show = year <= currentYear;
    passEval++;
    if (show) passVisible++;
    if (passIsSwitch) {
      diagnostics.switching.evalCallbacks = passEval;
      diagnostics.switching.visibleByEvaluator = passVisible;
      diagnostics.switching.lastMs = Math.round(performance.now() - passStart);
    } else {
      diagnostics.vector.evalCallbacks = passEval;
      diagnostics.vector.visibleByEvaluator = passVisible;
      if (diagnostics.vector.firstPassMs === null && passEval >= diagnostics.data.features)
        diagnostics.vector.firstPassMs = Math.round(performance.now() - layerStart);
    }
    return {
      show, color: style.color, emissive: style.color,
      emissiveIntensity: style.intensity, width: style.width,
    };
  };

  const fetchStart = performance.now();
  const response = await fetch("./ghost-lines.geojson");
  if (!response.ok) throw new Error(`ghost-lines.geojson取得失敗: HTTP ${response.status}`);
  const geojson = await response.json();
  diagnostics.data.fetchMs = Math.round(performance.now() - fetchStart);
  diagnostics.data.features = geojson.features?.length ?? 0;
  diagnostics.data.bytes = JSON.stringify(geojson).length;
  for (const y of STATES)
    diagnostics.data.perState[y] = geojson.features.filter((f: any) => f.properties.year <= y).length;

  const source = view.addSource({ type: "geojson", data: geojson } as any);
  layerStart = performance.now();
  passStart = layerStart;
  const lineLayer = view.addLayer({
    type: "vector", source,
    polyline: {
      color: 0xff9a3c, emissiveColor: 0xff9a3c, emissiveIntensity: 1.35,
      width: 3, maxWidth: 7,
      clampToGround: false, height: LINE_HEIGHT, lit: false,
      castShadow: false, receiveShadow: false,
      effectIds: ["ghost-bloom"],
    },
  } as any);
  diagnostics.vector.addLayerMs = Math.round(performance.now() - layerStart);
  (window as any).__ghost2Layer = lineLayer;

  // Evaluators are kept per featureSetId (bigint) and re-registered whenever
  // the layer reports an update; removed sets are dropped from the map.
  const evaluators = new Map<bigint, any>();
  (window as any).__ghost2Evaluators = evaluators;
  const register = (params: any) => {
    const evaluator = params?.evaluator ?? params;
    if (!evaluator?.evaluate) return;
    if (params?.featureSetId !== undefined) evaluators.set(params.featureSetId, evaluator);
    try {
      evaluator.evaluate(styleFeature);
    } catch (error) {
      diagnostics.vector.evalErrors++;
      if (!diagnostics.vector.firstEvalError) diagnostics.vector.firstEvalError = String(error);
    }
  };
  lineLayer.on("featureCreated", (params: any) => {
    diagnostics.vector.featureSetsCreated++;
    register(params);
    report();
  });
  lineLayer.on("featureUpdated", (params: any) => {
    diagnostics.vector.featureUpdatedEvents++;
    register(params);
  });
  lineLayer.on("featureRemoved", (params: any) => {
    diagnostics.vector.featureSetsRemoved++;
    if (params?.featureSetId !== undefined) evaluators.delete(params.featureSetId);
  });
  lineLayer.forceUpdate();

  function setYear(year: number) {
    currentYear = year;
    diagnostics.state = year;
    yearLabel.textContent = String(year);
    for (const button of document.querySelectorAll("nav button"))
      button.setAttribute("aria-pressed", String(button.id === `y${year}`));
    diagnostics.switching.count++;
    passIsSwitch = true;
    passStart = performance.now();
    passEval = 0;
    passVisible = 0;
    diagnostics.switching.lastMs = null;
    diagnostics.switching.evalCallbacks = 0;
    diagnostics.switching.visibleByEvaluator = 0;
    lineLayer.forceUpdate();
    view.forceUpdate();
    report();
  }
  for (const year of STATES)
    document.getElementById(`y${year}`)!.addEventListener("click", () => setYear(year));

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
  observer.observe({ type: "resource", buffered: true });
  view.on("postRender", () => { diagnostics.frames++; if (diagnostics.frames % 60 === 1) report(); });
  view.on("idle", () => { diagnostics.idleObserved = true; report(); });
  view.attribution?.add([
    { attribution: "Project PLATEAU 千代田区 (2023) — MLIT", attributionUrl: "https://www.geospatial.jp/ckan/dataset/plateau-13101-chiyoda-ku-2023" },
    { attribution: "Project PLATEAU 中央区 (2023) — MLIT", attributionUrl: "https://www.geospatial.jp/ckan/dataset/plateau-13102-chuo-ku-2023" },
    { attribution: "© Re:Earth Terrain", attributionUrl: "https://terrain.reearth.land/" },
    { attribution: "Railway data © OpenStreetMap contributors (ODbL)", attributionUrl: "https://www.openstreetmap.org/copyright" },
  ]);
  view.setCamera({ lng: 139.7671, lat: 35.6812, distance: 3200, heading: 25, pitch: -48, roll: 0 });
  diagnostics.initialized = true;
  report();
}
main().catch(recordError);
