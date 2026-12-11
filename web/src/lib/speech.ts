// Turning speech into text on this device (transcribe.worker.ts). The sound never leaves it.
import { reactive } from "vue";
import SpeechWorker from "./transcribe.worker?worker";

export const RATE = 16_000;
export const speech = reactive({ status: "off" as "off" | "loading" | "ready" | "failed", progress: 0, waiting: 0, error: "" });

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>();

/** Gets the speech model ready. About 80 MB the first time; kept in the browser after that. */
export function prepare(): Promise<void> {
  return (ready ??= new Promise<void>((resolve, reject) => {
    speech.status = "loading";
    speech.error = "";
    worker = new SpeechWorker();
    const broke = (message: string) => {
      speech.status = "failed";
      speech.error = message;
      const e = new Error(message);
      for (const p of pending.values()) p.reject(e);
      pending.clear();
      speech.waiting = 0;
      worker?.terminate();
      worker = null;
      ready = null;
      reject(e);
    };
    worker.onmessage = ({ data }) => {
      if (data.type === "progress") speech.progress = data.value;
      else if (data.type === "ready") { speech.status = "ready"; resolve(); }
      else if (data.type === "broken") { console.error(data.error); broke("The speech reader couldn't start. Check your connection and try again."); }
      else {
        const p = pending.get(data.id);
        pending.delete(data.id);
        speech.waiting = pending.size;
        if (data.type === "text") p?.resolve(data.text); else p?.reject(new Error(data.error));
      }
    };
    worker.onerror = (e) => { console.error(e.message); broke("The speech reader stopped. Try again."); };
    worker.postMessage({ type: "load" });
  }));
}

export async function transcribe(audio: Float32Array, language: string): Promise<string> {
  await prepare();
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    speech.waiting = pending.size;
    worker!.postMessage({ type: "run", id, audio, language }, [audio.buffer]);
  });
}

/** What Whisper does well. The student's own language is first choice. */
export const LANGUAGES: Record<string, string> = { en: "English", es: "Spanish", fr: "French", de: "German", pt: "Portuguese", it: "Italian", nl: "Dutch", pl: "Polish", tr: "Turkish", ru: "Russian", uk: "Ukrainian", ar: "Arabic", hi: "Hindi", id: "Indonesian", vi: "Vietnamese", zh: "Chinese", ja: "Japanese", ko: "Korean", sv: "Swedish" };
export const spoken = {
  get: () => { let s: string | null = null; try { s = localStorage.getItem("nf-language"); } catch {} const mine = navigator.language.slice(0, 2); return s && LANGUAGES[s] ? s : LANGUAGES[mine] ? mine : "en"; },
  set: (v: string) => { try { localStorage.setItem("nf-language", v); } catch {} },
};

export const loudness = (a: Float32Array) => { let s = 0; for (const v of a) s += v * v; return Math.sqrt(s / (a.length || 1)); };

/** Converts a stretch of sound to what the model hears: one channel at 16 kHz. */
export async function resample(audio: Float32Array, from: number): Promise<Float32Array> {
  if (from === RATE) return audio;
  const ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil((audio.length * RATE) / from)), RATE);
  const buffer = ctx.createBuffer(1, audio.length, from);
  buffer.copyToChannel(audio as Float32Array<ArrayBuffer>, 0);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start();
  return (await ctx.startRendering()).getChannelData(0);
}

/**
 * Cuts sound into stretches Whisper can take (30 seconds at most), at a pause where there is one: after 18 seconds
 * it waits for a quiet moment, and at 28 it cuts anyway.
 */
export class Cutter {
  private parts: Float32Array[] = [];
  private length = 0;
  private level = 0.02;
  constructor(private rate: number, private onPiece: (piece: Float32Array) => void) {}
  push(a: Float32Array) {
    this.parts.push(a);
    this.length += a.length;
    const loud = loudness(a), secs = this.length / this.rate;
    this.level = this.level * 0.98 + loud * 0.02;
    if (secs >= 28 || (secs >= 18 && loud < this.level * 0.4)) this.flush();
  }
  flush() {
    if (!this.length) return;
    const piece = new Float32Array(this.length);
    let n = 0;
    for (const p of this.parts) { piece.set(p, n); n += p.length; }
    this.parts = [];
    this.length = 0;
    // Silence makes Whisper imagine words.
    if (piece.length > this.rate * 0.4 && loudness(piece) > 0.0015) this.onPiece(piece);
  }
}

/** A recording or video file's words. */
export async function transcribeFile(file: File, language: string, onProgress: (done: number, text: string) => void, stopped: () => boolean): Promise<string> {
  const loading = prepare();
  loading.catch(() => {});
  const ctx = new OfflineAudioContext(1, 1, RATE); // decodes straight to 16 kHz
  let buffer: AudioBuffer;
  try { buffer = await ctx.decodeAudioData(await file.arrayBuffer()); } catch { throw new Error("That file's sound can't be read. Try an MP3, M4A, WAV or MP4."); }
  const mono = new Float32Array(buffer.length);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) { const d = buffer.getChannelData(ch); for (let i = 0; i < d.length; i++) mono[i] += d[i] / buffer.numberOfChannels; }
  const pieces: Float32Array[] = [];
  const cut = new Cutter(RATE, (p) => pieces.push(p));
  for (let i = 0; i < mono.length; i += 1600) cut.push(mono.subarray(i, i + 1600));
  cut.flush();
  await loading;
  let text = "";
  for (const [i, p] of pieces.entries()) {
    if (stopped()) throw new Error("Stopped.");
    text += (text ? "\n" : "") + (await transcribe(p, language));
    onProgress((i + 1) / pieces.length, text);
  }
  return text.trim();
}
