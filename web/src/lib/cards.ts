// Flashcards from somewhere else: what Quizlet's export copies, Anki's text export, a spreadsheet saved as CSV, or
// any list with something between the two sides. Anki's own deck files are read in anki.ts.

export type Pair = { front: string; back: string };
const FRONT = 1000, BACK = 2000;

const ENTITIES: Record<string, string> = { nbsp: " ", lt: "<", gt: ">", quot: '"', apos: "'", hellip: "…", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", times: "×", deg: "°", rarr: "→", larr: "←", micro: "µ", middot: "·", bull: "•", alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ" };
const entity = (s: string) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
  if (name) return name === "amp" ? all : ENTITIES[name] ?? all;
  const code = dec ? Number(dec) : parseInt(hex, 16);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
}).replace(/&amp;/g, "&");

/** Web-page text as the plain text (and math) a card holds. Pictures and sounds are left out. */
export function fromHtml(html: string): string {
  return entity(html
    .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\[sound:[^\]]*\]/gi, "")
    .replace(/\\\[([\s\S]*?)\\\]|\[\$\$\]([\s\S]*?)\[\/\$\$\]/g, (_, a, b) => `$$${(a ?? b).trim()}$$`)
    .replace(/\\\(([\s\S]*?)\\\)|\[\$\]([\s\S]*?)\[\/\$\]/g, (_, a, b) => `$${(a ?? b).trim()}$`)
    .replace(/\r?\n/g, " ")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<(br|hr)\b[^>]*>|<\/(div|p|li|tr|h\d|ul|ol)>|<(div|p|ul|ol|tr|table)\b[^>]*>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, ""))
    .replace(/[ \t ]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{2,}/g, "\n").trim()
    // What's left that looks like a tag is the card's own words ("the <p> tag"), so it has to show.
    .replace(/<(?=[a-z/!])/gi, "\\<");
}

const tidy = (s: string) => s.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").trim();
const pair = (front: string, back: string): Pair => ({ front: tidy(front).slice(0, FRONT), back: tidy(back).slice(0, BACK) });

/** Fill-in-the-gap notes ("The {{c1::heart}} pumps {{c2::blood}}"): one card for each gap. */
export function cloze(text: string, extra = ""): Pair[] {
  const GAP = /\{\{c(\d+)::([\s\S]*?)(?:::([^}]*?))?\}\}/g;
  const numbers = [...new Set([...text.matchAll(GAP)].map((m) => m[1]))].sort((a, b) => Number(a) - Number(b));
  return numbers.map((n) => {
    const answers: string[] = [];
    const front = text.replace(GAP, (_, k, answer, hint) => { if (k !== n) return answer; answers.push(answer); return hint ? `[${hint}]` : "\\_\\_\\_\\_"; });
    return pair(front, [answers.join(", "), extra].filter(Boolean).join("\n"));
  }).filter((k) => k.front && k.back);
}

/** Rows and columns. Columns in "quotes" may hold the separator and new lines. */
function table(text: string, sep: string, once = false): string[][] {
  const out: string[][] = [];
  let row: string[] = [], i = 0;
  while (i < text.length) {
    let cell: string;
    const quoted = text[i] === '"' ? /"((?:[^"]|"")*)"/y : null;
    if (quoted) quoted.lastIndex = i;
    const q = quoted?.exec(text), after = q ? i + q[0].length : 0;
    if (q && (after >= text.length || text[after] === "\n" || text.startsWith(sep, after))) { cell = q[1].replace(/""/g, '"'); i = after; }
    else {
      const nl = text.indexOf("\n", i), end = nl < 0 ? text.length : nl;
      const s = once && row.length ? -1 : text.indexOf(sep, i);
      const stop = s >= 0 && s < end ? s : end;
      cell = text.slice(i, stop);
      i = stop;
    }
    row.push(cell);
    if (i < text.length && text[i] !== "\n" && text.startsWith(sep, i)) {
      i += sep.length;
      // A separator at the very end of a line still opens one last, empty column.
      if (i >= text.length || text[i] === "\n") row.push("");
      else continue;
    }
    out.push(row);
    row = [];
    i++;
  }
  return out.filter((r) => r.some((c) => c.trim()));
}

const HEAD = [/^(front|terms?|questions?|word|prompt|side 1)$/i, /^(back|definitions?|answers?|meaning|translation|side 2)$/i];
const NAMED: Record<string, string> = { tab: "\t", comma: ",", semicolon: ";", pipe: "|", space: " ", colon: ":" };

/** Every card found in a list, whatever separates the two sides. Empty when there's no telling them apart. */
export function parseCards(input: string, kind: "paste" | "csv" = "paste"): Pair[] {
  let text = input.replace(/^﻿/, "").replace(/\r\n?/g, "\n").trim();
  // Anki's text export starts by saying how it's written.
  const said: Record<string, string> = {};
  for (let m; (m = /^#([a-z ]+):(.*)(?:\n|$)/i.exec(text)); ) { said[m[1].toLowerCase()] = m[2].trim(); text = text.slice(m[0].length); }
  if (!text) return [];
  const anki = "separator" in said, html = said.html === "true" || (anki && said.html !== "false") || /<(br|div|b|i|p|span)\b[^>]*>/i.test(text);
  const skip = new Set(["guid column", "notetype column", "deck column", "tags column"].map((k) => Number(said[k]) - 1).filter((n) => n >= 0));

  const lines = text.split("\n").filter((l) => l.trim());
  const having = (s: string) => lines.filter((l) => l.includes(s)).length;
  let sep = said.separator ? NAMED[said.separator.toLowerCase()] ?? said.separator : text.includes("\t") ? "\t" : "", once = false;
  if (!sep && kind === "csv") sep = having(";") > having(",") ? ";" : ",";
  if (!sep) {
    once = true;
    const best = [" - ", " – ", " — ", " | ", " = ", "::", ";", ": ", ","].map((s) => ({ s, n: having(s) })).sort((a, b) => b.n - a.n)[0];
    if (best.n >= Math.max(1, lines.length * 0.6)) sep = best.s;
  }
  const good = (list: Pair[]) => list.filter((k) => k.front && k.back);
  if (!sep) {
    // No separator: a side on its own line, with an empty line between cards.
    return good(text.split(/\n\s*\n/).map((b) => b.trim().split("\n")).filter((b) => b.length > 1).map(([f, ...b]) => pair(f, b.join("\n"))));
  }

  const out: Pair[] = [];
  const clean = (s: string) => (html ? fromHtml(s) : s);
  for (const [n, row] of table(text, sep, once).entries()) {
    const cells = row.filter((_, i) => !skip.has(i)).map((s) => s.trim());
    if (n === 0 && HEAD[0].test(cells[0] ?? "") && HEAD[1].test(cells[1] ?? "")) continue;
    if (/\{\{c\d+::/.test(cells[0])) { out.push(...cloze(clean(cells[0]), cells.slice(1).map(clean).filter(Boolean).join("\n"))); continue; }
    // A line with no second side carries on the card above: Quizlet definitions can have new lines in them.
    if (cells.length < 2) { const last = out[out.length - 1]; if (last && !anki) last.back = pair("", `${last.back}\n${clean(cells[0])}`).back; continue; }
    const [front, ...back] = cells.map(clean);
    out.push(pair(front, back.filter(Boolean).join("\n")));
  }
  return good(out);
}
