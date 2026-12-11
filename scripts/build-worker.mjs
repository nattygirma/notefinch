// Bundles the server into one ES module for `appkeep publish`.
import { build } from "esbuild";
import { existsSync, readFileSync, renameSync, statSync } from "node:fs";

const dev = process.argv.includes("--dev");
const entry = dev ? "dev/harness.ts" : "server/index.ts";
const outArg = process.argv.indexOf("--out");
const outfile = outArg > 0 ? process.argv[outArg + 1] : dev ? "dist/dev-worker.js" : "dist/worker.js";

// The editor page is embedded in the Worker, not served as a static file: the
// platform serves static files before the Worker runs, so a public
// /index.html would skip sign-in and the page's security headers.
if (!dev && existsSync("dist/static/index.html")) renameSync("dist/static/index.html", "dist/index.html");
const indexHtml = ["dist/static/index.html", "dist/index.html"].find((f) => existsSync(f));

await build({
  entryPoints: [entry],
  define: { __INDEX_HTML__: indexHtml ? JSON.stringify(readFileSync(indexHtml, "utf8")) : "null" },
  outfile,
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  mainFields: ["module", "main"],
  conditions: ["workerd", "worker", "browser", "import"],
  minify: !dev,
  sourcemap: false,
  logLevel: "warning",
});
console.log(`${outfile}: ${(statSync(outfile).size / 1024).toFixed(1)} KB`);
