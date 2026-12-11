// Plays a lesson: its parts one after another, as if they were one recording. A part that isn't recorded yet is
// recorded when it's needed, and the one after it while it plays.
import { computed, onUnmounted, ref } from "vue";
import { VOICES } from "../../../server/lib/voices";
import { api } from "./api";
import { say, type Lesson } from "./store";

/** Letters a second, for parts that haven't been recorded and timed yet. */
const PACE = 15;
/** Half a second of nothing. Browsers only let a page make sound from a click, so the click plays this while the first part is recorded. */
function silence(): string {
  const b = new Uint8Array(44 + 8000), v = new DataView(b.buffer);
  [0x52494646, 0x57415645, 0x666d7420, 0x64617461].forEach((w, i) => v.setUint32([0, 8, 12, 36][i], w));
  v.setUint32(4, 36 + 8000, true); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); v.setUint32(40, 8000, true);
  return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
}

export function usePlayer(get: () => Lesson | null) {
  const audio = new Audio(), ahead = new Audio();
  audio.preload = ahead.preload = "auto";
  /** The part it's on, and how far into it. */
  const at = ref(0), here = ref(0);
  /** Playing, or about to. */
  const on = ref(false), loading = ref(false);
  const speed = ref(Number(localStorage.getItem("nf-speed")) || 1);
  /** What's in the player, and a count that goes up whenever something else is asked for. */
  let loaded = "", turnOf = 0;
  const url = (n: number) => `/api/lessons/${get()!.id}/parts/${n}`;
  const parts = () => get()?.parts ?? [];
  const long = (x: Lesson["parts"][number]) => x.seconds ?? x.turns.reduce((n, t) => n + t.text.length, 0) / PACE;
  const starts = computed(() => { let t = 0; return parts().map((x) => { const s = t; t += long(x); return s; }); });
  const total = computed(() => parts().reduce((n, x) => n + long(x), 0));
  const position = computed(() => (starts.value[at.value] ?? 0) + here.value);

  const jobs = new Map<string, Promise<void>>();
  /** Records a part, unless it's done or already on its way. */
  function ensure(n: number): Promise<void> {
    const part = parts()[n];
    if (!part || part.seconds) return Promise.resolve();
    const k = url(n);
    let job = jobs.get(k);
    if (!job) {
      job = api.post(k).then((r) => { part.seconds = r.seconds; }).finally(() => jobs.delete(k));
      jobs.set(k, job);
    }
    return job;
  }
  function unlock() {
    const u = silence();
    loaded = "";
    audio.src = u;
    audio.play().catch(() => {}).finally(() => URL.revokeObjectURL(u));
  }
  async function start() {
    const l = get(), n = at.value, part = l?.parts[n];
    if (!l || !part) return;
    const me = ++turnOf;
    on.value = true;
    if (!part.seconds) {
      if (!audio.src || loaded) unlock();
      loading.value = true;
      try { await ensure(n); } catch (e) { if (me === turnOf) { on.value = loading.value = false; say(e); } return; }
      if (me !== turnOf) return;
    }
    loading.value = false;
    const u = url(n);
    if (loaded !== u) {
      audio.src = u;
      loaded = u;
      audio.playbackRate = audio.defaultPlaybackRate = speed.value;
      if (here.value) audio.currentTime = Math.min(here.value, Math.max(0, part.seconds! - 0.2));
    }
    try { await audio.play(); } catch (e: any) {
      if (me === turnOf) { on.value = false; if (e.name !== "AbortError") say(new Error(e.name === "NotAllowedError" ? "It's ready. Press play." : "That couldn't be played. Try again.")); }
      return;
    }
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: l.title, artist: "Notefinch", artwork: [{ src: "/icon.svg", type: "image/svg+xml" }] });
      for (const [a, f] of [["play", start], ["pause", pause], ["seekbackward", () => skip(-15)], ["seekforward", () => skip(15)]] as const) navigator.mediaSession.setActionHandler(a, f);
    }
    if (me === turnOf && l.parts[n + 1]) ensure(n + 1).then(() => { if (me === turnOf) ahead.src = url(n + 1); }).catch(() => {});
  }
  function pause() { turnOf++; on.value = loading.value = false; audio.pause(); }
  /** For when the lesson changes but the place in it doesn't. */
  function swap() { pause(); loaded = ""; here.value = 0; audio.removeAttribute("src"); ahead.removeAttribute("src"); }
  function stop() { pause(); loaded = ""; audio.removeAttribute("src"); ahead.removeAttribute("src"); at.value = here.value = 0; }
  function seek(t: number) {
    t = Math.max(0, Math.min(total.value - 0.3, t));
    let n = 0;
    while (n + 1 < starts.value.length && starts.value[n + 1] <= t) n++;
    at.value = n;
    here.value = t - starts.value[n];
    if (loaded === url(n)) { audio.currentTime = here.value; if (on.value && audio.paused) start(); }
    else if (on.value) { audio.pause(); start(); }
  }
  const skip = (by: number) => seek(position.value + by);
  function faster() {
    const s = [1, 1.25, 1.5, 1.75, 2, 0.75];
    speed.value = s[(s.indexOf(speed.value) + 1) % s.length];
    audio.playbackRate = audio.defaultPlaybackRate = speed.value;
    try { localStorage.setItem("nf-speed", String(speed.value)); } catch {}
  }
  audio.addEventListener("timeupdate", () => { if (loaded && loaded === url(at.value) && !audio.seeking) here.value = audio.currentTime; });
  // Paused by something else: headphones pulled out, a phone call.
  audio.addEventListener("pause", () => { if (loaded && !audio.ended && !loading.value) on.value = false; });
  audio.addEventListener("ended", () => {
    if (!loaded) return;
    here.value = 0;
    if (at.value + 1 >= parts().length) { at.value = 0; loaded = ""; on.value = false; turnOf++; return; }
    at.value++;
    start();
  });
  onUnmounted(() => { stop(); if ("mediaSession" in navigator) navigator.mediaSession.metadata = null; });

  /** Roughly what's being said now, going by how much there is to say. */
  const saying = computed(() => {
    const part = parts()[at.value];
    if (!part) return 0;
    const chars = part.turns.reduce((n, t) => n + t.text.length, 0);
    let seen = 0;
    for (const [i, t] of part.turns.entries()) { seen += t.text.length; if ((here.value / long(part)) * chars <= seen) return i; }
    return part.turns.length - 1;
  });
  return { at, here, on, loading, speed, total, position, saying, ensure, unlock, start, pause, stop, swap, seek, skip, faster, url };
}
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** Gemini's price for a minute of voice, with AppKeep's share, in cents. It doubles in 2027. */
export const cents = (minutes: number) => Math.max(1, Math.ceil(minutes * (Date.now() < Date.UTC(2027, 0, 1) ? 1.5 : 3)));

/** The voice last picked for a part, on this device. */
export const voice = {
  get: (who: string, other: string) => { const v = localStorage.getItem(`nf-voice-${who}`); return v && Object.hasOwn(VOICES, v) ? v : other; },
  set: (who: string, v: string) => { try { localStorage.setItem(`nf-voice-${who}`, v); } catch {} },
};
