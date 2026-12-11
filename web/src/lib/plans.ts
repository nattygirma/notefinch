// The student's own Claude and ChatGPT plans: making sure one can be used, and signing in to it. Mac app only.
import { reactive } from "vue";
import { desktop, type Plan } from "./store";

export const PLANS: Record<Plan, { name: string; app: string; get: string; run: string }> = {
  claude: { name: "Claude", app: "Claude Code", get: "https://claude.com/code", run: "claude" },
  codex: { name: "ChatGPT", app: "Codex", get: "https://developers.openai.com/codex/cli", run: "codex login" },
};

/**
 * What PlanModal shows: nothing until a plan needs the student.
 * "steps" is how to do it by hand, for a Mac app from before it could start a sign-in.
 */
type Step = "offer" | "signing" | "failed" | "missing" | "steps";
export const asking = reactive({ plan: null as Plan | null, step: "offer" as Step, error: "", again: false, missing: false, checking: null as Plan | null });

/** Goes up whenever something else starts or it ends, so whatever was being waited for knows it's over. */
let turn = 0, waiting: Promise<boolean> | null = null, finish = (_ok: boolean) => {};

/**
 * Makes sure a plan can be used, signing in if it has to. False when they gave up.
 * `signedOut`: it was just refused for being signed out, so there's no use asking the program whether it is.
 */
export function connect(plan: Plan, signedOut = false): Promise<boolean> {
  if (waiting) return asking.plan === plan || asking.checking === plan ? waiting : Promise.resolve(false);
  const mine = (waiting = new Promise<boolean>((resolve) => (finish = resolve)));
  if (signedOut && desktop?.ai?.signIn) show(plan, "offer");
  else check(plan);
  return mine;
}
function show(plan: Plan, step: Step, error = "") { Object.assign(asking, { plan, step, error }); }

export async function check(plan: Plan, again = false) {
  const mine = ++turn;
  asking.checking = plan;
  const now = await desktop!.ai!.status().then((s) => s[plan], () => "signed-out" as const);
  if (mine !== turn) return;
  asking.checking = null;
  if (now === "ready") return end(true);
  asking.again = again;
  asking.missing = now === "missing";
  if (!desktop!.ai!.signIn) show(plan, "steps");
  else if (now === "missing") show(plan, "missing");
  else signIn(plan);
}

/** Opens the plan's own sign-in page in the browser. Asked again, it starts over. */
export async function signIn(plan: Plan) {
  const mine = ++turn;
  show(plan, "signing");
  const r = await desktop!.ai!.signIn!(plan).catch(() => ({ error: `The ${PLANS[plan].name} sign-in didn't start.` }) as { error: string });
  if (mine !== turn) return;
  if ("ok" in r) end(true);
  else if ("missing" in r) { asking.again = false; show(plan, "missing"); }
  else if ("cancelled" in r) end(false);
  else show(plan, "failed", r.error);
}

export function end(ok: boolean) {
  turn++;
  if (!ok && asking.step === "signing" && asking.plan) desktop?.ai?.cancelSignIn?.();
  Object.assign(asking, { plan: null, step: "offer", error: "", again: false, checking: null });
  waiting = null;
  finish(ok);
}
