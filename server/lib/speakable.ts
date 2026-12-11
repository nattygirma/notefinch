// Notes as words to say out loud.

const WORDS: Record<string, string> = { times: "times", cdot: "times", div: "divided by", pm: "plus or minus", approx: "is about", neq: "is not", ne: "is not", leq: "is at most", le: "is at most", geq: "is at least", ge: "is at least", to: "goes to", rightarrow: "goes to", Rightarrow: "means", infty: "infinity", sum: "the sum of", int: "the integral of", partial: "d", degree: "degrees", circ: "degrees", quad: " ", left: "", right: "", text: "", mathrm: "", mathbf: "", displaystyle: "" };

/** A formula, near enough to how you'd read it to someone. */
export function sayMath(tex: string): string {
  let t = tex.replace(/\\[,;:! ]/g, " ").replace(/\\[%$&#]/g, (m) => m[1]);
  // From the inside out: a fraction may hold a root.
  for (let before = ""; before !== t; ) {
    before = t;
    t = t.replace(/\\(?:d|t)?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, " $1 over $2 ").replace(/\\sqrt\s*\{([^{}]*)\}/g, " the square root of $1 ").replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}/g, " $1 ")
      .replace(/\^\s*\{([^{}]*)\}/g, (_, x) => power(x)).replace(/_\s*\{([^{}]*)\}/g, " $1 ");
  }
  return t.replace(/\^\s*(\\?[a-zA-Z]+|\d)/g, (_, x) => power(x)).replace(/_/g, " ")
    .replace(/\\([a-zA-Z]+)/g, (_, w) => ` ${WORDS[w] ?? w} `)
    .replace(/=/g, " equals ").replace(/\+/g, " plus ").replace(/(^|[\s({])-\s*(?=[\w(])/g, "$1 minus ").replace(/\s-\s/g, " minus ").replace(/</g, " is less than ").replace(/>/g, " is more than ").replace(/\*/g, " times ").replace(/(?<=\w)\/(?=\w)/g, " over ")
    .replace(/[{}\\|]/g, " ").replace(/\s+/g, " ").trim();
}
const power = (x: string) => { const p = x.trim(); return p === "2" ? " squared" : p === "3" ? " cubed" : /^\\?circ$/.test(p) ? " degrees" : ` to the power of ${p.replace(/^-/, "minus ")}`; };

/** Notes in Markdown, a paragraph at a time. */
export function speakable(md: string): string[] {
  const out: string[] = [];
  for (const block of md.replace(/\r\n?/g, "\n").replace(/```[\s\S]*?```/g, "").replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => ` ${sayMath(t)} `).replace(/(?<!\\)\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/g, (_, t) => sayMath(t)).split(/\n{2,}/)) {
    const lines = block.split("\n").map((l) => {
      // A row of a table: its columns, one after another.
      if (/^\s*\|/.test(l)) return /^[\s|:-]+$/.test(l) ? "" : l.split("|").map((c) => c.trim()).filter(Boolean).join(", ");
      return /^\s*([-*_]\s*){3,}$/.test(l) ? "" : l;
    }).map((l) => l.replace(/^\s*(#{1,6}\s+|>\s?|[-*+]\s+(\[[ x]\]\s+)?)/, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/<[^>]*>/g, "").replace(/(\*\*|__|~~|`)/g, "").replace(/(?<!\w)[*_]([^*_\n]+)[*_](?!\w)/g, "$1").replace(/\\([\\`*_{}[\]()#+\-.!$<>])/g, "$1").trim()).filter(Boolean);
    // Headings and bullets have no full stop of their own, and need the pause.
    const text = lines.map((l) => (/[.!?:;,。！？]["'”’)]*$/.test(l) ? l : `${l}.`)).join(" ").replace(/\s+/g, " ").trim();
    if (/[\p{L}\p{N}]/u.test(text)) out.push(text);
  }
  return out;
}
