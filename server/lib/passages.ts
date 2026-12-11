/** Cuts text into passages of about `size` characters, at paragraph or sentence ends where it can. */
export function split(text: string, size = 3000): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > size) {
    const head = rest.slice(0, size);
    let cut = Math.max(head.lastIndexOf("\n\n"), head.lastIndexOf("\n"));
    if (cut < size / 2) cut = Math.max(head.lastIndexOf(". "), head.lastIndexOf("? "), head.lastIndexOf("! ")) + 1;
    if (cut < size / 2) cut = head.lastIndexOf(" ");
    if (cut < size / 2) cut = size;
    // Never between the two halves of an emoji or a rare character.
    if (/[\uD800-\uDBFF]/.test(rest[cut - 1])) cut--;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

const STOP = new Set("the a an and or of to in on for with is are was were be what why how when which who does do did this that it its as at by from about can you me my i explain tell give".split(" "));
const words = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !STOP.has(w));

/** The passages most likely to answer a question (BM25), in reading order, up to `limit` characters. */
export function pick(passages: string[], question: string, limit: number): string[] {
  if (passages.reduce((n, p) => n + p.length, 0) <= limit) return passages;
  const terms = [...new Set(words(question))];
  const docs = passages.map((p) => words(p));
  const avg = docs.reduce((n, d) => n + d.length, 0) / docs.length || 1;
  const scored = docs.map((d, i) => {
    let score = 0;
    for (const t of terms) {
      const tf = d.filter((w) => w === t).length;
      if (!tf) continue;
      const df = docs.filter((x) => x.includes(t)).length;
      score += Math.log(1 + (docs.length - df + 0.5) / (df + 0.5)) * ((tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (d.length / avg))));
    }
    return { i, score };
  }).sort((a, b) => b.score - a.score || a.i - b.i);
  const chosen: number[] = [];
  let used = 0;
  for (const s of scored) {
    if (used + passages[s.i].length > limit) continue;
    chosen.push(s.i);
    used += passages[s.i].length;
  }
  return chosen.sort((a, b) => a - b).map((i) => passages[i]);
}
