// Study sets: the material, the notes made from it, courses, and share links.
import { aiConfig, eventStream, material, stream } from "../lib/ai.ts";
import { all, first, insert, now, run, stmt, update } from "../lib/db.ts";
import { bad, HttpError, int, notFound } from "../lib/http.ts";
import { split } from "../lib/passages.ts";
import type { App, Ctx, Env, User } from "../lib/types.ts";
import { NOTES } from "./prompts.ts";

/** About 10 hours of talking, or a 250-page book. */
export const MAX_CHARS = 600_000;
/** One notes request reads this much. Past 100,000 tokens the model costs five times more per word. */
const PART = 150_000;
const KINDS = new Set(["text", "pdf", "file", "photo", "youtube", "audio"]);
export const COLORS = ["yellow", "blue", "green", "pink", "purple", "orange"];
const UNTITLED = "New set";
/** New flashcards a day: more than this and the reviews pile up. */
export const NEW_PER_DAY = 20;

export const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export type SetRow = { id: number; user_id: string; course_id: number | null; title: string; source_kind: string; source_name: string | null; source_url: string | null; chars: number; notes: string; share_token: string | null; busy_until: number; created_at: string; opened_at: string };

export async function body(c: Ctx): Promise<any> {
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) throw bad("Send JSON.");
  return b;
}

/** One of this member's own sets. Anyone else's is "not found". */
export async function ownSet(env: Env, user: User, id: unknown): Promise<SetRow> {
  const row = await first<SetRow>(env.DB, "SELECT * FROM sets WHERE id = ? AND user_id = ?", int(id, -1), user.id);
  if (!row) throw notFound("Set");
  return row;
}

async function courseId(env: Env, user: User, v: unknown): Promise<number | null> {
  if (v === null || v === undefined || v === "") return null;
  const row = await first<{ id: number }>(env.DB, "SELECT id FROM courses WHERE id = ? AND user_id = ?", int(v, -1), user.id);
  if (!row) throw notFound("Course");
  return row.id;
}

export const passagesOf = async (env: Env, setId: number) =>
  (await all<{ text: string }>(env.DB, "SELECT text FROM passages WHERE set_id = ? ORDER BY n", setId)).map((p) => p.text);

async function savePassages(env: Env, setId: number, text: string, from = 0) {
  const parts = split(text);
  for (let i = 0; i < parts.length; i += 50) {
    await env.DB.batch(parts.slice(i, i + 50).map((p, j) => stmt(env.DB, "INSERT INTO passages (set_id, n, text) VALUES (?, ?, ?)", setId, from + i + j, p)));
  }
}

const cleanText = (v: unknown) => (typeof v === "string" ? v.replace(/\u0000/g, "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "");

/** `enough`: how many letters make it worth a set. */
export async function createSet(env: Env, user: User, b: any, enough = 40): Promise<number> {
  const text = cleanText(b.text), notes = cleanText(b.notes).slice(0, 200_000);
  if (text.length + notes.length < enough) throw bad("There isn't enough text here to study from.");
  if (text.length > MAX_CHARS) throw bad("That's more than one set can hold (about 250 pages). Split it into chapters.");
  const at = now();
  const id = await insert(env.DB, "sets", {
    user_id: user.id, course_id: await courseId(env, user, b.course_id), title: str(b.title, 160) || UNTITLED,
    source_kind: KINDS.has(b.kind) ? b.kind : "text", source_name: str(b.name, 200) || null,
    source_url: /^https:\/\//.test(str(b.url, 500)) ? str(b.url, 500) : null, chars: text.length, notes, created_at: at, opened_at: at,
  });
  try { await savePassages(env, id, text || notes); } catch (e) { await deleteSet(env, id); throw e; }
  return id;
}

async function deleteSet(env: Env, id: number) {
  await env.DB.batch([
    stmt(env.DB, "DELETE FROM reviews WHERE card_id IN (SELECT id FROM cards WHERE set_id = ?)", id),
    ...["cards", "passages", "questions", "attempts", "messages"].map((t) => stmt(env.DB, `DELETE FROM ${t} WHERE set_id = ?`, id)),
    stmt(env.DB, "DELETE FROM sets WHERE id = ?", id),
  ]);
}

/**
 * One AI job per set at a time, so a double click or a second tab doesn't pay twice. The lock lets go by itself
 * after five minutes in case the job died.
 */
export async function lock(env: Env, setId: number): Promise<() => Promise<unknown>> {
  const until = Date.now() + 300_000;
  const r = await run(env.DB, "UPDATE sets SET busy_until = ? WHERE id = ? AND busy_until < ?", until, setId, Date.now());
  if (!r.changes) throw new HttpError(409, "Still working on this set. Give it a moment.");
  return () => run(env.DB, "UPDATE sets SET busy_until = 0 WHERE id = ? AND busy_until = ?", setId, until);
}

/** The notes, written part by part when the material is too long to read in one go. */
async function* writeNotes(env: Env, user: User, set: SetRow): AsyncGenerator<string> {
  const passages = await passagesOf(env, set.id);
  const parts: string[] = [];
  for (const p of passages) {
    if (parts.length && parts[parts.length - 1].length + p.length < PART) parts[parts.length - 1] += `\n\n${p}`;
    else parts.push(p);
  }
  const kind = set.source_kind === "audio" || set.source_kind === "youtube" ? "a transcript of something spoken" : "written material";
  for (const [i, part] of parts.entries()) {
    const which = parts.length === 1 ? "" : i === 0 ? `\n\nThis is part 1 of ${parts.length}. Leave out the quick recap: it comes after the last part.`
      : `\n\nThis is part ${i + 1} of ${parts.length}; notes for the earlier parts are done. Leave out the title and opening, and start at the first new "## " section.${i < parts.length - 1 ? " Leave out the quick recap too." : ""}`;
    if (i) yield "\n\n";
    yield* stream(env, user, { kind: "notes", system: NOTES, max: 16_000, messages: [{ role: "user", content: `${material(part)}\n\nWrite study notes. This is ${kind}.${which}` }] });
  }
}

export function registerSets(app: App) {
  app.get("/api/me", async (c) => {
    const u = c.get("user"), db = c.env.DB, t = Date.now();
    const tz = Math.max(-840, Math.min(840, int(c.req.query("tz")))); // minutes to add to UTC
    const [courses, sets, days, due] = await Promise.all([
      all(db, "SELECT id, name, color, exam_date FROM courses WHERE user_id = ? ORDER BY name COLLATE NOCASE", u.id),
      all(db, `SELECT s.id, s.title, s.course_id, s.source_kind, s.created_at, s.opened_at, s.notes <> '' AS has_notes,
          (SELECT COUNT(*) FROM cards k WHERE k.set_id = s.id) AS cards,
          (SELECT COUNT(*) FROM cards k WHERE k.set_id = s.id AND k.state > 0 AND k.due <= ?) AS due,
          (SELECT COUNT(*) FROM cards k WHERE k.set_id = s.id AND k.state = 0) AS fresh
        FROM sets s WHERE s.user_id = ? ORDER BY s.opened_at DESC, s.id DESC`, t, u.id),
      all<{ d: string; n: number; fresh: number }>(db, "SELECT date(at / 1000 + ? * 60, 'unixepoch') AS d, COUNT(*) AS n, SUM(was_new) AS fresh FROM reviews WHERE user_id = ? AND at > ? GROUP BY d ORDER BY d DESC", tz, u.id, t - 400 * 86_400_000),
      first<{ due: number; fresh: number }>(db, "SELECT SUM(state > 0 AND due <= ?) AS due, SUM(state = 0) AS fresh FROM cards WHERE user_id = ?", t, u.id),
    ]);
    const today = new Date(t + tz * 60_000).toISOString().slice(0, 10);
    return c.json({ user: { name: u.name, email: u.email, role: u.role }, courses, sets, due: due?.due ?? 0, fresh: due?.fresh ?? 0, new_left: Math.max(0, NEW_PER_DAY - (days.find((d) => d.d === today)?.fresh ?? 0)), reviewed_today: days.find((d) => d.d === today)?.n ?? 0, streak: streak(days.map((d) => d.d), today) });
  });

  app.post("/api/courses", async (c) => {
    const b = await body(c), name = str(b.name, 80);
    if (!name) throw bad("Give the course a name.");
    const id = await insert(c.env.DB, "courses", { user_id: c.get("user").id, name, color: COLORS.includes(b.color) ? b.color : "yellow", exam_date: date(b.exam_date), created_at: now() });
    return c.json({ id });
  });
  app.patch("/api/courses/:id", async (c) => {
    const id = await courseId(c.env, c.get("user"), c.req.param("id")), b = await body(c), set: Record<string, unknown> = {};
    if ("name" in b) { set.name = str(b.name, 80); if (!set.name) throw bad("Give the course a name."); }
    if (COLORS.includes(b.color)) set.color = b.color;
    if ("exam_date" in b) set.exam_date = date(b.exam_date);
    await update(c.env.DB, "courses", id!, set);
    return c.json({ ok: true });
  });
  // Deleting a course keeps its sets.
  app.delete("/api/courses/:id", async (c) => {
    const id = await courseId(c.env, c.get("user"), c.req.param("id"));
    await c.env.DB.batch([stmt(c.env.DB, "UPDATE sets SET course_id = NULL WHERE course_id = ?", id), stmt(c.env.DB, "DELETE FROM courses WHERE id = ?", id)]);
    return c.json({ ok: true });
  });

  app.post("/api/sets", async (c) => c.json({ id: await createSet(c.env, c.get("user"), await body(c)) }));

  app.get("/api/sets/:id", async (c) => {
    const s = await ownSet(c.env, c.get("user"), c.req.param("id")), db = c.env.DB;
    const [cards, questions, messages, best, ai] = await Promise.all([
      all(db, "SELECT id, front, back, state, due FROM cards WHERE set_id = ? ORDER BY id", s.id),
      all(db, "SELECT id, kind, prompt, options, answer, explain FROM questions WHERE set_id = ? ORDER BY id", s.id),
      all(db, "SELECT id, role, content FROM messages WHERE set_id = ? ORDER BY id", s.id),
      first(db, "SELECT score, total FROM attempts WHERE set_id = ? ORDER BY at DESC LIMIT 1", s.id),
      aiConfig(c.env),
    ]);
    await run(db, "UPDATE sets SET opened_at = ? WHERE id = ?", now(), s.id);
    const { user_id, busy_until, share_token, ...set } = s;
    return c.json({ ...set, ai_on: ai.enabled, busy: busy_until > Date.now(), share_url: shareUrl(c.env, share_token), cards, questions: questions.map((q) => ({ ...q, options: JSON.parse(q.options) })), messages, last_quiz: best });
  });

  app.get("/api/sets/:id/source", async (c) => {
    const s = await ownSet(c.env, c.get("user"), c.req.param("id"));
    return c.json({ text: (await passagesOf(c.env, s.id)).join("\n\n") });
  });

  app.patch("/api/sets/:id", async (c) => {
    const s = await ownSet(c.env, c.get("user"), c.req.param("id")), b = await body(c), set: Record<string, unknown> = {};
    if ("title" in b) set.title = str(b.title, 160) || UNTITLED;
    if ("course_id" in b) set.course_id = await courseId(c.env, c.get("user"), b.course_id);
    if (typeof b.notes === "string") {
      if (b.notes.length > 200_000) throw bad("Those notes are too long to save.");
      set.notes = b.notes;
    }
    await update(c.env.DB, "sets", s.id, set);
    return c.json({ ok: true });
  });

  app.delete("/api/sets/:id", async (c) => {
    const s = await ownSet(c.env, c.get("user"), c.req.param("id"));
    await deleteSet(c.env, s.id);
    return c.json({ ok: true });
  });

  app.post("/api/sets/:id/notes", async (c) => {
    const user = c.get("user"), s = await ownSet(c.env, user, c.req.param("id"));
    const release = await lock(c.env, s.id);
    return eventStream(user, writeNotes(c.env, user, s), async (full) => {
      const notes = full.trim();
      const heading = /^#\s+(.+)$/m.exec(notes)?.[1].replace(/[*_`$]/g, "").trim().slice(0, 160);
      // "New set", or a recording still called "Recorded Dec 10".
      const title = heading && (s.title === UNTITLED || s.title === s.source_name) ? heading : s.title;
      await update(c.env.DB, "sets", s.id, { notes, title });
      return { title };
    }, release);
  });

  app.post("/api/sets/:id/share", async (c) => {
    const s = await ownSet(c.env, c.get("user"), c.req.param("id")), b = await body(c);
    const token = b.on ? s.share_token ?? crypto.randomUUID().replace(/-/g, "") : null;
    await update(c.env.DB, "sets", s.id, { share_token: token });
    return c.json({ share_url: shareUrl(c.env, token) });
  });

  // Public: what a share link shows. Notes and cards only, never the material, the chat or whose it is.
  app.get("/public/:token", async (c) => {
    const s = await first<SetRow>(c.env.DB, "SELECT * FROM sets WHERE share_token = ?", c.req.param("token"));
    if (!s) throw notFound("Set");
    c.header("cache-control", "no-store");
    return c.json({ title: s.title, notes: s.notes, cards: await all(c.env.DB, "SELECT front, back FROM cards WHERE set_id = ? ORDER BY id", s.id) });
  });
}

// Links for other people use the copy's own address, never the address this request came in on.
const shareUrl = (env: Env, token: string | null) => (token ? `${env.ALTSTACK.appUrl.replace(/\/+$/, "")}/s/${token}` : null);
const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

/** Days in a row with a review, counting back from today (or yesterday, if today hasn't happened yet). `days` is newest first. */
export function streak(days: string[], today: string): number {
  const back = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const have = new Set(days);
  let d = have.has(today) ? today : back(today), n = 0;
  while (have.has(d)) { n++; d = back(d); }
  return n;
}
