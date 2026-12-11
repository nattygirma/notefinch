// Local stand-in for the AppKeep platform, for `npm run dev` and the tests only
// (never published). It signs you in as a fake member, sets the identity
// headers, serves static files first (as the platform does) and mocks
// env.ALTSTACK. No real AI is called: replies are made up from the material.
import app from "../server/index.ts";
import type { AiStreamResult, Env } from "../server/lib/types.ts";

const MEMBERS = [
  { id: "dev-owner", email: "owner@example.com", name: "Olivia Owner", role: "owner" },
  { id: "dev-admin", email: "admin@example.com", name: "Adam Admin", role: "admin" },
  { id: "dev-member", email: "member@example.com", name: "Sam Member", role: "member" },
];
type DevEnv = Omit<Env, "ALTSTACK"> & { KV: KVNamespace };

type AiState = { replies: any[]; broke?: boolean; calls: any[]; owner?: { model: string | null; effort: string | null } };
const aiState = async (env: DevEnv): Promise<AiState> => JSON.parse((await env.KV.get("dev_ai")) ?? '{"replies":[],"calls":[]}');

const textOf = (content: any) => (typeof content === "string" ? content : content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n"));

/** A believable reply made from the material, so every screen has something real to show. */
function madeUp(request: any): string {
  const system = textOf(request.system), asked = textOf(request.messages[request.messages.length - 1].content);
  const schema = JSON.stringify(request.output_config?.format?.schema ?? null);
  const material = /<material>\n([\s\S]*?)\n<\/material>/.exec(asked)?.[1] ?? "";
  const lines = material.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 25);
  const about = (s: string) => s.replace(/[.!?]+$/, "").split(" ").slice(0, 4).join(" ");
  if (schema.includes('"cards"')) return JSON.stringify({ cards: lines.slice(0, 12).map((s) => ({ front: `What do we know about "${about(s)}"?`, back: s })) });
  if (schema.includes('"questions"')) return JSON.stringify({
    questions: lines.slice(0, 6).map((s, i) => i % 3 === 0
      ? { kind: "choice", prompt: `Which of these is true of "${about(s)}"?`, options: [s, "The opposite is true.", "Nobody knows yet.", "It depends on the weather."], answer: s, explain: "It's in the material." }
      : i % 3 === 1 ? { kind: "blank", prompt: s.replace(/\S+([.!?]*)$/, "____$1"), options: [], answer: (/(\S+?)[.!?]*$/.exec(s) ?? ["", "it"])[1], explain: "Word for word." }
        : { kind: "short", prompt: `Explain "${about(s)}" in your own words.`, options: [], answer: s, explain: s }).filter((q: any) => (asked.match(/Use only these kinds: ([^.]+)\./)?.[1] ?? "").includes(q.kind)),
  });
  if (schema.includes('"correct"')) return JSON.stringify({ correct: !/no idea/.test(asked), feedback: "Graded by the local stand-in." });
  if (system.startsWith("You turn a student's")) {
    const term = (s: string) => s.replace(/^(\S+ ?\S*)/, "**$1**");
    return `# ${about(lines[0] ?? "Practice notes").replace(/^\w/, (x) => x.toUpperCase())}\n\nThese notes come from the local stand-in, not real AI. They show how a set looks.\n\n## The main ideas\n\n${lines.slice(0, 4).map((s) => `- ${term(s)}`).join("\n")}\n\n## A closer look\n\n${lines.slice(4, 8).join(" ")}\n\n| Term | Meaning |\n|---|---|\n${lines.slice(0, 2).map((s) => `| ${about(s)} | ${s.replace(/\|/g, "/")} |`).join("\n")}\n\nThe energy of a moving thing is:\n\n$$E_k = \\frac{1}{2}mv^2$$\n\n## Quick recap\n\n${lines.slice(0, 5).map((s) => `- ${s}`).join("\n")}\n`;
  }
  if (system.startsWith("You copy out")) return "Photosynthesis happens in the chloroplast. Light hits chlorophyll and splits water.";
  return `The local stand-in heard: **${asked.slice(0, 120)}**\n\nOn AppKeep, the tutor answers from your material, with math like $a^2 + b^2 = c^2$.`;
}

async function fakeStream(env: DevEnv, request: any): Promise<AiStreamResult> {
  const st = await aiState(env);
  st.calls = [...st.calls, { model: request.model, effort: request.output_config?.effort, max: request.max_tokens, system: textOf(request.system).slice(0, 30000), messages: request.messages, schema: !!request.output_config?.format }].slice(-10);
  const next = st.replies.shift();
  await env.KV.put("dev_ai", JSON.stringify(st));
  if (st.broke) return { ok: false, reason: "insufficient_funds" };
  const text: string = next?.text ?? madeUp(request);
  const ev = (e: any) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`;
  const parts = [ev({ type: "message_start", message: { model: request.model, usage: {} } }), ev({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
    ...(text.match(/[\s\S]{1,40}/g) ?? []).map((t) => ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } }))];
  if (next?.error) parts.push(ev({ type: "error", error: { message: "Overloaded" } }));
  else parts.push(ev({ type: "content_block_stop", index: 0 }), ev({ type: "message_delta", delta: { stop_reason: next?.stop_reason ?? "end_turn" }, usage: { output_tokens: 1 } }), ev({ type: "message_stop" }));
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({ async pull(c) {
    const p = parts.shift();
    if (p === undefined) return c.close();
    await new Promise((r) => setTimeout(r, 5));
    c.enqueue(enc.encode(p));
  } });
  return { ok: true, id: crypto.randomUUID(), model: request.model, stream };
}

function altstack(env: DevEnv, appUrl: string): Env["ALTSTACK"] {
  return {
    appUrl,
    async log(level, msg) { console.log(`[app ${level}] ${msg}`); },
    ai: {
      stream: (request) => fakeStream(env, request),
      async usage() { return { result: "done", price_micros: 4200 }; },
      async textModels() {
        return [["claude-haiku-5-5", "Claude Haiku 5.5", 0.1, 0.5, true, true], ["claude-sonnet-5-5", "Claude Sonnet 5.5", 2, 10, true, true], ["claude-opus-5-5", "Claude Opus 5.5", 4, 20, true, true], ["textonly-1", "Text Only 1", 0.2, 1, true, false], ["needs-a-key", "Needs a Key", 1, 5, false, true]]
          .map(([id, name, input, output, available, images]) => ({ id, name, available, images, price: { input, output } })) as any;
      },
      async settings() { return (await aiState(env)).owner ?? { model: null, effort: null }; },
      async social(_endpoint, params) {
        if ((await aiState(env)).broke) return { ok: false, reason: "insufficient_funds" };
        const id = String(params.url).slice(-11);
        if (id === "nocaptions0") return { ok: true, data: { transcript: [] } };
        return { ok: true, data: { title: "How volcanoes work", transcript: [{ text: "Volcanoes form where magma rises through the crust of the earth." }, { text: "Most of them sit on the edges of tectonic plates." }, { text: "Thick magma traps gas, which makes an eruption explosive." }] } };
      },
    },
    topUpUrl(next) { return `/_altstack/top-up?next=${encodeURIComponent(next)}`; },
  };
}

const loginPage = (next: string) => new Response(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><body style="font:16px system-ui;max-width:480px;margin:60px auto;padding:0 16px"><h1>Dev sign-in</h1>${MEMBERS.map((m) => `<p><a href="/_altstack/dev-login?as=${m.id}&next=${encodeURIComponent(next)}">Sign in as ${m.name} (${m.role})</a></p>`).join("")}`, { headers: { "content-type": "text/html; charset=utf-8" } });
const MCP_JS = `customElements.define("appkeep-mcp", class extends HTMLElement { connectedCallback() { this.innerHTML = '<div style="padding:12px;border:1px dashed #94a3b8;border-radius:8px">On AppKeep this shows your MCP address and setup steps.</div>'; } });`;

export default {
  async fetch(req: Request, env: DevEnv, ctx: ExecutionContext) {
    const url = new URL(req.url);
    if (url.pathname === "/_altstack/dev-ai") {
      if (req.method === "POST") { const b: any = await req.json(); await env.KV.put("dev_ai", JSON.stringify({ replies: b.replies ?? [], broke: !!b.broke, calls: [], owner: b.owner })); }
      return Response.json(await aiState(env));
    }
    if (url.pathname === "/_altstack/mcp.js") return new Response(MCP_JS, { headers: { "content-type": "text/javascript" } });
    if (url.pathname === "/_altstack/login") return loginPage(url.searchParams.get("next") ?? "/");
    if (url.pathname === "/_altstack/dev-login") return new Response(null, { status: 302, headers: { location: url.searchParams.get("next") ?? "/", "set-cookie": `dev_as=${url.searchParams.get("as") ?? "dev-owner"}; Path=/; HttpOnly; SameSite=Lax` } });
    if (url.pathname === "/_altstack/logout") return new Response(null, { status: 302, headers: { location: "/", "set-cookie": "dev_as=; Path=/; Max-Age=0" } });
    if (url.pathname === "/_altstack/top-up") return new Response("In AppKeep this page adds money to the AI balance.");

    if (url.pathname !== "/" && url.pathname !== "/index.html" && (req.method === "GET" || req.method === "HEAD")) {
      const asset = await env.ASSETS.fetch(req);
      if (asset.status !== 404) return asset;
    }
    const headers = new Headers(req.headers);
    for (const k of [...headers.keys()]) if (k.startsWith("x-altstack-")) headers.delete(k);
    const as = /(?:^|;\s*)dev_as=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1] ?? (url.pathname.startsWith("/_altstack/tools/") ? req.headers.get("x-dev-as") : null);
    const who = MEMBERS.find((m) => m.id === as);
    if (who) {
      headers.set("x-altstack-owner-id", who.id);
      headers.set("x-altstack-owner-email", who.email);
      headers.set("x-altstack-owner-name", encodeURIComponent(who.name));
      headers.set("x-altstack-role", who.role);
    }
    return app.fetch(new Request(req, { headers }), { ...env, ALTSTACK: altstack(env, url.origin) } as Env, ctx);
  },
};
