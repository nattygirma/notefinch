import type { Context, Hono } from "hono";

/** What the platform injects as env.ALTSTACK (apps/starter/AGENTS.md), as far as this app uses it. */
export type AltStack = {
  appUrl: string;
  log(level: "info" | "warn" | "error", msg: string): Promise<void>;
  ai: {
    stream(request: Record<string, unknown>, opts?: { user?: string; ref?: string; format?: "claude" }): Promise<AiStreamResult>;
    usage?(id: string): Promise<{ result: string | null; price_micros: number | null } | null>;
    textModels?(): Promise<TextModel[]>;
    /** What the account's owner chose for this app on AppKeep. It replaces what the app asks for. */
    settings?(): Promise<{ model: string | null; effort: string | null }>;
    /** Gemini's voices. Missing until the copy's platform has it. */
    speech?(request: { turns: { speaker?: string; text: string }[]; voice?: string; voices?: Record<string, string> }, opts?: { user?: string; ref?: string }): Promise<SpeechResult>;
    social(endpoint: string, params: Record<string, unknown>, ref?: string): Promise<{ ok: true; data: any } | { ok: false; reason: "insufficient_funds" | "pending" }>;
  };
  topUpUrl?(next: string): string;
};

export type TextModel = { id: string; name: string; available: boolean; images: boolean; price: { input: number; output: number } | null };

export type AiStreamResult =
  | { ok: true; id: string; model: string; stream: ReadableStream<Uint8Array> }
  | { ok: false; reason: "insufficient_funds" }
  | { ok: false; reason: "error"; status: number; type?: string; message: string };

export type SpeechResult =
  | { ok: true; audio: Uint8Array; content_type: string; seconds: number; charged_micros: number }
  | { ok: false; reason: "insufficient_funds" }
  | { ok: false; reason: "error"; status: number; message: string };

export type Env = { DB: D1Database; /** Lesson sound (service "storage"). */ MEDIA?: R2Bucket; ALTSTACK: AltStack; ASSETS: { fetch(req: Request): Promise<Response> } };
export type User = { id: string; email: string; name: string; role: "owner" | "admin" | "member";
  /** On the Mac app with their own Claude or ChatGPT plan: the answers it has so far, used in order (lib/ai.ts). */
  mac?: string[] };
export type Vars = { user: User };
export type App = Hono<{ Bindings: Env; Variables: Vars }>;
export type Ctx = Context<{ Bindings: Env; Variables: Vars }>;
