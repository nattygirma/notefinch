// Markdown with math, made safe to show. The text comes from AI and uploads, so it's cleaned before it's drawn.
import DOMPurify from "dompurify";
import katex from "katex";
import "katex/dist/katex.min.css";
import { Marked } from "marked";

const tex = (src: string, displayMode: boolean) => katex.renderToString(src.trim(), { displayMode, throwOnError: false, output: "html", strict: "ignore", trust: false });

const marked = new Marked({ gfm: true, breaks: false }, {
  extensions: [
    {
      name: "mathBlock", level: "block",
      start: (s: string) => { const i = s.indexOf("$$"); return i < 0 ? undefined : i; },
      tokenizer(s: string) { const m = /^\$\$([\s\S]+?)\$\$(?:\n|$)/.exec(s); if (m) return { type: "mathBlock", raw: m[0], text: m[1] }; },
      renderer: (t: any) => tex(t.text, true),
    },
    {
      name: "math", level: "inline",
      start: (s: string) => { const i = s.indexOf("$"); return i < 0 ? undefined : i; },
      // "$5 and $10" is money: a formula doesn't start or end with a space, or run into a digit.
      tokenizer(s: string) {
        const m = /^\$\$([^$\n]+?)\$\$/.exec(s) ?? /^\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/.exec(s);
        if (m) return { type: "math", raw: m[0], text: m[1] };
      },
      renderer: (t: any) => tex(t.text, false),
    },
  ],
});

DOMPurify.addHook("afterSanitizeAttributes", (n) => {
  if (n.tagName === "A") { n.setAttribute("target", "_blank"); n.setAttribute("rel", "noopener noreferrer"); }
});
const clean = (html: string) => DOMPurify.sanitize(html, { FORBID_TAGS: ["img", "form", "input", "button", "style", "iframe", "video", "audio"] });

export const md = (text: string) => clean(marked.parse(text ?? "", { async: false }) as string);
/** For one line: a card's side, a question. */
export const mdInline = (text: string) => clean(marked.parseInline(text ?? "", { async: false }) as string);

/** Notes as words to read aloud. */
export const plain = (text: string) => text.replace(/\$\$?[^$]+\$\$?/g, " formula ").replace(/^\s*\|.*\|\s*$/gm, "").replace(/[#*_`>~]/g, "").replace(/\n+/g, ". ").replace(/\.\s*\./g, ".").trim();
