import ThreeView, { Color } from "@navaramap/three";
import { DefaultPlugin } from "@navaramap/three-default-plugin";

// FACILITIES — Re:Earth production 貫通テスト (pilot-001) の表示側。
// 西新宿・都庁周辺の施設ポイント (OSM, 487件) を PLATEAU 新宿区 LOD2 の上に
// カテゴリ色分けで重ねる。データの流れ:
//   Re:Earth CMS Public API (items.geojson) -> 失敗時 public/facilities.geojson
// スタイルは properties.color をそのまま使う (凡例もデータから動的生成)。

const CMS_URL =
  "https://api.cms.reearth.io/api/p/01jhmf1sebvv6wye00zragkjvj/test_aaa/facilities.geojson";
const LOCAL_URL = "./facilities.geojson";
const TILESET =
  "https://assets.cms.plateau.reearth.io/assets/f0/840fc4-114c-41e4-9a65-67768efd3629/13104_shinjuku-ku_pref_2023_citygml_2_op_bldg_3dtiles_13104_shinjuku-ku_lod2_no_texture/tileset.json";
const CAMERA = { lng: 139.6917, lat: 35.6896, distance: 560, heading: 40, pitch: -46, roll: 0 };
const POINT_HEIGHT = 60; // 施設は建物内にあるため、屋根より上へ浮かせて可視化する

type FacilityProps = { name?: string; amenity?: string; category?: string; color?: string; osm_id?: number };
type FacilityFeature = { type: "Feature"; geometry: unknown; properties: FacilityProps };
type FacilityCollection = { type: "FeatureCollection"; features: FacilityFeature[] };

const diagnostics = {
  initialized: false,
  sourceKind: "未取得",
  sourceUrl: "",
  count: 0,
  featuresCreated: 0,
  errors: [] as string[],
  visualAssessment: "未判定",
};
(window as any).__facilities = diagnostics;
const statusEl = document.getElementById("status")!;
const legendRows = document.getElementById("legend-rows")!;
function report() {
  statusEl.textContent =
    `データ: ${diagnostics.sourceKind} / ${diagnostics.count} 件` +
    (diagnostics.featuresCreated ? ` / 描画feature生成 ${diagnostics.featuresCreated}` : "") +
    (diagnostics.errors.length ? `\nエラー: ${diagnostics.errors[0]}` : "") +
    `\n見た目は未判定（目視確認は実Chromeで）`;
}
function recordError(error: unknown) {
  const message = String(error);
  if (!diagnostics.errors.includes(message)) diagnostics.errors.push(message);
  report();
}
window.addEventListener("error", event => recordError(event.message));
window.addEventListener("unhandledrejection", event => recordError(event.reason));

async function loadFacilities(): Promise<FacilityCollection> {
  try {
    const res = await fetch(CMS_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as FacilityCollection;
    if (!Array.isArray(data.features) || data.features.length === 0)
      throw new Error("features が空");
    diagnostics.sourceKind = "Re:Earth CMS (Public API)";
    diagnostics.sourceUrl = CMS_URL;
    return data;
  } catch {
    const res = await fetch(LOCAL_URL);
    if (!res.ok) throw new Error(`ローカルコピー取得失敗: HTTP ${res.status}`);
    const data = (await res.json()) as FacilityCollection;
    diagnostics.sourceKind = "同梱ローカルコピー (CMS取得失敗のため)";
    diagnostics.sourceUrl = LOCAL_URL;
    return data;
  }
}

function buildLegend(data: FacilityCollection) {
  // 色 -> カテゴリ の対応をデータから生成する。同じカテゴリでも色が複数ある
  // (公共: 郵便局/警察/消防) ため、キーは色で、件数つきで列挙する。
  const byColor = new Map<string, { category: string; count: number }>();
  for (const f of data.features) {
    const color = f.properties.color ?? "#ffffff";
    const category = f.properties.category ?? "その他";
    const entry = byColor.get(color) ?? { category, count: 0 };
    entry.count++;
    byColor.set(color, entry);
  }
  legendRows.innerHTML = "";
  for (const [color, { category, count }] of [...byColor.entries()].sort((a, b) => b[1].count - a[1].count)) {
    const row = document.createElement("div");
    row.className = "row";
    const sw = document.createElement("span");
    sw.className = "sw";
    sw.style.background = color;
    const label = document.createElement("span");
    label.textContent = category;
    const countEl = document.createElement("span");
    countEl.className = "count";
    countEl.textContent = String(count);
    row.append(sw, label, countEl);
    legendRows.append(row);
  }
}

async function main() {
  const view = new ThreeView({
    container: document.getElementById("app")!,
    shadow: true,
    atmosphere: { date: new Date("2026-11-26T13:00:00+09:00") },
  } as any);
  const plugin = new DefaultPlugin();
  view.addPlugin(plugin);
  (window as any).__view = view;
  await view.init();
  const scene = plugin.addDefaultPhotorealScene();
  scene.sun.update({ sun: { castShadow: true } } as any);
  try {
    view.addEffect({
      id: "facilities-bloom",
      selectiveBloom: { strength: 0.85, radius: 0.6, threshold: 0.55, smoothing: 0.2 },
    } as any);
  } catch (error) {
    console.warn("bloom unavailable", error);
  }

  const terrain = view.addSource({
    type: "quantized-mesh",
    url: "https://terrain.reearth.land/cesium-mesh/ellipsoid/{z}/{x}/{y}.terrain",
    maxZoom: 18, requestVertexNormals: true, requestWaterMask: true,
  } as any);
  view.addLayer({ type: "terrain", source: terrain, terrain: { castShadow: true, receiveShadow: true } } as any);
  const photo = view.addSource({
    type: "raster-tile",
    url: "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg", maxZoom: 18,
  } as any);
  view.addLayer({ type: "raster", source: photo } as any);
  const buildings = view.addSource({ type: "3d-tiles", url: TILESET } as any);
  view.addLayer({
    type: "3d-tiles", source: buildings,
    model: { color: new Color().setHex(0xffffff), metalness: 0, roughness: 1 },
  } as any);

  // --- Facilities ---------------------------------------------------------
  const data = await loadFacilities();
  diagnostics.count = data.features.length;
  buildLegend(data);
  const source = view.addSource({ type: "geojson", data } as any);
  const layer = view.addLayer({
    type: "vector", source,
    point: {
      color: 0xffffff, size: 11, sizeInMeters: false,
      clampToGround: false, height: POINT_HEIGHT, declutter: false,
      emissiveColor: 0xffffff, emissiveIntensity: 0.35,
      effectIds: ["facilities-bloom"],
    },
  } as any);
  // 色分けは underwater.ts 実績のパターン: featureUpdated で evaluator に
  // properties.color を返させる。
  const styleFeature = ({ properties }: any) => {
    const raw = typeof properties?.color === "string" ? properties.color : "#ffffff";
    const hex = Number.parseInt(raw.replace("#", ""), 16);
    const c = new Color().setHex(Number.isFinite(hex) ? hex : 0xffffff);
    return { color: c, emissive: c, emissiveIntensity: 0.35, opacity: 1 };
  };
  layer.on("featureCreated", () => { diagnostics.featuresCreated++; });
  layer.on("featureUpdated", (event: any) => (event.evaluator ?? event).evaluate(styleFeature));
  layer.forceUpdate();

  view.attribution?.add([
    { attribution: "3D City Model (Project PLATEAU) Shinjuku Ward (FY2023) - MLIT", attributionUrl: "https://www.geospatial.jp/ckan/dataset/plateau-13104-shinjuku-ku-2023" },
    { attribution: "© Re:Earth Terrain", attributionUrl: "https://terrain.reearth.land/" },
    { attribution: "地理院タイル（全国最新写真）", attributionUrl: "https://maps.gsi.go.jp/development/ichiran.html" },
    { attribution: "© OpenStreetMap contributors", attributionUrl: "https://www.openstreetmap.org/copyright" },
  ] as any);
  view.setCamera(CAMERA as any);
  diagnostics.initialized = true;
  report();
}
main().catch(recordError);
