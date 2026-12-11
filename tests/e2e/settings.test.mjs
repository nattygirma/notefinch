import { test } from "node:test";
import assert from "node:assert/strict";
import { admin, aiCalls, member, newSet, ok, owner, queueAi, request, status, useServer, visitor } from "./lib/client.mjs";

useServer();
const USUAL = { enabled: true, model: "", effort: "low" };
const reset = async () => { await queueAi([]); ok(await owner.put("/api/settings/ai", USUAL)); };
const makeCards = async (c = member) => c.post(`/api/sets/${await newSet(c)}/cards/make`, { count: 5 });

test("settings start on the cheapest model, thinking quickly", async () => {
  await reset();
  const s = ok(await member.get("/api/settings/ai"));
  assert.deepEqual({ enabled: s.enabled, model: s.model, effort: s.effort, can_change: s.can_change }, { ...USUAL, can_change: false });
  assert.equal(s.default_model, "claude-haiku-5-5");
  assert.equal(s.models.find((m) => m.id === "claude-opus-5-5").times, 40);
  assert.equal(s.models.find((m) => m.id === "textonly-1").images, false);
  assert.ok(!s.models.some((m) => m.id === "needs-a-key"), "models this account can't use aren't offered");
  ok(await makeCards());
  const call = (await aiCalls()).at(-1);
  assert.deepEqual([call.model, call.effort], ["claude-haiku-5-5", "low"]);
});

test("the model and thinking chosen are the ones used", async () => {
  await reset();
  ok(await admin.put("/api/settings/ai", { model: "claude-sonnet-5-5", effort: "high" }));
  ok(await makeCards());
  const call = (await aiCalls()).at(-1);
  assert.deepEqual([call.model, call.effort], ["claude-sonnet-5-5", "high"]);
  ok(await admin.put("/api/settings/ai", { model: "claude-haiku-5-5" }));
  assert.equal(ok(await owner.get("/api/settings/ai")).model, "", "picking the usual one is the same as not choosing");
  await reset();
});

test("the Model menu's Claude models can all be chosen, and its short version leaves out the costs", async () => {
  await reset();
  for (const id of ["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2"]) {
    ok(await owner.put("/api/settings/ai", { model: id }));
    const s = ok(await member.get("/api/settings/ai?brief"));
    assert.deepEqual([s.model, s.default_model, s.can_change, "used" in s], [id, "claude-haiku-5-5", false, false]);
    ok(await makeCards());
    assert.equal((await aiCalls()).at(-1).model, id);
  }
  status(await visitor.get("/api/settings/ai?brief"), 401);
  await reset();
});

test("members can look, owners and admins can change", async () => {
  await reset();
  status(await member.put("/api/settings/ai", { enabled: false }), 403);
  status(await visitor.get("/api/settings/ai"), 401);
  status(await visitor.put("/api/settings/ai", { enabled: false }), 401);
  status(await owner.put("/api/settings/ai", { model: "made-up" }), 422);
  status(await owner.put("/api/settings/ai", { model: "needs-a-key" }), 422);
  status(await owner.put("/api/settings/ai", { model: 7 }), 422);
  status(await owner.put("/api/settings/ai", { effort: "max" }), 422);
  assert.deepEqual(ok(await owner.put("/api/settings/ai", {})), USUAL);
});

test("turned off, nothing asks the AI and everything else works", async () => {
  await reset();
  const id = await newSet(member);
  ok(await owner.put("/api/settings/ai", { enabled: false }));
  for (const [p, b] of [["notes", {}], ["cards/make", { count: 5 }], ["quiz/make", { count: 5 }], ["chat", { message: "Why?" }]]) {
    const r = await member.post(`/api/sets/${id}/${p}`, b);
    assert.equal(r.status, 403, p);
    assert.equal(r.body.reason, "ai_off", p);
  }
  const photo = await member.post("/api/read-images", { images: [{ type: "image/jpeg", data: "AAAA" }] });
  assert.equal(photo.body.reason, "ai_off", photo.text);
  assert.equal((await aiCalls()).length, 0);
  const s = ok(await member.get(`/api/sets/${id}`));
  assert.deepEqual([s.ai_on, s.busy], [false, false], "and it isn't left locked");
  ok(await member.post(`/api/sets/${id}/cards`, { front: "Q", back: "A" }));
  await reset();
  ok(await member.post(`/api/sets/${id}/cards/make`, { count: 5 }));
});

test("the owner's choice on AppKeep is shown", async () => {
  await queueAi([], { owner: { model: "claude-opus-5-5", effort: "medium" } });
  assert.deepEqual(ok(await member.get("/api/settings/ai")).appkeep, { model: "claude-opus-5-5", effort: "medium" });
  await reset();
});

test("each member sees what their own replies cost", async () => {
  await reset();
  const before = ok(await admin.get("/api/settings/ai")).used;
  const others = ok(await owner.get("/api/settings/ai")).used.n;
  ok(await makeCards(admin)); ok(await makeCards(admin));
  const after = ok(await admin.get("/api/settings/ai")).used;
  assert.equal(after.n - before.n, 2);
  assert.equal(after.micros - before.micros, 8400);
  assert.equal(after.waiting, 0);
  assert.equal(ok(await owner.get("/api/settings/ai")).used.n, others);
});

test("the settings pages open by address", async () => {
  for (const p of ["/settings", "/settings/ai", "/settings/mcp"]) assert.equal((await request("dev-member", "GET", p)).status, 200, p);
  status(await request("dev-member", "GET", "/settings/nope"), 404);
  const out = await request(null, "GET", "/settings/mcp");
  assert.match(out.headers.get("location"), /^\/_altstack\/login\?next=%2Fsettings%2Fmcp/);
});

// ---- the Mac app, with the student's own Claude or ChatGPT plan

const mac = (c, p, b = {}, answers = []) => c.post(p, { ...b, answers }, { headers: { "x-notefinch-ai": "mac" } });

test("their own plan: asks the Mac app, then uses its answer, and the AppKeep balance isn't touched", async () => {
  await reset();
  await queueAi([], { broke: true });
  const before = ok(await member.get("/api/settings/ai")).used.n;
  const id = await newSet(member, { title: "" });

  const asked = ok(await mac(member, `/api/sets/${id}/notes`));
  assert.match(asked.ask.system, /./);
  assert.match(asked.ask.messages[0].content, /glucose/);
  assert.equal(asked.ask.effort, "low");
  assert.equal(ok(await member.get(`/api/sets/${id}`)).busy, false, "not locked while the Mac is thinking");
  const wrote = ok(await mac(member, `/api/sets/${id}/notes`, {}, ["# Cell energy\n\n## Basics\n\n- **Glucose** is fuel"]));
  assert.deepEqual(wrote, { done: true, title: "Cell energy" });

  assert.ok(ok(await mac(member, `/api/sets/${id}/cards/make`, { count: 5 })).ask.schema.properties.cards);
  assert.equal(ok(await mac(member, `/api/sets/${id}/cards/make`, { count: 5 }, ['Here you go:\n```json\n{"cards":[{"front":"Fuel?","back":"Glucose"}]}\n```'])).added, 1, "words around the JSON are fine");

  const quiz = JSON.stringify({ questions: [{ kind: "short", prompt: "What is fuel?", options: [], answer: "Glucose", explain: "It is." }] });
  assert.equal(ok(await mac(member, `/api/sets/${id}/quiz/make`, { count: 5 }, [quiz])).added, 1);
  const q = ok(await member.get(`/api/sets/${id}`)).questions[0].id;
  assert.deepEqual(ok(await mac(member, `/api/questions/${q}/grade`, { answer: "Sugar" }, ['{"correct":true,"feedback":"Yes."}'])), { correct: true, feedback: "Yes." });

  ok(await mac(member, `/api/sets/${id}/chat`, { message: "Why?" }, ["Because."]));
  const again = ok(await mac(member, `/api/sets/${id}/chat`, { message: "And then?" }));
  assert.deepEqual(again.ask.messages.map((m) => m.content), ["Why?", "Because.", "And then?"]);
  const img = { images: [{ type: "image/jpeg", data: "AAAA" }] };
  assert.equal(ok(await mac(member, "/api/read-images", img)).ask.messages[0].content[0].type, "image");
  assert.equal(ok(await mac(member, "/api/read-images", img, ["Page one"])).text, "Page one");

  const s = ok(await member.get(`/api/sets/${id}`));
  assert.deepEqual([s.title, s.cards.length, s.messages.length, s.busy], ["Cell energy", 1, 2, false]);
  assert.equal((await aiCalls()).length, 0);
  assert.equal(ok(await member.get("/api/settings/ai")).used.n, before);
  await reset();
});

test("their own plan: long material is asked about part by part", async () => {
  await reset();
  const id = await newSet(member, { text: "Cells need energy to live and grow every day. ".repeat(4000), title: "Long" });
  const first = ok(await mac(member, `/api/sets/${id}/notes`)).ask.messages[0].content;
  assert.match(first, /part 1 of 2/);
  assert.match(ok(await mac(member, `/api/sets/${id}/notes`, {}, ["# One"])).ask.messages[0].content, /part 2 of 2/);
  ok(await mac(member, `/api/sets/${id}/notes`, {}, ["# One", "## Two"]));
  assert.equal(ok(await member.get(`/api/sets/${id}`)).notes, "# One\n\n## Two");
});

test("their own plan: someone else's set, bad answers and AI turned off are still refused", async () => {
  await reset();
  const id = await newSet(member);
  status(await mac(admin, `/api/sets/${id}/notes`), 404);
  status(await mac(visitor, `/api/sets/${id}/notes`), 401);
  status(await mac(member, `/api/sets/${id}/notes`, {}, [" "]), 502);
  status(await mac(member, `/api/sets/${id}/cards/make`, { count: 5 }, ["I'd rather not."]), 502);
  assert.equal(ok(await member.get(`/api/sets/${id}`)).busy, false);
  ok(await owner.put("/api/settings/ai", { enabled: false }));
  for (const answers of [[], ["# Notes"]]) assert.equal((await mac(member, `/api/sets/${id}/notes`, {}, answers)).body.reason, "ai_off");
  await reset();
});
