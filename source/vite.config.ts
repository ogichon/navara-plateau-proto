import { defineConfig } from "vite";
import { copyFileSync, cpSync, existsSync } from "node:fs";
import { resolve } from "node:path";

// @navaramap/three ships runtime wasm assets next to its dist JS and
// resolves them relative to the module/worker URL at runtime. Vite does
// not copy them when bundling the package, so fetches 404 — which in
// 0.2.1 silently kills Draco decoding and therefore ALL PLATEAU B3DM
// tiles (they require KHR_draco_mesh_compression). Copy them explicitly.
// The file names carry a content hash that changes with every
// @navaramap/three release — re-check them against
// node_modules/@navaramap/three/dist/assets on every version bump.
// (0.3.1's bundler also emits these wasm files itself with matching
// names; the explicit copy is kept as a safety net, since a missing
// wasm fails silently at runtime.)
const RUNTIME_ASSETS = [
  "draco_decoder-C7nU2fZe.wasm",
  "navara_wasm_font_worker_bg-DE-ik3_x.wasm",
];
// Same trap applies to the texture directories the runtime resolves
// relative to the module URL (cloud shapes/weather for the volumetric
// clouds effect, noise). Copy those too. (atmosphere/ is 34 MB and
// the sky already works without it, so it is deliberately not copied.)
// 0.3.1 removed the water/ directory from the package, so it is no
// longer listed here.
const RUNTIME_ASSET_DIRS = ["cloud", "noise"];
const copyRuntimeAssets = {
  name: "copy-navara-runtime-assets",
  closeBundle() {
    for (const name of RUNTIME_ASSETS) {
      const src = resolve(
        "node_modules/@navaramap/three/dist/assets",
        name,
      );
      if (existsSync(src)) {
        copyFileSync(src, resolve("dist/assets", name));
        console.log(`copied runtime asset: ${name}`);
      } else {
        console.warn(`runtime asset NOT FOUND: ${src}`);
      }
    }
    for (const dir of RUNTIME_ASSET_DIRS) {
      const src = resolve("node_modules/@navaramap/three/dist/assets", dir);
      if (existsSync(src)) {
        cpSync(src, resolve("dist/assets", dir), { recursive: true });
        console.log(`copied runtime asset dir: ${dir}`);
      } else {
        console.warn(`runtime asset dir NOT FOUND: ${src}`);
      }
    }
  },
};

export default defineConfig({
  base: "./",
  server: { host: "0.0.0.0", port: 5173, allowedHosts: true },
  plugins: [copyRuntimeAssets],
  build: {
    target: "es2022",
    rollupOptions: {
      input: {
        main: "index.html",
        official: "official.html",
        awakening: "awakening.html",
        underwater: "underwater.html",
        camera: "camera.html",
        terra: "terra.html",
        float: "float.html",
        ghost: "ghost.html",
        weather: "weather.html",
        ghost2: "ghost2.html",
        ghost3: "ghost3.html",
        seam: "seam.html",
        ghost4: "ghost4.html",
        facilities: "facilities.html",
        disaster: "disaster-shinjuku.html",
      },
    },
  },
});
