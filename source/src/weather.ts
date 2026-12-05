import ThreeView, {
  Color,
  MeshDesc,
  type MeshConfig,
  type MeshUpdate,
  type ViewContext,
} from "@navaramap/three";
import { DefaultPlugin } from "@navaramap/three-default-plugin";
import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from "three";

// WEATHER OVERLAY spike: ECMWF ecCharts WMS over the PLATEAU city.
// Questions, in order:
//   1. Does Navara's raster-tile URL template substitute MapLibre's
//      {bbox-epsg-3857} placeholder (what a WMS tile layer needs)?
//      -> Primary route: raster-tile source with the verbatim MapLibre
//         snippet URL. The engine's actual requests are observed below via
//         fetch interception + PerformanceObserver, and the verdict is
//         derived from those URLs, never assumed.
//   2. If not, can a single GetMap image be pasted as a bounded overlay?
//      -> Fallback route: a custom MeshDesc — a WGS84-grid plane in the
//         geodetic (West-Up-North) tangent frame at the bbox centre, each
//         vertex projected through ECEF->ENU so the sheet hugs the
//         ellipsoid, textured with one GetMap PNG for the whole bbox.
// Fallback order note: an intermediate option — a custom URL *function*
// for the raster-tile source — does not exist in this SDK (the source
// description exposes `url` as a plain string only), so route 2 is next.

// ---------------------------------------------------------------- WMS setup
const WMS_BASE =
  "https://eccharts.ecmwf.int/wms/?token=public&service=WMS&version=1.3.0&request=GetMap" +
  "&styles=&format=image/png&transparent=true&crs=EPSG:3857";
const LAYER_LABELS: Record<string, string> = {
  t850_public: "850hPa気温",
  msl_public: "海面更正気圧",
  ws850_public: "850hPa風速",
};
// Valid times verified against the live service (6-hourly steps exist for
// 2026-11-30T00:00:00Z .. 2026-12-15); these three are the UI's steps.
const STEP_TIMES = [
  "2026-12-06T00:00:00Z",
  "2026-12-07T00:00:00Z",
  "2026-12-08T00:00:00Z",
] as const;
// Fallback overlay extent (the GetMap image covers exactly this bbox).
const OVERLAY_EXTENT = { west: 138.9, south: 35.0, east: 140.5, north: 36.3 };
const OVERLAY_LIFT_M = 30; // above the ellipsoid, clear of the photo drape

const wmsTileUrl = (layer: string, time: string) =>
  `${WMS_BASE}&layers=${layer}&width=256&height=256&bbox={bbox-epsg-3857}&time=${time}`;

const WEBMERCATOR_R = 6378137;
const mercX = (lng: number) => (WEBMERCATOR_R * lng * Math.PI) / 180;
const mercY = (lat: number) =>
  WEBMERCATOR_R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const wmsImageUrl = (layer: string, time: string) => {
  const bbox = [
    mercX(OVERLAY_EXTENT.west),
    mercY(OVERLAY_EXTENT.south),
    mercX(OVERLAY_EXTENT.east),
    mercY(OVERLAY_EXTENT.north),
  ]
    .map((v) => v.toFixed(1))
    .join(",");
  return `${WMS_BASE}&layers=${layer}&width=1024&height=1024&bbox=${bbox}&time=${time}`;
};

// ------------------------------------------------------------- diagnostics
const tilesets = [
  { name: "千代田区", url: "https://assets.cms.plateau.reearth.io/assets/db/070026-aa27-431b-8d53-7cc6b03244f8/13101_chiyoda-ku_pref_2023_citygml_1_op_bldg_3dtiles_13101_chiyoda-ku_lod2_no_texture/tileset.json" },
  { name: "中央区", url: "https://assets.cms.plateau.reearth.io/assets/4c/f2436a-e2be-40e2-83da-f1781f36e30b/13102_chuo-ku_pref_2023_citygml_1_op_bldg_3dtiles_13102_chuo-ku_lod2_no_texture/tileset.json" },
];
const diagnostics = {
  route: "未判定（主経路の実リクエスト観測待ち）",
  layer: "t850_public" as string,
  time: STEP_TIMES[0] as string,
  opacity: 0.65,
  // Primary route observation (window-side only; see the caveat in report()).
  wmsTile: {
    observedRequests: 0,
    firstUrls: [] as string[],
    literalPlaceholder: false, // a request URL still contained {bbox-epsg-3857}
    substitutedBbox: false, // a request URL carried a numeric bbox
    httpErrors: 0,
    engineTileStates: null as number | null, // getRasterTileStates probe
  },
  // window.fetch interception (main thread only — worker fetches bypass it).
  fetchIntercept: { wmsResponses: 0, pngResponses: 0, xmlErrors: 0, firstXml: "" },
  overlay: {
    enabled: false,
    textureLoaded: false,
    textureError: "",
    currentUrl: "",
  },
  tiles: tilesets.map((t) => ({ ...t, resourcesCompleted: 0, httpErrors: 0, featureSets: 0 })),
  frames: 0,
  errors: [] as string[],
  visualAssessment: "未判定",
};
(window as any).__weather = diagnostics;

const statusEl = document.getElementById("status")!;
function report() {
  const w = diagnostics.wmsTile;
  statusEl.textContent =
    `経路判定: ${diagnostics.route}\n` +
    `主経路WMSタイル: 観測リクエスト ${w.observedRequests} / 数値bbox置換 ${w.substitutedBbox ? "あり" : "なし"} / placeholder残留 ${w.literalPlaceholder ? "あり" : "なし"} / HTTPエラー ${w.httpErrors} / エンジン内タイル状態 ${w.engineTileStates ?? "取得不可"}\n` +
    (w.firstUrls.length ? `主経路の実リクエスト例: ${w.firstUrls[0]}\n` : "") +
    `fetch傍受: WMS応答 ${diagnostics.fetchIntercept.wmsResponses}（PNG ${diagnostics.fetchIntercept.pngResponses} / XML例外 ${diagnostics.fetchIntercept.xmlErrors}）\n` +
    `代替オーバーレイ: ${diagnostics.overlay.enabled ? "表示中" : "非表示"} / テクスチャ ${diagnostics.overlay.textureLoaded ? "読込完了" : diagnostics.overlay.textureError ? `失敗: ${diagnostics.overlay.textureError}` : "読込前・読込中"}\n` +
    `現在: レイヤー ${diagnostics.layer}（${LAYER_LABELS[diagnostics.layer] ?? "OFF"}）/ TIME ${diagnostics.time} / 不透明度 ${Math.round(diagnostics.opacity * 100)}%\n` +
    `${diagnostics.tiles.map((t) => `${t.name}: 取得応答${t.resourcesCompleted} / feature更新${t.featureSets} / HTTPエラー${t.httpErrors}`).join("、")}\n` +
    `描画イベント ${diagnostics.frames} / エラー ${diagnostics.errors.length}${diagnostics.errors.length ? `: ${diagnostics.errors[0]}` : ""}\n` +
    `注意: 取得観測は window で見えた分のみ。エンジンが Worker 内で取得するリクエストは fetch 傍受・Resource Timing のどちらにも載らない場合がある。見た目は未判定。`;
}
function recordError(error: unknown) {
  const message = String(error);
  if (!diagnostics.errors.includes(message)) diagnostics.errors.push(message);
  report();
}
window.addEventListener("error", (event) => recordError(event.message));
window.addEventListener("unhandledrejection", (event) => recordError(event.reason));

// fetch interception: installed before the view exists so any main-thread
// WMS request the engine makes is counted, and the WMS failure mode
// (HTTP 200 + text/xml ServiceExceptionReport) is detected by content type.
const originalFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const response = await originalFetch(input, init);
  try {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("eccharts.ecmwf.int")) {
      diagnostics.fetchIntercept.wmsResponses++;
      const type = response.headers.get("content-type") ?? "";
      if (type.includes("text/xml")) {
        diagnostics.fetchIntercept.xmlErrors++;
        if (!diagnostics.fetchIntercept.firstXml) {
          const text = await response.clone().text();
          diagnostics.fetchIntercept.firstXml = text.slice(0, 200);
        }
      } else if (type.includes("image/png")) {
        diagnostics.fetchIntercept.pngResponses++;
      }
      report();
    }
  } catch {
    /* observation is best-effort; the response is returned untouched */
  }
  return response;
};

// ------------------------------------------------------- page lifecycle
// bfcache freeze defence (the repo-wide practice): every timer and
// observer this page owns is started and stopped through this single
// registry, so pagehide silences them all and pageshow resumes them.
// The running flag guards against double registration on restore.
type LifecycleTask = { start: () => void; stop: () => void };
const lifecycleTasks: LifecycleTask[] = [];
let lifecycleRunning = true; // tasks start on registration during load
function registerLifecycleTask(task: LifecycleTask) {
  lifecycleTasks.push(task);
  if (lifecycleRunning) task.start();
}
function startLifecycle() {
  if (lifecycleRunning) return;
  lifecycleRunning = true;
  for (const task of lifecycleTasks) task.start();
}
function stopLifecycle() {
  if (!lifecycleRunning) return;
  lifecycleRunning = false;
  for (const task of lifecycleTasks) task.stop();
}
window.addEventListener("pagehide", stopLifecycle);
window.addEventListener("pageshow", startLifecycle);

// Resource Timing: observes engine tile fetches that surface in the page's
// timeline (the GHOST LINES spike used the same channel for 3D Tiles).
const classifyWmsUrl = (name: string) => {
  if (!name.includes("eccharts.ecmwf.int")) return;
  if (/bbox=(\{|%7B)bbox-epsg-3857/i.test(name)) diagnostics.wmsTile.literalPlaceholder = true;
  if (/bbox=-?\d/.test(name)) diagnostics.wmsTile.substitutedBbox = true;
  if (name.includes("width=256")) {
    diagnostics.wmsTile.observedRequests++;
    if (diagnostics.wmsTile.firstUrls.length < 3) diagnostics.wmsTile.firstUrls.push(name);
  }
};
const resourceObserver = new PerformanceObserver((list) => {
  for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
    if (entry.name.includes("eccharts.ecmwf.int")) {
      classifyWmsUrl(entry.name);
      if (entry.responseStatus >= 400) diagnostics.wmsTile.httpErrors++;
    }
    const tile = diagnostics.tiles.find((t) =>
      entry.name.startsWith(t.url.slice(0, t.url.lastIndexOf("/") + 1)),
    );
    if (tile) {
      tile.resourcesCompleted++;
      if (entry.responseStatus >= 400) tile.httpErrors++;
    }
  }
  report();
});
let resourceObserverStarted = false;
registerLifecycleTask({
  start: () => {
    // buffered only on the first start: re-observing with buffered:true
    // after a bfcache restore would re-deliver old entries and
    // double-count them.
    resourceObserver.observe({ type: "resource", buffered: !resourceObserverStarted });
    resourceObserverStarted = true;
  },
  stop: () => resourceObserver.disconnect(),
});

// --------------------------------------- fallback: bounded image overlay
// Geodetic grid sheet in the West-Up-North tangent frame at the extent
// centre: local X = west, Y = up, Z = north. Each grid vertex is placed by
// exact ECEF -> ENU conversion, so the sheet follows ellipsoid curvature
// (a flat tangent plane would float ~390 m too high at the corners).
const WGS84_A = 6378137;
const WGS84_E2 = 0.00669437999014; // first eccentricity squared
type Vec3 = [number, number, number];
const ecefOf = (lngDeg: number, latDeg: number): Vec3 => {
  const lng = (lngDeg * Math.PI) / 180;
  const lat = (latDeg * Math.PI) / 180;
  const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * Math.sin(lat) ** 2);
  return [
    n * Math.cos(lat) * Math.cos(lng),
    n * Math.cos(lat) * Math.sin(lng),
    n * (1 - WGS84_E2) * Math.sin(lat),
  ];
};
function buildOverlayGeometry(segments = 48): BufferGeometry {
  const { west, south, east, north } = OVERLAY_EXTENT;
  const clng = (west + east) / 2;
  const clat = (south + north) / 2;
  const c = ecefOf(clng, clat);
  const clngR = (clng * Math.PI) / 180;
  const clatR = (clat * Math.PI) / 180;
  const eastAxis: Vec3 = [-Math.sin(clngR), Math.cos(clngR), 0];
  const northAxis: Vec3 = [
    -Math.sin(clatR) * Math.cos(clngR),
    -Math.sin(clatR) * Math.sin(clngR),
    Math.cos(clatR),
  ];
  const upAxis: Vec3 = [
    Math.cos(clatR) * Math.cos(clngR),
    Math.cos(clatR) * Math.sin(clngR),
    Math.sin(clatR),
  ];
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const x0 = mercX(west);
  const x1 = mercX(east);
  const y0 = mercY(south);
  const y1 = mercY(north);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let iy = 0; iy <= segments; iy++) {
    const lat = south + ((north - south) * iy) / segments;
    for (let ix = 0; ix <= segments; ix++) {
      const lng = west + ((east - west) * ix) / segments;
      const p = ecefOf(lng, lat);
      const d: Vec3 = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      // WUN frame: X = -east, Y = up (+ lift), Z = north.
      positions.push(-dot(d, eastAxis), dot(d, upAxis) + OVERLAY_LIFT_M, dot(d, northAxis));
      // The GetMap image is a linear EPSG:3857 raster over the extent, so
      // UVs are Mercator fractions (v = 1 at the north edge, matching the
      // image's top row under three.js flipY).
      uvs.push((mercX(lng) - x0) / (x1 - x0), (mercY(lat) - y0) / (y1 - y0));
    }
  }
  const row = segments + 1;
  for (let iy = 0; iy < segments; iy++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = iy * row + ix;
      const b = a + 1;
      const cc = a + row;
      const dd = cc + 1;
      indices.push(a, b, cc, b, dd, cc);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

type WeatherOverlayDescription = {
  weatherOverlay?: { imageUrl?: string; opacity?: number };
};
type WeatherOverlayConfig = MeshConfig & WeatherOverlayDescription;
type WeatherOverlayUpdate = MeshUpdate & WeatherOverlayDescription;

class WeatherOverlayDesc extends MeshDesc<
  WeatherOverlayConfig,
  WeatherOverlayUpdate,
  Mesh<BufferGeometry, MeshBasicMaterial>
> {
  private overlayConfig: WeatherOverlayConfig;
  private material: MeshBasicMaterial | null = null;
  private loadedUrl = "";
  private loader = new TextureLoader();

  constructor(view: ThreeView, ctx: ViewContext, config: WeatherOverlayConfig) {
    super(view, ctx, config);
    this.overlayConfig = config;
    this.loader.setCrossOrigin("anonymous");
  }

  protected override getPassKey() {
    return "transparent" as const;
  }

  createMesh() {
    const cfg = this.overlayConfig.weatherOverlay ?? {};
    this.material = new MeshBasicMaterial({
      transparent: true,
      opacity: cfg.opacity ?? diagnostics.opacity,
      depthWrite: false,
      side: DoubleSide,
    });
    const mesh = new Mesh(buildOverlayGeometry(), this.material);
    mesh.renderOrder = 10;
    mesh.frustumCulled = false;
    if (cfg.imageUrl) this.loadTexture(cfg.imageUrl);
    return mesh;
  }

  private loadTexture(url: string) {
    this.loadedUrl = url;
    diagnostics.overlay.currentUrl = url;
    diagnostics.overlay.textureLoaded = false;
    diagnostics.overlay.textureError = "";
    report();
    this.loader.load(
      url,
      (texture: Texture) => {
        if (this.loadedUrl !== url || !this.material) return;
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = 4;
        this.material.map = texture;
        this.material.needsUpdate = true;
        diagnostics.overlay.textureLoaded = true;
        (this as any).requestUpdate?.();
        report();
      },
      undefined,
      (error: unknown) => {
        if (this.loadedUrl !== url) return;
        diagnostics.overlay.textureError = String(error);
        recordError(`オーバーレイ画像の取得失敗: ${error}`);
      },
    );
  }

  override onUpdateConfig(updates: WeatherOverlayUpdate): void {
    const next = updates.weatherOverlay;
    if (next && this.material) {
      if (next.opacity !== undefined) this.material.opacity = next.opacity;
      if (next.imageUrl !== undefined && next.imageUrl !== this.loadedUrl)
        this.loadTexture(next.imageUrl);
    }
    super.onUpdateConfig(updates);
  }
}

// ------------------------------------------------------------------- main
const state = {
  layer: "t850_public" as string, // "" = OFF
  timeIndex: 0,
  opacity: 0.65,
  overlayOn: false,
};

async function main() {
  const container = document.getElementById("app")!;
  const view = new ThreeView<Record<string, never>>({
    container,
    shadow: true,
    atmosphere: { date: new Date("2026-11-05T12:00:00+09:00") }, // 昼 12:00 JST (index と同じ昼レシピ)
  } as any);
  (window as any).__view = view;
  const defaultPlugin = new DefaultPlugin();
  view.addPlugin(defaultPlugin);
  view.registerMesh("weatherOverlay", WeatherOverlayDesc);
  await view.init();

  const photoreal = defaultPlugin.addDefaultPhotorealScene();
  photoreal.sun.update({ sun: { castShadow: true } } as any);
  view.addLight({
    ambient: { intensity: 0, color: new Color().setHex(0x93a7cc) },
  } as any);
  try {
    view.addEffect({ clouds: { coverage: 0.45, lightShafts: true, haze: true } } as any);
  } catch (e) {
    console.warn("clouds unavailable", e);
  }
  try {
    view.addEffect({
      selectiveBloom: { strength: 0.85, radius: 0.6, threshold: 0.55, smoothing: 0.2 },
    } as any);
  } catch (e) {
    console.warn("selective bloom unavailable", e);
  }

  const terrainSource = view.addSource({
    type: "quantized-mesh",
    url: "https://terrain.reearth.land/cesium-mesh/ellipsoid/{z}/{x}/{y}.terrain",
    maxZoom: 18,
    requestVertexNormals: true,
    requestWaterMask: true,
  } as any);
  view.addLayer({
    type: "terrain",
    source: terrainSource,
    terrain: { castShadow: true, receiveShadow: true },
  } as any);

  const photoSource = view.addSource({
    type: "raster-tile",
    url: "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg",
    maxZoom: 18,
  } as any);
  view.addLayer({ type: "raster", source: photoSource } as any);

  for (const [index, tile] of tilesets.entries()) {
    const source = view.addSource({ type: "3d-tiles", url: tile.url } as any);
    const layer = view.addLayer({
      type: "3d-tiles",
      source,
      model: { color: new Color().setHex(0xffffff), metalness: 0, roughness: 1 },
    } as any);
    layer.on("featureUpdated", () => {
      diagnostics.tiles[index].featureSets++;
      report();
    });
  }

  // ---- primary route: WMS as a raster-tile source ---------------------
  let wmsSource: any = null;
  let wmsLayer: any = null;
  const applyPrimary = () => {
    try {
      wmsLayer?.delete();
    } catch { /* best effort */ }
    try {
      wmsSource?.delete();
    } catch { /* best effort */ }
    wmsLayer = null;
    wmsSource = null;
    if (!state.layer) return;
    wmsSource = view.addSource({
      type: "raster-tile",
      url: wmsTileUrl(state.layer, STEP_TIMES[state.timeIndex]),
      maxZoom: 12,
    } as any);
    wmsLayer = view.addLayer({
      type: "raster",
      source: wmsSource,
      raster: { opacity: state.opacity },
    } as any);
  };

  // ---- fallback route: bounded GetMap image overlay -------------------
  let overlayHandle: any = null;
  const ensureOverlay = () => {
    if (overlayHandle) return;
    overlayHandle = view.addMesh({
      geodetic: {
        lng: (OVERLAY_EXTENT.west + OVERLAY_EXTENT.east) / 2,
        lat: (OVERLAY_EXTENT.south + OVERLAY_EXTENT.north) / 2,
        height: 0,
      },
      lit: false,
      visible: false,
      weatherOverlay: {
        imageUrl: wmsImageUrl(state.layer || "t850_public", STEP_TIMES[state.timeIndex]),
        opacity: state.opacity,
      },
    } as any);
  };
  const overlayToggleButton = document.getElementById("overlayToggle")!;
  const setOverlay = (on: boolean) => {
    state.overlayOn = on;
    diagnostics.overlay.enabled = on;
    if (on) ensureOverlay();
    overlayHandle?.update({
      visible: on,
      weatherOverlay: {
        imageUrl: wmsImageUrl(state.layer || "t850_public", STEP_TIMES[state.timeIndex]),
        opacity: state.opacity,
      },
    } as any);
    overlayToggleButton.textContent = `単一画像オーバーレイ: ${on ? "ON" : "OFF"}`;
    view.forceUpdate();
    report();
  };
  overlayToggleButton.addEventListener("click", () => setOverlay(!state.overlayOn));

  // ---- UI wiring -------------------------------------------------------
  const syncDiagnostics = () => {
    diagnostics.layer = state.layer;
    diagnostics.time = STEP_TIMES[state.timeIndex];
    diagnostics.opacity = state.opacity;
  };
  const applyWeatherSelection = () => {
    syncDiagnostics();
    applyPrimary();
    if (overlayHandle) {
      overlayHandle.update({
        visible: state.overlayOn && !!state.layer,
        weatherOverlay: {
          imageUrl: wmsImageUrl(state.layer || "t850_public", STEP_TIMES[state.timeIndex]),
          opacity: state.opacity,
        },
      } as any);
    }
    view.forceUpdate();
    report();
  };
  document.querySelectorAll("button[data-wlayer]").forEach((b) => {
    b.addEventListener("click", () => {
      const value = (b as HTMLElement).dataset.wlayer!;
      state.layer = value === "off" ? "" : value;
      document
        .querySelectorAll("button[data-wlayer]")
        .forEach((x) => x.classList.toggle("active", x === b));
      if (!state.layer && state.overlayOn) setOverlay(false);
      applyWeatherSelection();
    });
  });
  document.querySelectorAll("button[data-wtime]").forEach((b) => {
    b.addEventListener("click", () => {
      state.timeIndex = Number((b as HTMLElement).dataset.wtime);
      document
        .querySelectorAll("button[data-wtime]")
        .forEach((x) => x.classList.toggle("active", x === b));
      applyWeatherSelection();
    });
  });
  const opacityInput = document.getElementById("opacity") as HTMLInputElement;
  const opacityVal = document.getElementById("opacityVal")!;
  opacityInput.addEventListener("input", () => {
    state.opacity = Number(opacityInput.value) / 100;
    opacityVal.textContent = `${opacityInput.value}%`;
    try {
      wmsLayer?.update({ raster: { opacity: state.opacity } } as any);
    } catch { /* best effort */ }
    overlayHandle?.update({ weatherOverlay: { opacity: state.opacity } } as any);
    syncDiagnostics();
    view.forceUpdate();
    report();
  });

  view.attribution?.add([
    { attribution: "Map data: © 2026 ECMWF, CC BY 4.0", attributionUrl: "https://creativecommons.org/licenses/by/4.0/" },
    { attribution: "3D City Model (Project PLATEAU) Chiyoda/Chuo Ward (FY2023) - MLIT", attributionUrl: "https://www.geospatial.jp/ckan/dataset/plateau-13101-chiyoda-ku-2023" },
    { attribution: "© Re:Earth Terrain", attributionUrl: "https://terrain.reearth.land/" },
    { attribution: "地理院タイル（全国最新写真）", attributionUrl: "https://maps.gsi.go.jp/development/ichiran.html" },
  ] as any);

  view.setCamera({ lng: 139.7671, lat: 35.6812, distance: 6000, heading: 55, pitch: -52, roll: 0 } as any);
  view.on("postRender", () => {
    diagnostics.frames++;
    if (diagnostics.frames % 60 === 1) report();
  });

  syncDiagnostics();
  applyPrimary();
  report();

  // Engine-internal probe: how many raster tile states does the engine
  // hold for the WMS layer? (Independent of window-side observation.)
  let probeInterval: ReturnType<typeof setInterval> | null = null;
  registerLifecycleTask({
    start: () => {
      if (probeInterval !== null) return;
      probeInterval = setInterval(() => {
        try {
          const states = (view as any).getRasterTileStates?.((wmsLayer as any)?.id);
          if (Array.isArray(states)) {
            diagnostics.wmsTile.engineTileStates = states.length;
            report();
          }
        } catch { /* probe is best-effort */ }
      }, 3000);
    },
    stop: () => {
      if (probeInterval === null) return;
      clearInterval(probeInterval);
      probeInterval = null;
    },
  });

  // Route verdict from observed evidence, 9 s after the primary layer is
  // live. A literal placeholder in a real request URL is decisive proof
  // the template was NOT substituted; a numeric bbox is proof it was.
  // No observation at all stays "未判定" (worker-side fetches are
  // invisible from the window) and both routes remain available.
  let verdictTimer: ReturnType<typeof setTimeout> | null = null;
  let verdictDelivered = false;
  registerLifecycleTask({
    start: () => {
      // One-shot: re-armed on pageshow only if it has not fired yet, so
      // a bfcache freeze before the deadline delays the verdict instead
      // of losing it (the observations it reads survive in diagnostics).
      if (verdictDelivered || verdictTimer !== null) return;
      verdictTimer = setTimeout(() => {
        verdictTimer = null;
        verdictDelivered = true;
        const w = diagnostics.wmsTile;
        if (w.literalPlaceholder) {
          diagnostics.route =
            "代替経路（単一画像オーバーレイ）に確定 — 主経路の実リクエストに {bbox-epsg-3857} が placeholder のまま残留して送信されるため、WMS は XML 例外を返す（XML 例外自体は curl で実測済み）";
          try {
            wmsLayer?.delete();
            wmsSource?.delete();
          } catch { /* best effort */ }
          wmsLayer = null;
          wmsSource = null;
          if (state.layer) setOverlay(true);
        } else if (w.substitutedBbox) {
          diagnostics.route = "主経路（WMSタイル）で表示 — 数値 bbox への置換を実リクエストで観測";
        } else {
          diagnostics.route =
            "未判定 — window から WMS リクエストを観測できず（Worker 内取得の可能性）。主経路・代替経路の両方を手動で切替可能";
        }
        report();
      }, 9000);
    },
    stop: () => {
      if (verdictTimer === null) return;
      clearTimeout(verdictTimer);
      verdictTimer = null;
    },
  });
}

main().catch(recordError);
