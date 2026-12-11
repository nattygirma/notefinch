// The student's own Claude Code or Codex writes the notes, on their own Claude or ChatGPT plan. Notefinch only starts
// the programs already installed on this Mac, and their own sign-in. It never sees, keeps or asks for those logins.
// They get no tools, files or settings: the lecture's words go in, text comes out.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const NAME = { claude: "Claude Code", codex: "Codex" }, PLAN = { claude: "Claude", codex: "ChatGPT" };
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
  return new Promise((resolve) => execFile(cmd, args, { timeout: 15_000, env, cwd: os.tmpdir(), maxBuffer: 16 << 20 }, (e, out, err) => resolve({ missing: e?.code === "ENOENT", printed: out, out: `${out}${err}` })));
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

// ---- signing in

/** Goes up whenever a sign-in starts or is cancelled, so one that's been waiting knows it's over. */
let attempt = 0, stopLogin = () => {}, lastLogin = Promise.resolve();
export function cancelSignIn() { attempt++; stopLogin(); }

/**
 * The program's own sign-in, which opens the browser and waits for the student to finish there. Gives {ok}, {cancelled}
 * (by cancelSignIn, or by starting another), {missing} or {error}.
 */
export async function signIn(which) {
  cancelSignIn();
  const mine = attempt, env = await clean();
  // Codex always listens on the same port, so the one before has to be gone first.
  await lastLogin;
  if (mine !== attempt) return { cancelled: true };
  // Claude Code also takes a pasted code from stdin, so it stays open though nothing is typed. What they print has
  // links that would sign someone in, so nothing reads it.
  const child = spawn(which, which === "claude" ? ["auth", "login"] : ["login"], { cwd: os.tmpdir(), env, detached: true, stdio: ["pipe", "ignore", "ignore"] });
  child.stdin.on("error", () => {});
  const kill = (how) => { try { process.kill(-child.pid, how); } catch {} };
  let insist, missing = false;
  stopLogin = () => { kill("SIGTERM"); insist ??= setTimeout(kill, 3000, "SIGKILL"); };
  const timer = setTimeout(stopLogin, LIMIT);
  lastLogin = new Promise((resolve) => {
    child.on("error", (e) => { missing = e.code === "ENOENT"; resolve(); });
    child.on("exit", () => resolve());
  }).then(() => { clearTimeout(timer); clearTimeout(insist); });
  await lastLogin;
  if (mine !== attempt) return { cancelled: true };
  stopLogin = () => {};
  const now = missing ? "missing" : (await status())[which];
  if (mine !== attempt) return { cancelled: true };
  return now === "ready" ? { ok: true } : now === "missing" ? { missing: true } : { error: `The ${PLAN[which]} sign-in didn't finish.` };
}

/** The models a ChatGPT plan has in Codex, as {id, name}. Claude's are the same for everyone. */
export async function models(which) {
  if (which !== "codex") return [];
  try {
    return JSON.parse((await run("codex", ["debug", "models"])).printed).models
      .filter((m) => m.visibility === "list" && isModel(m.slug)).map((m) => ({ id: m.slug, name: String(m.display_name || m.slug) }));
  } catch { return []; }
}
/** Safe to put on a command line, where one starting with a dash would be taken for something else. */
const isModel = (id) => typeof id === "string" && /^[a-z0-9][\w.:/-]{0,99}$/i.test(id);

// ---- answers

const texts = (content) => (typeof content === "string" ? content : content.filter((b) => b.type === "text").map((b) => b.text).join("\n"));
const pictures = (content) => (typeof content === "string" ? [] : content.filter((b) => b.type === "image"));
/** These programs take one prompt, so an earlier chat goes in front of the new question. */
function prompt(messages) {
  const last = texts(messages.at(-1).content), earlier = messages.slice(0, -1);
  return earlier.length ? `Our conversation so far:\n\n${earlier.map((m) => `${m.role === "user" ? "Student" : "You"}: ${texts(m.content)}`).join("\n\n")}\n\nThe student's new message:\n${last}` : last;
}

/** What went wrong, in words for the student. `needs` is what would fix it, when the app can help with that. */
export function explain(which, raw, model) {
  const wrong = (message, needs) => Object.assign(new Error(message), { needs });
  if (model && /\bmodel\b/i.test(raw) && /not exist|not supported|no access|access to it|not available|unknown|invalid|not found/i.test(raw)) return wrong(`Your ${PLAN[which]} plan can't use that model here. Choose another under Model.`);
  if (/not logged in|run \/login|authenticat|unauthori[sz]ed|\b401\b|log ?in|login|sign in/i.test(raw)) return wrong(`You're signed out of ${PLAN[which]}. Sign in to it, then try again.`, "signed-out");
  if (/limit|quota|\b429\b|too many/i.test(raw)) return wrong(`You've used up your ${PLAN[which]} plan for now. Try again later, or switch to your AppKeep balance.`);
  return wrong(`${NAME[which]} couldn't answer that. Try again, or switch to your AppKeep balance.`);
}

/** One answer. `onText` gets all of it so far, when the program says it as it goes (Codex only says it at the end). */
export async function answer(which, ask, onText) {
  const env = await clean(), model = isModel(ask.model) ? ask.model : "";
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "notefinch-"));
  try {
    const cwd = path.join(dir, "empty"), system = path.join(dir, "system.txt");
    await fs.mkdir(cwd);
    const shape = which === "claude" && ask.schema ? `\n\nAnswer with only JSON that fits this schema, with nothing before or after it:\n${JSON.stringify(ask.schema)}` : "";
    await fs.writeFile(system, `${ask.system}\n\nAnswer straight away with only what's asked for. Don't use tools.${shape}`);
    const said = prompt(ask.messages), images = ask.messages.flatMap((m) => pictures(m.content)), effort = ["low", "medium", "high"].includes(ask.effort) ? ask.effort : "low";
    let args, input;
    if (which === "claude") {
      args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--model", model || "sonnet", "--effort", effort, "--system-prompt-file", system,
        "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence", "--no-chrome"];
      input = `${JSON.stringify({ type: "user", message: { role: "user", content: [...images, { type: "text", text: said }] } })}\n`;
    } else {
      const extra = model ? ["-m", model] : [];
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
      child.on("error", (e) => end(() => reject(e.code === "ENOENT" ? Object.assign(new Error(`${NAME[which]} isn't on this Mac.`), { needs: "missing" }) : explain(which, ""))));
      child.on("close", (code, signal) => end(() => {
        if (late) return reject(new Error(`${NAME[which]} took too long. Try again.`));
        if (signal) return reject(new Error("Stopped."));
        if (wrong || final === null || !final.trim()) return reject(explain(which, wrong || (code ? err : ""), model));
        resolve(final);
      }));
    });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
export const stopAll = () => { cancelSignIn(); for (const s of running) s(); };
