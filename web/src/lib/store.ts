import { reactive } from "vue";

export type Course = { id: number; name: string; color: string; exam_date: string | null };
export type SetInfo = { id: number; title: string; course_id: number | null; source_kind: string; created_at: string; opened_at: string; has_notes: number; cards: number; due: number; fresh: number };
export type Me = { user: { name: string; email: string; role: string }; courses: Course[]; sets: SetInfo[]; due: number; fresh: number; new_left: number; reviewed_today: number; streak: number; can_listen: boolean };
export type Card = { id: number; front: string; back: string; state: number; due: number };
export type Question = { id: number; kind: "choice" | "blank" | "short"; prompt: string; options: string[]; answer: string; explain: string };
export type Message = { id?: number; role: "user" | "assistant"; content: string };
export type Source = { id: number; kind: string; name: string | null; url: string | null; chars: number };
export type Lesson = { id: number; title: string; style: "talk" | "solo" | "read"; created_at: string; voices: { a: string; b: string }; parts: { turns: { who: "a" | "b"; text: string }[]; seconds: number | null }[] };
export type StudySet = { id: number; title: string; course_id: number | null; source_kind: string; source_name: string | null; source_url: string | null; chars: number; notes: string; notes_stale: boolean; sources: Source[]; lessons: Lesson[]; can_listen: boolean; busy: boolean; ai_on: boolean; share_url: string | null; cards: Card[]; questions: Question[]; messages: Message[]; last_quiz: { score: number; total: number } | null };

/** What the Mac app adds (desktop/src/preload.cjs). Missing in a browser. */
export type Desktop = { systemAudio: boolean; recording(on: boolean): void; onToggle(fn: () => void): void; ai?: {
  status(): Promise<Record<Plan, "ready" | "signed-out" | "missing">>;
  run(which: Plan, ask: unknown, onText: (full: string) => void): Promise<{ text?: string; error?: string; needs?: "signed-out" | "missing" }>;
  // Missing from Mac apps before 0.1.3.
  signIn?(which: Plan): Promise<{ ok: true } | { cancelled: true } | { missing: true } | { error: string }>;
  cancelSignIn?(): Promise<void>;
  models?(which: Plan): Promise<{ id: string; name: string }[]>;
} };
/** The student's own plan: Claude's through Claude Code, ChatGPT's through Codex. Mac app only. */
export type Plan = "claude" | "codex";
declare global { interface Window { notefinch?: Desktop } }
export const desktop = window.notefinch ?? null;
/** The Mac app's download, for people in a browser on a Mac. iPads call themselves Macs too, but have a touch screen.
 *  It names the version because GitHub's files do: change it when there's a new release. */
const onMac = /Mac/.test(navigator.platform) && navigator.maxTouchPoints < 2;
export const macApp = !desktop && onMac ? "https://github.com/nattygirma/notefinch/releases/download/v0.1.3/Notefinch-0.1.3-arm64.dmg" : null;

const saved = localStorage.getItem("ai-runs-on");
export const state = reactive({
  /** What answers: the AppKeep balance, or the student's own plan. */
  runsOn: (desktop?.ai && (saved === "claude" || saved === "codex") ? saved : "appkeep") as "appkeep" | Plan,
  path: location.pathname,
  query: location.search,
  me: null as Me | null,
  topUp: null as string | null,
  toast: null as string | null,
  /** Goes up when courses or sets change without changing screen. */
  version: 0,
  /** A recording in progress: leaving the page or the screen has to ask first. */
  busy: false,
});

const LEAVE = "You're still recording. Stop and lose this recording?";
export function go(to: string) {
  if (state.busy && !confirm(LEAVE)) return;
  state.busy = false;
  if (to !== location.pathname + location.search) history.pushState(null, "", to);
  sync();
}
export function replace(to: string) { history.replaceState(null, "", to); sync(); }
function sync() { state.path = location.pathname; state.query = location.search; scrollTo(0, 0); }
addEventListener("popstate", () => {
  if (state.busy && !confirm(LEAVE)) { history.pushState(null, "", state.path + state.query); return; }
  state.busy = false;
  sync();
});
addEventListener("beforeunload", (e) => { if (state.busy) e.preventDefault(); });

let timer: ReturnType<typeof setTimeout>;
export function toast(message: string) { state.toast = message; clearTimeout(timer); timer = setTimeout(() => (state.toast = null), 4500); }
export const say = (e: unknown) => { if (!state.topUp) toast(e instanceof Error ? e.message : "Something went wrong."); };

export const utcOffset = () => -new Date().getTimezoneOffset();
export const dayStart = () => new Date().setHours(0, 0, 0, 0);

export function daysUntil(date: string | null): number | null {
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  return Math.round((new Date(y, m - 1, d).getTime() - dayStart()) / 86_400_000);
}
export const KIND: Record<string, string> = { text: "Pasted text", pdf: "PDF", file: "File", photo: "Photos", youtube: "YouTube", audio: "Recording", cards: "Flashcards", shared: "Saved from a link" };
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
