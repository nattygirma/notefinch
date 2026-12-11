import { test } from "node:test";
import assert from "node:assert/strict";
import { useServer, owner, member, visitor, ok, status, queueAi, aiCalls, events, newSet, TEXT } from "./lib/client.mjs";
useServer();

test("a set keeps its words, its course and its title", async () => {
  const course = ok(await owner.post("/api/courses", { name: "Biology", color: "green", exam_date: "2027-01-20" })).id;
  const id = await newSet(owner, { course_id: course, kind: "pdf", name: "ch1.pdf" });
  const s = ok(await owner.get(`/api/sets/${id}`));
  assert.equal(s.title, "Cells"); assert.equal(s.course_id, course); assert.equal(s.source_kind, "pdf"); assert.equal(s.chars, TEXT.length);
  assert.equal(ok(await owner.get(`/api/sets/${id}/source`)).text, TEXT);
  ok(await owner.patch(`/api/sets/${id}`, { title: "Cell energy", notes: "# Mine" }));
  assert.equal(ok(await owner.get(`/api/sets/${id}`)).notes, "# Mine");
  ok(await owner.del(`/api/courses/${course}`));
  assert.equal(ok(await owner.get(`/api/sets/${id}`)).course_id, null, "the set outlives its course");
});
test("too little text, too much text, or rubbish is refused in plain words", async () => {
  status(await owner.post("/api/sets", { text: "hi" }), 422);
  status(await owner.post("/api/sets", { text: "x".repeat(600_001) }), 422);
  status(await owner.post("/api/sets", "not json", { headers: { "content-type": "application/json" } }), 422);
  status(await owner.post("/api/sets", { text: TEXT, course_id: 99999 }), 404);
  const id = await newSet(owner, { url: "javascript:alert(1)", kind: "nope" });
  const s = ok(await owner.get(`/api/sets/${id}`));
  assert.equal(s.source_url, null); assert.equal(s.source_kind, "text");
});

test("notes stream in, are saved, and name an untitled set", async () => {
  const id = await newSet(owner, { title: "" });
  await queueAi([{ text: "# How Cells **Work**\n\n- one" }]);
  const r = await owner.post(`/api/sets/${id}/notes`);
  const e = events(r);
  assert.equal(e.text, "# How Cells **Work**\n\n- one");
  assert.ok(e.last.done); assert.equal(e.last.title, "How Cells Work");
  const s = ok(await owner.get(`/api/sets/${id}`));
  assert.equal(s.notes, "# How Cells **Work**\n\n- one"); assert.equal(s.busy, false);
  const [call] = await aiCalls();
  assert.equal(call.model, "claude-haiku-5-5", "the cheap model, always");
  assert.match(JSON.stringify(call.messages), /Glycolysis/);
});
test("notes name a recording still called by its date, and leave a title of your own alone", async () => {
  for (const [title, want] of [["Recorded Dec 10", "How Cells Work"], ["Dr Lee on cells", "Dr Lee on cells"]]) {
    const id = await newSet(owner, { kind: "audio", name: "Recorded Dec 10", title });
    await queueAi([{ text: "# How Cells Work\n\n- one" }]);
    assert.equal(events(await owner.post(`/api/sets/${id}/notes`)).last.title, want);
  }
});
test("a long book is read in parts, and every part gets in", async () => {
  const para = (i) => `Fact number ${i}: ` + "cells and energy and more words to fill the page. ".repeat(20);
  const text = Array.from({ length: 330 }, (_, i) => para(i)).join("\n\n");
  const id = await newSet(owner, { text });
  await queueAi([{ text: "# Book\n\nA" }, { text: "## B" }, { text: "## C" }]);
  const e = events(await owner.post(`/api/sets/${id}/notes`));
  const calls = await aiCalls();
  assert.equal(calls.length, 3);
  assert.equal(e.text, "# Book\n\nA\n\n## B\n\n## C");
  const asked = calls.map((c) => c.messages[0].content).join("\n");
  for (const i of [0, 120, 200, 329]) assert.ok(asked.includes(`Fact number ${i}:`), `fact ${i}`);
});
test("when the AI fails part way, nothing is saved and it can be tried again", async () => {
  const id = await newSet(owner);
  await queueAi([{ text: "# Half", error: true }]);
  const e = events(await owner.post(`/api/sets/${id}/notes`));
  assert.ok(e.last.error, "says so");
  const s = ok(await owner.get(`/api/sets/${id}`));
  assert.equal(s.notes, ""); assert.equal(s.busy, false, "not stuck");
  assert.ok(events(await owner.post(`/api/sets/${id}/notes`)).last.done);
});
test("an empty balance asks for a top-up and leaves the set usable", async () => {
  const id = await newSet(owner);
  await queueAi([], { broke: true });
  for (const r of [await owner.post(`/api/sets/${id}/notes`), await owner.post(`/api/sets/${id}/chat`, { message: "hi" })]) assert.match(r.text, /top-up/);
  for (const r of [await owner.post(`/api/sets/${id}/cards/make`), await owner.post("/api/youtube", { url: "youtu.be/dQw4w9WgXcQ" })]) { status(r, 402); assert.match(r.body.top_up, /top-up/); }
  await queueAi([]);
  assert.ok(ok(await owner.post(`/api/sets/${id}/cards/make`)).added > 0);
});
test("two tabs can't both pay for the same notes", async () => {
  const id = await newSet(owner);
  await queueAi([{ text: "x".repeat(4000) }]);
  const [a, b] = await Promise.all([owner.post(`/api/sets/${id}/cards/make`), owner.post(`/api/sets/${id}/quiz/make`)]);
  assert.ok([a.status, b.status].includes(409), `${a.status} ${b.status}`);
});

test("one student can't see or touch another's work", async () => {
  const id = await newSet(owner), course = ok(await owner.post("/api/courses", { name: "Private" })).id;
  ok(await owner.post(`/api/sets/${id}/cards`, { front: "F", back: "B" }));
  await queueAi([]);
  ok(await owner.post(`/api/sets/${id}/quiz/make`, { kinds: ["short"] }));
  const s = ok(await owner.get(`/api/sets/${id}`)), card = s.cards[0].id, q = s.questions[0].id;
  for (const r of [
    await member.get(`/api/sets/${id}`), await member.get(`/api/sets/${id}/source`), await member.patch(`/api/sets/${id}`, { title: "Mine now" }), await member.del(`/api/sets/${id}`),
    await member.post(`/api/sets/${id}/notes`), await member.post(`/api/sets/${id}/chat`, { message: "what's in it" }), await member.del(`/api/sets/${id}/chat`), await member.post(`/api/sets/${id}/share`, { on: true }),
    await member.post(`/api/sets/${id}/cards`, { front: "x", back: "y" }), await member.post(`/api/sets/${id}/attempts`, { score: 1, total: 1 }), await member.post(`/api/sets/${id}/quiz/make`), await member.post(`/api/sets/${id}/cards/make`),
    await member.patch(`/api/cards/${card}`, { front: "x", back: "y" }), await member.del(`/api/cards/${card}`), await member.post(`/api/cards/${card}/review`, { rating: 3 }), await member.post(`/api/questions/${q}/grade`, { answer: "x" }),
    await member.patch(`/api/courses/${course}`, { name: "x" }), await member.del(`/api/courses/${course}`), await member.post("/api/sets", { text: TEXT, course_id: course }),
    await member.get(`/api/study?set=${id}`), await member.tool("get_set", { id }), await member.tool("add_cards", { id, cards: [{ front: "x", back: "y" }] }),
  ]) status(r, 404);
  assert.ok(!JSON.stringify(ok(await member.get("/api/me"))).includes("Private"));
  assert.equal(ok(await owner.get(`/api/sets/${id}`)).title, "Cells");
});
test("nobody gets in without signing in, except by a share link", async () => {
  for (const p of ["/api/me", "/api/sets/1", "/api/study"]) status(await visitor.get(p), 401);
  status(await visitor.post("/_altstack/tools/list_sets"), 401);
  const page = await visitor.get("/set/1");
  status(page, 302); assert.match(page.headers.get("location"), /^\/_altstack\/login\?next=%2Fset%2F1/);
  status(await visitor.get("/wp-admin"), 404);
  status(await visitor.get("/api/nope"), 401);
});
test("a share link shows notes and cards only, and can be turned off", async () => {
  const id = await newSet(owner, { notes: "# Shared notes" });
  ok(await owner.post(`/api/sets/${id}/cards`, { front: "Front", back: "Back" }));
  await queueAi([]);
  await owner.post(`/api/sets/${id}/chat`, { message: "secret question" });
  const url = new URL(ok(await owner.post(`/api/sets/${id}/share`, { on: true })).share_url);
  assert.equal(ok(await owner.post(`/api/sets/${id}/share`, { on: true })).share_url, url.href, "the same link again");
  const r = await visitor.get(url.pathname.replace("/s/", "/public/"));
  assert.deepEqual(ok(r), { title: "Cells", notes: "# Shared notes", cards: [{ front: "Front", back: "Back" }] });
  assert.ok(!/secret question|Glycolysis|example\.com/.test(r.text));
  status(await visitor.get(url.pathname), 200);
  ok(await owner.post(`/api/sets/${id}/share`, { on: false }));
  status(await visitor.get(url.pathname.replace("/s/", "/public/")), 404);
  for (const p of ["/public/null", "/public/%00", "/public/' OR 1=1 --"]) status(await visitor.get(p), 404);
});
test("deleting a set takes everything with it", async () => {
  const id = await newSet(owner, { notes: "# n" });
  await queueAi([]);
  ok(await owner.post(`/api/sets/${id}/cards/make`)); ok(await owner.post(`/api/sets/${id}/quiz/make`)); await owner.post(`/api/sets/${id}/chat`, { message: "hi there" });
  const card = ok(await owner.get(`/api/sets/${id}`)).cards[0].id;
  ok(await owner.post(`/api/cards/${card}/review`, { rating: 1 }));
  ok(await owner.del(`/api/sets/${id}`));
  status(await owner.get(`/api/sets/${id}`), 404); status(await owner.post(`/api/cards/${card}/review`, { rating: 1 }), 404);
});

test("YouTube captions come back as text", async () => {
  const r = ok(await owner.post("/api/youtube", { url: "https://youtu.be/dQw4w9WgXcQ" }));
  assert.match(r.text, /magma/); assert.equal(r.title, "How volcanoes work"); assert.equal(r.url, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  status(await owner.post("/api/youtube", { url: "https://youtu.be/nocaptions0" }), 422);
  status(await owner.post("/api/youtube", { url: "https://evil.com" }), 422);
});
test("photos are read, and only photos", async () => {
  await queueAi([]);
  assert.match(ok(await owner.post("/api/read-images", { images: [{ type: "image/png", data: "iVBORw0KGgo=" }] })).text, /chlorophyll/);
  await queueAi([{ text: "NOTHING" }]);
  assert.equal(ok(await owner.post("/api/read-images", { images: [{ type: "image/png", data: "iVBORw0KGgo=" }] })).text, "");
  for (const images of [[], null, [{ type: "image/svg+xml", data: "PHN2Zz4=" }], [{ type: "image/png", data: "<script>" }], Array(7).fill({ type: "image/png", data: "aaaa" })]) status(await owner.post("/api/read-images", { images }), 422);
});
test("a page can't be fooled into running someone else's code", async () => {
  const csp = (await owner.get("/")).headers.get("content-security-policy") ?? "";
  if (csp) { assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'(;|$)/); assert.match(csp, /object-src 'none'/); }
});
