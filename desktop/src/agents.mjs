// The student's own Claude Code or Codex writes the notes, on their own Claude or ChatGPT plan. Notefinch only starts
// the programs already installed and signed in on this Mac. It never sees, keeps or asks for those logins. They get
// no tools, files or settings: the lecture's words go in, text comes out.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const NAME = { claude: "Claude Code", codex: "Codex" };
const LIMIT = 10 * 60_000;
const running = new Set();

/** An app opened from Finder doesn't get the Terminal's PATH, so it's asked for once. */
let found;
const shellPath = () => (found ??= new Promise((resolve) => {
  const home = os.homedir(), usual = [`${home}/.local/bin`, "/opt/homebrew/bin", "/usr/local/bin", `${home}/.npm-global/bin`, `${home}/.local/npm-global/bin`, "/usr/bin", "/bin", "/usr/sbin", "/sbin"];
  execFile(process.env.SHELL || "/bin/zsh", ["-lic", "printf '__NF__%s__NF__' \"$PATH\""], { timeout: 8000 }, (_e, out) => {
    resolve([...new Set([...(String(out ?? "").split("__NF__")[1] ?? "").split(":"), ...usual])].filter(Boolean).join(":"));
  });
}));
/** Nothing else is passed on: an API key lying around would be charged instead of the student's plan. */
async function clean() {
  const keep = Object.fromEntries(["HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "CODEX_HOME", "CLAUDE_CONFIG_DIR"].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  return { ...keep, PATH: await shellPath() };
}
const run = async (cmd, args) => {
  const env = await clean();
  return new Promise((resolve) => execFile(cmd, args, { timeout: 15_000, env, cwd: os.tmpdir() }, (e, out, err) => resolve({ missing: e?.code === "ENOENT", out: `${out}${err}` })));
};

/** Each one is "ready", "signed-out" or "missing". */
export async function status() {
  const [claude, codex] = await Promise.all([run("claude", ["auth", "status", "--json"]), run("codex", ["login", "status"])]);
  let c = {};
  try { c = JSON.parse(claude.out.slice(claude.out.indexOf("{"), claude.out.lastIndexOf("}") + 1)); } catch {}
  return {
    claude: claude.missing ? "missing" : c.loggedIn === true && !/key|third/i.test(c.authMethod ?? "") ? "ready" : "signed-out",
    // Signed in with an API key, Codex charges for each reply instead of using the plan.
    codex: codex.missing ? "missing" : /using ChatGPT/i.test(codex.out) ? "ready" : "signed-out",
  };
}

const texts = (content) => (typeof content === "string" ? content : content.filter((b) => b.type === "text").map((b) => b.text).join("\n"));
const pictures = (content) => (typeof content === "string" ? [] : content.filter((b) => b.type === "image"));
/** These programs take one prompt, so an earlier chat goes in front of the new question. */
function prompt(messages) {
  const last = texts(messages.at(-1).content), earlier = messages.slice(0, -1);
  return earlier.length ? `Our conversation so far:\n\n${earlier.map((m) => `${m.role === "user" ? "Student" : "You"}: ${texts(m.content)}`).join("\n\n")}\n\nThe student's new message:\n${last}` : last;
}

/** What went wrong, in words for the student. */
export function explain(which, raw) {
  if (/not logged in|run \/login|authenticat|unauthori[sz]ed|\b401\b|log ?in|login|sign in/i.test(raw)) return `${NAME[which]} isn't signed in on this Mac. Open Terminal, run “${which === "claude" ? "claude" : "codex login"}” and sign in, then try again.`;
  if (/limit|quota|\b429\b|too many/i.test(raw)) return `You've used up your ${which === "claude" ? "Claude" : "ChatGPT"} plan for now. Try again later, or switch to your AppKeep balance.`;
  return `${NAME[which]} couldn't answer that. Try again, or switch to your AppKeep balance.`;
}

/** One answer. `onText` gets all of it so far, when the program says it as it goes (Codex only says it at the end). */
export async function answer(which, ask, onText) {
  const env = await clean();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "notefinch-"));
  try {
    const cwd = path.join(dir, "empty"), system = path.join(dir, "system.txt");
    await fs.mkdir(cwd);
    const shape = which === "claude" && ask.schema ? `\n\nAnswer with only JSON that fits this schema, with nothing before or after it:\n${JSON.stringify(ask.schema)}` : "";
    await fs.writeFile(system, `${ask.system}\n\nAnswer straight away with only what's asked for. Don't use tools.${shape}`);
    const said = prompt(ask.messages), images = ask.messages.flatMap((m) => pictures(m.content)), effort = ["low", "medium", "high"].includes(ask.effort) ? ask.effort : "low";
    let args, input;
    if (which === "claude") {
      args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--model", "sonnet", "--effort", effort, "--system-prompt-file", system,
        "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence", "--no-chrome"];
      input = `${JSON.stringify({ type: "user", message: { role: "user", content: [...images, { type: "text", text: said }] } })}\n`;
    } else {
      const extra = [];
      if (ask.schema) { const f = path.join(dir, "schema.json"); await fs.writeFile(f, JSON.stringify(ask.schema)); extra.push("--output-schema", f); }
      for (const [i, p] of images.entries()) { const f = path.join(dir, `${i}.${p.source.media_type.split("/")[1]}`); await fs.writeFile(f, Buffer.from(p.source.data, "base64")); extra.push("-i", f); }
      args = ["exec", "--json", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check", "-s", "read-only", "-C", cwd, "-c", `model_instructions_file=${JSON.stringify(system)}`,
        "-c", 'web_search="disabled"', "-c", `model_reasoning_effort="${effort}"`, "-c", "agents.enabled=false", "-c", "project_doc_max_bytes=0",
        ...["shell_tool", "unified_exec", "apps", "plugins", "multi_agent", "image_generation", "hooks", "code_mode_host", "goals", "browser_use", "computer_use", "in_app_browser"].flatMap((f) => ["--disable", f]), ...extra, "-"];
      input = said;
    }
    return await new Promise((resolve, reject) => {
      const child = spawn(which, args, { cwd, env, detached: true, stdio: ["pipe", "pipe", "pipe"] });
      const stop = () => { try { process.kill(-child.pid, "SIGTERM"); } catch {} };
      running.add(stop);
      let buf = "", err = "", sofar = "", final = null, wrong = "", late = false;
      const timer = setTimeout(() => { late = true; stop(); }, LIMIT);
      const line = (s) => {
        let m;
        try { m = JSON.parse(s); } catch { return; }
        if (which === "claude") {
          const d = m.type === "stream_event" && m.event?.type === "content_block_delta" && m.event.delta?.type === "text_delta" ? m.event.delta.text : "";
          if (d) { sofar += d; onText(sofar); }
          if (m.type === "result") { if (m.is_error || m.subtype !== "success") wrong = String(m.result || m.subtype); else final = String(m.result ?? ""); }
        } else {
          if (m.type === "item.completed" && m.item?.type === "agent_message" && m.item.text) { final = m.item.text; onText(final); }
          if (m.type === "turn.failed" || m.type === "error") wrong = String(m.error?.message ?? m.message ?? "failed");
          // Codex reports a dropped connection as an error, then carries on.
          if (m.type === "turn.completed") wrong = "";
        }
      };
      child.stdout.setEncoding("utf8").on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); } });
      child.stderr.setEncoding("utf8").on("data", (d) => { err = (err + d).slice(-4000); });
      child.stdin.on("error", () => {}).end(input);
      const end = (fn) => { clearTimeout(timer); running.delete(stop); fn(); };
      child.on("error", (e) => end(() => reject(new Error(e.code === "ENOENT" ? `${NAME[which]} isn't on this Mac.` : explain(which, "")))));
      child.on("close", (code, signal) => end(() => {
        if (late) return reject(new Error(`${NAME[which]} took too long. Try again.`));
        if (signal) return reject(new Error("Stopped."));
        if (wrong || final === null || !final.trim()) return reject(new Error(explain(which, wrong || (code ? err : ""))));
        resolve(final);
      }));
    });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
export const stopAll = () => { for (const s of running) s(); };
