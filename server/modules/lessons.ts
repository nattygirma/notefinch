// Audio lessons: a short script written from a set, read out by Gemini's voices a minute at a time.
import { aiConfig, aiOff, askJson, material } from "../lib/ai.ts";
import { all, first, insert, json, now, run, stmt } from "../lib/db.ts";
import { bad, HttpError, int, notFound } from "../lib/http.ts";
import { speakable } from "../lib/speakable.ts";
import { DEFAULT, VOICES, voiceOr, type Pair } from "../lib/voices.ts";
import type { App, Env, User } from "../lib/types.ts";
import { LESSON_SCHEMA, lessonPrompt } from "./prompts.ts";
import { studyText } from "./learn.ts";
import { body, lock, ownSet, str } from "./sets.ts";

export type Turn = { who: "a" | "b"; text: string };
const STYLES = ["talk", "solo"];
/** About a minute of talking, so little is lost if a part fails. The first is shorter, so it starts sooner. */
const PART = 900, FIRST = 350;
/** A part still being recorded after this long has failed. */
const GIVE_UP = 180_000;

/** Turns in groups of about a minute. Long ones are cut between sentences. */
export function partsOf(turns: Turn[]): Turn[][] {
  const out: Turn[][] = [];
  let size = Infinity, last = -1;
  for (const [i, t] of turns.entries()) {
    for (const piece of t.text.match(new RegExp(`[\\s\\S]{1,${FIRST}}(?:[.!?。！？]["'”’)]*(?=\\s|$)|$)|[\\s\\S]{1,${FIRST}}(?:\\s|$)|[\\s\\S]{1,${FIRST}}`, "g")) ?? []) {
      const text = piece.trim();
      if (!text) continue;
      if (size + text.length >= (out.length <= 1 ? FIRST : PART)) { out.push([]); size = 0; last = -1; }
      const part = out[out.length - 1];
      if (last === i) part[part.length - 1].text += ` ${text}`;
      else part.push({ who: t.who, text });
      size += text.length + 1;
      last = i;
    }
  }
  return out;
}

/** The script out of an AI's answer, or an empty list. */
export function checkTurns(list: unknown, style: string): Turn[] {
  return (Array.isArray(list) ? list : []).map((t: any): Turn => ({ who: style === "talk" && t?.who === "b" ? "b" : "a", text: str(t?.text, 4000).replace(/[*_#`<>[\]]/g, "").replace(/\s+/g, " ") }))
    .filter((t) => t.text).slice(0, 200);
}

const key = (lesson: number, n: number) => `lessons/${lesson}/${n}.wav`;
type Lesson = { id: number; set_id: number; user_id: string; title: string; style: string; script: string; voices: string; created_at: string };

async function ownLesson(env: Env, user: User, id: unknown): Promise<Lesson> {
  const l = await first<Lesson>(env.DB, "SELECT * FROM lessons WHERE id = ? AND user_id = ?", int(id, -1), user.id);
  if (!l) throw notFound("Lesson");
  return l;
}

const voicesOf = (v: any): Pair => ({ a: voiceOr(v?.a, DEFAULT.a), b: voiceOr(v?.b, DEFAULT.b) });

/** Whether the voices can be used here, and by this student. */
async function voicesOn(env: Env) {
  if (!env.ALTSTACK.ai.speech || !env.MEDIA) throw bad("Gemini's voices aren't available here yet.");
  if (!(await aiConfig(env)).enabled) throw aiOff();
}
/** Records something, keeps it, and notes what it cost. Gives how long it is. */
async function say(env: Env, user: User, at: string, request: Parameters<NonNullable<Env["ALTSTACK"]["ai"]["speech"]>>[0]): Promise<number> {
  const r = await env.ALTSTACK.ai.speech!(request, { user: user.email || user.id }).catch((e) => { console.error(e); throw new HttpError(502, "The voices didn't answer. Try again in a moment."); });
  if (!r.ok && r.reason === "error") throw new HttpError(r.status === 429 ? 429 : 502, r.message);
  if (!r.ok) throw new HttpError(402, "Your AI balance is empty. Add a little and try again.", { reason: "insufficient_funds", top_up: env.ALTSTACK.topUpUrl?.("/") ?? null });
  await env.MEDIA!.put(at, r.audio, { httpMetadata: { contentType: r.content_type } });
  await run(env.DB, "INSERT OR IGNORE INTO ai_uses (id, user_id, kind, price_micros, at) VALUES (?, ?, 'voice', ?, ?)", crypto.randomUUID(), user.id, r.charged_micros, Date.now());
  return r.seconds;
}
/** A recording. Players ask for it in pieces, and Safari won't play it otherwise. */
async function sound(env: Env, at: string, asked: string | undefined): Promise<Response> {
  const head = await env.MEDIA?.head(at);
  if (!head) throw notFound("Recording");
  const size = head.size, m = /^bytes=(\d*)-(\d*)$/.exec(asked ?? "");
  let from = 0, to = size - 1;
  if (m && (m[1] || m[2])) {
    if (m[1]) { from = Number(m[1]); if (m[2]) to = Math.min(to, Number(m[2])); } else from = Math.max(0, size - Number(m[2]));
    if (from > to) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  }
  const it = await env.MEDIA!.get(at, { range: { offset: from, length: to - from + 1 } });
  if (!it) throw notFound("Recording");
  return new Response(it.body, { status: m ? 206 : 200, headers: {
    "content-type": "audio/wav", "content-length": String(to - from + 1), "accept-ranges": "bytes", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff",
    ...(m ? { "content-range": `bytes ${from}-${to}/${size}` } : {}),
  } });
}

/** A lesson as the player wants it: what's said in each part, and how long it is once it's recorded. */
const shown = (l: Lesson, done: { lesson_id: number; n: number; seconds: number }[]) => ({
  id: l.id, title: l.title, style: l.style, created_at: l.created_at, voices: voicesOf(json(l.voices, {})),
  parts: partsOf(json<Turn[]>(l.script, [])).map((turns, n) => ({ turns, seconds: done.find((d) => d.lesson_id === l.id && d.n === n)?.seconds ?? null })),
});
const recorded = (env: Env, setId: number) => all<{ lesson_id: number; n: number; seconds: number }>(env.DB, "SELECT p.lesson_id, p.n, p.seconds FROM lesson_parts p JOIN lessons l ON l.id = p.lesson_id WHERE l.set_id = ? AND p.seconds IS NOT NULL", setId);

export async function lessonsOf(env: Env, setId: number) {
  const [lessons, done] = await Promise.all([all<Lesson>(env.DB, "SELECT * FROM lessons WHERE set_id = ? AND style <> 'read' ORDER BY id DESC", setId), recorded(env, setId)]);
  return lessons.map((l) => shown(l, done));
}

export async function deleteLessons(env: Env, ids: number[]) {
  for (const id of ids) {
    const parts = await all<{ n: number }>(env.DB, "SELECT n FROM lesson_parts WHERE lesson_id = ?", id);
    if (parts.length) await env.MEDIA?.delete(parts.map((p) => key(id, p.n)));
    await env.DB.batch([stmt(env.DB, "DELETE FROM lesson_parts WHERE lesson_id = ?", id), stmt(env.DB, "DELETE FROM lessons WHERE id = ?", id)]);
  }
}

export function registerLessons(app: App) {
  app.post("/api/sets/:id/lessons", async (c) => {
    const user = c.get("user"), s = await ownSet(c.env, user, c.req.param("id")), b = await body(c);
    await voicesOn(c.env);
    const style = STYLES.includes(b.style) ? b.style : "talk", minutes = Math.max(2, Math.min(15, int(b.minutes, 5)));
    const release = await lock(c.env, s.id);
    try {
      const text = await studyText(c.env, s);
      const r = await askJson<{ title: unknown; turns: unknown }>(c.env, user, { kind: "lesson", system: lessonPrompt(style), schema: LESSON_SCHEMA, max: 16_000, messages: [{ role: "user", content: `${material(text)}\n\nWrite a lesson that takes about ${minutes} minutes to say: around ${minutes * 150} words.` }] });
      const turns = checkTurns(r.turns, style);
      if (!turns.length) throw new HttpError(502, "The lesson didn't come out right. Try again.");
      const id = await insert(c.env.DB, "lessons", { set_id: s.id, user_id: user.id, title: str(r.title, 160) || s.title, style, script: JSON.stringify(turns), voices: JSON.stringify(voicesOf(b.voices)), created_at: now() });
      return c.json({ id });
    } finally { await release(); }
  });

  // The notes themselves, read out loud. What's recorded is kept until the notes change.
  app.post("/api/sets/:id/read", async (c) => {
    const user = c.get("user"), s = await ownSet(c.env, user, c.req.param("id")), db = c.env.DB;
    await voicesOn(c.env);
    const script = JSON.stringify(speakable(s.notes).map((text): Turn => ({ who: "a", text })));
    if (script === "[]") throw bad("There aren't any notes to read yet.");
    const voices = JSON.stringify(voicesOf({ a: (await body(c)).voice })), before = await all<Lesson>(db, "SELECT * FROM lessons WHERE set_id = ? AND style = 'read' ORDER BY id", s.id);
    // The same notes in another voice stay, so going back to it costs nothing.
    await deleteLessons(c.env, before.filter((l) => l.script !== script).map((l) => l.id));
    let it = before.find((l) => l.script === script && l.voices === voices);
    if (!it) {
      const row = { set_id: s.id, user_id: user.id, title: s.title, style: "read", script, voices, created_at: now() };
      it = { id: await insert(db, "lessons", row), ...row };
    }
    return c.json(shown(it, await recorded(c.env, s.id)));
  });

  // Records one part. Asking for one that's done costs nothing.
  app.post("/api/lessons/:id/parts/:n", async (c) => {
    const user = c.get("user"), l = await ownLesson(c.env, user, c.req.param("id")), n = int(c.req.param("n"), -1), t = Date.now();
    const turns = partsOf(json<Turn[]>(l.script, []))[n];
    if (!turns) throw notFound("Part");
    await voicesOn(c.env);
    // One recording of it at a time, so a second tab doesn't pay twice.
    const claim = await run(c.env.DB, "INSERT INTO lesson_parts (lesson_id, n, started_at) VALUES (?, ?, ?) ON CONFLICT (lesson_id, n) DO UPDATE SET started_at = excluded.started_at WHERE seconds IS NULL AND started_at < ?", l.id, n, t, t - GIVE_UP);
    if (!claim.changes) {
      const done = await first<{ seconds: number | null }>(c.env.DB, "SELECT seconds FROM lesson_parts WHERE lesson_id = ? AND n = ?", l.id, n);
      if (done?.seconds) return c.json({ seconds: done.seconds });
      throw new HttpError(409, "This part is being recorded already. Give it a moment.");
    }
    try {
      const who = new Set(turns.map((x) => x.who)), voices = voicesOf(json(l.voices, {}));
      // Two people who'd sound the same are read as one, since two voices have to differ.
      const seconds = await say(c.env, user, key(l.id, n), who.size === 1 || voices.a === voices.b ? { turns: turns.map((x) => ({ text: x.text })), voice: voices[turns[0].who] } : { turns: turns.map((x) => ({ speaker: x.who, text: x.text })), voices });
      await run(c.env.DB, "UPDATE lesson_parts SET seconds = ? WHERE lesson_id = ? AND n = ?", seconds, l.id, n);
      return c.json({ seconds });
    } catch (e) {
      await run(c.env.DB, "DELETE FROM lesson_parts WHERE lesson_id = ? AND n = ? AND seconds IS NULL", l.id, n);
      throw e;
    }
  });

  app.get("/api/lessons/:id/parts/:n", async (c) => {
    const l = await ownLesson(c.env, c.get("user"), c.req.param("id")), n = int(c.req.param("n"), -1);
    if (!(await first(c.env.DB, "SELECT 1 FROM lesson_parts WHERE lesson_id = ? AND n = ? AND seconds IS NOT NULL", l.id, n))) throw notFound("Part");
    return sound(c.env, key(l.id, n), c.req.header("range"));
  });

  // What a voice sounds like. Recorded the first time anyone asks, then kept.
  app.post("/api/voices/:name", async (c) => {
    const name = c.req.param("name"), at = `voices/${name}.wav`;
    if (!Object.hasOwn(VOICES, name)) throw notFound("Voice");
    await voicesOn(c.env);
    if (!(await c.env.MEDIA!.head(at))) await say(c.env, c.get("user"), at, { turns: [{ text: `Hi, I'm ${name}. This is how I'll sound when we study together.` }], voice: name });
    return c.json({ ok: true });
  });
  app.get("/api/voices/:name", (c) => {
    if (!Object.hasOwn(VOICES, c.req.param("name"))) throw notFound("Voice");
    return sound(c.env, `voices/${c.req.param("name")}.wav`, c.req.header("range"));
  });

  app.delete("/api/lessons/:id", async (c) => {
    const l = await ownLesson(c.env, c.get("user"), c.req.param("id"));
    await deleteLessons(c.env, [l.id]);
    return c.json({ ok: true });
  });
}
