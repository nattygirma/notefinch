// Which model answers: one choice for the AppKeep balance, which the whole copy shares (Settings > AI), and one for each
// of the student's own plans, kept on this Mac.
import { reactive, ref } from "vue";
import { CLAUDE } from "../../../server/lib/models";
import { api } from "./api";
import { desktop, say, toast, type Plan } from "./store";

export type Ai = { enabled: boolean; model: string; effort: "low" | "medium" | "high"; default_model: string; can_change: boolean; used?: { n: number; micros: number; waiting: number }; appkeep: { model: string | null; effort: string | null }; models: { id: string; name: string; images: boolean; times: number | null }[] };
export type Choice = { id: string; name: string; note?: string };

// ---- the AppKeep balance

/** Settings > AI, as the server has it. */
export const ai = ref<Ai | null>(null);
let coming: Promise<unknown> | null = null;
/** Enough for the Model menu. Settings > AI asks for the rest itself. */
export function loadModel() { if (!ai.value) coming ??= api.get<Ai>("/api/settings/ai?brief").then((r) => { ai.value ??= r; }, () => {}).finally(() => (coming = null)); }
export async function loadAi() { ai.value = await api.get<Ai>("/api/settings/ai"); }
export async function changeAi(b: Partial<Pick<Ai, "enabled" | "model" | "effort">>) {
  const was = { ...ai.value! };
  Object.assign(ai.value!, b);
  try { Object.assign(ai.value!, await api.put("/api/settings/ai", b)); toast("Saved."); } catch (e) { ai.value = was; say(e); }
}

/** The model the AppKeep balance pays for. What's chosen on AppKeep itself comes first. */
export const usedModel = (a: Ai) => a.appkeep.model || a.model || a.default_model;
const short = (name: string) => name.replace(/^Claude /, "");
/** `all`: every model this account can use, not only Claude's. */
export function balanceModels(a: Ai, all = false): Choice[] {
  const named = (id: string): Choice => {
    const m = a.models.find((x) => x.id === id);
    const note = [id === a.default_model ? "Default" : m?.times && m.times > 1 ? `${m.times}× cost` : "", m && !m.images ? "no photos" : ""].filter(Boolean).join(", ");
    return { id, name: CLAUDE[id] ?? short(m?.name ?? id), note };
  };
  const ids = Object.keys(CLAUDE).filter((id) => !a.models.length || a.models.some((m) => m.id === id));
  if (all) ids.push(...a.models.map((m) => m.id));
  return [...new Set([...ids, usedModel(a)])].map(named);
}
/** What to save: the usual model is saved as no choice, so it follows if the usual one changes. */
export const toSave = (a: Ai, id: string) => (id === a.default_model ? "" : id);

// ---- the student's own plans

/** "" is whatever the plan starts with: Sonnet for Claude, and Codex's own choice for ChatGPT. */
const key = (plan: Plan) => `ai-model-${plan}`;
export const planModel = reactive<Record<Plan, string>>({ claude: localStorage.getItem(key("claude")) ?? "", codex: localStorage.getItem(key("codex")) ?? "" });
export const FIRST: Record<Plan, string> = { claude: "claude-sonnet-5-5", codex: "" };
export function setPlanModel(plan: Plan, id: string) {
  planModel[plan] = id === FIRST[plan] ? "" : id;
  localStorage.setItem(key(plan), planModel[plan]);
}

const codex = ref<Choice[] | null>(null);
let asked = false;
/** Asks Codex what this ChatGPT plan has, once. */
export async function loadCodex() {
  if (asked || !desktop?.ai?.models) return;
  asked = true;
  codex.value = await desktop.ai.models("codex").catch(() => []);
  if (!codex.value.length) asked = false;
  // One the plan no longer has would fail every time.
  else if (planModel.codex && !codex.value.some((m) => m.id === planModel.codex)) setPlanModel("codex", "");
}
export function planModels(plan: Plan): Choice[] {
  const first = plan === "claude" ? [] : [{ id: "", name: "Automatic" }];
  const rest = plan === "claude" ? Object.entries(CLAUDE).map(([id, name]) => ({ id, name })) : codex.value ?? [];
  // A Mac app from before it could be told which model always uses the first one.
  if (!desktop?.ai?.models) return plan === "claude" ? rest.filter((m) => m.id === FIRST.claude) : first;
  const all = [...first, ...rest], mine = planModel[plan];
  return !mine || all.some((m) => m.id === mine) ? all : [...all, { id: mine, name: mine }];
}
/** What the Mac app is told to use, if anything was chosen. */
export const askedModel = (plan: Plan) => planModel[plan] || undefined;
