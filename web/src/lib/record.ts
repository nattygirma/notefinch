// Recording: the microphone, the computer's sound, or both, cut into stretches for the speech reader.
import { Cutter } from "./speech";

export type Listen = "mic" | "computer" | "both";
/** Phones and Safari can't share the computer's sound. */
export const canHearComputer = () => !!navigator.mediaDevices?.getDisplayMedia && !/iPhone|iPad|Android/.test(navigator.userAgent);

const friendly = (e: any, what: "mic" | "computer") => {
  if (e?.name === "NotAllowedError") return new Error(what === "mic" ? "Notefinch isn't allowed to use the microphone. Allow it in your browser's settings and try again." : "Nothing was shared, so there's nothing to record.");
  if (e?.name === "NotFoundError") return new Error("No microphone found.");
  return e instanceof Error ? e : new Error(String(e));
};

export class Recorder {
  level = 0;
  /** The sound itself, kept only in this tab, in case the student wants to save it. */
  audio: Blob | null = null;
  private ctx!: AudioContext;
  private streams: MediaStream[] = [];
  private cutter!: Cutter;
  private tape: MediaRecorder | null = null;
  private tapeParts: Blob[] = [];
  private lock: any = null;
  private paused = false;

  constructor(private onPiece: (audio: Float32Array, rate: number) => void, private onEnded: () => void) {}

  async start(what: Listen) {
    try {
      if (what !== "mic") {
        let s: MediaStream;
        // Browsers only share sound along with a picture. The picture is never used.
        try { s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } as any, systemAudio: "include", selfBrowserSurface: "exclude" } as any); } catch (e) { throw friendly(e, "computer"); }
        this.streams.push(s);
        if (!s.getAudioTracks().length) throw new Error("No sound was shared. Try again, and turn on “Share audio” in the window that opens.");
      }
      if (what !== "computer") {
        try { this.streams.push(await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: what === "both", noiseSuppression: true, autoGainControl: true } })); } catch (e) { throw friendly(e, "mic"); }
      }
      this.ctx = new AudioContext();
      await this.ctx.audioWorklet.addModule("/_app/recorder.js");
      await this.ctx.resume();
      const node = new AudioWorkletNode(this.ctx, "recorder", { numberOfOutputs: 0 });
      const mix = this.ctx.createGain(), tape = this.ctx.createMediaStreamDestination();
      for (const s of this.streams) this.ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(mix);
      mix.connect(node);
      mix.connect(tape);
      this.cutter = new Cutter(this.ctx.sampleRate, (p) => this.onPiece(p, this.ctx.sampleRate));
      node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (this.paused) { this.level = 0; return; }
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v));
        this.level = Math.max(peak, this.level * 0.85);
        this.cutter.push(data);
      };
      for (const s of this.streams) for (const t of s.getTracks()) t.addEventListener("ended", () => this.onEnded());
      try {
        this.tape = new MediaRecorder(tape.stream, { audioBitsPerSecond: 32_000 });
        this.tape.ondataavailable = (e) => { if (e.data.size) this.tapeParts.push(e.data); };
        this.tape.start(5000);
      } catch { this.tape = null; }
      try { this.lock = await (navigator as any).wakeLock?.request("screen"); } catch {}
    } catch (e) { this.release(); throw e; }
  }

  pause(on: boolean) {
    this.paused = on;
    if (on) { this.cutter.flush(); this.tape?.state === "recording" && this.tape.pause(); } else if (this.tape?.state === "paused") this.tape.resume();
  }

  async stop() {
    this.paused = true;
    this.cutter?.flush();
    const tape = this.tape;
    if (tape && tape.state !== "inactive") await new Promise<void>((r) => { tape.onstop = () => r(); tape.stop(); });
    if (this.tapeParts.length) this.audio = new Blob(this.tapeParts, { type: tape?.mimeType });
    this.release();
  }

  private release() {
    for (const s of this.streams) for (const t of s.getTracks()) t.stop();
    this.streams = [];
    this.ctx?.close().catch(() => {});
    this.lock?.release?.().catch(() => {});
  }
}
