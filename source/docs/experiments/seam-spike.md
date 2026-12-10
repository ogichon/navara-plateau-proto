# SEAM CITY 3Dスパイク — evaluator の `_lod` 可読性検証（2026-12-10）

2D 検証（docs/experiments/seam-lod-map.md、条件付き存続）の次段。関門は1点: **Navara の FeatureEvaluator が PLATEAU バッチ属性 `_lod` を実際に読めるか**。読める前提で「LOD 区分で光らせる最初の絵」までを同じページに実装した。

成果物: `seam.html` + `src/seam.ts`（branch exp/seam-spike）。既存ページは無変更、vite.config.ts は入力追加1行のみ。

## 実装

- タイルセット: 千代田区・新宿区の lod2_no_texture（棚卸し §7 の配信 URL。千代田=2023・v3、新宿=2023・v4）。
- 土台シーン: ghost 系の夜レシピ（背景 0x05070a、大気 2026-11-09T21:00 JST、環境光 0.5＋0x8fa3c7、太陽 0.6・影なし、露出 1.15、selective bloom、建物ベース色 0x39404a）。
- スタイリング経路は実証済みの前例（src/main.ts）どおり: `layer.on("featureUpdated")` で evaluator を保持し `ev.evaluate(fn)`、モード切替時は `layer.forceUpdate()` で再評価。
- evaluator の返却値:
  - `_lod` = 1 → 琥珀の発光（color 0xcc7a2a / emissive 0xff9a3c / intensity 1.3）。2D マップの色分けに一致。
  - `_lod` = 2 → 暗い青灰（0x39404a）。`_lod_type` = '2.2' のときだけ一段青く（0x2e4a66、2D マップの 2.2=青に対応）。
  - `_lod` 欠落・想定外 → 0x23272e（絵を汚さない暗色）。
  - 「通常」モード（ボタン切替）: 全棟 0x39404a・発光なし。同一カメラでの Before/After 比較用。
- カメラ初期値: 注視点 139.752 / 35.685（皇居）、距離 3,000m、heading 25、pitch −48°。西の麹町・半蔵門（LOD1 ポケット）と東の丸の内（LOD2 支配）の境目が1画角に入る設定。
- タイマーなし（静止画スパイク）。共有状態は main() 冒頭で宣言。PerformanceObserver は pagehide で disconnect・pageshow で再観測（buffered は初回のみ、weather ページの前例）。

## 自己判定の設計（ページ内診断＋ window.__seam）

evaluator のコールバックごとに区別プローブを集計し、ページが自分で判定を表示する:

- `_lod` の出現回数・型（typeof）・値分布（LOD1 / LOD2 / その他 / キーなし）。
- LOD1 比率を 2D 全数統計と突合: 千代田 21.8%（2,675 / 12,293）、新宿 88.9%（51,107 / 57,507）。**件数はロード済みタイル範囲のみで全数にはならず、再評価で重複カウントがありうる**ため、絶対数ではなく比率が突合の信号。この断りは診断表示にも明記した。
- フォールバック探査を同じパスで実施: `_lod_type`（出現回数と値分布）、`city_code`（同）、および evaluator が実際に見たプロパティキーの一覧（先頭200評価分の和集合）。
- 判定文は「読めた／読めず／値は来ているが想定外」を区ごとに表示する。

## 結果

- **ビルド成功**: `npx vite build` で dist/seam.html と seam チャンク（seam-t23FR3BV.js）の出力を確認。Draco wasm 等のランタイムアセットも dist にコピーされた。
- **ランタイムの可読性判定は未実施（未確認）**: この VM の Chromium（/opt/meta-chromium/chrome）は管理外起動がポリシーで拒否され（"Hatch WebGL domain policy is required for browser startup"）、ヘッドレスでの診断読み取りはできなかった。プロジェクトの検証ルールどおり、判定はオーナーの実 Chrome でページを開き、診断の自己判定（比率・分布・キー一覧）を読むことで確定する。**本記録の時点では `_lod` が読めるかどうかは未確認であり、読めたとは主張しない。**
- 見た目（西／東の境界が絵として読めるか、建物の emissive が bloom に拾われるか）も未判定。

## 残課題

1. 実機でページを開き、診断の自己判定を確定する: 千代田の LOD1 比率が 21.8% 付近に来るか、`_lod` の型と値分布、キー一覧に `_lod` が含まれるか。
2. 新宿側の件数は、初期カメラ（千代田）ではタイルが流れ込まないため、実機で新宿方向へ寄せる／引く操作をしてから読む。
3. `_lod` が読めなかった場合: 同じ診断に `_lod_type` / `city_code` の可読性が出ているので、それを根拠に代替の出し分けが可能か判断する。3キーとも読めなければ属性経路では不可能として止める（別経路は発明しない）。
4. 建物（3D Tiles）の emissive が selective bloom に拾われるかは未確認（モデルレイヤーに effectIds の配線はしていない。emissive 単体が下限の見え方）。
5. 絵として成立したら、本制作では港区 LOD3 の特異点と年度・世代差（棚卸し §6 の素材2・3）の扱いを別途設計する。
