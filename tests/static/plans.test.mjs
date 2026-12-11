// The web app's side of the student's own plans: signing in, which model is asked for, and Mac apps that can't yet.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSync } from "esbuild";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../.."), dir = fs.mkdtempSync(path.join(os.tmpdir(), "nf-plans-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const js = path.join(dir, "app.mjs");
buildSync({ stdin: { contents: ["plans", "models", "store", "api"].map((f) => `export * from "./web/src/lib/${f}";`).join("\n"), resolveDir: root, loader: "ts" }, bundle: true, format: "esm", platform: "browser", define: { "process.env.NODE_ENV": '"production"' }, outfile: js, logLevel: "error" });

// What a browser has, as far as these need it.
const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) };
globalThis.location = { pathname: "/", search: "" };
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
let n = 0;
/** The web app, opened in a Mac app that can do these things. */
async function opened(mac, saved = {}) {
  kept.clear();
  for (const [k, v] of Object.entries(saved)) kept.set(k, v);
  globalThis.notefinch = mac ? { ai: mac } : undefined;
  return import(`${pathToFileURL(js)}?${++n}`);
}
const tick = () => new Promise((r) => setTimeout(r, 5));
/** A Mac app whose sign-ins end when the test says so. */
function mac(state) {
  const m = { state, signIns: [], cancelled: 0, ran: [],
    status: async () => ({ claude: m.state, codex: m.state }),
    signIn: (which) => new Promise((done) => m.signIns.push({ which, done })),
    cancelSignIn: async () => { m.cancelled++; },
    models: async () => [{ id: "gpt-a", name: "GPT A" }],
    run: async (_which, ask) => { m.ran.push(ask); return m.replies.shift(); } };
  return m;
}

test("a plan that's ready needs nothing", async () => {
  const m = mac("ready"), a = await opened(m);
  assert.equal(await a.connect("claude"), true);
  assert.equal(a.asking.plan, null);
  assert.equal(m.signIns.length, 0);
});

test("signed out, it goes straight to signing in, and carries on once that's done", async () => {
  const m = mac("signed-out"), a = await opened(m);
  const r = a.connect("claude");
  await tick();
  assert.deepEqual([a.asking.plan, a.asking.step, m.signIns[0].which], ["claude", "signing", "claude"]);
  assert.equal(await a.connect("codex"), false, "one at a time");
  m.signIns[0].done({ ok: true });
  assert.equal(await r, true);
  assert.equal(a.asking.plan, null);
  assert.equal(m.cancelled, 0);
});

test("cancelling stops the Mac app too, and a late answer changes nothing", async () => {
  const m = mac("signed-out"), a = await opened(m);
  const r = a.connect("codex");
  await tick();
  a.end(false);
  assert.equal(await r, false);
  assert.equal(m.cancelled, 1);
  m.signIns[0].done({ ok: true });
  await tick();
  assert.equal(a.asking.plan, null);
});

test("opening it again starts over, and the first one ending changes nothing", async () => {
  const m = mac("signed-out"), a = await opened(m);
  const r = a.connect("claude");
  await tick();
  a.signIn("claude");
  m.signIns[0].done({ cancelled: true });
  await tick();
  assert.equal(a.asking.step, "signing");
  m.signIns[1].done({ ok: true });
  assert.equal(await r, true);
});

test("a sign-in that fails says so and can be tried again", async () => {
  const m = mac("signed-out"), a = await opened(m);
  const r = a.connect("claude");
  await tick();
  m.signIns[0].done({ error: "The Claude sign-in didn't finish." });
  await tick();
  assert.deepEqual([a.asking.step, a.asking.error], ["failed", "The Claude sign-in didn't finish."]);
  a.signIn("claude");
  assert.equal(a.asking.step, "signing");
  m.signIns[1].done({ ok: true });
  assert.equal(await r, true);
});

test("a program that isn't there is offered, then checked for again", async () => {
  const m = mac("missing"), a = await opened(m);
  const r = a.connect("codex");
  await tick();
  assert.deepEqual([a.asking.step, a.asking.again], ["missing", false]);
  await a.check("codex", true);
  assert.deepEqual([a.asking.step, a.asking.again], ["missing", true]);
  m.state = "signed-out";
  await a.check("codex", true);
  assert.equal(a.asking.step, "signing", "now it's there, so on to signing in");
  a.end(false);
  assert.equal(await r, false);
});

test("a Mac app that can't start a sign-in still gets the steps", async () => {
  const m = mac("signed-out");
  for (const k of ["signIn", "cancelSignIn", "models"]) delete m[k];
  const a = await opened(m);
  const r = a.connect("claude");
  await tick();
  assert.deepEqual([a.asking.step, a.asking.missing], ["steps", false]);
  m.state = "ready";
  await a.check("claude", true);
  assert.equal(await r, true);
  assert.deepEqual(a.planModels("claude").map((x) => x.name), ["Sonnet 5.5"], "nor offers models it can't be told about");
  assert.deepEqual(a.planModels("codex").map((x) => x.name), ["Automatic"]);
});

// ---- answers

async function asks(m, saved) {
  const a = await opened(m, { "ai-runs-on": "claude", ...saved });
  globalThis.fetch = async (_path, o) => { const b = JSON.parse(o.body); return Response.json(b.answers.length ? { done: true, said: b.answers } : { ask: { system: "S", messages: [] } }); };
  return a;
}
test("a signed-out plan offers to sign in, then asks again", async () => {
  const m = mac("ready"), a = await asks(m);
  m.replies = [{ error: "You're signed out of Claude.", needs: "signed-out" }, { text: "Hi" }];
  const r = a.askAi("/x", {});
  await tick();
  assert.deepEqual([a.asking.plan, a.asking.step], ["claude", "offer"], "asks first, though the program says it's signed in");
  assert.equal(m.signIns.length, 0);
  a.signIn("claude");
  m.signIns[0].done({ ok: true });
  assert.deepEqual((await r).said, ["Hi"]);
});
test("turned down, the answer fails with why", async () => {
  const m = mac("ready"), a = await asks(m);
  m.replies = [{ error: "You're signed out of Claude.", needs: "signed-out" }];
  const r = assert.rejects(a.askAi("/x", {}), /signed out of Claude/);
  await tick();
  a.end(false);
  await r;
});
test("it offers once, so one that keeps being refused doesn't go round and round", async () => {
  const m = mac("ready"), a = await asks(m);
  m.replies = [{ error: "Out.", needs: "signed-out" }, { error: "Still out.", needs: "signed-out" }];
  const r = assert.rejects(a.askAi("/x", {}), /Still out/);
  await tick();
  a.signIn("claude");
  m.signIns[0].done({ ok: true });
  await r;
  assert.equal(m.ran.length, 2);
});

// ---- models

test("each plan remembers its own model, and the Mac app is told it", async () => {
  const m = mac("ready"), a = await asks(m);
  m.replies = [{ text: "1" }, { text: "2" }, { text: "3" }];
  await a.askAi("/x", {});
  a.setPlanModel("claude", "claude-opus-5-5");
  a.setPlanModel("codex", "gpt-a");
  await a.askAi("/x", {});
  a.state.runsOn = "codex";
  await a.askAi("/x", {});
  assert.deepEqual(m.ran.map((x) => x.model), [undefined, "claude-opus-5-5", "gpt-a"]);
  a.setPlanModel("claude", "claude-sonnet-5-5");
  assert.equal(kept.get("ai-model-claude"), "", "the one it starts with is the same as not choosing");
  const b = await opened(m, { "ai-model-claude": "claude-fable-5-2" });
  assert.equal(b.askedModel("claude"), "claude-fable-5-2");
});
test("the models on offer", async () => {
  const m = mac("ready"), a = await opened(m, { "ai-model-codex": "gone" });
  assert.deepEqual(a.planModels("claude").map((x) => x.name), ["Opus 5.5", "Sonnet 5.5", "Haiku 5.5", "Fable 5.2"]);
  assert.deepEqual(a.planModels("codex").map((x) => x.name), ["Automatic", "gone"], "what's chosen is there while it finds out");
  await a.loadCodex();
  assert.deepEqual(a.planModels("codex").map((x) => x.name), ["Automatic", "GPT A"]);
  assert.equal(a.askedModel("codex"), undefined, "one the plan no longer has isn't asked for");
});
test("the AppKeep balance offers Claude's models, plus whichever is chosen", async () => {
  const a = await opened(null), model = (id, name, times, images = true) => ({ id, name, times, images });
  const ai = { enabled: true, model: "", effort: "low", default_model: "claude-haiku-5-5", can_change: true, appkeep: { model: null, effort: null },
    models: [model("claude-haiku-5-5", "Claude Haiku 5.5", 1), model("claude-opus-5-5", "Claude Opus 5.5", 40), model("words-1", "Words 1", 2, false)] };
  const names = (x, all) => a.balanceModels(x, all).map((c) => `${c.name}: ${c.note}`);
  assert.deepEqual(names(ai), ["Opus 5.5: 40× cost", "Haiku 5.5: Default"], "only ones this account can use");
  assert.deepEqual(names(ai, true), ["Opus 5.5: 40× cost", "Haiku 5.5: Default", "Words 1: 2× cost, no photos"]);
  assert.deepEqual(names({ ...ai, model: "words-1" }).at(-1), "Words 1: 2× cost, no photos");
  assert.equal(a.usedModel({ ...ai, model: "words-1", appkeep: { model: "claude-opus-5-5" } }), "claude-opus-5-5", "AppKeep's own setting wins");
  assert.equal(a.usedModel(ai), "claude-haiku-5-5");
  assert.deepEqual(names({ ...ai, models: [] }).length, 4, "without AppKeep's list, Claude's own");
  assert.deepEqual([a.toSave(ai, "claude-haiku-5-5"), a.toSave(ai, "claude-opus-5-5")], ["", "claude-opus-5-5"]);
});
