// Notefinch: lectures, PDFs and videos turned into notes, flashcards and quizzes, on AppKeep.
import { Hono } from "hono";
import { NeedsMac } from "./lib/ai.ts";
import { requireUser } from "./lib/auth.ts";
import { HttpError } from "./lib/http.ts";
import type { Env, Vars } from "./lib/types.ts";
import { registerImport } from "./modules/import.ts";
import { registerLearn } from "./modules/learn.ts";
import { registerLessons } from "./modules/lessons.ts";
import { registerSets } from "./modules/sets.ts";
import { registerSettings } from "./modules/settings.ts";
import { registerTools } from "./modules/tools.ts";

/** The built page, embedded by scripts/build-worker.mjs (null when the web app wasn't built). */
declare const __INDEX_HTML__: string | null;

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

// Speech recognition is WebAssembly, and its model comes from Hugging Face. Nothing is sent there. A set a friend
// shared is read from their own copy's address.
const SECURITY = {
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self' blob: https://huggingface.co https://*.huggingface.co https://*.hf.co https://*.appkeep.app",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join("; "),
  "permissions-policy": "microphone=(self), display-capture=(self), camera=()",
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "x-robots-tag": "noindex",
};

app.onError((err, c) => {
  if (err instanceof NeedsMac) return c.json({ ask: err.ask });
  if (err instanceof HttpError) return c.json({ message: err.message, ...(err.data ?? {}) }, err.status as any);
  console.error(err);
  return c.json({ message: "Something went wrong. Try again in a moment." }, 500);
});

app.get("/healthz", (c) => c.json({ ok: true }));

app.use("/api/*", requireUser);
app.use("/_altstack/tools/*", requireUser);
registerSets(app);
registerLearn(app);
registerLessons(app);
registerImport(app);
registerSettings(app);
registerTools(app);
app.all("/api/*", (c) => c.json({ message: "Not found" }, 404));

const page = async (c: any, status = 200) => {
  const html = __INDEX_HTML__ ?? (await c.env.ASSETS.fetch(new Request(new URL("/index.html", c.req.url)))).body;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache", ...SECURITY } });
};

// A shared set: anyone with the link.
app.get("/s/:token", (c) => page(c));

// Every screen of the app is the same page; signing in is AppKeep's.
const SCREENS = /^\/(?:$|new$|record$|study$|save$|settings(?:\/(?:ai|mcp))?$|set\/\d+(?:\/[a-z]+)?$|course\/\d+$)/;
app.get("*", (c) => {
  const url = new URL(c.req.url);
  if (!SCREENS.test(url.pathname)) return c.text("Not found", 404);
  if (!c.req.header("x-altstack-owner-id")) return c.redirect(`/_altstack/login?next=${encodeURIComponent(url.pathname + url.search)}`);
  return page(c);
});

export default { fetch: app.fetch };
