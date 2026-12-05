# GHOST LINES ベクタレイヤー移行スパイク（2026-12-05）

3D化スパイク（ghost.html、1 way = 1 メッシュで 1,090 メッシュ）がオーナー実機確認を
通過したことを受け、本制作（年送りアニメーション搭載）の技術的関門である
「GeoJSON + ベクタレイヤー方式へ移行できるか」を検証した。
対象ページ: `ghost2.html` / `src/ghost2.ts`（branch exp/ghost-prod、デプロイなし）。
土台のシーン（夜21:00、建物色 0x39404a、環境光0.5青、太陽0.6・影なし、露出1.15、
千代田区+中央区、東京駅注視・距離3,200 m・pitch −48°）は ghost.ts と同一。

## 検証状態の区別

- ビルド成功: ✅ `npx vite build` 成功。`dist/ghost2.html`、`dist/ghost-lines.geojson`
  （380,613 B）、Draco / font worker wasm のコピーを実測。
- ページ起動 / 評価パスの実測: ✅ この VM のヘッドレス Chrome 158（SwiftShader、
  puppeteer-core）で `window.__ghost2` の診断数字を実測（下記）。ただしこの環境では
  プロキシ都合で PLATEAU タイル実体が取得できず（tileset.json のみ応答、実体は
  ERR_TUNNEL_CONNECTION_FAILED、建物 feature 更新 0）、タイル描画の確認は含まない。
  同一シーン+タイルは ghost.html でオーナー実機確認済み。
- レンダリング / 実ビジュアル（+60 m の浮き・発光の見え方）: **未確認**。
  見た目の判定はオーナーの実 Chrome での確認待ち（従来どおり）。

## スパイクの問いと答え

### 1. GeoJSON をベクタレイヤーで +60 m に浮かせて発光させられるか

- 経路は存在し、エラーなく受理された: `view.addSource({ type: "geojson", data })` +
  `view.addLayer({ type: "vector", source, polyline: { clampToGround: false,
  height: 60, lit: false, color/emissiveColor/emissiveIntensity, width: 3,
  maxWidth: 7, effectIds: ["ghost-bloom"] } })`。
  PolylineMaterial（SDK 0.3.1 の型定義実測）に clampToGround / height / lit /
  emissiveColor / emissiveIntensity / effectIds が揃っている。
- 全 1,090 feature が **featureSet 1個**（batch 1,090件）として生成された
  （featureSetsCreated = 1）。メッシュ方式の「1,090 オブジェクト」と対照的。
- ただし「実際に +60 m に浮いて見えるか」「bloom がポリラインに効くか」は
  GPU 描画の目視なしには断定できない（未確認）。特に下記「残課題1」の
  evaluator emissive の件と合わせて、実機確認の第一観点にする。

### 2. evaluator で年状態の出し分け・スタイル変更ができるか（再生成なし）

- **できることを実測で確認した。** evaluator コールバックが feature の
  properties（year / yamanote / closure）から `{ show, color, emissive,
  emissiveIntensity, width }` を返し、年切替は closure 変数の変更 +
  `layer.forceUpdate()` のみ。再生成・レイヤー再追加は一切なし
  （切替後も featureSetsCreated = 1 のまま）。
- 切替ごとに evaluate コールバックはちょうど **1,090 回**（全 feature 1回ずつ）
  呼ばれ、show=true の件数はデータ側の期待値と完全一致した:
  1900 → 245 本 / 1925 → 532 本 / 2025 → 1,090 本。
- スタイル階層は ghost.ts と同一に指定した: 通常線=琥珀（emissive 1.35、幅3）、
  山手線=一段明るく（1.8、幅3）、閉鎖区間（山手線 1925 年の 28 way）=近白
  0xfff1cf（2.4、幅4）。color / width / show は evaluator の汎用適用対象
  （FeatureMesh の _setFeatureColor / _setFeatureShow）だが、emissive の
  feature 別適用がポリラインで効くかは未確認（残課題1）。

### 3. 実測数字と現行（メッシュ）方式との比較

実測環境: ヘッドレス Chrome 158 + SwiftShader（ソフトウェア描画、この VM）。
実 GPU ブラウザでは絶対値は変わるため、方式間の構造差として読むこと。

| 項目 | メッシュ方式（ghost.ts） | ベクタ方式（ghost2.ts、本スパイク実測） |
|---|---|---|
| JS 側オブジェクト | メッシュ 1,090 個 | ソース1 + レイヤー1（featureSet 1個） |
| 生成/追加の同期呼び出し | addMesh ×1,090 = 101 ms（スパイク時実測）/ 58 ms（オーナー iPhone） | addLayer = 83 ms（addSource は計測区間外） |
| 初回評価パス完了まで | （同期生成のため該当なし） | 7,231 ms / 別ラン 17,492 ms（addLayer から全1,090件の初回 evaluate 完了まで。SwiftShader 環境依存で分散大、実機再測が必要） |
| 年切替 | handle.update ×最大1,090 回（所要未計測） | forceUpdate 1回 → evaluate 1,090 回、**15–79 ms**（1900: 79 / 2025: 15 / 1925: 26） |
| 切替時の再生成 | なし | なし |
| エラー | 生成失敗 0（オーナー実機） | ページエラー 0 / 評価エラー 0 |

- 起動時の evaluate は計 3,270 回（= 1,090 × 3 パス）だった。featureCreated /
  featureUpdated の両方への evaluator 登録と明示 forceUpdate が各1パスずつを
  起こしたと解釈できる。本制作では登録を featureUpdated のみに寄せれば
  初回パスは1回で済む見込み（facilities.ts の実績パターン）。
- GeoJSON 取得+parse は 3,224 ms（380 KB、ローカル配信・同環境）。参考値。

## データ

- `tools/ghost-lines/to_geojson.py` が extract.py の成果 `public/ghost-lines.json`
  を GeoJSON 化し `public/ghost-lines.geojson`（1,090 features、380,613 B）を生成。
  properties: `year`（開業年）、`line`（路線ID）、`yamanote`（真偽）、
  `closure`（山手線かつ1925年 = 閉鎖区間、28件）。状態別本数は
  1900: 245 / 1925: 532 / 2025: 1,090 で ghost-lines.json と一致。

## 移行可否の自己判定: 条件付きで移行可（GO）

根拠:
- 問い2（年送りの土台）は実測で完全に成立した。切替 15–79 ms・再生成なし・
  件数完全一致なら、2D v2 の演出（減速・ズーム・環パルス）を年状態の連続制御
  として載せる前提が崩れない。環パルスも「位相プロパティ + evaluator の
  emissive/width 制御」で同じ仕組みに乗る設計にできる。
- 問い1の API 経路は存在し、全 feature が単一レイヤーで処理された。

条件（本制作の冒頭で潰すこと）:
1. **evaluator の emissive がポリライン feature に適用されるか未確認。**
   SDK 型定義の evaluate 説明では emissive の適用対象に batched polygon /
   3D Tiles / points / billboards / text が挙がり、**polyline が明記されていない**。
   効かない場合、閉鎖区間の「一段抜けた発光」は feature 別に作れない。
   代替: (a) マテリアル一律 emissive + feature 別 color/width で差を作る、
   (b) 閉鎖区間だけ別レイヤー（別マテリアル）に分ける — どちらも設計変更は小さい。
   実機のスクショ（1925 状態で閉鎖区間が白く抜けるか）で判定できる。
2. **+60 m の浮きと bloom の見え方**は実機未確認。ghost.html と同じ構図で
   比較スクショを取ること（線が建物の上に浮いて読めるか、継ぎ目の途切れ）。
3. **初回評価パスの実機所要時間**を実 GPU ブラウザで再測すること
   （ヘッドレス SwiftShader では 7–17 秒と分散が大きく、そのままでは
   本制作の起動体験を判断できない）。登録一本化でパスが1回になれば
   その分も短縮される見込み。

## 残課題・次アクション

1. オーナー実機での目視確認（診断数字つき）: 浮き・発光・1925 の閉鎖区間の
   白抜け（= evaluator emissive の判定を兼ねる）。
2. 本制作では evaluator 登録を featureUpdated 一本に寄せ、初回パス回数と
   実機所要を再測する。
3. 年送りアニメーション（時間で year 閾値を連続変化 + カメラワーク + 環パルス）は
   本制作側の実装事項。今回の仕組みでは「閾値を変えて forceUpdate」だけで
   線の出現を制御できることまでが実証範囲。
