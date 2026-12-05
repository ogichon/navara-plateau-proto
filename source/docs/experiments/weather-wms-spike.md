# WEATHER OVERLAY — ECMWF ecCharts WMS スパイク（2026-12-05）

PLATEAU の実都市（千代田区+中央区 LOD2）の上に、ECMWF ecCharts WMS の気象
フィールド（850hPa気温・海面更正気圧・850hPa風速）を重ねる表現が可能かを検証した。
対象ページ: `weather.html` / `src/weather.ts`（branch exp/weather、デプロイなし）。
土台シーンは index.html と同じフォトリアルレシピ（昼 12:00 JST、東京駅・距離 6,000 m）。

## 検証状態の区別（このスパイクで確認できた範囲）

- ビルド成功: ✅ `npx vite build` 成功。`dist/weather.html` と weather チャンク
  （11.12 kB）、Draco / font worker wasm・cloud / noise のコピーを実測。
- WMS サービス側の応答: ✅ curl で実測（下記）。
- エンジン側のテンプレート仕様: ✅ SDK の wasm バイナリと型定義で実測（下記）。
- ページ起動 / タイル取得 / レンダリング / 実ビジュアル: **未確認**。
  この VM ではブラウザ起動自体がポリシーでブロックされる（capture-loop-feasibility.md）。
  ページ内診断（`window.__weather` と画面左上のステータス）が、主経路の実リクエストURL・
  置換の有無・XML例外・オーバーレイのテクスチャ読込成否を出すので、実機確認時は
  まずその数字と「経路判定」行を見る。

## スパイクの問いと答え

### 主問い: raster-tile の URL テンプレートは `{bbox-epsg-3857}` を置換するか

**答え: 置換しない（バイナリレベルで確定）。**

- エンジン本体 `@navaramap/engine` の `navara_wasm_bg.wasm` に含まれる URL
  テンプレート用 placeholder は `{x}` `{y}` `{z}` の3種のみ（文字列クラスタ
  `?{x}{y}{z}EPSG:4326EPSG:4978.pmtiles` が全量）。`{bbox-epsg-3857}` も
  `{-y}` も存在しない。`@navaramap/engine-api` 側も同じ3種のみ。
- したがって MapLibre 公式スニペットのタイルURLをそのまま渡すと、エンジンは
  `bbox={bbox-epsg-3857}` をリテラルのまま送信する。その場合の WMS の応答は
  curl で実測済み: **HTTP 200 + text/xml の ServiceExceptionReport**
  （`Illegal Boundary BOX {'W': 'bbox-epsg-3857'}`）。画像ではないので
  タイルは表示されない。
- ページ側にも同じ判定を実装した: 起動 9 秒後に、Resource Timing / fetch 傍受で
  観測した実リクエストURLに placeholder が残っていれば「代替経路に確定」と
  診断に表示し、主経路レイヤーを撤去して代替オーバーレイを自動で有効化する。
  数値 bbox が観測できれば主経路の成立を表示する。何も観測できない場合
  （エンジンが Worker 内で取得すると window から見えない）は「未判定」とし、
  両経路を手動切替可能のまま残す — 推測で断定しない。

### フォールバック 1: カスタム URL 関数

**不可。** `RasterTileSourceDescription` が公開するフィールドは
`url`（文字列）/ `maxZoom` / `minZoom` / `overscaledMaxZoom` / `tms` のみで、
タイル座標から URL を組み立てる関数フックは API に存在しない。
TileJSON 経由でも tiles URL は同じ `{z}/{x}/{y}` テンプレートなので解決しない。

### フォールバック 2: GetMap 画像1枚の範囲付きオーバーレイ

**経路は存在し実装済み（描画は未確認）。**

- ソース種別に画像オーバーレイ用（MapLibre の image source 相当）は無い
  （`SourceDescription` の union に存在しない）。代わりに、公式に文書化された
  カスタム MeshDesc 拡張（`view.registerMesh`）で実装した。
- 実装: 東京域（138.9E, 35.0N – 140.5E, 36.3N）の GetMap 画像1枚を、
  範囲中心の接平面フレーム（West-Up-North: X=西 / Y=上 / Z=北。SDK 型定義の
  明記どおり）に置いた 48×48 グリッド面に貼る。各頂点は WGS84 の
  ECEF → ENU 変換で正確に配置するので、面は楕円体に沿う（接平面のままでは
  隅で約 390 m 浮く）。UV は EPSG:3857 のメルカトル比で割り当てる
  （GetMap 画像はメルカトル線形ラスターのため）。面は楕円体 +30 m、
  `depthWrite: false` の透明パス。
- CORS は実測OK: ecCharts はリクエスト Origin を
  `Access-Control-Allow-Origin` にエコーし（資格情報可）、302 先の
  streaming PNG にも同じヘッダが付く。WebGL テクスチャとして読める条件は満たす。
- 既知の限界: 面は地形の凹凸には追従しない（本地点の地形ソースは楕円体で平坦な
  ため実害は小さい想定）。+30 m の面は低層建物を貫く。あくまでスパイク品質で、
  本制作では drape（地形追従）描画への移行が本命。

## WMS サービス側の実測（2026-12-05、curl）

- GetMap（EPSG:3857、東京域 bbox=15462277.3,4163881.1,15640388.5,4341979.8）は
  3レイヤー（t850_public / msl_public / ws850_public）とも TIME=2026-12-06T00:00:00Z
  で 302 → streaming PNG。リダイレクト先は HTTP 200 / image/png / RGBA。
  1024×768 指定に対し返却は 768×768 — サーバーが bbox のアスペクト比に合わせて
  サイズを調整する（本地点の bbox はほぼ正方形）。同梱サンプル:
  `weather-wms-t850-sample.png`（t850、実際に返った画像そのもの）。
- +24h（2026-12-07T00:00:00Z）/ +48h（2026-12-08T00:00:00Z）も 302 を確認。
  ページの時刻ボタンはこの3時刻を使う。
- エラー形式は予告どおり HTTP 200 + XML。診断側は content-type で判定する。

## ページの使い方（実機確認用）

- レイヤー切替（気温 / 気圧 / 風速 / OFF）、時刻（12/6 00Z / +24h / +48h）、
  不透明度スライダーは主経路・代替経路の両方に効く。
- 「単一画像オーバーレイ」ボタンで代替経路を手動 ON/OFF できる（主経路との
  比較用）。主経路の placeholder 残留が観測された場合は自動で ON になる。
- 帰属はページ下部に常時表示: 「Map data: © 2026 ECMWF, CC BY 4.0」+
  「ECMWF accepts no liability for errors or omissions」。

## 残課題

1. 実機での経路判定の確定（診断の「経路判定」行）と見た目の評価が未実施。
   特に: 主経路のリクエストが window から観測できるか（Worker 内取得だと
   観測できず「未判定」のままになる。その場合も代替経路は手動で出せる）。
2. 代替オーバーレイの位置精度（建物との重なり方、+30 m の浮き感）の実機評価。
3. 本制作に進む場合: 時刻の自動更新（GetCapabilities から最新 run を引く）、
   レイヤーの drape 化、凡例（GetLegendGraphic）の併記が要る。
4. WMS は予報モデルの生出力であり公式警報ではない。公開表現に使う場合は
   その位置づけの明記が要る（ページ内の注記には入れてある）。
5. レイヤー OFF 状態でオーバーレイを手動 ON すると t850_public 画像が出るが、
   診断の現在レイヤー表示は OFF のままになる（表示上の不整合のみ、実害なし）。
6. テクスチャ切替時に旧 Texture の dispose が無く、レイヤー/時刻の切替を
   繰り返すと GPU メモリが少し残る。
