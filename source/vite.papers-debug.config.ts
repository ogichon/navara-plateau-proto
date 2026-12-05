import { defineConfig } from "vite";
import { copyFileSync, cpSync, existsSync } from "node:fs";
import { resolve } from "node:path";

// papers-debug.html 専用のビルド設定 (診断トラック用)。
// 既存の vite.config.ts は変更しない。この設定で単独ビルドし、
// 出力 (dist-papers-debug/) を本ビルドの dist/ へ合流させてデプロイする。
// ランタイム wasm / テクスチャのコピーは vite.config.ts と同じ理由で必須
// (モジュール相対解決のため、無いと 404 で無言で壊れる)。
// ファイル名のハッシュは @navaramap/three の版ごとに変わる。
// vite.config.ts 側のコメント参照 (0.3.1 時点の名前)。
const RUNTIME_ASSETS = [
  "draco_decoder-C7nU2fZe.wasm",
  "navara_wasm_font_worker_bg-DE-ik3_x.wasm",
];
const RUNTIME_ASSET_DIRS = ["cloud", "noise"];
const OUT_DIR = "dist-papers-debug";
const copyRuntimeAssets = {
  name: "copy-navara-runtime-assets-papers-debug",
  closeBundle() {
    for (const name of RUNTIME_ASSETS) {
      const src = resolve("node_modules/@navaramap/three/dist/assets", name);
      if (existsSync(src)) {
        copyFileSync(src, resolve(OUT_DIR, "assets", name));
        console.log(`copied runtime asset: ${name}`);
      } else {
        console.warn(`runtime asset NOT FOUND: ${src}`);
      }
    }
    for (const dir of RUNTIME_ASSET_DIRS) {
      const src = resolve("node_modules/@navaramap/three/dist/assets", dir);
      if (existsSync(src)) {
        cpSync(src, resolve(OUT_DIR, "assets", dir), { recursive: true });
        console.log(`copied runtime asset dir: ${dir}`);
      } else {
        console.warn(`runtime asset dir NOT FOUND: ${src}`);
      }
    }
  },
};

export default defineConfig({
  base: "./",
  plugins: [copyRuntimeAssets],
  build: {
    target: "es2022",
    outDir: OUT_DIR,
    emptyOutDir: true,
    rollupOptions: {
      input: {
        papersDebug: "papers-debug.html",
      },
    },
  },
});
