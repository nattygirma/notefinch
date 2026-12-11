// Settings > AI: whether Notefinch uses AI, which model, how hard it thinks, and what this member's replies have cost.
import { aiConfig, EFFORTS } from "../lib/ai.ts";
import { all, first, run } from "../lib/db.ts";
import { bad, HttpError } from "../lib/http.ts";
import { CLAUDE, MODEL } from "../lib/models.ts";
import type { App, Env, User } from "../lib/types.ts";
import { body } from "./sets.ts";

const manages = (u: User) => u.role === "owner" || u.role === "admin";
const DAY = 86_400_000;

/** Whether replies can be asked of this model. Without AppKeep's list to go by, only Claude's own. */
async function offered(env: Env, id: unknown): Promise<boolean> {
  const models = await Promise.resolve(env.ALTSTACK.ai.textModels?.()).catch(() => null) ?? [];
  return models.length ? models.some((m) => m.id === id && m.available) : typeof id === "string" && Object.hasOwn(CLAUDE, id);
}

/** Fills in prices AppKeep has settled since. One it no longer knows about after a day counts as free. */
async function settle(env: Env, user: User) {
  const open = await all<{ id: string; at: number }>(env.DB, "SELECT id, at FROM ai_uses WHERE user_id = ? AND price_micros IS NULL ORDER BY at DESC LIMIT 20", user.id);
  await Promise.all(open.map(async ({ id, at }) => {
    const u = await env.ALTSTACK.ai.usage?.(id).catch(() => undefined);
    const price = u && u.result !== "running" ? u.price_micros ?? 0 : at < Date.now() - DAY ? 0 : null;
    if (price !== null) await run(env.DB, "UPDATE ai_uses SET price_micros = ? WHERE id = ?", price, id);
  }));
}

export function registerSettings(app: App) {
  // "brief" is for the Model menu, which is on nearly every screen: it leaves out what the replies cost.
  app.get("/api/settings/ai", async (c) => {
    const user = c.get("user"), ai = c.env.ALTSTACK.ai, brief = c.req.query("brief") !== undefined;
    if (!brief) await settle(c.env, user).catch(() => {});
    const [config, models, owner, used] = await Promise.all([
      aiConfig(c.env),
      ai.textModels?.().catch(() => []) ?? [],
      ai.settings?.().catch(() => null) ?? null,
      brief ? undefined : first<{ n: number; micros: number; waiting: number }>(c.env.DB, "SELECT COUNT(*) AS n, COALESCE(SUM(price_micros), 0) AS micros, COALESCE(SUM(price_micros IS NULL), 0) AS waiting FROM ai_uses WHERE user_id = ? AND at > ?", user.id, Date.now() - 30 * DAY),
    ]);
    const usual = models.find((m) => m.id === MODEL)?.price?.output;
    return c.json({
      ...config, default_model: MODEL, can_change: manages(user), used,
      // What the account's owner chose on AppKeep is used instead of what's chosen here.
      appkeep: { model: owner?.model ?? null, effort: owner?.effort ?? null },
      models: models.filter((m) => m.available || m.id === config.model || m.id === MODEL)
        .map((m) => ({ id: m.id, name: m.name, images: m.images, times: usual && m.price ? Math.max(1, Math.round(m.price.output / usual)) : null })),
    });
  });

  app.put("/api/settings/ai", async (c) => {
    if (!manages(c.get("user"))) throw new HttpError(403, "Only an owner or admin can change this.");
    const b = await body(c), set: Record<string, string> = {};
    if (typeof b.enabled === "boolean") set.enabled = b.enabled ? "1" : "0";
    if ("effort" in b) {
      if (!EFFORTS.includes(b.effort)) throw bad("Choose low, medium or high.");
      set.effort = b.effort;
    }
    if ("model" in b) {
      const id = b.model === MODEL ? "" : b.model;
      if (id !== "" && !(await offered(c.env, id))) throw bad("Choose a model from the list.");
      set.model = id;
    }
    for (const [k, v] of Object.entries(set)) await run(c.env.DB, "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", `ai.${k}`, v);
    return c.json(await aiConfig(c.env));
  });
}
