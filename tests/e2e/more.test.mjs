// Several things in one set, cards from elsewhere, saving a friend's set, and audio lessons.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useServer, baseUrl, owner, member, visitor, ok, status, queueAi, aiCalls, events, newSet, TEXT } from "./lib/client.mjs";
useServer();
const SLIDES = "Slide one is about the structure of chloroplasts. Slide two covers the light reactions in the thylakoid membrane.";

test("a set grows with more material, which the notes, the tutor and the original all use", async () => {
  const id = await newSet(owner, { kind: "audio", name: "Lecture 3" });
  ok(await owner.post(`/api/sets/${id}/sources`, { kind: "pdf", name: "slides.pdf", text: SLIDES }));
  const s = ok(await owner.get(`/api/sets/${id}`));
  assert.deepEqual(s.sources.map((x) => [x.kind, x.name, x.chars]), [["audio", "Lecture 3", TEXT.length], ["pdf", "slides.pdf", SLIDES.length]]);
  assert.equal(s.chars, TEXT.length + SLIDES.length); assert.equal(s.source_kind, "audio"); assert.equal(s.notes_stale, false, "no notes to be out of date yet");
  assert.equal(ok(await owner.get(`/api/sets/${id}/source`)).text, `${TEXT}\n\n${SLIDES}`);
  assert.equal(ok(await owner.get(`/api/sets/${id}/source?source=${s.sources[1].id}`)).text, SLIDES);
  await queueAi([{ text: "# Both\n\n- one" }]);
  assert.ok(events(await owner.post(`/api/sets/${id}/notes`)).last.done);
  const asked = (await aiCalls())[0].messages[0].content;
  assert.match(asked, /\[From Lecture 3\]\nEvery living cell/); assert.match(asked, /\[From slides\.pdf\]\nSlide one/); assert.match(asked, /bring them together by topic/); assert.match(asked, /a mix of written/);
  // Adding or taking away after that puts the notes out of date, until they're written again.
  const third = ok(await owner.post(`/api/sets/${id}/sources`, { kind: "text", text: "Plants also respire at night, using oxygen and giving off carbon dioxide." })).id;
  assert.equal(ok(await owner.get(`/api/sets/${id}`)).notes_stale, true);
  await queueAi([{ text: "# Again" }]);
  assert.ok(events(await owner.post(`/api/sets/${id}/notes`)).last.done);
  assert.equal(ok(await owner.get(`/api/sets/${id}`)).notes_stale, false);
  ok(await owner.del(`/api/sets/${id}/sources/${third}`));
  const after = ok(await owner.get(`/api/sets/${id}`));
  assert.equal(after.notes_stale, true); assert.equal(after.sources.length, 2); assert.equal(after.chars, TEXT.length + SLIDES.length);
  assert.ok(!/respire/.test(ok(await owner.get(`/api/sets/${id}/source`)).text));
});
test("one thing alone is read just as before", async () => {
  const id = await newSet(owner);
  await queueAi([{ text: "# One" }]);
  await owner.post(`/api/sets/${id}/notes`);
  const asked = (await aiCalls())[0].messages[0].content;
  assert.ok(!/\[From|bring them together/.test(asked)); assert.match(asked, /This is written material\.$/);
});
test("what a set can't hold is refused, and leaves it as it was", async () => {
  const id = await newSet(owner), big = "word ".repeat(119_990);
  for (const text of ["short", big]) status(await owner.post(`/api/sets/${id}/sources`, { text }), 422);
  const s = ok(await owner.get(`/api/sets/${id}`));
  assert.equal(s.sources.length, 1); assert.equal(s.chars, TEXT.length); assert.equal(s.busy, false);
  status(await owner.del(`/api/sets/${id}/sources/${s.sources[0].id}`), 422);
  status(await owner.del(`/api/sets/${id}/sources/99999`), 404);
  for (const r of [await member.post(`/api/sets/${id}/sources`, { text: SLIDES }), await member.del(`/api/sets/${id}/sources/${s.sources[0].id}`), await member.post(`/api/sets/${id}/cards/import`, { cards: [{ front: "a", back: "b" }] })]) status(r, 404);
  const other = await newSet(member), theirs = ok(await member.get(`/api/sets/${other}`)).sources[0].id;
  status(await owner.del(`/api/sets/${id}/sources/${theirs}`), 404);
  assert.equal(ok(await owner.get(`/api/sets/${id}/source?source=${theirs}`)).text, "");
});
test("two things added at once both get in, or one says to wait", async () => {
  const id = await newSet(owner);
  const r = await Promise.all([1, 2, 3].map((n) => owner.post(`/api/sets/${id}/sources`, { name: `n${n}`, text: `${SLIDES} Copy number ${n}.` })));
  const worked = r.filter((x) => x.status === 200).length;
  assert.ok(worked >= 1 && r.every((x) => [200, 409].includes(x.status)), r.map((x) => x.status).join());
  const s = ok(await owner.get(`/api/sets/${id}`));
  assert.equal(s.sources.length, 1 + worked); assert.equal(s.chars, s.sources.reduce((n, x) => n + x.chars, 0));
});

test("flashcards come in as a new set, or into one that's there", async () => {
  const cards = [{ front: "uno", back: "one" }, { front: "dos", back: "two" }, { front: "", back: "nothing" }];
  const r = ok(await owner.post("/api/sets", { kind: "cards", title: "Spanish", cards }));
  assert.equal(r.cards_added, 2);
  const s = ok(await owner.get(`/api/sets/${r.id}`));
  assert.equal(s.source_kind, "cards"); assert.deepEqual(s.cards.map((k) => k.front), ["uno", "dos"]);
  assert.equal(ok(await owner.post(`/api/sets/${r.id}/cards/import`, { cards: [{ front: "tres", back: "three" }] })).added, 1);
  status(await owner.post(`/api/sets/${r.id}/cards/import`, { cards: [] }), 422);
  const many = Array.from({ length: 1000 }, (_, i) => ({ front: `f${i}`, back: `b${i}` }));
  assert.equal(ok(await owner.post("/api/sets", { kind: "cards", title: "Lots", cards: many })).cards_added, 1000);
  const before = ok(await owner.get("/api/me")).sets.length;
  status(await owner.post("/api/sets", { kind: "cards", title: "Too many", cards: [...many, many[0]] }), 422);
  for (const bad of [[{ front: 1, back: {} }], [null], ["x"]]) status(await owner.post("/api/sets", { kind: "cards", title: "x", cards: bad }), 422);
  assert.equal(ok(await owner.get("/api/me")).sets.length, before, "nothing half made is left behind");
});

test("a friend's shared set can be read from another address and saved as your own", async () => {
  const id = await newSet(owner, { notes: "# Shared notes" });
  ok(await owner.post(`/api/sets/${id}/cards`, { front: "Front", back: "Back" }));
  const url = new URL(ok(await owner.post(`/api/sets/${id}/share`, { on: true })).share_url);
  const r = await visitor.get(url.pathname.replace("/s/", "/public/"));
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
  const set = ok(r), mine = ok(await member.post("/api/sets", { kind: "shared", ...set })).id;
  const s = ok(await member.get(`/api/sets/${mine}`));
  assert.equal(s.title, "Cells"); assert.equal(s.notes, "# Shared notes"); assert.equal(s.cards.length, 1); assert.equal(s.source_kind, "shared"); assert.equal(s.chars, 0); assert.equal(s.share_url, null);
  status(await member.get(`/api/sets/${id}`), 404);
  status(await visitor.get("/save?from=x"), 302);
  status(await member.get("/save?from=x"), 200);
  for (const p of ["/api/me", `/api/sets/${id}`]) assert.equal((await owner.get(p)).headers.get("access-control-allow-origin"), null, "only what's shared");
});

const lesson = async (c, id, b = {}) => ok(await c.post(`/api/sets/${id}/lessons`, b)).id;
test("a lesson is written, recorded a part at a time, and played", async () => {
  const id = await newSet(owner);
  await queueAi([{ text: JSON.stringify({ title: "Cell energy", turns: [{ who: "a", text: `${"Cells need energy. ".repeat(45)}` }, { who: "b", text: "Wait, **why**?" }, { who: "a", text: "Because work takes energy." }] }) }]);
  const l = await lesson(owner, id, { style: "talk", minutes: 3 });
  const call = (await aiCalls())[0];
  assert.match(call.messages[0].content, /around 450 words/); assert.match(call.system, /Two people talk/); assert.match(call.messages[0].content, /Glycolysis/);
  let s = ok(await owner.get(`/api/sets/${id}`));
  assert.equal(s.can_listen, true); assert.equal(s.lessons.length, 1); assert.equal(s.lessons[0].title, "Cell energy"); assert.ok(s.lessons[0].parts.length >= 1); assert.ok(s.lessons[0].parts.every((p) => p.seconds === null));
  status(await owner.get(`/api/lessons/${l}/parts/0`), 404, "nothing to hear yet");
  const { seconds } = ok(await owner.post(`/api/lessons/${l}/parts/0`));
  assert.ok(seconds > 1);
  assert.equal(ok(await owner.post(`/api/lessons/${l}/parts/0`)).seconds, seconds, "asking again doesn't record it again");
  const spoken = (await aiCalls()).filter((c) => c.speech);
  assert.equal(spoken.length, 1);
  assert.ok(!spoken[0].turns.some((t) => /\*/.test(t.text)));
  s = ok(await owner.get(`/api/sets/${id}`));
  assert.equal(s.lessons[0].parts[0].seconds, seconds);
  status(await owner.post(`/api/lessons/${l}/parts/99`), 404);

  const get = (range) => fetch(`${baseUrl()}/api/lessons/${l}/parts/0`, { headers: { cookie: "dev_as=dev-owner", ...(range ? { range } : {}) } });
  const whole = await get(), bytes = new Uint8Array(await whole.arrayBuffer());
  assert.equal(whole.status, 200); assert.equal(whole.headers.get("content-type"), "audio/wav"); assert.equal(String.fromCharCode(...bytes.slice(0, 4)), "RIFF");
  const some = await get("bytes=0-1");
  assert.equal(some.status, 206); assert.equal(some.headers.get("content-range"), `bytes 0-1/${bytes.length}`); assert.equal((await some.arrayBuffer()).byteLength, 2);
  const tail = await get("bytes=-10"); assert.deepEqual(new Uint8Array(await tail.arrayBuffer()), bytes.slice(-10));
  const rest = await get("bytes=100-"); assert.equal(Number(rest.headers.get("content-length")), bytes.length - 100); await rest.arrayBuffer();
  assert.equal((await get(`bytes=${bytes.length}-`)).status, 416);
  for (const r of [await member.get(`/api/lessons/${l}/parts/0`), await member.post(`/api/lessons/${l}/parts/0`), await member.del(`/api/lessons/${l}`), await member.post(`/api/sets/${id}/lessons`)]) status(r, 404);
  status(await visitor.get(`/api/lessons/${l}/parts/0`), 401);
  ok(await owner.del(`/api/lessons/${l}`));
  status(await owner.get(`/api/lessons/${l}/parts/0`), 404);
  assert.equal(ok(await owner.get(`/api/sets/${id}`)).lessons.length, 0);
});
test("one teacher is one voice, and two people are two", async () => {
  const id = await newSet(owner);
  for (const [style, turns, want] of [["solo", [{ who: "b", text: "Cells need energy, all day long." }], { voice: "Kore" }], ["talk", [{ who: "a", text: "Cells need energy." }, { who: "b", text: "Why?" }], { voices: { a: "Kore", b: "Puck" } }]]) {
    await queueAi([{ text: JSON.stringify({ title: "T", turns }) }]);
    const l = await lesson(owner, id, { style });
    ok(await owner.post(`/api/lessons/${l}/parts/0`));
    const call = (await aiCalls()).find((c) => c.speech);
    for (const [k, v] of Object.entries(want)) assert.deepEqual(call[k], v);
  }
});
test("a part that fails can be tried again, and an empty balance asks for a top-up", async () => {
  const id = await newSet(owner);
  await queueAi([{ text: JSON.stringify({ title: "T", turns: [{ who: "a", text: "Cells need energy." }] }) }, { speech: true, error: true }]);
  const l = await lesson(owner, id);
  status(await owner.post(`/api/lessons/${l}/parts/0`), 502);
  await queueAi([], { broke: true });
  const r = await owner.post(`/api/lessons/${l}/parts/0`);
  status(r, 402); assert.match(r.body.top_up, /top-up/);
  await queueAi([]);
  ok(await owner.post(`/api/lessons/${l}/parts/0`));
});
test("two tabs recording the same part pay once", async () => {
  const id = await newSet(owner);
  await queueAi([{ text: JSON.stringify({ title: "T", turns: [{ who: "a", text: "Cells need energy." }] }) }]);
  const l = await lesson(owner, id);
  const r = await Promise.all([owner.post(`/api/lessons/${l}/parts/0`), owner.post(`/api/lessons/${l}/parts/0`)]);
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
  assert.equal((await aiCalls()).filter((c) => c.speech).length, 1);
});
test("a script that comes out empty makes no lesson, and AI turned off makes no voices", async () => {
  const id = await newSet(owner);
  await queueAi([{ text: JSON.stringify({ title: "T", turns: [] }) }]);
  status(await owner.post(`/api/sets/${id}/lessons`), 502);
  assert.equal(ok(await owner.get(`/api/sets/${id}`)).lessons.length, 0);
  await queueAi([{ text: JSON.stringify({ title: "T", turns: [{ who: "a", text: "Cells need energy." }] }) }]);
  const l = await lesson(owner, id);
  ok(await owner.put("/api/settings/ai", { enabled: false }));
  status(await owner.post(`/api/lessons/${l}/parts/0`), 403);
  ok(await owner.put("/api/settings/ai", { enabled: true }));
});
test("the voices show up in what a student has spent", async () => {
  const id = await newSet(member);
  await queueAi([{ text: JSON.stringify({ title: "T", turns: [{ who: "a", text: "Cells need energy. ".repeat(20) }] }) }]);
  const l = await lesson(member, id), before = ok(await member.get("/api/settings/ai")).used.micros;
  ok(await member.post(`/api/lessons/${l}/parts/0`));
  assert.ok(ok(await member.get("/api/settings/ai")).used.micros > before);
});
test("notes are read aloud by the voices, and kept until the notes change", async () => {
  const id = await newSet(owner, { notes: `# Cells\n\n${"Every **cell** needs energy to live. ".repeat(40)}` });
  await queueAi([]);
  const a = ok(await owner.post(`/api/sets/${id}/read`));
  assert.equal(a.style, "read"); assert.ok(a.parts.length >= 2); assert.ok(a.parts.every((p) => p.seconds === null), "nothing is paid for until it's played");
  const { seconds } = ok(await owner.post(`/api/lessons/${a.id}/parts/0`));
  const call = (await aiCalls()).find((c) => c.speech);
  assert.equal(call.voice, "Kore"); assert.ok(!/[*#]/.test(JSON.stringify(call.turns)));
  const b = ok(await owner.post(`/api/sets/${id}/read`));
  assert.equal(b.id, a.id); assert.equal(b.parts[0].seconds, seconds);
  assert.equal(ok(await owner.get(`/api/sets/${id}`)).lessons.length, 0, "it isn't a lesson");
  ok(await owner.patch(`/api/sets/${id}`, { notes: "# New\n\nThe notes are different now." }));
  const n = ok(await owner.post(`/api/sets/${id}/read`));
  assert.notEqual(n.id, a.id);
  status(await owner.get(`/api/lessons/${a.id}/parts/0`), 404);
  ok(await owner.post(`/api/sets/${id}/lessons`, {}));
  ok(await owner.patch(`/api/sets/${id}`, { notes: "" }));
  status(await owner.post(`/api/sets/${id}/read`), 422);
  status(await member.post(`/api/sets/${id}/read`), 404);
});
test("students pick the voices, and can hear one first", async () => {
  const id = await newSet(owner, { notes: "# Cells\n\nEvery cell needs energy." });
  await queueAi([{ text: JSON.stringify({ title: "T", turns: [{ who: "a", text: "Cells need energy." }, { who: "b", text: "Why?" }] }) }]);
  const l = await lesson(owner, id, { style: "talk", voices: { a: "Sulafat", b: "Achird" } });
  assert.deepEqual(ok(await owner.get(`/api/sets/${id}`)).lessons[0].voices, { a: "Sulafat", b: "Achird" });
  ok(await owner.post(`/api/lessons/${l}/parts/0`));
  assert.deepEqual((await aiCalls()).find((c) => c.speech).voices, { a: "Sulafat", b: "Achird" });
  // A made-up voice is the usual one instead.
  await queueAi([{ text: JSON.stringify({ title: "T", turns: [{ who: "a", text: "Cells need energy." }] }) }]);
  await lesson(owner, id, { style: "solo", voices: { a: "constructor", b: 7 } });
  assert.deepEqual(ok(await owner.get(`/api/sets/${id}`)).lessons[0].voices, { a: "Kore", b: "Puck" });

  await queueAi([]);
  const kore = ok(await owner.post(`/api/sets/${id}/read`)), leda = ok(await owner.post(`/api/sets/${id}/read`, { voice: "Leda" }));
  assert.notEqual(kore.id, leda.id); assert.equal(leda.voices.a, "Leda");
  ok(await owner.post(`/api/lessons/${leda.id}/parts/0`));
  assert.equal((await aiCalls()).find((c) => c.speech).voice, "Leda");
  assert.equal(ok(await owner.post(`/api/sets/${id}/read`)).id, kore.id, "both are kept");
  assert.ok(ok(await owner.post(`/api/sets/${id}/read`, { voice: "Leda" })).parts[0].seconds > 0, "going back to one costs nothing");

  await queueAi([]);
  status(await owner.get("/api/voices/Charon"), 404);
  ok(await owner.post("/api/voices/Charon")); ok(await member.post("/api/voices/Charon"));
  assert.deepEqual((await aiCalls()).filter((c) => c.speech).map((c) => c.voice), ["Charon"], "recorded once");
  const r = await fetch(`${baseUrl()}/api/voices/Charon`, { headers: { cookie: "dev_as=dev-member" } });
  assert.equal(r.headers.get("content-type"), "audio/wav"); await r.arrayBuffer();
  for (const v of ["constructor", "Bob", "..%2Flessons"]) { status(await owner.post(`/api/voices/${v}`), 404); status(await owner.get(`/api/voices/${v}`), 404); }
  status(await visitor.get("/api/voices/Charon"), 401);
});
