import test from "node:test";
import assert from "node:assert/strict";
import { zstdCompressSync } from "node:zlib";
import { createRequire } from "node:module";
import { decompress } from "fzstd";
import { cloze, fromHtml, parseCards } from "../../web/src/lib/cards.ts";
import { ankiCards, readCollection } from "../../web/src/lib/anki.ts";
import { checkTurns, partsOf } from "../../server/modules/lessons.ts";
import { sayMath, speakable } from "../../server/lib/speakable.ts";
import { bare, choices, close, makeTest, next, shuffle, typable } from "../../web/src/lib/practice.ts";

const two = [{ front: "mitosis", back: "when a cell splits" }, { front: "osmosis", back: "water moving across a membrane" }];

test("what Quizlet copies becomes cards", () => {
  assert.deepEqual(parseCards("mitosis\twhen a cell splits\nosmosis\twater moving across a membrane\n"), two);
  assert.deepEqual(parseCards("﻿mitosis\twhen a cell splits\r\n\r\nosmosis\twater moving across a membrane"), two);
  assert.equal(parseCards("a\tfirst line\nsecond line\nb\tanother")[0].back, "first line\nsecond line", "a definition over two lines");
  assert.deepEqual(parseCards('"Hello" in French\tbonjour'), [{ front: '"Hello" in French', back: "bonjour" }], "a quote mark that isn't around a column");
});
test("lists with a dash, colon, comma or nothing but lines between the sides", () => {
  for (const sep of [" - ", " – ", ": ", " = ", ", "]) assert.deepEqual(parseCards(two.map((k) => k.front + sep + k.back).join("\n")), two, sep);
  assert.deepEqual(parseCards("1776 - the US declares independence - in July\n1789 - the French revolution")[0], { front: "1776", back: "the US declares independence - in July" }, "only the first dash counts");
  assert.deepEqual(parseCards("mitosis\nwhen a cell splits\n\nosmosis\nwater moving across a membrane"), two);
  assert.deepEqual(parseCards("Just a paragraph of notes about cells."), []);
  assert.deepEqual(parseCards(""), []);
});
test("a spreadsheet's CSV, with its headings, quotes and new lines", () => {
  assert.deepEqual(parseCards('Term,Definition\nmitosis,when a cell splits\nosmosis,"water moving\nacross a ""membrane"""\n', "csv"), [two[0], { front: "osmosis", back: 'water moving\nacross a "membrane"' }]);
  assert.deepEqual(parseCards("mitosis;when a cell splits\nosmosis;water moving across a membrane", "csv"), two);
  assert.deepEqual(parseCards("a,b,\nc,,d", "csv"), [{ front: "a", back: "b" }, { front: "c", back: "d" }]);
});
test("Anki's own text export", () => {
  const text = "#separator:tab\n#html:true\n#guid column:1\n#notetype column:2\n#deck column:3\n#tags column:6\nabc\tBasic\tBio\t<b>mitosis</b>\twhen a cell&nbsp;splits<br>in two\tbio::cells\n";
  assert.deepEqual(parseCards(text), [{ front: "mitosis", back: "when a cell splits\nin two" }]);
});
test("web-page text keeps its words, lines and math, and shows what looks like a tag", () => {
  assert.equal(fromHtml('<div>one</div><div>two &amp; three</div><img src="x.jpg">[sound:a.mp3]'), "one\ntwo & three");
  assert.equal(fromHtml("<ul><li>a</li><li>b</li></ul>"), "• a\n• b");
  assert.equal(fromHtml("\\(x^2\\) and \\[y\\]"), "$x^2$ and $$y$$");
  assert.equal(fromHtml("the &lt;p&gt; tag, 3 &lt; 5 &#233; &#x41;"), "the \\<p> tag, 3 < 5 é A");
  assert.equal(fromHtml("<style>.card{color:red}</style>x"), "x");
});
test("a fill-in-the-gap note makes a card for each gap", () => {
  assert.deepEqual(cloze("The {{c1::heart}} pumps {{c2::blood::a liquid}}", "extra"), [
    { front: "The \\_\\_\\_\\_ pumps blood", back: "heart\nextra" }, { front: "The heart pumps [a liquid]", back: "blood\nextra" }]);
  assert.equal(cloze("{{c1::a}} and {{c1::b}}")[0].back, "a, b");
});

test("Anki notes follow their own templates", () => {
  const types = { 1: { cloze: false, fields: ["Word", "Meaning", "Note"], sides: [
    { front: "{{Word}}", back: "{{FrontSide}}<hr id=answer>{{Meaning}}{{#Note}}<br>({{Note}}){{/Note}}" },
    { front: "{{#Note}}{{hint:Note}}{{/Note}}", back: "{{Word}}" }] } };
  const r = ankiCards([{ type: "1", fields: ["chien", "dog", ""] }, { type: "1", fields: ["chat", "cat <img src=c.png>", "pet"] }], types);
  assert.deepEqual(r.cards, [{ front: "chien", back: "dog" }, { front: "chat", back: "cat\n(pet)" }, { front: "pet", back: "chat" }], "a card with nothing on its front isn't one");
  assert.equal(r.pictures, 1);
  assert.deepEqual(ankiCards([{ type: "9", fields: ["a", "b", "", "c"] }], {}).cards, [{ front: "a", back: "b\nc" }], "a kind it doesn't know");
});
const SQL = await createRequire(import.meta.url)("sql.js")();
const rowsOf = (db) => (sql) => db.exec(sql)[0]?.values ?? [];
test("an older Anki collection", () => {
  const db = new SQL.Database();
  db.run("CREATE TABLE col (models TEXT); CREATE TABLE notes (id INTEGER PRIMARY KEY, mid INTEGER, flds TEXT)");
  db.run("INSERT INTO col VALUES (?)", [JSON.stringify({ 1342697561419: { type: 0, flds: [{ name: "Front" }, { name: "Back" }], tmpls: [{ qfmt: "{{Front}}", afmt: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}" }] } })]);
  db.run("INSERT INTO notes VALUES (1, 1342697561419, ?), (2, 1342697561419, ?)", ["capital of France\x1fParis", "2+2\x1f4"]);
  assert.deepEqual(readCollection(rowsOf(db)).cards, [{ front: "capital of France", back: "Paris" }, { front: "2+2", back: "4" }]);
});
test("the newest Anki collection, packed and all", () => {
  const db = new SQL.Database(), enc = new TextEncoder();
  const field = (n, s) => { const b = enc.encode(s); return [(n << 3) | 2, ...(b.length < 128 ? [b.length] : [(b.length & 127) | 128, b.length >> 7]), ...b]; };
  db.run("CREATE TABLE col (models TEXT); CREATE TABLE notes (id INTEGER PRIMARY KEY, mid INTEGER, flds TEXT); CREATE TABLE fields (ntid INTEGER, ord INTEGER, name TEXT, PRIMARY KEY (ntid, ord)) WITHOUT ROWID; CREATE TABLE templates (ntid INTEGER, ord INTEGER, name TEXT, config BLOB, PRIMARY KEY (ntid, ord)) WITHOUT ROWID");
  db.run("INSERT INTO col VALUES ('')");
  db.run("INSERT INTO fields VALUES (7, 0, 'Q'), (7, 1, 'A'), (8, 0, 'Text'), (8, 1, 'Extra')");
  db.run("INSERT INTO templates VALUES (7, 0, 'x', ?), (7, 1, 'y', ?), (8, 0, 'z', ?)", [new Uint8Array([...field(1, "{{Q}}"), ...field(2, "{{FrontSide}}{{A}}" + " ".repeat(150)), 0x20, 0x05]), new Uint8Array([...field(1, "{{A}}"), ...field(2, "{{Q}}")]), new Uint8Array([...field(1, "{{cloze:Text}}"), ...field(2, "{{cloze:Text}}{{Extra}}")])]);
  db.run("INSERT INTO notes VALUES (1, 7, ?), (2, 8, ?)", ["uno\x1fone", "{{c1::Paris}} is in France\x1f"]);
  const bytes = db.export(), back = decompress(new Uint8Array(zstdCompressSync(bytes)));
  assert.deepEqual(readCollection(rowsOf(new SQL.Database(back))).cards, [{ front: "uno", back: "one" }, { front: "one", back: "uno" }, { front: "\\_\\_\\_\\_ is in France", back: "Paris" }]);
});

test("a typed answer forgives typos, not wrong numbers", () => {
  for (const [g, w] of [["The Mitochondria", "mitochondria"], ["photosynthsis", "photosynthesis"], ["colour", "color; colour"], ["grande", "grande (f.)"], ["élève", "eleve"], ["eat", "to eat"], ["+", "+"]]) assert.ok(close(g, w), `${g} / ${w}`);
  for (const [g, w] of [["1776", "1767"], ["cat", "cot"], ["", "x"], ["meiosis and more", "mitosis"], ["-", "+"]]) assert.ok(!close(g, w), `${g} / ${w}`);
  assert.ok(typable("Paris") && !typable("$x^2$") && !typable("x".repeat(61)));
});
test("the wrong answers on offer are never the right one in disguise", () => {
  const cards = [["a", "Paris"], ["b", "paris."], ["c", "Rome"], ["d", "Rome"], ["e", "Oslo"], ["f", "Bern"]].map(([front, back], id) => ({ id, front, back }));
  for (let i = 0; i < 30; i++) {
    const o = choices(cards[0], cards);
    assert.equal(o.length, 4);
    assert.equal(o.filter((x) => bare(x) === "paris").length, 1);
    assert.equal(new Set(o.map(bare)).size, 4);
  }
});
test("a test asks what it can, once each, with the right answer among the options", () => {
  const cards = Array.from({ length: 30 }, (_, id) => ({ id, front: `word ${id}`, back: `meaning ${id}` }));
  const questions = [{ id: 1, kind: "choice", prompt: "p", options: ["x", "y"], answer: "x", explain: "e" }, { id: 2, kind: "short", prompt: "why", options: [], answer: "because", explain: "e" }];
  const t = makeTest(cards, questions, 20, ["choice", "true", "write"]);
  assert.equal(t.length, 20);
  assert.equal(new Set(t.map((q) => q.key)).size, 20);
  assert.ok(t.some((q) => q.key === "q1") && t.some((q) => q.graded === 2) && new Set(t.map((q) => q.kind)).size === 3);
  for (const q of t) {
    if (q.kind === "choice") assert.ok(q.options.includes(q.answer));
    if (q.kind === "true") { const id = Number(q.key.slice(1)); assert.equal(q.answer === "True", q.claim === `meaning ${id}`); assert.equal(q.explain, q.answer === "True" ? "" : `meaning ${id}`); }
  }
  assert.ok(makeTest(cards, questions, 20, ["write"]).every((q) => q.kind === "write"));
  assert.deepEqual(makeTest([{ id: 1, front: "a", back: "b" }], [], 10, ["choice"]), [], "one card isn't a choice");
});
test("learning a set ends, however many are wrong first", () => {
  let queue = [1, 2, 3, 4], steps = 0;
  const level = {};
  while (queue.length) { const id = queue[0], r = next(queue, steps++ % 3 !== 0, level[id] ?? 0); level[id] = r.level; queue = r.queue; assert.ok(steps < 200); }
  assert.deepEqual(Object.values(level), [2, 2, 2, 2]);
  assert.deepEqual(next([1, 2, 3, 4, 5], false, 1), { queue: [2, 3, 4, 1, 5], level: 0 }, "a wrong one comes back soon");
  assert.deepEqual(shuffle([1, 2, 3]).sort(), [1, 2, 3]);
});

test("a lesson is cut into parts of about a minute, without losing a word", () => {
  const turns = Array.from({ length: 12 }, (_, i) => ({ who: i % 2 ? "b" : "a", text: `Turn ${i} says a thing or two about cells. `.repeat(6).trim() }));
  turns.push({ who: "a", text: "One long sentence after another. ".repeat(90).trim() });
  const parts = partsOf(turns), said = (l) => l.map((t) => t.text).join(" ").replace(/\s+/g, " ");
  assert.equal(said(parts.flat()), said(turns));
  for (const p of parts) assert.ok(p.reduce((n, t) => n + t.text.length, 0) <= 900 && p.length);
  assert.ok(parts.length < 12, String(parts.length));
  assert.ok(parts[0].reduce((n, t) => n + t.text.length, 0) <= 350, "the first one is ready sooner");
  assert.equal(said(partsOf([{ who: "a", text: "x".repeat(2000) }]).flat()).replace(/ /g, "").length, 2000);
  assert.deepEqual(partsOf([]), []);
});
test("a script keeps only what can be said", () => {
  assert.deepEqual(checkTurns([{ who: "b", text: " **Hi** [laughs] " }, { who: "x", text: "" }, null, { who: "c", text: "ok" }], "talk"), [{ who: "b", text: "Hi laughs" }, { who: "a", text: "ok" }]);
  assert.equal(checkTurns([{ who: "b", text: "Hi" }], "solo")[0].who, "a");
  assert.deepEqual(checkTurns("nope", "talk"), []);
});
test("notes are read as words, not symbols", () => {
  assert.deepEqual(speakable("# Cell energy\n\nEvery **cell** needs *energy*.\n\n- one\n- two [link](https://x.com)\n\n---\n\n| Term | Meaning |\n|---|---|\n| ATP | energy |\n\n```js\ncode()\n```\n\nIt costs \\$5."), ["Cell energy.", "Every cell needs energy.", "one. two link.", "Term, Meaning. ATP, energy.", "It costs $5."]);
  assert.deepEqual(speakable("The energy is:\n\n$$E_k = \\frac{1}{2}mv^2$$\n\nand $a^2 + b^2 = c^2$."), ["The energy is:", "E k equals 1 over 2 mv squared.", "and a squared plus b squared equals c squared."]);
  assert.equal(sayMath("\\sqrt{x^{10}} \\times 10^{-3}"), "the square root of x to the power of 10 times 10 to the power of minus 3");
  assert.equal(sayMath("90^\\circ"), "90 degrees");
  assert.deepEqual(speakable("snake_case_name stays, and 5 - 3"), ["snake_case_name stays, and 5 - 3."]);
  assert.deepEqual(speakable(""), []);
});
