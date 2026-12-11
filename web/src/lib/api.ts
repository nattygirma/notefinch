import { askedModel } from "./models";
import { connect } from "./plans";
import { desktop, state, type Plan } from "./store";

export class ApiError extends Error {
  constructor(public status: number, message: string, public data: any = {}) { super(message); }
}

async function fail(res: Response): Promise<never> {
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { location.href = `/_altstack/login?next=${encodeURIComponent(location.pathname + location.search)}`; return new Promise(() => {}); }
  if (res.status === 402) state.topUp = data.top_up || "/";
  throw new ApiError(res.status, data.message || (res.status === 413 ? "That's too big to send." : "Something went wrong. Try again."), data);
}

const send = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  try {
    return await fetch(path, { method, headers: body === undefined ? headers : { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new ApiError(0, "You seem to be offline. Try again when you're back."); }
};

async function call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await send(method, path, body);
  return res.ok ? res.json() : fail(res);
}
export const api = {
  get: <T = any>(p: string) => call<T>("GET", p),
  post: <T = any>(p: string, b: unknown = {}) => call<T>("POST", p, b),
  put: <T = any>(p: string, b: unknown) => call<T>("PUT", p, b),
  patch: <T = any>(p: string, b: unknown) => call<T>("PATCH", p, b),
  del: <T = any>(p: string) => call<T>("DELETE", p),
};

/** The same request, answered by the student's own Claude or ChatGPT: the server says what to ask, the Mac app asks it. */
async function onMac(path: string, body: any, onText: (full: string) => void): Promise<any> {
  const which = state.runsOn as Plan, answers: string[] = [];
  let offered = false;
  for (;;) {
    const res = await send("POST", path, { ...body, answers }, { "x-notefinch-ai": "mac" });
    if (!res.ok) return fail(res);
    const data = await res.json();
    if (!data.ask) return data;
    const before = answers.map((a) => `${a}\n\n`).join("");
    const r = await desktop!.ai!.run(which, { ...data.ask, model: askedModel(which) }, (t) => onText(before + t));
    if (r.needs && !offered) {
      offered = true;
      if (await connect(which, r.needs === "signed-out")) continue;
    }
    if (!r.text) throw new ApiError(502, r.error || "That didn't work. Try again.");
    answers.push(r.text);
    onText(before + r.text);
  }
}
/** Anything AI does that isn't shown as it's written. */
export const askAi = <T = any>(path: string, body: unknown = {}): Promise<T> => (state.runsOn === "appkeep" ? api.post<T>(path, body) : onMac(path, body, () => {}));

/** A reply written as it comes. `onText` gets all of it so far; the last event is returned. */
export async function stream(path: string, body: unknown, onText: (full: string) => void): Promise<any> {
  if (state.runsOn !== "appkeep") return onMac(path, body, onText);
  const res = await send("POST", path, body);
  if (!res.ok) return fail(res);
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "", full = "";
  for (;;) {
    let r;
    try { r = await reader.read(); } catch { break; }
    if (r.done) break;
    buf += r.value;
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (!line.startsWith("data: ")) continue;
      const ev = JSON.parse(line.slice(6));
      if (ev.error) { if (ev.reason === "insufficient_funds") state.topUp = ev.top_up || "/"; throw new ApiError(502, ev.error, ev); }
      if (ev.done) return ev;
      full += ev.delta;
      onText(full);
    }
  }
  throw new ApiError(0, "The connection dropped before it finished. Try again.");
}
