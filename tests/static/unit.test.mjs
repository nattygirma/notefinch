import test from "node:test";
import assert from "node:assert/strict";
import { pick, split } from "../../server/lib/passages.ts";
import { daysLeft, previews, review, wait } from "../../server/lib/schedule.ts";
import { streak } from "../../server/modules/sets.ts";
import { transcriptText, youtubeId } from "../../server/modules/import.ts";
import { checkQuestion } from "../../server/modules/learn.ts";

const DAY = 86_400_000, NOW = new Date("2026-12-10T15:00:00Z");

test("text is cut into passages without losing a word", () => {
  const text = Array.from({ length: 400 }, (_, i) => `Sentence number ${i} says something about cells.`).join(" ");
  const parts = split(text);
  assert.ok(parts.length > 3 && parts.every((p) => p.length <= 3000 && p.length > 0));
  assert.equal(parts.join(" ").replace(/\s+/g, " "), text);
  assert.ok(parts.slice(0, -1).every((p) => /[.]$/.test(p)), "cut at sentence ends");
});
test("a long run with no spaces is still cut, never inside an emoji", () => {
  const parts = split("😀".repeat(4000));
  assert.equal(parts.join(""), "😀".repeat(4000));
  assert.ok(parts.every((p) => !/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(p)));
});
test("a question picks the passages about it, in reading order", () => {
  const p = ["Volcanoes erupt lava.", "Cells need glucose.", "The mitochondria make energy for the cell.", "Rivers carry sand."];
  assert.deepEqual(pick(p, "what do mitochondria do?", 45), ["The mitochondria make energy for the cell."]);
  assert.deepEqual(pick(p, "anything", 10_000), p, "everything when it all fits");
  assert.ok(pick(p, "zzz", 45).length >= 1, "something even when nothing matches");
});

test("a new card comes back sooner for Again than for Easy", () => {
  const due = [1, 2, 3, 4].map((g) => review(null, g, NOW).due.getTime() - NOW.getTime());
  assert.ok(due[0] < due[2] && due[2] < due[3]);
  assert.ok(due[0] < 3_600_000 && due[3] > DAY);
});
test("a card that keeps being known waits longer each time", () => {
  let card = null, t = NOW, gaps = [];
  for (let i = 0; i < 6; i++) { const n = review(card, 3, t); gaps.push(n.due - t); card = JSON.parse(JSON.stringify(n)); t = n.due; }
  assert.ok(gaps.at(-1) > gaps[2] && gaps.at(-1) > 7 * DAY);
});
test("no card is put off past the exam", () => {
  const exam = "2026-12-24", before = Date.parse("2026-12-24T00:00:00Z");
  let card = null, t = NOW;
  for (let i = 0; i < 6; i++) {
    const n = review(card, 4, t, exam);
    assert.ok(n.due.getTime() < before && n.due > t, `${t.toISOString()} -> ${n.due.toISOString()}`);
    card = JSON.parse(JSON.stringify(n));
    t = new Date(t.getTime() + 2 * DAY);
  }
  assert.ok(review(card, 4, new Date("2026-12-23T11:00:00Z"), exam).due.getTime() > before, "the last hours are left alone");
  assert.ok(review(null, 4, NOW, "2026-12-01").due.getTime() > NOW.getTime() + 5 * DAY, "an exam that's over changes nothing");
  assert.equal(daysLeft("2026-12-10", NOW), null);
  assert.equal(daysLeft("2026-12-11", NOW), 1);
  assert.equal(daysLeft(null, NOW), null);
});
test("the buttons say how long", () => {
  const p = previews(null, NOW);
  assert.equal(p.length, 4);
  assert.deepEqual([wait(1), wait(600_000), wait(3 * 3_600_000), wait(DAY), wait(4 * DAY), wait(60 * DAY), wait(400 * DAY)], ["1 min", "10 min", "3 hr", "1 day", "4 days", "2 months", "1 year"]);
});

test("a streak counts back from today, or yesterday before today's first card", () => {
  assert.equal(streak(["2026-12-10", "2026-12-09", "2026-12-08", "2026-12-06"], "2026-12-10"), 3);
  assert.equal(streak(["2026-12-09", "2026-12-08"], "2026-12-10"), 2);
  assert.equal(streak(["2026-12-08"], "2026-12-10"), 0);
  assert.equal(streak([], "2026-12-10"), 0);
});

test("YouTube links of every shape, and nothing else", () => {
  for (const l of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=4", "youtu.be/dQw4w9WgXcQ?si=x", "https://m.youtube.com/shorts/dQw4w9WgXcQ", "https://youtube.com/live/dQw4w9WgXcQ"]) assert.equal(youtubeId(l), "dQw4w9WgXcQ", l);
  for (const l of ["https://evil.com/watch?v=dQw4w9WgXcQ", "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ", "https://youtube.com/watch?v=short", "", "hello"]) assert.equal(youtubeId(l), null, l);
});
test("a transcript is found in whatever shape it arrives", () => {
  assert.equal(transcriptText({ transcript: [{ text: "a" }, { text: "b" }] }), "a b");
  assert.equal(transcriptText({ transcript_only_text: " hi " }), "hi");
  assert.equal(transcriptText({ data: { segments: [{ text: "x" }] } }), "x");
  assert.equal(transcriptText({ nope: 1 }), "");
});

test("a quiz question is dropped when it can't be answered", () => {
  const all = ["choice", "blank", "short"], q = { prompt: "Which?", answer: "B", explain: "" };
  assert.equal(checkQuestion({ ...q, kind: "choice", options: ["A", "C"] }, all), null, "right answer missing");
  assert.equal(checkQuestion({ ...q, kind: "choice", options: ["a", "b"] }, all).answer, "b", "answer matched to its option");
  assert.equal(checkQuestion({ ...q, kind: "choice", options: ["B", "B"] }, all), null, "only one option");
  assert.equal(checkQuestion({ ...q, kind: "blank" }, all), null, "no blank");
  assert.ok(checkQuestion({ ...q, kind: "blank", prompt: "It is ____" }, all));
  assert.equal(checkQuestion({ ...q, kind: "short" }, ["choice"]), null, "a kind that wasn't asked for");
  assert.equal(checkQuestion(null, all), null);
});
