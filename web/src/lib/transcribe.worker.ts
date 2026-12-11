// Whisper, running on this device.
import { env, pipeline } from "@huggingface/transformers";

const MODEL = "onnx-community/whisper-base";
const post = (m: unknown) => (self as any).postMessage(m);
let listen: any;

/** The speech engine comes with the app, gzipped (vite.config.ts). */
async function engine(): Promise<ArrayBuffer> {
  const res = await fetch("/_app/speech/ort.wasm.gz");
  if (!res.ok || !res.body) throw new Error(`speech engine: ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  // Some servers unpack it on the way.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.buffer;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

async function load() {
  env.allowLocalModels = false;
  env.useWasmCache = false;
  const wasm = env.backends.onnx.wasm!;
  wasm.wasmPaths = { mjs: new URL("/_app/speech/ort.mjs", self.location.origin).href };
  wasm.wasmBinary = await engine();
  const files = new Map<string, { loaded: number; total: number }>();
  const progress_callback = (p: any) => {
    if (p.status !== "progress" || !p.total) return;
    files.set(p.file, { loaded: p.loaded, total: p.total });
    let loaded = 0, total = 0;
    for (const f of files.values()) { loaded += f.loaded; total += f.total; }
    post({ type: "progress", value: loaded / Math.max(total, 77_000_000) });
  };
  listen = await pipeline("automatic-speech-recognition", MODEL, { device: "wasm", dtype: "q8", progress_callback });
  // The first run sets everything up, so the first real words come back quickly.
  await listen(new Float32Array(16_000), { language: "en" });
}

/** Whisper stuck on a word says it over and over. Keeps one. */
const unstick = (t: string) => t.replace(/(\b[^.!?]{2,60}?[.!?,]?)(?:\s*\1){3,}/gi, "$1").trim();

self.onmessage = async ({ data }: MessageEvent) => {
  if (data.type === "load") {
    try { await load(); post({ type: "ready" }); } catch (e) { post({ type: "broken", error: String((e as any)?.message ?? e) }); }
    return;
  }
  try {
    const out = await listen(data.audio, { language: data.language, task: "transcribe" });
    post({ type: "text", id: data.id, text: unstick(String(out.text ?? "")) });
  } catch (e) { post({ type: "error", id: data.id, error: String((e as any)?.message ?? e) }); }
};
