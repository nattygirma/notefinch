// Test helpers: one shared server per test file (or the runner's), HTTP
// clients signed in as the three dev members, and the AI stand-in.
import { before, after } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import path from "node:path";
import { startServer, BUILD_DIR } from "./server.mjs";

let base = process.env.E2E_BASE_URL ?? null;
let server = null;
let ready = null;

/** Call once at the top of every test file: uses the runner's server or starts a private one. */
export function useServer() {
  const dir = path.join(BUILD_DIR, `solo-${process.pid}`);
  if (!base && !ready) {
    ready = startServer({ dir }).then((s) => { server = s; base = s.base; });
    ready.catch(() => {});
  }
  before(() => ready, { timeout: 180_000 });
  after(async () => {
    if (!server) return;
    await server.stop();
    rmSync(dir, { recursive: true, force: true });
  });
}

export const baseUrl = () => { if (!base) throw new Error("call useServer() first"); return base; };

export async function request(as, method, p, data, opts = {}) {
  if (ready) await ready;
  const headers = { ...(opts.headers ?? {}) };
  if (as) headers.cookie = `dev_as=${as}`;
  let payload;
  if (data instanceof FormData || data instanceof URLSearchParams || typeof data === "string") payload = data;
  else if (data !== undefined) { payload = JSON.stringify(data); headers["content-type"] ??= "application/json"; }
  const res = await fetch(baseUrl() + p, { method, headers, body: payload, redirect: opts.redirect ?? "manual" });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch {}
  return { status: res.status, headers: res.headers, text, body };
}

function client(as) {
  return {
    as,
    get: (p, opts) => request(as, "GET", p, undefined, opts),
    post: (p, data, opts) => request(as, "POST", p, data ?? {}, opts),
    put: (p, data, opts) => request(as, "PUT", p, data ?? {}, opts),
    patch: (p, data, opts) => request(as, "PATCH", p, data ?? {}, opts),
    del: (p, data, opts) => request(as, "DELETE", p, data, opts),
    tool: (name, args = {}) => request(null, "POST", `/_altstack/tools/${name}`, args, { headers: { "x-dev-as": as } }),
  };
}

export const owner = client("dev-owner");
export const admin = client("dev-admin");
export const member = client("dev-member");
export const visitor = client(null);

export function ok(res, msg = "") {
  assert.ok(res.status >= 200 && res.status < 300, `${msg} expected 2xx, got ${res.status}: ${res.text.slice(0, 600)}`);
  return res.body;
}
export function status(res, code, msg = "") {
  assert.equal(res.status, code, `${msg} expected ${code}, got ${res.status}: ${res.text.slice(0, 600)}`);
  return res.body;
}

export async function waitFor(fn, { timeout = 10_000, interval = 150, message = "condition" } = {}) {
  const until = Date.now() + timeout;
  let last;
  for (;;) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    if (Date.now() > until) throw new Error(`Timed out waiting for ${message}${last instanceof Error ? `: ${last.message}` : ""}`);
    await new Promise((r) => setTimeout(r, interval));
  }
}

/** Queues replies for the AI stand-in: { text }, with stop_reason or error. */
export async function queueAi(replies, extra = {}) { return ok(await visitor.post("/_altstack/dev-ai", { replies, ...extra })); }
export async function aiCalls() { return (await visitor.get("/_altstack/dev-ai")).body.calls; }

/** A streamed answer: the text, and how it ended. */
export function events(res) {
  const all = res.text.split("\n\n").map((x) => /^data: (.*)$/m.exec(x)?.[1]).filter(Boolean).map((x) => JSON.parse(x));
  return { text: all.map((e) => e.delta ?? "").join(""), last: all.at(-1) };
}

export const TEXT = "Every living cell needs a steady supply of energy from glucose. Glycolysis happens in the cytoplasm and splits glucose into pyruvate. The citric acid cycle takes place inside the mitochondria. Oxidative phosphorylation makes most of the energy.";
export const newSet = async (c, b = {}) => ok(await c.post("/api/sets", { text: TEXT, title: "Cells", kind: "text", ...b })).id;
