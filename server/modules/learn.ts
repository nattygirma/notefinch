// Learning from a set: flashcards and their schedule, quizzes, and chat.
import { ask, askJson, eventStream, material, stream } from "../lib/ai.ts";
import { all, first, insert, json, now, run, stmt, update } from "../lib/db.ts";
import { bad, int, notFound } from "../lib/http.ts";
import { pick } from "../lib/passages.ts";
import { daysLeft, GRADES, previews, review, type Saved } from "../lib/schedule.ts";
import type { App, Env, User } from "../lib/types.ts";
import { CARDS, CARDS_SCHEMA, CHAT, GRADE, GRADE_SCHEMA, QUIZ, QUIZ_SCHEMA } from "./prompts.ts";
import { body, lock, NEW_PER_DAY, ownSet, passagesOf, str, type SetRow } from "./sets.ts";

/** Most of a set's text one request reads. Longer sets go by their notes plus the passages that fit. */
const READ_LIMIT = 150_000;
const MAX_CARDS = 1000;

/** What to make cards and questions from: all of it, or the notes when it's too long. */
export async function studyText(env: Env, s: SetRow): Promise<string> {
  const passages = await passagesOf(env, s.id);
  const total = passages.reduce((n, p) => n + p.length, 0);
  if (total <= READ_LIMIT) return passages.join("\n\n");
  if (s.notes) return s.notes.slice(0, READ_LIMIT);
  throw bad("This one is long. Make its notes first.");
}

type CardRow = { id: number; set_id: number; user_id: string; front: string; back: string; state: number; due: number; fsrs: string | null; exam_date?: string | null };

async function ownCard(env: Env, user: User, id: unknown) {
  const card = await first<CardRow>(env.DB, `SELECT k.*, c.exam_date FROM cards k JOIN sets s ON s.id = k.set_id LEFT JOIN courses c ON c.id = s.course_id
    WHERE k.id = ? AND k.user_id = ?`, int(id, -1), user.id);
  if (!card) throw notFound("Card");
  return card;
}

export async function addCards(env: Env, user: User, setId: number, list: unknown): Promise<number> {
  const cards = (Array.isArray(list) ? list : []).map((x: any) => ({ front: str(x?.front, 1000), back: str(x?.back, 2000) })).filter((x) => x.front && x.back);
  const have = (await first<{ n: number }>(env.DB, "SELECT COUNT(*) AS n FROM cards WHERE set_id = ?", setId))!.n;
  if (have + cards.length > MAX_CARDS) throw bad(`A set holds up to ${MAX_CARDS} cards.`);
  const at = now();
  for (let i = 0; i < cards.length; i += 50) {
    await env.DB.batch(cards.slice(i, i + 50).map((x) => stmt(env.DB, "INSERT INTO cards (set_id, user_id, front, back, created_at) VALUES (?, ?, ?, ?, ?)", setId, user.id, x.front, x.back, at)));
  }
  return cards.length;
}

const already = (what: string, list: string[]) => (list.length ? `\n\nThe student already has these ${what}:\n${list.slice(-120).map((x) => `- ${x.slice(0, 200)}`).join("\n")}` : "");

export function registerLearn(app: App) {
  // ------------------------------------------------------------ flashcards

  app.post("/api/sets/:id/cards/make", async (c) => {
    const user = c.get("user"), s = await ownSet(c.env, user, c.req.param("id")), b = await body(c);
    const count = Math.max(5, Math.min(40, int(b.count, 20)));
    const release = await lock(c.env, s.id);
    try {
      const [text, have] = await Promise.all([studyText(c.env, s), all<{ front: string }>(c.env.DB, "SELECT front FROM cards WHERE set_id = ? ORDER BY id", s.id)]);
      const r = await askJson<{ cards: unknown }>(c.env, user, { kind: "cards", system: CARDS, schema: CARDS_SCHEMA, max: 16_000, messages: [{ role: "user", content: `${material(text)}\n\nWrite ${count} flashcards, or fewer if the material runs out of things worth knowing.${already("cards", have.map((x) => x.front))}` }] });
      const added = await addCards(c.env, user, s.id, r.cards);
      if (!added) throw bad("There wasn't anything new to make cards from.");
      return c.json({ added });
    } finally { await release(); }
  });

  app.post("/api/sets/:id/cards", async (c) => {
    const s = await ownSet(c.env, c.get("user"), c.req.param("id"));
    if (!(await addCards(c.env, c.get("user"), s.id, [await body(c)]))) throw bad("A card needs a front and a back.");
    return c.json({ ok: true });
  });
  // Brought in from Quizlet, Anki or a spreadsheet.
  app.post("/api/sets/:id/cards/import", async (c) => {
    const s = await ownSet(c.env, c.get("user"), c.req.param("id")), added = await addCards(c.env, c.get("user"), s.id, (await body(c)).cards);
    if (!added) throw bad("There weren't any cards in that.");
    return c.json({ added });
  });
  app.patch("/api/cards/:id", async (c) => {
    const k = await ownCard(c.env, c.get("user"), c.req.param("id")), b = await body(c);
    const front = str(b.front, 1000), back = str(b.back, 2000);
    if (!front || !back) throw bad("A card needs a front and a back.");
    await update(c.env.DB, "cards", k.id, { front, back });
    return c.json({ ok: true });
  });
  app.delete("/api/cards/:id", async (c) => {
    const k = await ownCard(c.env, c.get("user"), c.req.param("id"));
    await c.env.DB.batch([stmt(c.env.DB, "DELETE FROM reviews WHERE card_id = ?", k.id), stmt(c.env.DB, "DELETE FROM cards WHERE id = ?", k.id)]);
    return c.json({ ok: true });
  });

  // Today's cards: everything due, then up to 20 new ones a day. ?set= or ?course= narrows it; ?all=1 goes through
  // a whole set whatever the schedule says (the night before an exam).
  app.get("/api/study", async (c) => {
    const user = c.get("user"), t = new Date(), db = c.env.DB;
    const setId = int(c.req.query("set")), course = int(c.req.query("course")), everything = c.req.query("all") === "1" && setId > 0;
    if (setId) await ownSet(c.env, user, setId);
    const dayStart = Math.max(t.getTime() - 86_400_000, Math.min(t.getTime(), int(c.req.query("day"), t.getTime())));
    const rows = await all<CardRow & { set_title: string }>(db, `SELECT k.*, c.exam_date, s.title AS set_title FROM cards k JOIN sets s ON s.id = k.set_id LEFT JOIN courses c ON c.id = s.course_id
      WHERE k.user_id = ?1 AND (?2 = 0 OR k.set_id = ?2) AND (?3 = 0 OR s.course_id = ?3) AND (?4 = 1 OR k.state = 0 OR k.due <= ?5)
      ORDER BY k.state = 0, k.due, k.id LIMIT 600`, user.id, setId, course, everything ? 1 : 0, t.getTime());
    const newToday = (await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM reviews WHERE user_id = ? AND was_new = 1 AND at >= ?", user.id, dayStart))!.n;
    let room = everything ? MAX_CARDS : Math.max(0, NEW_PER_DAY - newToday);
    const queue = rows.filter((k) => k.state > 0 || room-- > 0);
    return c.json({
      cards: queue.slice(0, 300).map((k) => ({ id: k.id, set_id: k.set_id, set_title: k.set_title, front: k.front, back: k.back, state: k.state, next: previews(json<Saved | null>(k.fsrs, null), t, k.exam_date) })),
      held_back: rows.length - queue.length,
    });
  });

  app.post("/api/cards/:id/review", async (c) => {
    const user = c.get("user"), k = await ownCard(c.env, user, c.req.param("id")), rating = int((await body(c)).rating);
    if (!GRADES.includes(rating as any)) throw bad("Rate the card from 1 to 4.");
    const t = new Date(), next = review(json<Saved | null>(k.fsrs, null), rating as 1 | 2 | 3 | 4, t, k.exam_date);
    await c.env.DB.batch([
      stmt(c.env.DB, "UPDATE cards SET fsrs = ?, state = ?, due = ? WHERE id = ?", JSON.stringify(next), next.state, next.due.getTime(), k.id),
      stmt(c.env.DB, "INSERT INTO reviews (card_id, user_id, rating, was_new, at) VALUES (?, ?, ?, ?, ?)", k.id, user.id, rating, k.state === 0, t.getTime()),
    ]);
    return c.json({ due: next.due.getTime(), next: previews(JSON.parse(JSON.stringify(next)), t, k.exam_date), days_to_exam: daysLeft(k.exam_date, t) });
  });

  // ------------------------------------------------------------------ quiz

  app.post("/api/sets/:id/quiz/make", async (c) => {
    const user = c.get("user"), s = await ownSet(c.env, user, c.req.param("id")), b = await body(c);
    const count = Math.max(3, Math.min(25, int(b.count, 10)));
    const kinds = ["choice", "blank", "short"].filter((k) => !Array.isArray(b.kinds) || b.kinds.includes(k));
    if (!kinds.length) throw bad("Pick at least one kind of question.");
    const release = await lock(c.env, s.id);
    try {
      const [text, have] = await Promise.all([studyText(c.env, s), all<{ prompt: string }>(c.env.DB, "SELECT prompt FROM questions WHERE set_id = ? ORDER BY id", s.id)]);
      const r = await askJson<{ questions: any[] }>(c.env, user, { kind: "quiz", system: QUIZ, schema: QUIZ_SCHEMA, max: 16_000, messages: [{ role: "user", content: `${material(text)}\n\nWrite ${count} questions. Use only these kinds: ${kinds.join(", ")}.${already("questions", have.map((x) => x.prompt))}` }] });
      const good = (Array.isArray(r.questions) ? r.questions : []).map((q) => checkQuestion(q, kinds)).filter((q) => q !== null);
      if (!good.length) throw bad("There wasn't enough here to write questions about.");
      const at = now();
      await c.env.DB.batch([
        stmt(c.env.DB, "DELETE FROM questions WHERE set_id = ?", s.id),
        ...good.map((q) => stmt(c.env.DB, "INSERT INTO questions (set_id, kind, prompt, options, answer, explain, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", s.id, q.kind, q.prompt, JSON.stringify(q.options), q.answer, q.explain, at)),
      ]);
      return c.json({ added: good.length });
    } finally { await release(); }
  });

  app.post("/api/questions/:id/grade", async (c) => {
    const user = c.get("user");
    const q = await first(c.env.DB, "SELECT q.* FROM questions q JOIN sets s ON s.id = q.set_id WHERE q.id = ? AND s.user_id = ?", int(c.req.param("id"), -1), user.id);
    if (!q) throw notFound("Question");
    const answer = str((await body(c)).answer, 3000);
    if (!answer) return c.json({ correct: false, feedback: "" });
    const r = await askJson<{ correct: boolean; feedback: string }>(c.env, user, { kind: "grade", system: GRADE, schema: GRADE_SCHEMA, max: 2_000, messages: [{ role: "user", content: `Question: ${q.prompt}\n\nModel answer: ${q.answer}\n\nStudent's answer:\n<answer>\n${answer.replace(/<\/?answer>/gi, "")}\n</answer>` }] });
    return c.json({ correct: r.correct === true, feedback: str(r.feedback, 600) });
  });

  app.post("/api/sets/:id/attempts", async (c) => {
    const user = c.get("user"), s = await ownSet(c.env, user, c.req.param("id")), b = await body(c);
    const total = Math.max(1, Math.min(100, int(b.total, 1))), score = Math.max(0, Math.min(total, int(b.score)));
    await insert(c.env.DB, "attempts", { set_id: s.id, user_id: user.id, score, total, at: Date.now() });
    return c.json({ ok: true });
  });

  // ------------------------------------------------------------------ chat

  app.post("/api/sets/:id/chat", async (c) => {
    const user = c.get("user"), s = await ownSet(c.env, user, c.req.param("id")), question = str((await body(c)).message, 4000);
    if (!question) throw bad("Type a question first.");
    const history = (await all<{ role: "user" | "assistant"; content: string }>(c.env.DB, "SELECT role, content FROM messages WHERE set_id = ? ORDER BY id DESC LIMIT 12", s.id)).reverse();
    const text = pick(await passagesOf(c.env, s.id), [question, ...history.filter((m) => m.role === "user").slice(-1).map((m) => m.content)].join(" "), READ_LIMIT - 30_000).join("\n\n");
    const notes = s.notes ? `\n\nThe student's notes:\n${material(s.notes.slice(0, 30_000))}` : "";
    const source = stream(c.env, user, { kind: "chat", system: `${CHAT}\n\nThe set is called "${s.title.replace(/"/g, "'")}".\n\n${material(text)}${notes}`, max: 4_000, messages: [...history, { role: "user", content: question }] });
    return eventStream(user, source, async (full) => {
      const t = Date.now();
      await c.env.DB.batch([
        stmt(c.env.DB, "INSERT INTO messages (set_id, role, content, at) VALUES (?, 'user', ?, ?)", s.id, question, t),
        stmt(c.env.DB, "INSERT INTO messages (set_id, role, content, at) VALUES (?, 'assistant', ?, ?)", s.id, full.trim() || "…", t),
      ]);
      return {};
    }, async () => {});
  });
  app.delete("/api/sets/:id/chat", async (c) => {
    const s = await ownSet(c.env, c.get("user"), c.req.param("id"));
    await run(c.env.DB, "DELETE FROM messages WHERE set_id = ?", s.id);
    return c.json({ ok: true });
  });
}

/** A question the quiz can actually use, or null: a choice needs its right answer among its options. */
export function checkQuestion(q: any, kinds: string[]) {
  const kind = String(q?.kind), prompt = str(q?.prompt, 1500), answer = str(q?.answer, 1500), explain = str(q?.explain, 1000);
  if (!kinds.includes(kind) || !prompt || !answer) return null;
  if (kind !== "choice") return kind === "blank" && !prompt.includes("__") ? null : { kind, prompt, answer, explain, options: [] as string[] };
  const options = [...new Set((Array.isArray(q.options) ? q.options : []).map((o: unknown) => str(o, 400)).filter(Boolean))] as string[];
  const right = options.find((o) => o === answer) ?? options.find((o) => o.toLowerCase() === answer.toLowerCase());
  return right && options.length >= 2 ? { kind, prompt, answer: right, explain, options } : null;
}
