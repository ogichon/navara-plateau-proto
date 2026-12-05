import ThreeView, { Color } from "@navaramap/three";
import { DefaultPlugin } from "@navaramap/three-default-plugin";
import { TileJsonPlugin } from "@navaramap/three-plugins";
import { ToneMappingMode } from "postprocessing";

// PAPERS DEBUG — Navara × Re:Earth Papers 表示問題の診断専用ページ。
// 目的は「タイル取得・デコード・描画のどの段階で失敗しているか」を
// 目視ではなくリクエストログで切り分けること (外部レビュー Phase 1/2)。
//
// 構成は URL クエリ ?config= で段階的に切り替える:
//   minimal   : Navara + Papers light のみ (terrain / 建物なし)
//   wash      : Navara + Papers paint-wash のみ
//   terrain   : minimal + Re:Earth Terrain (法線あり)
//   terrain-nn: terrain と同じだが requestVertexNormals: false (法線なし)
//   scene     : terrain + Photoreal Scene (DefaultPlugin + bloom)
//   scene-nn  : scene と同じだが requestVertexNormals: false (法線なし)
//   scene-noinsc: scene と同じだが Aerial Perspective の inscatter だけ OFF
//   scene-noap  : scene と同じだが Aerial Perspective 自体を無効化
//   scene-notm  : scene と同じだが Tone Mapping のパスだけを無効化 (AP 既定)
//   scene-noap-notm: scene と同じだが AP 全体 OFF + Tone Mapping OFF
//   scene-neutral: scene と同じだが Tone Mapping のモードを NEUTRAL に変更
//   scene-nn-noinsc: scene-nn (法線 OFF) + Aerial Perspective の inscatter だけ OFF
//   scene-sunpi : scene (法線 ON) だが Sun の intensity を Math.PI に変更
//   scene-nn-notm: scene-nn (法線 OFF) + Tone Mapping のパスだけを無効化
//   scene-litfalse: scene (法線 ON) だが view.lit = false (前方ライティング停止)
//   scene-summer: scene (法線 ON) のまま日時だけ夏至の正午に変更
//   scene-terrainlit: scene (法線 ON) + terrain.lit: false + Tone Mapping OFF
//   scene-expo3 : scene (法線 ON) のまま view.toneMappingExposure = 3
//   scene-probe0: scene (法線 ON) のまま SkyLightProbe の intensity を 0 に
//   scene-whitesun: scene (法線 ON) だが Sun を白色 (applyColor: true +
//     color 純白) に変更 (大気散乱由来の太陽色を使わない)
//   scene-whitesun-notm: scene-whitesun + Tone Mapping OFF
//   scene-whitesun-noap-notm: scene-whitesun + AP 全体 OFF + Tone Mapping OFF
//   plateau   : scene + PLATEAU 新宿区 LOD2
//   full      : plateau + disaster-shinjuku と同じベースマップ切替 UI
// 法線 A/B (terrain-nn / scene-nn) は Navara Issue #826 系の
// 「Terrain 上のドレープが法線・ライティングで白飛びする」仮説の切り分け用。
// requestVertexNormals は QuantizedMeshSourceDescription の正規フィールド
// (@navaramap/three 型定義に boolean | undefined の getter/setter 明記)。
// disaster-shinjuku.ts の地形ソースも同じ指定 (true) を使っている。
// AP A/B (scene-noinsc / scene-noap) は「Photoreal Scene を足すと地面全体に
// 灰褐色の霞がかかる」現象について、発生源を Aerial Perspective に
// 絞れるかを切り分ける用。操作 API は v0.2.1 実装の棚卸しで確認済み:
//   - addDefaultPhotorealScene() の戻り値に aerialPerspective:
//     EffectHandle<AerialPerspectiveEffectDesc> がある
//     (@navaramap/three-default-plugin の型定義)。
//   - 個別フラグの変更は handle.update({ aerialPerspective: {...} })
//     (AerialPerspectiveUpdate = { aerialPerspective?:
//     Omit<AerialPerspectiveOptions, "enabled"> } が
//     @navaramap/three-default-descs の型定義。inscatter はその正規
//     フィールド。src/awakening.ts に transmittance での適用実績あり)。
//   - 無効化は BaseHandle.visible = false を使う (@navaramap/three の
//     BaseHandle に get/set visible が明記された正規の表示切替。
//     delete() も存在するが、可逆な visible を選んだ)。
// TM A/B (scene-notm / scene-noap-notm / scene-neutral) は、AP を切っても
// 残った灰褐色のヴェールが Tone Mapping (既定 AGX) 由来かどうかを
// 切り分ける用。操作 API は v0.2.1 の型定義・実装で確認済み:
//   - addDefaultPhotorealScene() の戻り値に toneMapping:
//     EffectHandle<ToneMappingEffectDesc> がある
//     (@navaramap/three-default-plugin の型定義)。
//   - 無効化は BaseHandle.visible = false (AP と同じ口)。
//     ToneMappingEffectDesc.createPass が enabled: config.visible ?? true
//     でパスを生成するため、visible がそのままパスの有効/無効になる。
//   - モード変更は handle.update({ toneMapping: { mode } })
//     (ToneMappingUpdate = { toneMapping?:
//     Omit<ToneMappingOptions, "enabled"> } が
//     @navaramap/three-default-descs の型定義で、onUpdateConfig が
//     mode を instance へ適用する実装)。
//   - ToneMappingMode は postprocessing の列挙 (この repo の直接依存)。
//     既定モードは AGX (DEFAULT_TONE_MAPPING_OPTIONS)、NEUTRAL は
//     Khronos の Neutral tone mapping。@navaramap/three-default-descs
//     からも re-export されている。
// 残差 A/B (scene-nn-noinsc / scene-sunpi) は、法線 OFF でヴェールが消えた
// 後の残り (scene-nn は terrain-nn より道路コントラストが低く白く飛ぶ) と、
// 法線 ON のまま直せるかどうかの切り分け用:
//   - scene-nn-noinsc: 法線 OFF の上に inscatter も切る (操作は scene-noinsc
//     と同じ handle.update)。法線 OFF + inscatter OFF で道路コントラストが
//     terrain-nn 並みに戻るかを見る。
//   - scene-sunpi: 法線 ON のまま Sun の intensity を 1 → Math.PI に上げる。
//     公式 navara-usage の lighting.md に「大気・トーンマッピングなしでは
//     intensity: 1 は暗く、Math.PI を使う (Lambert BRDF の 1/π)」とあり、
//     ライティング側の調整だけで灰褐色の染まりが消えるか (立体感を残せるか)
//     を見る。intensity は SunLightOptions の正規フィールド
//     (@navaramap/three-default-descs の型定義で intensity?: number、
//     既定 1 を確認)。更新は scene.sun.update({ sun: { intensity } })
//     (disaster-shinjuku.ts に castShadow での適用実績あり)。
// 第5弾 A/B (scene-nn-notm / scene-litfalse) は、残差の切り分けの続き:
//   - scene-nn-notm: 法線 OFF でヴェールは消えたが scene 構成では道路
//     コントラストが白く飛ぶ残差があり、inscatter OFF では回復しなかった。
//     残る候補として Tone Mapping (AGX の明部圧縮) が道路コントラストの
//     洗い流しの主因かを見る。操作は scene-notm と同じ TM handle の
//     visible=false (土台が scene-nn である点だけが違う)。
//   - scene-litfalse: 法線 ON のまま Sun intensity を上げても染まりは
//     消えなかったため、次に前方ライティング自体を止める。view.lit は
//     @navaramap/three の ThreeView の正規プロパティ (型定義に
//     get/set lit があり「Scene-level default of the lit material option.
//     false makes every material without an explicit lit output plain
//     albedo ... Toggling recompiles the affected shaders once.
//     @defaultValue true」と明記)。実装 (dist の JS) でも setter は
//     viewContext._setLit → renderPass.setLit と forceUpdate を呼ぶ
//     動的なもので、init 専用ではない。ただし明示的に lit を持つ
//     マテリアルには効かない (地形マテリアルが明示 lit を持つかは
//     同梱物からは未確認)。設定はシーン生成後・地形追加前に行う。
// 第6弾 A/B (scene-summer / scene-terrainlit / scene-expo3 /
// scene-probe0) は、残った仮説と Balanced 候補の切り分け用:
//   - scene-summer: 「染まりは冬の午後の低い太陽光 (高度約30°・大気を
//     長く通る暖色光) そのものではないか」という仮説の検証。日時は
//     View 初期化オプションの atmosphere.date で設定している
//     (disaster-shinjuku.ts と同じ経路。setSolarTime / setDateAt は
//     このページでは使っていない)。config ごとに渡す日時を
//     切り替える (SCENE_DATE_ISO)。既存構成は従来どおり
//     2026-11-26T13:00:00+09:00、本構成だけ 2026-06-21T12:00:00+09:00。
//   - scene-terrainlit: 地形レイヤー単位で lit: false にし、法線と
//     Shadow G-buffer を残したまま地形だけライティングを止める。
//     TerrainMaterial の lit は @navaramap/three の型定義に正規
//     フィールドとして明記され、「false のとき material は plain
//     albedo を出力し、法線と shadow G-buffer への書き込みは維持
//     される」というドキュメントコメント付き。terrain: {...} への
//     ネストも TerrainSourceLayerDescription の型と一致する。
//     あわせて Tone Mapping も OFF にする (操作は scene-notm と同じ)。
//     view.lit は true のまま (scene-litfalse との違い)。
//   - scene-expo3: Tone Mapping は ON (AGX) のまま、露出だけ上げる。
//     view.toneMappingExposure は @navaramap/three の ThreeView の
//     get/set プロパティ (renderer へ委譲)。シーン生成後に 3 を
//     設定し、読み戻し値もログに出す。
//   - scene-probe0: SkyLightProbe の intensity を 0 にし、大気由来の
//     環境光が染まりの主因かを見る。戻り値に skyLightProbe:
//     LightHandle<SkyLightProbeDesc> がある (@navaramap/three-
//     default-plugin の型定義)。更新形は SkyLightProbeUpdate =
//     LightUpdate & { skyLightProbe?: SkyLightProbeOptions }、
//     SkyLightProbeOptions = { intensity?: number }
//     (@navaramap/three-default-descs の型定義)。読み戻しは handle に
//     公開 getter が無いため、handle.ref 経由で内部 instance の
//     intensity を防御的に読む (読めなければその旨をログに出す)。
// 第7弾 A/B (scene-whitesun / scene-whitesun-notm /
// scene-whitesun-noap-notm) は、「染まりの本体は Sun の直接光
// (大気散乱由来の暖色)」という絞り込みを受けた検証用:
//   - Sun には applyColor という正式設定があり、true にすると
//     大気散乱から計算される太陽光の色ではなく指定色を直接使う
//     (暖色の直接光を取り除きながら、方向性のある陰影を残せるか)。
//     API の裏取り (v0.2.1 同梱ソースで確認):
//       * SunLightOptions に color?: Color (three の Color) と
//         applyColor?: boolean (既定 false、「Whether to apply the
//         color directly or use atmospheric scattering calculations」)
//         が含まれる (@navaramap/three-default-descs の
//         src/lights/sunLight.ts)。
//       * 更新型 SunLightUpdate の Description は
//         sun?: Omit<SunLightOptions, "color"> & { color?: Color }
//         で、こちらの Color は @navaramap/three の Color
//         (src/lights/SunLightDesc.ts。「Color can be specified as
//         a number (hex value) or Navara Color instance」とコメント
//         があるが、型は Color で、onUpdateConfig は
//         updates.sun.color.raw を instance に渡すため、Navara
//         Color インスタンスが正規の形)。
//       * onUpdateConfig は applyColor も処理する
//         (instance.applyColor へ代入)。instance 側の setter は
//         transmittanceTexture を切り離し、options.color を
//         raw と CSM の両方へ反映する (sunLight.ts の
//         set applyColor / set color)。つまり CSM にも指定色が
//         反映される。
//       * 1 回の update で color と applyColor を同時に渡してよい
//         (onUpdateConfig は config へ Object.assign した上で
//         color → applyColor の順に instance へ適用する)。
//   - scene-whitesun: Sun の applyColor/color だけを変更
//     (castShadow は既定 true のまま触らない)。
//   - scene-whitesun-notm: 上記 + Tone Mapping OFF (操作は
//     scene-notm と同じ TM handle の visible=false)。
//   - scene-whitesun-noap-notm: 上記 + Aerial Perspective 全体 OFF
//     (操作は scene-noap と同じ AP handle の visible=false)。
//   - 日時・カメラ・Sun intensity は既定のまま (scene と同一条件)。
//   - 読み戻しは handle に公開 getter が無いため、probe0 と同じく
//     handle.ref 経由で内部 instance の applyColor / color を
//     防御的に読む (読めなければその旨をログに出す)。
// 第8弾 A/B (scene-recipe / scene-neutral-expo3 /
// scene-neutral-expo3-whitesun) は、染まりを「1/π の暗さ × 太陽光の
// 暖色 × AGX の明部圧縮」の掛け算と整理し直した複合レシピの検証用。
// 1 要因ずつでは消えなかった理由がこの掛け算で説明できる:
//   - scene-sunpi (強さ π) と scene-expo3 (露出 3) は AGX のまま
//   - scene-neutral (NEUTRAL) と scene-notm (TM OFF) は 1/π の暗さが残る
// API の裏取り (v0.2.1 同梱ソースで確認):
//   - addDefaultPhotorealScene の引数は options?: { deferredLighting?:
//     boolean; shadow?: boolean; specular?: boolean }
//     (@navaramap/three-default-plugin src/index.ts)。
//     deferredLighting: true ではプラグインが AP に irradiance: true を
//     付け、view.lit = false を対で設定する (前方パスとの二重
//     ライティング回避。同ファイルの doc コメントと実装で確認)。
//     shadow / specular は AP の lighting terms で、deferredLighting
//     なしでは inert (効かない) と明記されている。
//   - AP の shadow は AerialPerspectiveOptions のフラットなキー
//     (lightingTerms の AerialPerspectiveLightingOptions が
//     AerialPerspectiveOptions に & で合成される。effect.ts /
//     lightingTerms.ts @navaramap/three-default-descs)。既定は
//     shadow: false。更新は inscatter と同じ口:
//     handle.update({ aerialPerspective: { shadow: true } })
//     (AerialPerspectiveUpdate = { aerialPerspective?:
//     Omit<AerialPerspectiveOptions, "enabled"> })。
//     AerialPerspectiveEffectDesc.onUpdateConfig → updateLighting() が
//     config.shadow を effect.shadowTerm へ適用し、有効化時は
//     gbufferRequirementsChanged を emit して shadow attachment を
//     動的に確保する実装 (生成後に切り替えてよい)。
//   - scene-recipe: 生成は { deferredLighting: true } で行い、AP の
//     shadow は生成後に handle update で true にする (生成時
//     オプションにも shadow はあるが、今回は handle 経由の切り替えが
//     効くこと自体も含めて検証する)。あわせて TM を NEUTRAL にし
//     (操作は scene-neutral と同じ)、露出を 3 にする (操作は
//     scene-expo3 と同じ)。deferred では AP がライティングを担う
//     ため、影は AP の shadow term が shadow G-buffer から再適用する
//     経路になる。
//   - scene-neutral-expo3: 前方ライティングのまま (引数なし生成)、
//     NEUTRAL + 露出 3 の複合。
//   - scene-neutral-expo3-whitesun: 上記に Sun 白色化を追加
//     (操作は scene-whitesun と同じ)。
// 輝度の数値化: パネルの「輝度を測る」ボタンで、その時点の canvas
// 全体の平均輝度と標準偏差 (Rec.709、0-255) を [measure] 行として
// ログに出し、window.__lumStats にも貯める。対象は canvas 全体で、
// 道路部分だけの分離はしていない (目視判定の補助指標)。
// WebGL canvas は preserveDrawingBuffer が無いと合成 (compositing)
// 後にバッファが消えるため、view.forceUpdate() の直後の
// requestAnimationFrame (描画と同一フレーム内) で 2D canvas へ
// drawImage して読み出す。全ピクセル 0 等で読み出しに失敗した場合は
// 数値を出さず、失敗したことを [measure] 行に正直に出す。
// カメラは disaster ページの初期構図に揃え、既定では view.init() 直後に
// setCamera する (初期化順序の影響を排除した条件にする)。
// ?order=late を付けると setCamera をベースマップの source/layer 追加の
// 後に実行する (公式サンプル official.ts の順序の再現。初回ロード順序 A/B 用)。
// disaster-shinjuku.ts には一切手を入れず、必要な定数・パターンは
// このファイルに複製している。

const TILESET =
  "https://assets.cms.plateau.reearth.io/assets/f0/840fc4-114c-41e4-9a65-67768efd3629/13104_shinjuku-ku_pref_2023_citygml_2_op_bldg_3dtiles_13104_shinjuku-ku_lod2_no_texture/tileset.json";
const TERRAIN_URL =
  "https://terrain.reearth.land/cesium-mesh/ellipsoid/{z}/{x}/{y}.terrain";
const PAPERS_LIGHT_TILEJSON =
  "https://papers.reearth.land/styles/papers-light/tilejson.json";
const PAPERS_WASH_TILEJSON =
  "https://papers.reearth.land/styles/paint-wash/tilejson.json";

// disaster-shinjuku.ts の CAMERA と同一 (初期構図を揃える)。
const IS_NARROW = typeof window !== "undefined" && window.innerWidth < 640;
const CAMERA = {
  lng: 139.71, lat: 35.705,
  distance: IS_NARROW ? 3000 : 2200,
  heading: 0, pitch: IS_NARROW ? -75 : -60, roll: 0,
};

type ConfigKey =
  | "minimal" | "wash" | "terrain" | "terrain-nn"
  | "scene" | "scene-nn" | "scene-noinsc" | "scene-noap"
  | "scene-notm" | "scene-noap-notm" | "scene-neutral"
  | "scene-nn-noinsc" | "scene-sunpi"
  | "scene-nn-notm" | "scene-litfalse"
  | "scene-summer" | "scene-terrainlit" | "scene-expo3" | "scene-probe0"
  | "scene-whitesun" | "scene-whitesun-notm" | "scene-whitesun-noap-notm"
  | "scene-recipe" | "scene-neutral-expo3" | "scene-neutral-expo3-whitesun"
  | "plateau" | "full";
const CONFIG_DESCS: Record<ConfigKey, string> = {
  minimal: "minimal: Navara + Papers light のみ（terrain・建物なし）",
  wash: "wash: Navara + Papers paint-wash のみ（terrain・建物なし）",
  terrain: "terrain: minimal + Re:Earth Terrain（法線 ON: requestVertexNormals=true）",
  "terrain-nn": "terrain-nn: minimal + Re:Earth Terrain（法線 OFF: requestVertexNormals=false）",
  scene: "scene: terrain + Photoreal Scene（DefaultPlugin + bloom）（法線 ON）",
  "scene-nn": "scene-nn: terrain + Photoreal Scene（DefaultPlugin + bloom）（法線 OFF: requestVertexNormals=false）",
  "scene-noinsc": "scene-noinsc: scene と同じだが Aerial Perspective の inscatter（大気の散乱光の加算）だけを OFF（AP handle.update で適用・他フラグは既定のまま）",
  "scene-noap": "scene-noap: scene と同じだが Aerial Perspective 自体を無効化（AP handle.visible=false・BaseHandle の正規の表示切替）",
  "scene-notm": "scene-notm: scene と同じだが Tone Mapping のパスだけを無効化（TM handle.visible=false）。AP は既定のまま＝霞あり＋TM なしで、TM 単独の寄与を切り分ける",
  "scene-noap-notm": "scene-noap-notm: scene と同じだが Aerial Perspective 全体 OFF（AP handle.visible=false）＋ Tone Mapping OFF（TM handle.visible=false）の両方。AP を切っても残るヴェールが TM 由来かの切り分け",
  "scene-neutral": "scene-neutral: scene と同じだが Tone Mapping のモードを NEUTRAL に変更（TM handle.update で適用・既定は AGX）。AP は既定のまま",
  "scene-nn-noinsc": "scene-nn-noinsc: scene-nn（法線 OFF: requestVertexNormals=false）＋ Aerial Perspective の inscatter だけ OFF（AP handle.update で適用）。法線 OFF＋inscatter OFF で道路コントラストが terrain-nn 並みに戻るかを見る",
  "scene-sunpi": "scene-sunpi: scene（法線 ON）だが Sun の intensity を Math.PI に変更（scene.sun.update で適用・既定は 1）。法線 ON のままライティング側の調整で灰褐色の染まりが消えるか（立体感を残せるか）を見る",
  "scene-nn-notm": "scene-nn-notm: scene-nn（法線 OFF: requestVertexNormals=false）＋ Tone Mapping のパスだけを無効化（TM handle.visible=false・方法は scene-notm と同じ）。AGX の明部圧縮が道路コントラストの洗い流しの主因かを見る",
  "scene-litfalse": "scene-litfalse: scene（法線 ON）のまま view.lit = false を設定（シーン生成後・地形追加前に適用）。前方ライティングを止めることで、法線を残したまま地形面の染まりが消えるかを見る",
  "scene-summer": "scene-summer: scene（法線 ON）のままシーンの日時だけを夏至の正午 2026-06-21T12:00+09:00 に変更（他構成は 2026-11-26T13:00+09:00 固定）。染まりが冬の午後の低い太陽光（高度約30°・暖色）そのものかを見る",
  "scene-terrainlit": "scene-terrainlit: scene（法線 ON）だが terrain レイヤーの lit: false（地形だけライティング無効・法線と Shadow G-buffer は維持される仕様。castShadow / receiveShadow は true のまま）＋ Tone Mapping OFF（TM handle.visible=false）。view.lit は true のまま。地図の視認性と建物から地面への落影が両立するかを見る",
  "scene-expo3": "scene-expo3: scene（法線 ON）のまま Tone Mapping は ON（AGX）で view.toneMappingExposure = 3 を設定（シーン生成後に適用）。露出を上げると染まりが相対的に消えるかを見る",
  "scene-probe0": "scene-probe0: scene（法線 ON）のまま SkyLightProbe の intensity を 0 に変更（scene.skyLightProbe.update で適用）。大気由来の環境光が染まりの主因かを見る",
  "scene-whitesun": "scene-whitesun: scene（法線 ON）だが Sun の色を大気散乱由来から指定色（純白）に切替（scene.sun.update で applyColor: true + color: 0xffffff を適用・castShadow は既定 true のまま）。暖色の直接光を取り除きながら方向性のある陰影を残せるかを見る",
  "scene-whitesun-notm": "scene-whitesun-notm: scene-whitesun（白色 Sun）＋ Tone Mapping OFF（TM handle.visible=false・方法は scene-notm と同じ）。白色 Sun と TM OFF の併用で染まりとコントラストがどうなるかを見る",
  "scene-whitesun-noap-notm": "scene-whitesun-noap-notm: scene-whitesun（白色 Sun）＋ Aerial Perspective 全体 OFF（AP handle.visible=false・方法は scene-noap と同じ）＋ Tone Mapping OFF。白色 Sun に AP OFF も重ねた構成",
  "scene-recipe": "scene-recipe: 公式レシピ。addDefaultPhotorealScene({ deferredLighting: true })（AP が irradiance でライティングを担い、プラグインが view.lit=false を対で設定）＋ AP の shadow を true（handle.update で適用・影を AP 側で shadow G-buffer から再適用）＋ Tone Mapping NEUTRAL ＋ 露出 3。法線 ON のまま 1/π の暗さ・暖色・AGX 圧縮を複合的に打ち消し、地形の陰影と落影を残せるかを見る",
  "scene-neutral-expo3": "scene-neutral-expo3: 前方ライティングのまま（引数なしシーン生成）で Tone Mapping を NEUTRAL に変更 ＋ view.toneMappingExposure = 3。公式レシピから deferredLighting を除いた複合（NEUTRAL＋露出3）で、1/π の暗さと AGX 圧縮を同時に打ち消せるかを見る",
  "scene-neutral-expo3-whitesun": "scene-neutral-expo3-whitesun: scene-neutral-expo3（NEUTRAL＋露出3）＋ Sun 白色化（applyColor: true + color 純白・方法は scene-whitesun と同じ）。暖色の除去も重ねた複合構成",
  plateau: "plateau: scene + PLATEAU 新宿区 LOD2",
  full: "full: plateau + ベースマップ切替 UI（disaster と同じ6種）",
};
const params = new URLSearchParams(location.search);
const configParam = (params.get("config") ?? "minimal") as ConfigKey;
const CONFIG: ConfigKey = (Object.keys(CONFIG_DESCS) as ConfigKey[]).includes(configParam)
  ? configParam
  : "minimal";
const STAGE = {
  terrain: CONFIG !== "minimal" && CONFIG !== "wash",
  scene: CONFIG === "scene" || CONFIG === "scene-nn"
    || CONFIG === "scene-noinsc" || CONFIG === "scene-noap"
    || CONFIG === "scene-notm" || CONFIG === "scene-noap-notm"
    || CONFIG === "scene-neutral"
    || CONFIG === "scene-nn-noinsc" || CONFIG === "scene-sunpi"
    || CONFIG === "scene-nn-notm" || CONFIG === "scene-litfalse"
    || CONFIG === "scene-summer" || CONFIG === "scene-terrainlit"
    || CONFIG === "scene-expo3" || CONFIG === "scene-probe0"
    || CONFIG === "scene-whitesun" || CONFIG === "scene-whitesun-notm"
    || CONFIG === "scene-whitesun-noap-notm"
    || CONFIG === "scene-recipe" || CONFIG === "scene-neutral-expo3"
    || CONFIG === "scene-neutral-expo3-whitesun"
    || CONFIG === "plateau" || CONFIG === "full",
  plateau: CONFIG === "plateau" || CONFIG === "full",
  full: CONFIG === "full",
};
// 地形ソースの法線リクエスト (terrain-nn / scene-nn / scene-nn-noinsc /
// scene-nn-notm のみ false)。それ以外の構成は disaster と同条件の true。
const VERTEX_NORMALS = CONFIG !== "terrain-nn" && CONFIG !== "scene-nn"
  && CONFIG !== "scene-nn-noinsc" && CONFIG !== "scene-nn-notm";
// 初回ロード順序 A/B: ?order=late で setCamera をベースマップ追加後に
// 遅らせる (official.ts の順序再現)。既定は init 直後。
const ORDER_LATE = params.get("order") === "late";

// シーンの日時 (scene 段の View 初期化オプション atmosphere.date に渡す)。
// 既存構成は従来どおり 2026-11-26T13:00+09:00 (11月末・太陽高度約30°)。
// scene-summer だけ夏至の正午に切り替える (日時仮説の A/B)。
const DEFAULT_DATE_ISO = "2026-11-26T13:00:00+09:00";
const SUMMER_DATE_ISO = "2026-06-21T12:00:00+09:00";
const SCENE_DATE_ISO = CONFIG === "scene-summer" ? SUMMER_DATE_ISO : DEFAULT_DATE_ISO;

// ---------------------------------------------------------------------------
// リクエスト計測 (PerformanceObserver / Resource Timing)
// ---------------------------------------------------------------------------
type TileLogEntry = {
  tSec: number;
  category: string;
  url: string;
  durationMs: number;
  transferSize: number;
  encodedBodySize: number;
  responseStatus: number;
  initiatorType: string;
  flags: string[];
};
const tileLog: TileLogEntry[] = [];
(window as any).__tileLog = tileLog;

// 輝度計測の結果置き場 (パネルの「輝度を測る」ボタン)。
// window.__lumStats にも同じ配列を公開する。
type LumStat = {
  config: string;
  tSec: number;
  mean: number;
  std: number;
  width: number;
  height: number;
  samples: number;
};
const lumStats: LumStat[] = [];
(window as any).__lumStats = lumStats;

const logEl = document.getElementById("log") as HTMLTextAreaElement;
const logLines: string[] = [];
function pushLine(line: string) {
  logLines.push(line);
  logEl.value = logLines.join("\n");
  logEl.scrollTop = logEl.scrollHeight;
}
function nowSec() {
  return performance.now() / 1000;
}
function logEvent(message: string) {
  pushLine(`[+${nowSec().toFixed(3).padStart(8)}s] [event] ${message}`);
}

const countTotal = document.getElementById("count-total")!;
const countTimeout = document.getElementById("count-timeout")!;
const countSize0 = document.getElementById("count-size0")!;
let nTimeout = 0;
let nSize0 = 0;

// papers リクエストの「静まり」検出 (取得完了の代理指標)。
// papers への最終リクエスト完了から 3 秒新しいリクエストが無ければ
// [event] を 1 回出す。新しいバーストが始まったら再武装する。
let lastPapersEndMs = 0;
let papersQuietReported = false;

function categorize(url: string): string | null {
  if (url.includes("papers.reearth.land")) return "papers";
  if (url.includes("cyberjapandata.gsi.go.jp")) return "gsi";
  if (url.includes("server.arcgisonline.com")) return "esri";
  if (url.includes("terrain.reearth.land")) return "terrain";
  if (url.includes("assets.cms.plateau.reearth.io")) return "plateau";
  if (url.includes("api.cms.reearth.io")) return "cms";
  return null;
}

function handleResource(entry: PerformanceResourceTiming) {
  const category = categorize(entry.name);
  if (!category) return;
  const durationMs = Math.round(entry.duration);
  const flags: string[] = [];
  // AbortableImageLoader のタイムアウトは 5000ms。取得+デコードが
  // その前後で打ち切られたリクエストを目立たせる。
  if (durationMs >= 4500 && durationMs <= 7000) flags.push("⚠5sタイムアウト疑い");
  if (entry.transferSize === 0) flags.push("transferSize=0");
  const isTileJson = entry.name.includes("tilejson");
  if (isTileJson) flags.push("TileJSON取得");
  const rec: TileLogEntry = {
    tSec: Math.round(entry.startTime) / 1000,
    category,
    url: entry.name,
    durationMs,
    transferSize: entry.transferSize,
    encodedBodySize: entry.encodedBodySize,
    responseStatus: (entry as any).responseStatus ?? 0,
    initiatorType: entry.initiatorType,
    flags,
  };
  tileLog.push(rec);
  if (category === "papers") {
    // リクエスト完了時刻 (responseEnd) を最終活動として記録し、
    // 静まりイベントを再武装する。
    lastPapersEndMs = Math.max(lastPapersEndMs, entry.responseEnd || entry.startTime + entry.duration);
    papersQuietReported = false;
  }
  if (flags.includes("⚠5sタイムアウト疑い")) nTimeout++;
  if (entry.transferSize === 0) nSize0++;
  countTotal.textContent = String(tileLog.length);
  countTimeout.textContent = String(nTimeout);
  countSize0.textContent = String(nSize0);
  const flagText = flags.length ? `  << ${flags.join(" / ")}` : "";
  pushLine(
    `[+${rec.tSec.toFixed(3).padStart(8)}s] ${category.padEnd(7)} ` +
    `${String(durationMs).padStart(6)}ms  transfer=${String(entry.transferSize).padStart(7)}B  ` +
    `status=${rec.responseStatus}  ${entry.name}${flagText}`,
  );
}

try {
  const observer = new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      handleResource(entry as PerformanceResourceTiming);
    }
  });
  observer.observe({ type: "resource", buffered: true });
} catch (error) {
  logEvent(`PerformanceObserver 初期化失敗: ${error}`);
}

window.addEventListener("error", event => logEvent(`window error: ${event.message}`));
window.addEventListener("unhandledrejection", event =>
  logEvent(`unhandledrejection: ${event.reason}`));

// ---------------------------------------------------------------------------
// パネル UI (config リンク / 経過時間 / ボタン)
// ---------------------------------------------------------------------------
document.getElementById("config-desc")!.textContent = CONFIG_DESCS[CONFIG];
const linksEl = document.getElementById("config-links")!;
for (const key of Object.keys(CONFIG_DESCS) as ConfigKey[]) {
  const a = document.createElement("a");
  // order=late の A/B 中はモードを落とさないようクエリを引き継ぐ
  a.href = `?config=${key}${ORDER_LATE ? "&order=late" : ""}`;
  a.textContent = key;
  if (key === CONFIG) a.className = "current";
  linksEl.append(a);
}
const elapsedEl = document.getElementById("elapsed")!;
setInterval(() => {
  elapsedEl.textContent = nowSec().toFixed(1);
  // papers リクエストが 3 秒途絶えたら「静まった」を 1 回だけ出す
  if (
    lastPapersEndMs > 0 && !papersQuietReported &&
    performance.now() - lastPapersEndMs >= 3000
  ) {
    papersQuietReported = true;
    logEvent("タイル要求が静まった（papers 最終リクエスト完了から3秒経過・取得完了の代理指標）");
  }
}, 250);
document.getElementById("copy")!.addEventListener("click", async () => {
  logEl.select();
  try {
    await navigator.clipboard.writeText(logEl.value);
    logEvent("ログをクリップボードへコピーしました");
  } catch {
    document.execCommand("copy");
    logEvent("ログを選択しました（execCommand fallback）");
  }
});

// ---------------------------------------------------------------------------
// ベースマップ定義 (full 用。disaster-shinjuku.ts の BASEMAP_DEFS と同一)
// ---------------------------------------------------------------------------
type BasemapDef = {
  key: string;
  label: string;
  kind: "tiles" | "tilejson";
  url: string;
  attribution?: { attribution: string; attributionUrl: string };
};
const BASEMAP_DEFS: BasemapDef[] = [
  {
    key: "gsi-pale", label: "淡色地図（地理院）", kind: "tiles",
    url: "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png",
    attribution: { attribution: "地理院タイル（淡色地図）", attributionUrl: "https://maps.gsi.go.jp/development/ichiran.html" },
  },
  {
    key: "gsi-std", label: "標準地図（地理院）", kind: "tiles",
    url: "https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png",
    attribution: { attribution: "地理院タイル（標準地図）", attributionUrl: "https://maps.gsi.go.jp/development/ichiran.html" },
  },
  {
    key: "esri", label: "衛星（Esri）", kind: "tiles",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: { attribution: "Esri, Maxar, Earthstar Geographics", attributionUrl: "https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9" },
  },
  {
    key: "gsi-photo", label: "写真（地理院）", kind: "tiles",
    url: "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg",
    attribution: { attribution: "地理院タイル（全国最新写真）", attributionUrl: "https://maps.gsi.go.jp/development/ichiran.html" },
  },
  { key: "papers-light", label: "Papers light（Re:Earth Papers）", kind: "tilejson", url: PAPERS_LIGHT_TILEJSON },
  { key: "paint-wash", label: "Papers paint-wash（水彩）", kind: "tilejson", url: PAPERS_WASH_TILEJSON },
];
const MANUAL_BASEMAPS = BASEMAP_DEFS.filter(d => d.attribution);

// ---------------------------------------------------------------------------
// メイン
// ---------------------------------------------------------------------------
async function main() {
  logEvent(`papers-debug 起動 config=${CONFIG}`);
  logEvent(`UA: ${navigator.userAgent}`);
  logEvent(
    `モード: order=${ORDER_LATE ? "late（setCamera はベースマップ追加の後・official.ts 順序）" : "early（setCamera は init 直後）"}` +
    ` / requestVertexNormals=${VERTEX_NORMALS ? "true" : "false"}`,
  );

  const viewOptions: any = { container: document.getElementById("app")! };
  if (STAGE.scene) {
    // disaster-shinjuku.ts と同じ view オプション (scene 段以降)。
    // 日時は config で切り替える (scene-summer のみ夏至の正午)。
    viewOptions.shadow = true;
    viewOptions.atmosphere = { date: new Date(SCENE_DATE_ISO) };
  }
  const view = new ThreeView(viewOptions);
  (window as any).__view = view;

  // DefaultPlugin は "sun" / "ambient" 等のライト descriptor を登録する
  // (three-default-plugin のコンストラクタが view.registerLight を呼ぶ)。
  // official.ts / main.ts / disaster-shinjuku.ts は全ページ常時追加しており、
  // addLight({ ambient }) はこの登録が前提。scene 段でなくても追加し、
  // Photoreal Scene の生成だけを STAGE.scene で gate する。
  // (登録なしで addLight すると "Unknown light type ... ambient" で落ちる)
  const plugin = new DefaultPlugin();
  view.addPlugin(plugin);
  const tilejson = new TileJsonPlugin();
  view.addPlugin(tilejson);
  let papersCreditHtml: string | null = null;
  tilejson.on("loaded", (event: any) => {
    papersCreditHtml = event.attribution ?? null;
    logEvent(`TileJsonPlugin loaded イベント: ${event?.source?.url ?? "(url不明)"}`);
  });

  await view.init();
  logEvent("view.init() 完了");

  if (STAGE.scene) {
    // 日時の適用記録 (日時仮説 A/B の判定材料)。読み戻しは防御的に行う。
    let readback = "(読み戻し不可)";
    try {
      const d = (view as any).atmosphere?.date;
      if (d instanceof Date && !Number.isNaN(d.getTime())) readback = d.toISOString();
    } catch { /* 読み戻し失敗は記録のみ */ }
    logEvent(
      `日時設定: atmosphere.date = ${SCENE_DATE_ISO} を View 初期化オプションで適用` +
      ` (config=${CONFIG})。読み戻し: ${readback}`,
    );
  }

  if (!STAGE.scene) {
    // official.ts の最小構成パターン (手動ライト)
    view.atmosphere.date = new Date("2026-11-26T13:00:00+09:00");
    view.addLight({ ambient: { intensity: 0.5 } } as any);
    view.addLight({ sun: { intensity: 2, applyColor: true } } as any);
    logEvent("手動ライト追加 (official パターン)");
  }

  // カメラ適用。既定 (early) は初期化直後、?order=late ではベースマップの
  // source/layer 追加の後に呼ぶ。どちらの順序かと実行時刻 (経過秒) を
  // 必ずログに残す (初回ロード順序 A/B の判定材料)。
  const camState = { ...CAMERA };
  const applyCamera = () => {
    view.setCamera(camState as any);
    logEvent(
      `setCamera 実行 (order=${ORDER_LATE ? "late: ベースマップ追加の後" : "early: init 直後"})` +
      `: 経過 ${nowSec().toFixed(3)}s ${JSON.stringify(camState)}`,
    );
  };
  if (!ORDER_LATE) applyCamera();

  // カメラ微動ボタン (更新トリガー仮説の確認用)
  let nudgeCount = 0;
  document.getElementById("nudge")!.addEventListener("click", () => {
    nudgeCount++;
    camState.heading = (camState.heading + 5) % 360;
    view.setCamera(camState as any);
    view.forceUpdate();
    logEvent(`カメラ微動 #${nudgeCount}: heading=${camState.heading} + forceUpdate`);
  });

  // 輝度計測ボタン (目視判定の数値化)。
  // WebGL canvas は preserveDrawingBuffer が無いと合成 (compositing)
  // 後にバッファが消えるため、view.forceUpdate() の直後の
  // requestAnimationFrame で「描画と同一フレーム内」に 2D canvas へ
  // drawImage して読み出す。全ピクセル 0 等で読み出しに失敗した場合は
  // 数値を出さず、失敗したことを [measure] 行に正直に出す。
  // 対象は canvas 全体 (道路部分だけの分離はしていない)。
  document.getElementById("measure")!.addEventListener("click", () => {
    const canvases = Array.from(
      document.querySelectorAll<HTMLCanvasElement>("#app canvas"),
    );
    if (canvases.length === 0) {
      pushLine(
        `[+${nowSec().toFixed(3).padStart(8)}s] [measure] 失敗: #app 内に canvas が見つからない`,
      );
      return;
    }
    // 複数 canvas がある場合は最大面積のものを描画先とみなす
    const src = canvases.reduce((a, b) =>
      a.width * a.height >= b.width * b.height ? a : b,
    );
    const attemptRead = (attempt: number) => {
      view.forceUpdate();
      requestAnimationFrame(() => {
        const fail = (reason: string) => {
          if (attempt < 2) {
            attemptRead(attempt + 1);
            return;
          }
          pushLine(
            `[+${nowSec().toFixed(3).padStart(8)}s] [measure] 失敗: ${reason}` +
            ` (canvas=${src.width}x${src.height}・${attempt} 回試行)`,
          );
        };
        try {
          const w = src.width;
          const h = src.height;
          if (!w || !h) {
            fail("canvas のサイズが 0");
            return;
          }
          const off = document.createElement("canvas");
          off.width = w;
          off.height = h;
          const ctx = off.getContext("2d", { willReadFrequently: true });
          if (!ctx) {
            fail("2D context を取得できない");
            return;
          }
          ctx.drawImage(src, 0, 0);
          const data = ctx.getImageData(0, 0, w, h).data;
          let sum = 0;
          let sumSq = 0;
          let n = 0;
          let nonZero = 0;
          for (let i = 0; i < data.length; i += 4) {
            const y = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
            sum += y;
            sumSq += y * y;
            n++;
            if (y > 0) nonZero++;
          }
          if (n === 0 || nonZero === 0) {
            fail("全ピクセルが 0 (描画バッファを読み出せていない)");
            return;
          }
          const mean = sum / n;
          const std = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
          const rec: LumStat = {
            config: CONFIG,
            tSec: Math.round(nowSec() * 1000) / 1000,
            mean: Math.round(mean * 100) / 100,
            std: Math.round(std * 100) / 100,
            width: w,
            height: h,
            samples: n,
          };
          lumStats.push(rec);
          pushLine(
            `[+${nowSec().toFixed(3).padStart(8)}s] [measure] config=${CONFIG}` +
            ` canvas=${w}x${h} 平均輝度=${rec.mean.toFixed(2)} 標準偏差=${rec.std.toFixed(2)}` +
            " (0-255・Rec.709・canvas 全体。道路部分の分離は未対応)",
          );
        } catch (error) {
          fail(`${error}`);
        }
      });
    };
    attemptRead(1);
  });

  if (STAGE.scene) {
    // scene-recipe のみ公式レシピの deferredLighting で生成する。
    // プラグインが AP の irradiance=true と view.lit=false を対で
    // 設定する実装 (裏取りはファイル冒頭の第8弾コメント参照)。
    const scene = CONFIG === "scene-recipe"
      ? plugin.addDefaultPhotorealScene({ deferredLighting: true } as any)
      : plugin.addDefaultPhotorealScene();
    if (CONFIG === "scene-recipe") {
      logEvent(
        "Photoreal Scene 生成: addDefaultPhotorealScene({ deferredLighting: true })" +
        " (公式レシピ)。プラグインが AP の irradiance=true と view.lit=false を" +
        `対で設定する実装。適用後の読み戻し: view.lit=${(view as any).lit}`,
      );
    }
    scene.sun.update({ sun: { castShadow: true } } as any);
    // --- Sun intensity 切り分け (scene-sunpi) ------------------------------
    // 法線 ON のまま、ライティング側の調整 (intensity 1 → Math.PI) だけで
    // 灰褐色の染まりが消えるかを見る。操作の成否は握りつぶさず [event] に出す。
    if (CONFIG === "scene-sunpi") {
      try {
        scene.sun.update({ sun: { intensity: Math.PI } } as any);
        logEvent(
          "Sun 操作: intensity=Math.PI を適用" +
          " (scene.sun.update({ sun: { intensity: Math.PI } }))・既定は 1",
        );
      } catch (error) {
        logEvent(`Sun 操作失敗 (intensity=Math.PI): ${error}`);
      }
    }
    // --- Sun 白色化 切り分け (scene-whitesun / scene-whitesun-notm /
    //     scene-whitesun-noap-notm / scene-neutral-expo3-whitesun の
    //     白色化部分) -------------------------------------------------------
    // 染まりの本体と絞れた Sun の直接光について、大気散乱由来の色を
    // やめて指定色 (純白) を直接使う。applyColor: true + color は
    // SunLightOptions / SunLightUpdate の正規フィールド (裏取りは
    // ファイル冒頭の第7弾コメント参照)。color は @navaramap/three の
    // Color インスタンスで渡す (onUpdateConfig が .raw を使う)。
    // castShadow は既定 true のまま触らない。読み戻しは handle.ref
    // 経由で内部 instance の applyColor / color を防御的に読む。
    if (CONFIG === "scene-whitesun" || CONFIG === "scene-whitesun-notm"
      || CONFIG === "scene-whitesun-noap-notm"
      || CONFIG === "scene-neutral-expo3-whitesun") {
      try {
        scene.sun.update({
          sun: { applyColor: true, color: new Color().setHex(0xffffff) },
        } as any);
        let readback = "(読み戻し不可)";
        try {
          const inst = (scene.sun as any).ref?._instance;
          const ac = inst?.applyColor;
          const hex = inst?.color?.getHexString?.();
          if (typeof ac === "boolean" || typeof hex === "string") {
            readback = `applyColor=${ac} / color=#${hex}`;
          }
        } catch { /* 読み戻し失敗は記録のみ */ }
        logEvent(
          "Sun 操作: applyColor=true + color=#ffffff (純白) を適用" +
          " (scene.sun.update({ sun: { applyColor: true, color: new Color().setHex(0xffffff) } }))" +
          "・大気散乱由来の太陽色を使わない。castShadow は既定 true のまま。" +
          `内部 instance の読み戻し: ${readback}`,
        );
      } catch (error) {
        logEvent(`Sun 操作失敗 (applyColor=true / color=#ffffff): ${error}`);
      }
    }
    // --- Aerial Perspective 切り分け (scene-noinsc / scene-noap /
    //     scene-noap-notm の AP 部分、scene-nn-noinsc の inscatter 部分、
    //     scene-whitesun-noap-notm の AP 全体 OFF 部分) -----
    // 霞の発生源が AP かどうかを、AP の中身 (inscatter) と AP 自体の
    // 2 段階で切り分ける。操作の成否は握りつぶさず [event] に出す。
    if (CONFIG === "scene-noinsc" || CONFIG === "scene-nn-noinsc") {
      try {
        scene.aerialPerspective.update({ aerialPerspective: { inscatter: false } } as any);
        logEvent(
          "Aerial Perspective 操作: inscatter=false を適用" +
          " (scene.aerialPerspective.update({ aerialPerspective: { inscatter: false } }))・他のフラグは既定のまま",
        );
      } catch (error) {
        logEvent(`Aerial Perspective 操作失敗 (inscatter=false): ${error}`);
      }
    } else if (CONFIG === "scene-noap" || CONFIG === "scene-noap-notm"
      || CONFIG === "scene-whitesun-noap-notm") {
      try {
        scene.aerialPerspective.visible = false;
        logEvent(
          "Aerial Perspective 操作: handle.visible=false で AP を無効化" +
          ` (BaseHandle の表示切替)。適用後の visible=${scene.aerialPerspective.visible}`,
        );
      } catch (error) {
        logEvent(`Aerial Perspective 操作失敗 (visible=false): ${error}`);
      }
    }
    // --- Aerial Perspective shadow 切り分け (scene-recipe) ---------------
    // deferredLighting では AP がライティングを担い、前方パスの影は
    // view.lit=false で落ちる。影を残すには AP の shadow term を
    // 有効化し、shadow G-buffer から再適用させる (公式レシピ)。
    // shadow は AerialPerspectiveOptions のフラットなキー
    // (AerialPerspectiveLightingOptions 由来・既定 false)。
    // onUpdateConfig → updateLighting() が生成後の切り替えに対応する
    // (裏取りはファイル冒頭の第8弾コメント参照)。読み戻しは
    // handle.ref 経由で内部 instance の rawEffect.shadowTerm を
    // 防御的に読む (公開 getter は handle 側に無い)。
    if (CONFIG === "scene-recipe") {
      try {
        scene.aerialPerspective.update({ aerialPerspective: { shadow: true } } as any);
        let readback = "(読み戻し不可)";
        try {
          const v = (scene.aerialPerspective as any).ref?._instance?.rawEffect?.shadowTerm;
          if (typeof v === "boolean") readback = String(v);
        } catch { /* 読み戻し失敗は記録のみ */ }
        logEvent(
          "Aerial Perspective 操作: shadow=true を適用" +
          " (scene.aerialPerspective.update({ aerialPerspective: { shadow: true } }))" +
          "・deferred ライティングで影を AP 側から再適用する。" +
          `内部 instance の読み戻し: shadowTerm=${readback}`,
        );
      } catch (error) {
        logEvent(`Aerial Perspective 操作失敗 (shadow=true): ${error}`);
      }
    }
    // --- Tone Mapping 切り分け (scene-notm / scene-noap-notm / scene-neutral /
    //     scene-nn-notm の TM 部分、scene-terrainlit の TM OFF 部分、
    //     scene-whitesun-notm / scene-whitesun-noap-notm の TM OFF 部分、
    //     scene-recipe / scene-neutral-expo3 /
    //     scene-neutral-expo3-whitesun の NEUTRAL 部分) ---
    // AP を切っても残るヴェールが Tone Mapping (既定 AGX) 由来かを、
    // パスの無効化とモード変更 (NEUTRAL) の 2 段階で切り分ける。
    // scene-nn-notm は土台が法線 OFF で、残差 (道路コントラストの
    // 洗い流し) が AGX の明部圧縮によるものかを見る。
    // scene-terrainlit は Balanced 検証案の一部として TM も OFF にする
    // (terrain.lit の操作は地形追加側で行う)。
    // 操作の成否は握りつぶさず [event] に出す。
    if (CONFIG === "scene-notm" || CONFIG === "scene-noap-notm"
      || CONFIG === "scene-nn-notm" || CONFIG === "scene-terrainlit"
      || CONFIG === "scene-whitesun-notm" || CONFIG === "scene-whitesun-noap-notm") {
      try {
        scene.toneMapping.visible = false;
        logEvent(
          "Tone Mapping 操作: handle.visible=false で TM パスを無効化" +
          ` (BaseHandle の表示切替)。適用後の visible=${scene.toneMapping.visible}`,
        );
      } catch (error) {
        logEvent(`Tone Mapping 操作失敗 (visible=false): ${error}`);
      }
    } else if (CONFIG === "scene-neutral" || CONFIG === "scene-recipe"
      || CONFIG === "scene-neutral-expo3"
      || CONFIG === "scene-neutral-expo3-whitesun") {
      try {
        scene.toneMapping.update({ toneMapping: { mode: ToneMappingMode.NEUTRAL } } as any);
        logEvent(
          "Tone Mapping 操作: mode=NEUTRAL を適用" +
          " (scene.toneMapping.update({ toneMapping: { mode: ToneMappingMode.NEUTRAL } }))・既定は AGX",
        );
      } catch (error) {
        logEvent(`Tone Mapping 操作失敗 (mode=NEUTRAL): ${error}`);
      }
    }
    // --- view.lit 切り分け (scene-litfalse) ------------------------------
    // 法線 ON のまま前方ライティング自体を止め、地形面の染まりが消えるかを
    // 見る。設定タイミングはシーン生成後・地形追加前 (このブロックは
    // 地形追加より前に実行される)。view.lit の setter は動的で
    // (viewContext._setLit → renderPass.setLit + forceUpdate)、
    // init 専用ではない。適用後の読み戻し値もログに残す。
    if (CONFIG === "scene-litfalse") {
      try {
        view.lit = false;
        logEvent(
          "view.lit 操作: view.lit = false を適用 (シーン生成後・地形追加前)。" +
          `適用後の view.lit=${(view as any).lit}` +
          " ※明示的に lit を持つマテリアルには効かない (地形マテリアルの明示 lit 有無は未確認)",
        );
      } catch (error) {
        logEvent(`view.lit 操作失敗 (lit=false): ${error}`);
      }
    }
    // --- 露出 切り分け (scene-expo3 / scene-recipe / scene-neutral-expo3 /
    //     scene-neutral-expo3-whitesun) -----------------------------------
    // view.toneMappingExposure を 3 に上げる。シーン生成後に設定し、
    // 読み戻し値もログに残す。scene-expo3 は Tone Mapping ON (AGX) の
    // まま上げる単独切り分け、第8弾の3構成は NEUTRAL (recipe は
    // deferred) との複合で 1/π の暗さを打ち消す側の操作。
    if (CONFIG === "scene-expo3" || CONFIG === "scene-recipe"
      || CONFIG === "scene-neutral-expo3"
      || CONFIG === "scene-neutral-expo3-whitesun") {
      try {
        view.toneMappingExposure = 3;
        logEvent(
          "露出操作: view.toneMappingExposure = 3 を適用 (シーン生成後)。" +
          `適用後の読み戻し: view.toneMappingExposure=${(view as any).toneMappingExposure}`,
        );
      } catch (error) {
        logEvent(`露出操作失敗 (toneMappingExposure=3): ${error}`);
      }
    }
    // --- SkyLightProbe 切り分け (scene-probe0) ----------------------------
    // 大気由来の環境光 (SkyLightProbe) の intensity を 0 にし、染まりの
    // 主因かを見る。読み戻しは handle.ref 経由で内部 instance の
    // intensity を防御的に読む (公開 getter は handle 側に無い)。
    if (CONFIG === "scene-probe0") {
      try {
        scene.skyLightProbe.update({ skyLightProbe: { intensity: 0 } } as any);
        let readback = "(読み戻し不可)";
        try {
          const v = (scene.skyLightProbe as any).ref?._instance?.intensity;
          if (typeof v === "number") readback = String(v);
        } catch { /* 読み戻し失敗は記録のみ */ }
        logEvent(
          "SkyLightProbe 操作: intensity=0 を適用" +
          " (scene.skyLightProbe.update({ skyLightProbe: { intensity: 0 } }))。" +
          `内部 instance の読み戻し: intensity=${readback}`,
        );
      } catch (error) {
        logEvent(`SkyLightProbe 操作失敗 (intensity=0): ${error}`);
      }
    }
    try {
      view.addEffect({
        id: "papers-debug-bloom",
        selectiveBloom: { strength: 0.85, radius: 0.6, threshold: 0.55, smoothing: 0.2 },
      } as any);
      logEvent("Photoreal Scene + bloom 追加");
    } catch (error) {
      logEvent(`bloom 追加失敗: ${error}`);
    }
  }

  if (STAGE.terrain) {
    const terrain = view.addSource({
      type: "quantized-mesh",
      url: TERRAIN_URL,
      maxZoom: 18, requestVertexNormals: VERTEX_NORMALS, requestWaterMask: true,
    } as any);
    // scene-terrainlit のみ、地形レイヤー単位で lit: false を追加する
    // (TerrainMaterial の正規フィールド。法線と Shadow G-buffer への
    // 書き込みは維持される仕様)。castShadow / receiveShadow は維持。
    const terrainOptions: Record<string, boolean> = CONFIG === "scene-terrainlit"
      ? { lit: false, castShadow: true, receiveShadow: true }
      : { castShadow: true, receiveShadow: true };
    view.addLayer({
      type: "terrain", source: terrain,
      terrain: terrainOptions,
    } as any);
    logEvent(
      `Terrain 追加 (requestVertexNormals=${VERTEX_NORMALS}` +
      ` / terrain=${JSON.stringify(terrainOptions)})`,
    );
  }

  // --- ベースマップ ---------------------------------------------------------
  if (!STAGE.full) {
    const url = CONFIG === "wash" ? PAPERS_WASH_TILEJSON : PAPERS_LIGHT_TILEJSON;
    logEvent(`ベースマップ source 追加開始 (tilejson): ${url}`);
    const source = await tilejson.addSource({ type: "raster-tile", url } as any);
    view.addLayer({ type: "raster", source } as any);
    logEvent("ベースマップ layer 追加完了");
    view.forceUpdate();
  } else {
    // full: disaster-shinjuku.ts と同じ切替方式 (アクティブ1枚 +
    // delete → 再追加 + 連番ガード + forceUpdate)。
    let activeBasemap: { def: BasemapDef; source: any; layer: any } | null = null;
    let switchSeq = 0;
    const showBasemap = async (def: BasemapDef) => {
      const seq = ++switchSeq;
      logEvent(`ベースマップ切替開始: ${def.key}`);
      if (activeBasemap) {
        activeBasemap.layer.delete();
        activeBasemap.source.delete();
        activeBasemap = null;
      }
      if (papersCreditHtml) {
        view.attribution?.remove([{ attributionHtml: papersCreditHtml } as any]);
        papersCreditHtml = null;
      }
      const creditBefore = papersCreditHtml;
      const source = def.kind === "tilejson"
        ? await tilejson.addSource({ type: "raster-tile", url: def.url } as any)
        : view.addSource({ type: "raster-tile", url: def.url, maxZoom: 18 } as any);
      if (seq !== switchSeq) {
        source.delete();
        if (papersCreditHtml && papersCreditHtml !== creditBefore) {
          view.attribution?.remove([{ attributionHtml: papersCreditHtml } as any]);
          papersCreditHtml = creditBefore;
        }
        logEvent(`ベースマップ切替破棄 (seq 不一致): ${def.key}`);
        return;
      }
      const layer = view.addLayer({ type: "raster", source } as any);
      activeBasemap = { def, source, layer };
      view.forceUpdate();
      logEvent(`ベースマップ切替完了: ${def.key}`);
    };

    const panel = document.createElement("div");
    panel.style.cssText =
      "position:absolute;left:12px;bottom:calc(34vh + 36px);z-index:2;background:rgba(10,14,18,.85);" +
      "border:1px solid #3c4652;border-radius:4px;padding:8px 12px;font-size:12px;line-height:1.9";
    const title = document.createElement("div");
    title.textContent = "ベースマップ";
    title.style.color = "#c8d2de";
    panel.append(title);
    document.body.append(panel);

    const selectBasemap = (key: string) => {
      const selected = BASEMAP_DEFS.find(d => d.key === key) ?? BASEMAP_DEFS[0];
      if (activeBasemap?.def.key !== selected.key) void showBasemap(selected);
      view.attribution?.remove(MANUAL_BASEMAPS.map(d => d.attribution) as any);
      if (selected.attribution) view.attribution?.add([selected.attribution] as any);
    };
    for (const def of BASEMAP_DEFS) {
      const labelEl = document.createElement("label");
      labelEl.style.display = "flex";
      labelEl.style.gap = "6px";
      labelEl.style.cursor = "pointer";
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "basemap";
      radio.checked = def.key === BASEMAP_DEFS[0].key;
      radio.addEventListener("change", () => { if (radio.checked) selectBasemap(def.key); });
      const nameEl = document.createElement("span");
      nameEl.textContent = def.label;
      labelEl.append(radio, nameEl);
      panel.append(labelEl);
    }
    await showBasemap(BASEMAP_DEFS[0]);
    logEvent("full: 初期ベースマップ (淡色地図) 表示要求完了");
  }

  // order=late: ベースマップの source/layer 追加が済んでからカメラを設定
  // する (公式サンプル official.ts の順序の再現)。
  if (ORDER_LATE) applyCamera();

  if (STAGE.plateau) {
    const buildings = view.addSource({ type: "3d-tiles", url: TILESET } as any);
    view.addLayer({
      type: "3d-tiles", source: buildings,
      model: { color: new Color().setHex(0xffffff), metalness: 0, roughness: 1 },
    } as any);
    logEvent("PLATEAU 新宿区 LOD2 追加");
    view.attribution?.add([
      { attribution: "3D City Model (Project PLATEAU) Shinjuku Ward (FY2023) - MLIT", attributionUrl: "https://www.geospatial.jp/ckan/dataset/plateau-13104-shinjuku-ku-2023" },
      { attribution: "© Re:Earth Terrain", attributionUrl: "https://terrain.reearth.land/" },
    ] as any);
  }

  view.forceUpdate();
  logEvent("初期化完了。このまま待機して各リクエストの所要時間を観察してください");
}

main().catch(error => logEvent(`main() 失敗: ${error}`));
