import type { MiddlewareHandler } from "hono";
import { HttpError } from "./http.ts";
import type { Env, User, Vars } from "./types.ts";

// The platform signs people in and sets these headers; it strips them from
// client requests, so they can be trusted. No owner id = public visitor.
export function userFrom(h: (k: string) => string | undefined): User | null {
  const id = h("x-altstack-owner-id");
  if (!id) return null;
  const email = h("x-altstack-owner-email") ?? "";
  let name = h("x-altstack-owner-name") ?? "";
  try { name = decodeURIComponent(name); } catch {}
  const role = (h("x-altstack-role") as User["role"]) || "member";
  return { id, email, name: name || email.split("@")[0] || "Member", role };
}

export const requireUser: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
  const u = userFrom((k) => c.req.header(k));
  if (!u) throw new HttpError(401, "Sign in to continue.");
  if (c.req.header("x-altstack-read-only") && c.req.method !== "GET") throw new HttpError(403, "This is a read-only view.");
  // Their own Claude or ChatGPT plan answers instead: see NeedsMac in ai.ts.
  if (c.req.header("x-notefinch-ai") === "mac") {
    const b = await c.req.json().catch(() => null);
    u.mac = Array.isArray(b?.answers) ? b.answers.map(String) : [];
  }
  c.set("user", u);
  await next();
};
