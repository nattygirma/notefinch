// Signing in with the browser: Google won't sign people in inside an app's own window, so the window shows a code,
// the student approves it on AppKeep in their browser, and the app gets a token that can open Notefinch and nothing
// else (RFC 8628; platform/src/desktop/index.ts, the same way AppKeep for Mac signs in).
import { app, net, safeStorage } from "electron";
import fs from "node:fs";
import path from "node:path";

export const PLATFORM = (process.env.APPKEEP_URL || "https://appkeep.io").replace(/\/+$/, "");
const SLUG = "notefinch";

const file = () => path.join(app.getPath("userData"), "session.json");
/** The token, sealed with a key in the Mac's keychain. Never written in plain text. */
const token = {
  async read() {
    try {
      const saved = JSON.parse(fs.readFileSync(file(), "utf8"));
      if (saved.platform !== PLATFORM) return null;
      return (await safeStorage.decryptStringAsync(Buffer.from(saved.token, "base64"))).result;
    } catch { return null; }
  },
  async write(value) {
    // Without it the student just signs in again next week.
    if (!(await safeStorage.isAsyncEncryptionAvailable())) return;
    fs.writeFileSync(file(), JSON.stringify({ platform: PLATFORM, token: (await safeStorage.encryptStringAsync(value)).toString("base64") }), { mode: 0o600 });
  },
  clear: () => fs.rmSync(file(), { force: true }),
};

async function call(p, json, bearer) {
  try {
    const res = await net.fetch(`${PLATFORM}/api/desktop${p}`, { method: "POST", headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, body: JSON.stringify(json ?? {}) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data, error: data.error, message: data.error_description || data.error || `AppKeep answered ${res.status}.` };
  } catch { return { ok: false, status: 0, data: {}, error: "offline", message: "Can't reach AppKeep. Check your connection." }; }
}

const open = (t, next) => call(`/apps/${SLUG}/open`, { next }, t);

/** A one-time link that signs in with the token from last time, or null if there isn't a working one. */
export async function resume(next) {
  const t = await token.read();
  if (!t) return null;
  const r = await open(t, next);
  if (r.status === 401) token.clear();
  return r.ok ? r.data.url : null;
}

/**
 * Signs in through the browser. `show(code, url)` puts the code on screen; `stopped()` says the student gave up.
 * Resolves to the link to load, "unsupported" when AppKeep doesn't take codes for Notefinch, or throws what to say.
 */
export async function signIn(show, stopped, next) {
  const start = await call("/device", { client: SLUG });
  if (start.error === "invalid_client") return "unsupported";
  if (!start.ok) throw new Error(start.message);
  show(start.data.user_code, start.data.verification_uri_complete);
  let every = Math.max(1, start.data.interval) * 1000;
  const until = Date.now() + start.data.expires_in * 1000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, every));
    if (stopped()) return null;
    const r = await call("/token", { device_code: start.data.device_code });
    if (r.ok) {
      await token.write(r.data.access_token);
      const link = await open(r.data.access_token, next);
      if (!link.ok) throw new Error(link.status === 404 ? "Your AppKeep account doesn't have Notefinch yet. Add it on AppKeep, then sign in here." : link.message);
      return link.data.url;
    }
    if (r.error === "slow_down") every += 5000;
    else if (r.error === "access_denied") throw new Error("Sign-in was canceled in the browser.");
    else if (r.error !== "authorization_pending" && r.status !== 0) break;
  }
  throw new Error("The code expired. Start again.");
}

export const forget = async () => {
  const t = await token.read();
  token.clear();
  if (t) await call("/signout", {}, t);
};
