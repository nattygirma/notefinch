import vue from "@vitejs/plugin-vue";
import { gzipSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, copyFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

/**
 * The speech engine (ONNX Runtime's WebAssembly) goes out with the app instead of coming from a CDN. AppKeep takes
 * files up to 25 MB and this one is 27, so it's stored gzipped (7 MB) and unpacked in the browser (transcribe.worker.ts).
 */
function speechEngine(): Plugin {
  return {
    name: "speech-engine",
    closeBundle() {
      const from = path.dirname(require.resolve("onnxruntime-web")), to = path.join(here, "dist/static/_app/speech");
      mkdirSync(to, { recursive: true });
      const gz = path.join(here, "node_modules/.cache/ort-asyncify.wasm.gz");
      if (!existsSync(gz)) { mkdirSync(path.dirname(gz), { recursive: true }); writeFileSync(gz, gzipSync(readFileSync(path.join(from, "ort-wasm-simd-threaded.asyncify.wasm")), { level: 9 })); }
      copyFileSync(gz, path.join(to, "ort.wasm.gz"));
      copyFileSync(path.join(from, "ort-wasm-simd-threaded.asyncify.mjs"), path.join(to, "ort.mjs"));
    },
  };
}

export default defineConfig({
  root: "web",
  plugins: [vue({ template: { compilerOptions: { isCustomElement: (tag) => tag === "appkeep-mcp" } } }), speechEngine()],
  resolve: { alias: { "@": path.join(here, "web/src") }, conditions: ["onnxruntime-web-use-extern-wasm", "module", "browser", "development|production"] },
  worker: { format: "es" },
  build: {
    outDir: "../dist/static",
    emptyOutDir: true,
    // The platform caches /_app/immutable/ for good, so hashed files go there.
    assetsDir: "_app/immutable",
    target: "es2022",
    chunkSizeWarningLimit: 2000,
  },
});
