// Turning things into text on the server: YouTube links, and pictures of pages.
import { ask } from "../lib/ai.ts";
import { bad, HttpError } from "../lib/http.ts";
import type { App } from "../lib/types.ts";
import { READ } from "./prompts.ts";
import { body, str } from "./sets.ts";

/** The video's id from any YouTube link, or null. */
export function youtubeId(link: string): string | null {
  let u: URL;
  try { u = new URL(/^https?:\/\//.test(link) ? link : `https://${link}`); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, "");
  const id = host === "youtu.be" ? u.pathname.slice(1) : host === "youtube.com" || host === "youtube-nocookie.com"
    ? u.searchParams.get("v") ?? /^\/(?:shorts|live|embed)\/([^/]+)/.exec(u.pathname)?.[1] : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/** The transcript out of whatever shape the service answers in: text, or a list of pieces with text. */
export function transcriptText(d: any): string {
  for (const v of [d?.transcript_only_text, d?.transcript_text, d?.transcript, d?.text, d?.segments, d?.data]) {
    if (typeof v === "string" && v.trim()) return v.trim();
    if (Array.isArray(v)) {
      const text = v.map((x) => (typeof x === "string" ? x : x?.text ?? "")).join(" ").replace(/\s+/g, " ").trim();
      if (text) return text;
    } else if (v && typeof v === "object") {
      const inner: string = transcriptText(v);
      if (inner) return inner;
    }
  }
  return "";
}

const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export function registerImport(app: App) {
  app.post("/api/youtube", async (c) => {
    const id = youtubeId(str((await body(c)).url, 500));
    if (!id) throw bad("That doesn't look like a YouTube link.");
    const url = `https://www.youtube.com/watch?v=${id}`;
    let r;
    try { r = await c.env.ALTSTACK.ai.social("social/youtube/youtube_transcript", { url }, `yt-${id}-${Math.floor(Date.now() / 600_000)}`); }
    catch (e) { console.error(e); throw new HttpError(502, "Couldn't get that video's words. It may have no captions."); }
    if (!r.ok && r.reason === "insufficient_funds") throw new HttpError(402, "Your AI balance is empty. Add a little and try again.", { reason: "insufficient_funds", top_up: c.env.ALTSTACK.topUpUrl?.("/") ?? null });
    if (!r.ok) throw new HttpError(504, "That video is taking a while. Try again in a minute.");
    const text = transcriptText(r.data);
    if (text.length < 40) throw bad("That video has no captions to read. You can play it while recording instead.");
    return c.json({ url, text, title: str(r.data?.title ?? r.data?.video?.title, 160) });
  });

  // Up to six pictures at a time, already shrunk by the browser.
  app.post("/api/read-images", async (c) => {
    const images = (await body(c)).images;
    if (!Array.isArray(images) || !images.length || images.length > 6) throw bad("Send one to six pictures.");
    let size = 0;
    for (const i of images) {
      if (!TYPES.has(i?.type) || typeof i.data !== "string" || !/^[A-Za-z0-9+/]+=*$/.test(i.data)) throw bad("That picture can't be read.");
      size += i.data.length;
    }
    if (size > 1_800_000) throw bad("Those pictures are too big.");
    const text = await ask(c.env, c.get("user"), {
      kind: "photos", system: READ, max: 16_000,
      messages: [{ role: "user", content: [...images.map((i: any) => ({ type: "image", source: { type: "base64", media_type: i.type, data: i.data } })), { type: "text", text: "Copy out these pages, in order." }] }],
    });
    return c.json({ text: /^NOTHING\.?$/.test(text) ? "" : text });
  });
}
