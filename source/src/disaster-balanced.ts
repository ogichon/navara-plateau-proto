import ThreeView, { Color } from "@navaramap/three";
import { DefaultPlugin } from "@navaramap/three-default-plugin";
import { TileJsonPlugin } from "@navaramap/three-plugins";
import { ToneMappingMode } from "postprocessing";

// DISASTER SHINJUKU【Balanced検証（比較用）】— disaster-shinjuku.ts の複製に
// Balanced プリセットだけを差し替えた比較用ページ。変更点は地形の頂点法線
// ON / Sun の白色化 (applyColor) / Tone Mapping NEUTRAL + 露出 3 の3点のみで、
// データ・切替・凡例などの機能は本ページと同一に保つ。
//
// DISASTER SHINJUKU — Re:Earth production Phase 1 の表示側。
// 新宿区の防災施設4レイヤー (避難所 / AED / 公衆トイレ / 指定緊急避難場所) を
// PLATEAU 新宿区 LOD2 の上に色分け表示する。実装パターンは facilities.ts が正本。
// データの流れ (レイヤーごと):
//   Re:Earth CMS Public API ({model}.geojson) -> 失敗時 public/{model}.geojson
// スタイルは properties.color をそのまま使う。レイヤーごとに表示 ON/OFF 切替。

const CMS_BASE =
  "https://api.cms.reearth.io/api/p/01jhmf1sebvv6wye00zragkjvj/test_aaa";
const TILESET =
  "https://assets.cms.plateau.reearth.io/assets/f0/840fc4-114c-41e4-9a65-67768efd3629/13104_shinjuku-ku_pref_2023_citygml_2_op_bldg_3dtiles_13104_shinjuku-ku_lod2_no_texture/tileset.json";
// 新宿区全域の俯瞰 (facilities の都庁カメラより広域)。
// スマホ (縦長画面) は前回「寄せる」対応で数棟のクローズアップになり、
// 斜め低空でベースマップが引き伸ばされて粗く見えた。縦長では pitch を
// 俯瞰気味 (-75) にし、区全域が収まる距離 (3000) まで引くのが正解。
const IS_NARROW = typeof window !== "undefined" && window.innerWidth < 640;
const CAMERA = { lng: 139.71, lat: 35.705, distance: IS_NARROW ? 3000 : 2200, heading: 0, pitch: IS_NARROW ? -75 : -60, roll: 0 };
const POINT_HEIGHT = 60; // 施設は建物内にあるため、屋根より上へ浮かせて可視化する

// ベースマップは6種を切替可能にする。デフォルトは地理院・淡色地図
// (オーナー指示: 衛星写真にこだわらず淡色系のすっきりしたベースでよい。
// 写真は区全域俯瞰だと粗さが目立ち、白モデルとポイントの色も映えないため)。
// Esri のタイル URL は {z}/{y}/{x} の順 (地理院は {z}/{x}/{y})。
//
// 実装は公式ドキュメント準拠 (2026-11-26 精読で確認):
// - raster-tile ソースに tileSize フィールドは存在しない
//   (@navaramap/three 型定義 RasterTileSourceDescription の項目は
//   url / minZoom / maxZoom / overscaledMaxZoom / tms / type のみ。
//   tileSize は raster-dem 専用で、TileJsonPlugin も raster-dem にだけ
//   渡す)。以前の「Papers 対策: tileSize 512 指定」は無効なフィールド
//   への書き込みで、対策になっていなかった。
// - Re:Earth Papers の Navara 組み込みは TileJsonPlugin 経由が正規の
//   経路 (公式チュートリアル navara.world/docs/three/tutorial/
//   basic-visualization/ と公式サンプル src/official.ts がともに
//   tilejson.addSource({ type: "raster-tile", url: ".../tilejson.json" })
//   で入れている)。生タイル URL を view.addSource に直接渡す方式は
//   ドキュメントのどこにもなく、Papers が描画できなかった主因の疑い。
// - レイヤーは追加順に描画され、terrain の後に足した raster は地形に
//   drape される (公式 Terrain Layer / Raster Layer ドキュメント)。
// - Papers の attribution は TileJsonPlugin が TileJSON の値を
//   view.attribution へ自動で積むため、手動では持たない。
// - Papers の「明るい地図」は protomaps-light を使う。papers-light は
//   ほぼ真っ白+薄グレーの道路だけのグレースケール下敷き (ラベルなし)
//   が正常な姿で、シーンの光の下では灰褐色に見え「描画されていない」
//   と誤認されたため選択肢から外した (2026-11-26、タイル実物と
//   実ブラウザの両方で描画自体は確認済み)。
// - Papers 系 TileJSON の maxzoom は 22 で、地理院・Esri (maxZoom 18)
//   と非対称だった。深いズームはサーバー側の新規描画になり表示遅延の
//   一因候補のため、desc 側の maxzoom: 18 で統一する
//   (TileJsonSourceDescriptionBase.maxzoom はドキュメント値より優先
//   される公式フィールド。キーは小文字 maxzoom で、view.addSource 側の
//   maxZoom とは綴りが違う)。
type BasemapDef = {
  key: string;
  label: string;
  kind: "tiles" | "tilejson";
  url: string;
  /** tilejson 種別のみ: TileJSON の maxzoom を上書きする (小文字)。 */
  maxzoom?: number;
  attribution?: { attribution: string; attributionUrl: string };
};
const BASEMAP_DEFS: BasemapDef[] = [
  {
    key: "gsi-pale",
    label: "淡色地図（地理院）",
    kind: "tiles",
    url: "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png",
    attribution: {
      attribution: "地理院タイル（淡色地図）",
      attributionUrl: "https://maps.gsi.go.jp/development/ichiran.html",
    },
  },
  {
    key: "gsi-std",
    label: "標準地図（地理院）",
    kind: "tiles",
    url: "https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png",
    attribution: {
      attribution: "地理院タイル（標準地図）",
      attributionUrl: "https://maps.gsi.go.jp/development/ichiran.html",
    },
  },
  {
    key: "esri",
    label: "衛星（Esri）",
    kind: "tiles",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: {
      attribution: "Esri, Maxar, Earthstar Geographics",
      attributionUrl: "https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9",
    },
  },
  {
    key: "gsi-photo",
    label: "写真（地理院）",
    kind: "tiles",
    url: "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg",
    attribution: {
      attribution: "地理院タイル（全国最新写真）",
      attributionUrl: "https://maps.gsi.go.jp/development/ichiran.html",
    },
  },
  {
    key: "protomaps-light",
    label: "Papers 明るい地図（protomaps）",
    kind: "tilejson",
    url: "https://papers.reearth.land/styles/protomaps-light/tilejson.json",
    maxzoom: 18,
  },
  {
    key: "paint-wash",
    label: "Papers paint-wash（水彩）",
    kind: "tilejson",
    url: "https://papers.reearth.land/styles/paint-wash/tilejson.json",
    maxzoom: 18,
  },
];
const DEFAULT_BASEMAP = BASEMAP_DEFS[0];
const MANUAL_BASEMAPS = BASEMAP_DEFS.filter(d => d.attribution);

type LayerDef = {
  key: string;
  model: string;
  label: string;
  color: string;
  size: number;
};
const LAYER_DEFS: LayerDef[] = [
  { key: "shelters", model: "shelters", label: "避難所", color: "#d64550", size: 13 },
  { key: "aed", model: "aed", label: "AED", color: "#f2a03d", size: 11 },
  { key: "toilets", model: "toilets", label: "公衆トイレ", color: "#2ca58d", size: 11 },
  { key: "emergency_places", model: "emergency_places", label: "指定緊急避難場所", color: "#5a189a", size: 16 },
];

type Props = { name?: string; layer?: string; color?: string };
type Feature = { type: "Feature"; geometry: unknown; properties: Props };
type Collection = { type: "FeatureCollection"; features: Feature[] };

type LayerDiag = {
  label: string;
  sourceKind: "未取得" | "CMS" | "local";
  count: number;
  featuresCreated: number;
  visible: boolean;
  error: string;
};
const diagnostics = {
  initialized: false,
  basemap: DEFAULT_BASEMAP.key,
  layers: {} as Record<string, LayerDiag>,
  errors: [] as string[],
  visualAssessment: "未判定",
};
for (const def of LAYER_DEFS) {
  diagnostics.layers[def.key] = {
    label: def.label, sourceKind: "未取得", count: 0, featuresCreated: 0, visible: true, error: "",
  };
}
(window as any).__disaster = diagnostics;
const statusEl = document.getElementById("status")!;
const layerRows = document.getElementById("layer-rows")!;
const basemapRows = document.getElementById("basemap-rows")!;
function report() {
  const lines = LAYER_DEFS.map(def => {
    const d = diagnostics.layers[def.key];
    const src = d.sourceKind === "CMS" ? "CMS" : d.sourceKind === "local" ? "同梱コピー" : "未取得";
    return `${d.label}: ${src} / ${d.count} 件` + (d.error ? ` (${d.error})` : "");
  });
  // facilities.ts と同じ流儀で、最新のエラーをステータス末尾に出す。
  // 以前は diagnostics.errors に積むだけで画面に出ておらず、ベースマップ
  // 切替の失敗などが無言になっていた。
  const latestError = diagnostics.errors[diagnostics.errors.length - 1];
  statusEl.textContent = lines.join("\n") + (latestError ? `\nエラー: ${latestError}` : "");
}
function recordError(error: unknown) {
  const message = String(error);
  if (!diagnostics.errors.includes(message)) diagnostics.errors.push(message);
  report();
}
window.addEventListener("error", event => recordError(event.message));
window.addEventListener("unhandledrejection", event => recordError(event.reason));

async function loadLayer(def: LayerDef): Promise<Collection> {
  const diag = diagnostics.layers[def.key];
  const cmsUrl = `${CMS_BASE}/${def.model}.geojson`;
  try {
    const res = await fetch(cmsUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as Collection;
    if (!Array.isArray(data.features) || data.features.length === 0)
      throw new Error("features が空");
    diag.sourceKind = "CMS";
    return data;
  } catch {
    const localUrl = `./${def.model}.geojson`;
    const res = await fetch(localUrl);
    if (!res.ok) throw new Error(`ローカルコピー取得失敗: HTTP ${res.status}`);
    const data = (await res.json()) as Collection;
    diag.sourceKind = "local";
    return data;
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
  const tilejson = new TileJsonPlugin();
  view.addPlugin(tilejson);
  // TileJsonPlugin は TileJSON の attribution を view.attribution へ
  // 自動で積む。切替で Papers を外すときに消せるよう、最後に積まれた
  // attribution (HTML 文字列) を控える。
  let papersCreditHtml: string | null = null;
  tilejson.on("loaded", (event: any) => { papersCreditHtml = event.attribution ?? null; });
  (window as any).__view = view;
  await view.init();
  // カメラは init 直後に設定する (修正A)。以前は CMS の4レイヤー取得を
  // すべて終えてから呼んでいたため、CMS が遅い間は意図した構図に
  // 到達しなかった。CMS 取得はカメラ設定の条件にしない。
  view.setCamera(CAMERA as any);
  const scene = plugin.addDefaultPhotorealScene();
  // Balanced プリセット: 地形の陰影 (立体感) を残したまま、ベースマップの
  // 灰褐色の染まりを消すための複合レシピ。診断ページ papers-debug の
  // 7構成比較 (輝度数値つき) で成立を確認済み (2026-11-27):
  //   対象構成の平均輝度 172.9 / 標準偏差 15.2 で染まりなし・陰影維持。
  // 要素は (a) Sun の白色化 (下記)、(b) Tone Mapping を NEUTRAL に変更 +
  // 露出 3 (下記)、(c) 地形の頂点法線 ON (地形ソース側で設定)。
  //
  // (a) Sun の白色化: 既定では太陽光の色は大気散乱から計算される暖色で、
  // これが地形面に drape されたベースマップを褐色に染める成分になる。
  // applyColor: true で大気由来の色計算をやめ、指定色 (純白) を直接使う
  // (@navaramap/three-default-descs の SunLightOptions.applyColor、
  // 既定 false。color の更新型は Omit<..., "color"> & { color?: Color }
  // で @navaramap/three の Color が正規形。CSM にも指定色が反映される
  // 実装を v0.2.1 同梱ソースで確認済み)。castShadow は本ページ従来の
  // 指定と競合しないよう、同じ update に統合している。
  scene.sun.update({ sun: { castShadow: true, applyColor: true, color: new Color().setHex(0xffffff) } } as any);
  // (b) Tone Mapping は OFF にせず NEUTRAL に変更し、露出を 3 に上げる。
  // 既定の AGX は明部を圧縮して白系ベースマップのコントラストを落とす
  // 一方、パス自体を切ると (現行 Analytical) 地形の陰影表現まで痩せる。
  // NEUTRAL は色調を保ったまま露出だけを効かせるモードで、露出 3 は
  // 太陽光の拡散反射が 1/π に割られる暗さをほぼ打ち消す値
  // (公式 lighting.md の「明るいタイルで約3」の目安とも一致)。
  // mode の更新は scene.toneMapping.update({ toneMapping: { mode } })
  // が正規の口 (ToneMappingUpdate 型・onUpdateConfig 実装で確認)。
  // 露出は view.toneMappingExposure (renderer へ委譲する get/set) で
  // シーン生成後に設定する。
  scene.toneMapping.update({ toneMapping: { mode: ToneMappingMode.NEUTRAL } } as any);
  view.toneMappingExposure = 3;
  try {
    view.addEffect({
      id: "disaster-bloom",
      selectiveBloom: { strength: 0.85, radius: 0.6, threshold: 0.55, smoothing: 0.2 },
    } as any);
  } catch (error) {
    console.warn("bloom unavailable", error);
  }

  // Balanced プリセット (c): 地形の頂点法線は ON に戻す。
  // 現行 Analytical では法線 OFF で染まりを消したが、地形自体の起伏の
  // 陰影も一緒に消えた。Balanced では法線を残し、染まりの側を Sun の
  // 白色化 (applyColor) と NEUTRAL + 露出 3 で打ち消す (上記 (a)(b))。
  // 診断ページ papers-debug の比較では、この組み合わせで地形の陰影を
  // 維持したまま染まりが消えることを輝度数値つきで確認済み。
  const terrain = view.addSource({
    type: "quantized-mesh",
    url: "https://terrain.reearth.land/cesium-mesh/ellipsoid/{z}/{x}/{y}.terrain",
    maxZoom: 18, requestVertexNormals: true, requestWaterMask: true,
  } as any);
  view.addLayer({ type: "terrain", source: terrain, terrain: { castShadow: true, receiveShadow: true } } as any);
  // ベースマップは「アクティブな1枚だけ」を保持する (handle.delete() は
  // シーンから除去しリソースを破棄する公式 API。@navaramap/three 型定義の
  // BaseHandle 参照)。
  // 旧方式 (raster を重ねて update({ visible }) で出し分ける) は実ブラウザ
  // 検証で壊れていた: 生成直後の非表示化は効くが、一度表示したレイヤーの
  // 非表示化が効かず、最初の切替以降は画面が変わらなかった (2026-11-26)。
  // 切替の順序は「新しいソースとレイヤーを用意できてから、旧レイヤー/
  // ソースを delete() する」。以前は旧を先に消してから await で新ソースを
  // 生成していたため、生成が失敗・遅延すると無地のまま建物や点まで
  // 巻き込んで壊れ、淡色地図へ戻しても復旧しなかった (paint-wash 切替で
  // 実証、2026-11-26)。新方式では生成に失敗しても旧ベースマップが残る。
  // Papers は TileJsonPlugin.addSource (非同期) で作るため、切替が
  // 重なった場合は連番で古い完了を捨てる (生成済みソースは delete して
  // 返し、実際に表示へ切り替わった場合だけ true を返す)。切替後に
  // view.forceUpdate() で再描画を促す。
  let activeBasemap: { def: BasemapDef; source: any; layer: any } | null = null;
  let switchSeq = 0;
  let pendingBasemapKey: string | null = null;
  const showBasemap = async (def: BasemapDef): Promise<boolean> => {
    const seq = ++switchSeq;
    pendingBasemapKey = def.key;
    const prev = activeBasemap;
    const creditBefore = papersCreditHtml;
    try {
      const source = def.kind === "tilejson"
        ? await tilejson.addSource({
            type: "raster-tile", url: def.url,
            // TileJSON の maxzoom (22) を desc 側で 18 に上書きする。
            // 未指定のエントリでは渡さず、ドキュメント値がそのまま
            // 使われる (型定義: "Overrides the document's maxzoom
            // when set")。
            ...(def.maxzoom != null ? { maxzoom: def.maxzoom } : {}),
          } as any)
        : view.addSource({ type: "raster-tile", url: def.url, maxZoom: 18 } as any);
      if (seq !== switchSeq) {
        // 後から来た切替が勝った。このソースと、その途中で積まれた
        // Papers クレジットは残さず、クレジットの控えを表示中のものへ戻す。
        source.delete();
        if (papersCreditHtml !== creditBefore) {
          if (papersCreditHtml) {
            view.attribution?.remove([{ attributionHtml: papersCreditHtml } as any]);
          }
          papersCreditHtml = creditBefore;
        }
        return false;
      }
      let layer: any;
      try {
        layer = view.addLayer({ type: "raster", source } as any);
      } catch (error) {
        source.delete();
        throw error;
      }
      activeBasemap = { def, source, layer };
      // 新レイヤーが出てから旧レイヤー/ソースと旧 Papers クレジットを
      // 片付ける。tilejson への切替では新しいクレジットが papersCreditHtml
      // に入っているので、旧分と異なる場合だけ旧分を消す。tilejson 以外へ
      // の切替では旧クレジットを消して控えをクリアする。
      if (prev) {
        prev.layer.delete();
        prev.source.delete();
      }
      if (def.kind === "tilejson") {
        if (creditBefore && creditBefore !== papersCreditHtml) {
          view.attribution?.remove([{ attributionHtml: creditBefore } as any]);
        }
      } else if (creditBefore) {
        view.attribution?.remove([{ attributionHtml: creditBefore } as any]);
        papersCreditHtml = null;
      }
      view.forceUpdate();
      return true;
    } catch (error) {
      // 生成に失敗した。旧ベースマップは表示されたまま残っている。
      // 生成途中で積まれた新しい Papers クレジットだけを戻す。
      if (papersCreditHtml !== creditBefore) {
        if (papersCreditHtml) {
          view.attribution?.remove([{ attributionHtml: papersCreditHtml } as any]);
        }
        papersCreditHtml = creditBefore;
      }
      throw error;
    } finally {
      if (seq === switchSeq) pendingBasemapKey = null;
    }
  };
  await showBasemap(DEFAULT_BASEMAP);
  const basemapRadios = new Map<string, HTMLInputElement>();
  const selectBasemap = (key: string) => {
    const selected = BASEMAP_DEFS.find(d => d.key === key) ?? DEFAULT_BASEMAP;
    if (activeBasemap?.def.key === selected.key) {
      // 表示中のものを選び直した。別の切替が進行中なら連番を進めて
      // 無効化し、表示中のものを最終状態にする (進行中の生成は完了時に
      // 破棄される)。
      if (pendingBasemapKey !== null && pendingBasemapKey !== selected.key) {
        switchSeq++;
        pendingBasemapKey = null;
      }
      return;
    }
    if (pendingBasemapKey === selected.key) return; // 同じ切替が進行中
    showBasemap(selected).then(applied => {
      if (!applied) return; // 後の切替に負けた。この選択では何もしない
      diagnostics.basemap = selected.key;
      // attribution は選択中のベースマップ分だけに入れ替える
      // (Papers 分は TileJsonPlugin が自動で積むので手動対象外)。
      // 実際に表示が切り替わったタイミングで入れ替えるため、切替に
      // 失敗しても表示中の地図とクレジットが食い違わない。
      view.attribution?.remove(MANUAL_BASEMAPS.map(d => d.attribution) as any);
      if (selected.attribution) view.attribution?.add([selected.attribution] as any);
      report();
    }).catch(error => {
      // 切替に失敗した。旧ベースマップは表示されたままなので、ラジオと
      // diagnostics を表示中のものへ戻し、失敗をステータスへ出す。
      recordError(`ベースマップ切替に失敗 (${selected.label}): ${error}`);
      const current = activeBasemap?.def ?? DEFAULT_BASEMAP;
      diagnostics.basemap = current.key;
      const radio = basemapRadios.get(current.key);
      if (radio) radio.checked = true;
    });
  };
  basemapRows.innerHTML = "";
  for (const def of BASEMAP_DEFS) {
    const row = document.createElement("div");
    row.className = "row";
    const labelEl = document.createElement("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "basemap";
    radio.checked = def.key === DEFAULT_BASEMAP.key;
    basemapRadios.set(def.key, radio);
    radio.addEventListener("change", () => { if (radio.checked) selectBasemap(def.key); });
    const nameEl = document.createElement("span");
    nameEl.textContent = def.label;
    labelEl.append(radio, nameEl);
    row.append(labelEl);
    basemapRows.append(row);
  }
  const buildings = view.addSource({ type: "3d-tiles", url: TILESET } as any);
  view.addLayer({
    type: "3d-tiles", source: buildings,
    model: { color: new Color().setHex(0xffffff), metalness: 0, roughness: 1 },
  } as any);

  // --- 防災施設レイヤー ---------------------------------------------------
  // 色分けは facilities.ts / underwater.ts 実績のパターン: featureUpdated で
  // evaluator に properties.color を返させる。
  const styleFeature = ({ properties }: any) => {
    const raw = typeof properties?.color === "string" ? properties.color : "#ffffff";
    const hex = Number.parseInt(raw.replace("#", ""), 16);
    const c = new Color().setHex(Number.isFinite(hex) ? hex : 0xffffff);
    return { color: c, emissive: c, emissiveIntensity: 0.35, opacity: 1 };
  };

  layerRows.innerHTML = "";
  // CMS の4レイヤーは並列に取得する (修正A)。以前は逐次 await で、
  // 1件の遅延が後続すべての表示を遅らせていた。取得順に依存しない
  // よう、結果を受けてからレイヤー生成と UI 構築を定義順に行う。
  const loadedLayers = await Promise.all(LAYER_DEFS.map(async def => {
    try {
      return { def, data: await loadLayer(def), error: null as unknown };
    } catch (error) {
      return { def, data: null as Collection | null, error };
    }
  }));
  for (const { def, data, error } of loadedLayers) {
    const diag = diagnostics.layers[def.key];
    if (!data) {
      diag.error = String(error);
      recordError(`${def.label}: ${error}`);
      continue;
    }
    diag.count = data.features.length;
    const source = view.addSource({ type: "geojson", data } as any);
    const pointConfig = {
      color: 0xffffff, size: def.size, sizeInMeters: false,
      clampToGround: false, height: POINT_HEIGHT, declutter: false,
      emissiveColor: 0xffffff, emissiveIntensity: 0.35,
      effectIds: ["disaster-bloom"],
    };
    const layer = view.addLayer({
      type: "vector", source, point: pointConfig,
    } as any);
    // 表示/非表示は FeatureEvaluator の show で切り替える (レイヤー単位の
    // 可変状態を evaluator が読む)。show は EvaluatableMaterialProperty の
    // 正規プロパティで、評価結果は batch data texture に書かれてシェーダと
    // declutter が消費する (@navaramap/three src: evaluations/
    // FeatureEvaluator.ts の applyEvaluatedValues →
    // InstancedSpriteMesh.setFeatureShowByBatchIndex)。
    // 過去2方式が失敗した理由:
    //  (1) update({ visible }) — Layer に存在しないフィールドで無言で無効。
    //  (2) layer.update({ point: { ...point, show } }) — Layer.update は
    //      WASM コアへ description を転送するだけで、JS 側に既存メッシュへの
    //      伝播処理は無い (src/layer.ts)。material.show が描画へ届くのは
    //      コアが RenderableFeatureChangedEvent を返したときだけ
    //      (src/event/features/point.ts → InstancedSpriteMesh._update) で、
    //      静的 GeoJSON の material だけの変更でそれが発火するかは WASM
    //      バイナリからは裏が取れず、実ブラウザでも反映されなかった
    //      (2026-11-26 検証)。evaluator 経路は JS 実装だけで完結し、
    //      layer.forceUpdate() → 描画ループの _processFeatureUpdates →
    //      featureUpdated 発火、まで同梱ソースで追える。
    const visibility = { on: true };
    layer.on("featureCreated", () => { diag.featuresCreated++; });
    layer.on("featureUpdated", (event: any) => (event.evaluator ?? event).evaluate(
      (info: any) => ({ ...styleFeature(info), show: visibility.on }),
    ));
    layer.forceUpdate();

    // 凡例 + 表示切替 UI (レイヤーごと)
    const row = document.createElement("div");
    row.className = "row";
    const labelEl = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = true;
    checkbox.addEventListener("change", () => {
      diag.visible = checkbox.checked;
      // 状態を差し替えて再評価させる。layer.forceUpdate() が次フレームの
      // featureUpdated を予約し、evaluator が show を全フィーチャへ適用
      // する。view.forceUpdate() は再描画そのものの促し (第1ラウンドで
      // layer 側だけでは描画へ伝わらない可能性が残ったための併用)。
      visibility.on = checkbox.checked;
      layer.forceUpdate();
      view.forceUpdate();
    });
    const sw = document.createElement("span");
    sw.className = "sw";
    sw.style.background = def.color;
    const nameEl = document.createElement("span");
    nameEl.textContent = def.label;
    labelEl.append(checkbox, sw, nameEl);
    const countEl = document.createElement("span");
    countEl.className = "count";
    countEl.textContent = String(diag.count);
    const srcEl = document.createElement("span");
    srcEl.className = "src";
    srcEl.textContent = diag.sourceKind === "CMS" ? "CMS" : "同梱";
    row.append(labelEl, srcEl, countEl);
    layerRows.append(row);
    report();
  }

  view.attribution?.add([
    { attribution: "3D City Model (Project PLATEAU) Shinjuku Ward (FY2023) - MLIT", attributionUrl: "https://www.geospatial.jp/ckan/dataset/plateau-13104-shinjuku-ku-2023" },
    { attribution: "© Re:Earth Terrain", attributionUrl: "https://terrain.reearth.land/" },
    DEFAULT_BASEMAP.attribution,
    { attribution: "新宿区オープンデータ（CC BY）" },
  ] as any);
  diagnostics.initialized = true;
  report();
}
main().catch(recordError);
