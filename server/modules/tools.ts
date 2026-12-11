// What an AI assistant connected to this copy over MCP can do (altstack.json "tools").
import { all, first } from "../lib/db.ts";
import { bad, int } from "../lib/http.ts";
import type { App, Ctx } from "../lib/types.ts";
import { addCards } from "./learn.ts";
import { createSet, ownSet } from "./sets.ts";

const args = async (c: Ctx): Promise<any> => { const b: any = await c.req.json().catch(() => ({})); return b && typeof b === "object" ? b : {}; };

export function registerTools(app: App) {
  app.post("/_altstack/tools/list_sets", async (c) => c.json({
    sets: await all(c.env.DB, `SELECT s.id, s.title, c.name AS course, c.exam_date, s.created_at, (SELECT COUNT(*) FROM cards k WHERE k.set_id = s.id) AS cards,
      (SELECT COUNT(*) FROM cards k WHERE k.set_id = s.id AND k.state > 0 AND k.due <= ?) AS cards_due FROM sets s LEFT JOIN courses c ON c.id = s.course_id WHERE s.user_id = ? ORDER BY s.opened_at DESC LIMIT 200`, Date.now(), c.get("user").id),
  }));
  app.post("/_altstack/tools/get_set", async (c) => {
    const b = await args(c);
    if (!int(b.id)) throw bad("Pass the set's id.");
    const s = await ownSet(c.env, c.get("user"), b.id);
    return c.json({ id: s.id, title: s.title, notes: s.notes, cards: await all(c.env.DB, "SELECT id, front, back FROM cards WHERE set_id = ? ORDER BY id", s.id) });
  });
  app.post("/_altstack/tools/study_status", async (c) => {
    const u = c.get("user");
    const r = await first(c.env.DB, "SELECT SUM(state > 0 AND due <= ?) AS cards_due, SUM(state = 0) AS cards_new, COUNT(*) AS cards_total FROM cards WHERE user_id = ?", Date.now(), u.id);
    return c.json({ cards_due: r?.cards_due ?? 0, cards_new: r?.cards_new ?? 0, cards_total: r?.cards_total ?? 0, exams: await all(c.env.DB, "SELECT name AS course, exam_date FROM courses WHERE user_id = ? AND exam_date >= date('now') ORDER BY exam_date", u.id) });
  });
  app.post("/_altstack/tools/create_set", async (c) => {
    const b = await args(c);
    // A set of nothing but flashcards is fine: they're what its quizzes and the tutor work from.
    const cards = (Array.isArray(b.cards) ? b.cards : []).filter((k: any) => k?.front && k?.back);
    const text = b.text || b.notes ? b.text : cards.map((k: any) => `${k.front}\n${k.back}`).join("\n\n");
    const id = await createSet(c.env, c.get("user"), { title: b.title, text, notes: b.notes }, cards.length ? 0 : 40);
    return c.json({ id, cards_added: await addCards(c.env, c.get("user"), id, b.cards), url: `${c.env.ALTSTACK.appUrl.replace(/\/+$/, "")}/set/${id}` });
  });
  app.post("/_altstack/tools/add_cards", async (c) => {
    const b = await args(c);
    if (!int(b.id)) throw bad("Pass the set's id.");
    const s = await ownSet(c.env, c.get("user"), b.id), added = await addCards(c.env, c.get("user"), s.id, b.cards);
    if (!added) throw bad("Pass cards as a list of { front, back }.");
    return c.json({ added });
  });
}
