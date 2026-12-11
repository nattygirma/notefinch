// Practice made from a set's own cards and questions: learning, matching and tests. No AI, so it's free and instant.

export type K = { id: number; front: string; back: string };
export type Q = { kind: "choice" | "blank" | "short"; prompt: string; options: string[]; answer: string; explain: string; id: number };
export type Item = { key: string; kind: "choice" | "true" | "write"; prompt: string; /** For true or false: what's claimed. */ claim?: string; options: string[]; answer: string; explain: string; /** A question AI can mark. */ graded?: number };

export const shuffle = <T,>(list: T[], random = Math.random): T[] => {
  const b = [...list];
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
};

/** Words only: no capitals, accents, punctuation or Markdown. */
export const bare = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").replace(/^(the|a|an|to) /, "").trim();

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** Whether a typed answer is close enough: a typo or two in a longer word is fine, a wrong number isn't. */
export function close(given: string, want: string): boolean {
  const g = bare(given);
  if (!g) return bare(want) === "" && given.trim() === want.trim();
  // "colour; color" and "big / large" each hold more than one right answer. What's in brackets is optional.
  const forms = [want, want.replace(/\([^)]*\)/g, ""), ...want.split(/\s*[;/]\s*|\s+or\s+/)].map(bare).filter(Boolean);
  return forms.some((w) => {
    if (g === w) return true;
    if (g.replace(/\D/g, "") !== w.replace(/\D/g, "")) return false;
    const allowed = w.length < 5 ? 0 : w.length < 9 ? 1 : 2;
    return allowed > 0 && Math.abs(g.length - w.length) <= allowed && distance(g, w) <= allowed;
  });
}
/** Short enough to type out. Formulas aren't. */
export const typable = (s: string) => s.length <= 60 && !s.includes("$") && bare(s).length > 0;

/** The right answer among up to three others from the same set, picked to look alike. */
export function choices(card: K, cards: K[], random = Math.random): string[] {
  const seen = new Set([bare(card.back) || card.back]);
  const others = shuffle(cards, random).filter((k) => { const b = bare(k.back) || k.back; if (seen.has(b) || (bare(k.front) && bare(k.front) === bare(card.front))) return false; seen.add(b); return true; })
    .sort((a, b) => Math.abs(a.back.length - card.back.length) - Math.abs(b.back.length - card.back.length)).slice(0, 3).map((k) => k.back);
  return shuffle([card.back, ...others], random);
}

/** A test: the set's quiz questions first, then its cards, in a mixed order. */
export function makeTest(cards: K[], questions: Q[], count: number, kinds: Item["kind"][], random = Math.random): Item[] {
  const out: Item[] = [];
  for (const q of shuffle(questions, random)) {
    const kind = q.kind === "choice" ? "choice" : "write";
    if (kinds.includes(kind)) out.push({ key: `q${q.id}`, kind, prompt: q.prompt, options: shuffle(q.options, random), answer: q.answer, explain: q.explain, ...(q.kind === "short" ? { graded: q.id } : {}) });
  }
  // As many of each kind as there can be, taking turns.
  let turn = 0;
  const made: Item[] = [];
  for (const k of shuffle(cards, random)) {
    const opts = kinds.includes("choice") || kinds.includes("true") ? choices(k, cards, random) : [];
    const can = kinds.filter((x) => (x === "write" ? typable(k.back) : opts.length >= (x === "choice" ? 3 : 2)));
    if (!can.length) continue;
    const kind = can[turn++ % can.length];
    if (kind === "true") {
      const right = random() < 0.5, claim = right ? k.back : opts.find((o) => o !== k.back)!;
      made.push({ key: `c${k.id}`, kind, prompt: k.front, claim, options: ["True", "False"], answer: right ? "True" : "False", explain: right ? "" : k.back });
    } else made.push({ key: `c${k.id}`, kind, prompt: k.front, options: kind === "choice" ? opts : [], answer: k.back, explain: "" });
  }
  // Both kinds of material get in when there's plenty of each.
  const fromQuiz = Math.min(out.length, Math.max(Math.ceil(count / 2), count - made.length));
  return shuffle([...out.slice(0, fromQuiz), ...made].slice(0, count), random);
}

/** Learning a set: seen (0), picked out of a list (1), remembered (2). */
export const DONE = 2;
export function next(queue: number[], right: boolean, level: number): { queue: number[]; level: number } {
  const [id, ...rest] = queue, now = right ? level + 1 : 0;
  if (now < DONE) rest.splice(Math.min(rest.length, right ? 5 : 3), 0, id);
  return { queue: rest, level: now };
}
