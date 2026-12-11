// Starts an isolated Notefinch dev server for the e2e suite: its own bundle,
// its own wrangler config and its own persisted state under tests/.e2e-build/
// (wiped at every start), on free ports. stop() kills the whole process group,
// and an exit hook makes sure nothing is left running if the runner dies.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync, openSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
export const BUILD_DIR = path.join(APP_DIR, "tests/.e2e-build");
export const STATE_DIR = path.join(BUILD_DIR, "state");

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: APP_DIR, encoding: "utf8", env: { ...process.env, WRANGLER_SEND_METRICS: "false" }, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed (${r.status}):\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

const live = new Set();
function killGroup(child, signal) {
  if (!child?.pid) return;
  try { process.kill(-child.pid, signal); } catch {}
  try { child.kill(signal); } catch {}
}
let hooked = false;
function hookExit() {
  if (hooked) return;
  hooked = true;
  const killAll = () => { for (const c of live) killGroup(c, "SIGKILL"); live.clear(); };
  process.on("exit", killAll);
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(sig, () => { killAll(); process.exit(130); });
  }
  process.on("uncaughtException", (e) => { killAll(); console.error(e); process.exit(1); });
}

/**
 * Builds, migrates and starts the server in `dir` (default tests/.e2e-build: worker.js,
 * wrangler.jsonc, state/, static/, wrangler.log). Returns { base, port, stateDir, stop(), log() }.
 */
export async function startServer({ quiet = true, dir = BUILD_DIR } = {}) {
  hookExit();
  const stateDir = path.join(dir, "state");
  const logFile = path.join(dir, "wrangler.log");
  // A runner that was killed outright (SIGKILL) can't clean up: stop its server now.
  const pidFile = path.join(dir, "server.pid");
  if (existsSync(pidFile)) {
    const stale = Number(readFileSync(pidFile, "utf8"));
    if (stale > 0) { try { process.kill(-stale, "SIGKILL"); } catch {} }
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(path.join(dir, "static"), { recursive: true }); // empty assets dir: dist/static may not exist

  run(process.execPath, ["scripts/build-worker.mjs", "--dev", "--out", path.relative(APP_DIR, path.join(dir, "worker.js"))]);
  const config = {
    name: "notefinch-e2e",
    main: "worker.js",
    compatibility_date: "2026-10-01",
    compatibility_flags: ["nodejs_compat"],
    d1_databases: [{ binding: "DB", database_name: "notefinch-e2e", database_id: "00000000-0000-0000-0000-000000000000", migrations_dir: path.relative(dir, path.join(APP_DIR, "migrations")) }],
    kv_namespaces: [{ binding: "KV", id: "notefinch-e2e-kv" }],
    r2_buckets: [{ binding: "MEDIA", bucket_name: "notefinch-e2e-media" }],
    assets: { directory: "static", binding: "ASSETS", run_worker_first: true, not_found_handling: "none" },
  };
  const configPath = path.join(dir, "wrangler.jsonc");
  writeFileSync(configPath, JSON.stringify(config, null, 2));
  run("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", stateDir, "-c", configPath]);

  const port = await freePort();
  let inspector = await freePort();
  while (inspector === port) inspector = await freePort();
  const out = openSync(logFile, "a");
  const child = spawn("npx", ["wrangler", "dev", "-c", configPath, "--persist-to", stateDir, "--port", String(port), "--ip", "127.0.0.1",
    "--inspector-port", String(inspector), "--show-interactive-dev-session=false"], {
    cwd: APP_DIR, detached: true, stdio: ["ignore", out, out], env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
  });
  live.add(child);
  writeFileSync(pidFile, String(child.pid));
  let exited = null;
  child.on("exit", (code) => { exited = code ?? -1; live.delete(child); });

  const base = `http://127.0.0.1:${port}`;
  const stop = async () => {
    if (exited !== null) return;
    killGroup(child, "SIGTERM");
    const until = Date.now() + 5000;
    while (exited === null && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
    killGroup(child, "SIGKILL");
    live.delete(child);
    rmSync(pidFile, { force: true });
  };
  const log = () => (existsSync(logFile) ? readFileSync(logFile, "utf8") : "");

  const deadline = Date.now() + 90_000;
  for (;;) {
    if (exited !== null) throw new Error(`wrangler dev exited (${exited}) before it was ready:\n${log().slice(-4000)}`);
    try {
      const r = await fetch(`${base}/healthz`);
      if (r.ok) break;
    } catch {}
    if (Date.now() > deadline) { await stop(); throw new Error(`wrangler dev didn't answer /healthz in time:\n${log().slice(-4000)}`); }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!quiet) console.log(`notefinch e2e server on ${base}`);
  return { base, port, stateDir, stop, log };
}
