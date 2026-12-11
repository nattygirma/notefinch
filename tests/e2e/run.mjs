#!/usr/bin/env node
// Runs the Notefinch e2e API suite against one isolated dev server.
//   node tests/e2e/run.mjs                 every *.test.mjs file, one after another
//   node tests/e2e/run.mjs sets learn      only files whose name contains "sets" or "learn"
// A single file also runs on its own (it starts its own server):
//   node --test --no-warnings tests/e2e/sets.test.mjs
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "./lib/server.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url));
const filters = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const passthrough = process.argv.slice(2).filter((a) => a.startsWith("-"));
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".test.mjs") && (!filters.length || filters.some((x) => f.includes(x))))
  .sort()
  .map((f) => path.join(dir, f));
if (!files.length) {
  console.error(`No test files match ${filters.join(", ")}`);
  process.exit(1);
}

const started = Date.now();
process.stdout.write("Starting the e2e server (build, migrate, wrangler dev)... ");
let server;
try {
  server = await startServer();
} catch (e) {
  console.error(`\n${e.message}`);
  process.exit(1);
}
console.log(`${server.base} (${((Date.now() - started) / 1000).toFixed(1)}s)`);

const reporter = passthrough.some((a) => a.startsWith("--test-reporter")) ? [] : ["--test-reporter=spec"];
const child = spawn(process.execPath, ["--test", "--test-concurrency=1", "--no-warnings", ...reporter, ...passthrough, ...files], {
  stdio: "inherit",
  env: { ...process.env, E2E_BASE_URL: server.base, E2E_STATE_DIR: server.stateDir, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --no-warnings`.trim() },
});
const stopAll = async (code) => {
  try { child.kill("SIGTERM"); } catch {}
  await server.stop();
  process.exit(code);
};
process.on("SIGINT", () => stopAll(130));
process.on("SIGTERM", () => stopAll(143));
child.on("exit", async (code, signal) => {
  await server.stop();
  if (code !== 0) console.error(`Server log: ${path.relative(process.cwd(), path.join(dir, "../.e2e-build/wrangler.log"))}`);
  console.log(`e2e finished in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  process.exit(code ?? (signal ? 1 : 0));
});
