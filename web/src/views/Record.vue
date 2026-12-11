<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { Laptop, Mic, MonitorSpeaker, Pause, Play, Square } from "lucide-vue-next";
import { api } from "../lib/api";
import { canHearComputer, Recorder, type Listen } from "../lib/record";
import { LANGUAGES, prepare, resample, speech, spoken, transcribe } from "../lib/speech";
import { desktop, go, plural, say, state, toast } from "../lib/store";

type Phase = "ready" | "starting" | "on" | "finishing" | "failed";
/** The set it's being added to, if it's one that's already there. */
const into = Number(new URLSearchParams(state.query).get("set")) || 0, intoTitle = computed(() => state.me?.sets.find((s) => s.id === into)?.title);
const phase = ref<Phase>("ready"), paused = ref(false), secs = ref(0), level = ref(0);
/** Seconds without a sound: better to hear about it now than after the lecture. */
const quiet = ref(0);
const unheard = computed(() => phase.value === "on" && !paused.value && quiet.value > 12);
const lang = ref(spoken.get()), course = ref<number | null>(null), hears = canHearComputer(), what = ref<Listen>("mic");
const pieces = ref<string[]>([]), live = ref<HTMLElement>();
const text = computed(() => pieces.value.filter(Boolean).join("\n"));
const WHAT = [["mic", Mic, "Microphone", "A class you're sitting in"], ["computer", MonitorSpeaker, desktop ? "This Mac" : "Computer sound", desktop ? "Zoom, Teams, a video: anything playing" : "A video or call in another tab"], ["both", Laptop, "Both", "An online class where you talk too"]] as const;

let rec: Recorder | null = null, tick: ReturnType<typeof setInterval> | undefined, jobs: Promise<unknown>[] = [], lost = 0;
const DRAFT = "nf-draft";
const draft = ref<string | null>(null);
try { draft.value = localStorage.getItem(DRAFT); } catch {}
const keep = () => { try { if (text.value) localStorage.setItem(DRAFT, text.value); } catch {} };
const forget = () => { draft.value = null; try { localStorage.removeItem(DRAFT); } catch {} };

/** Each stretch of sound becomes text in its own place, however long it takes. */
function hear(audio: Float32Array, rate: number) {
  const i = pieces.value.push("") - 1;
  jobs.push((async () => {
    try {
      pieces.value[i] = await transcribe(await resample(audio, rate), lang.value);
      keep();
      await nextTick();
      live.value?.scrollTo({ top: live.value.scrollHeight });
    } catch (e) { console.error(e); lost++; }
  })());
}

async function start() {
  if (phase.value !== "ready" && phase.value !== "failed") return;
  phase.value = "starting";
  pieces.value = [];
  jobs = [];
  lost = 0;
  secs.value = 0;
  quiet.value = 0;
  paused.value = false;
  spoken.set(lang.value);
  rec = new Recorder(hear, () => { if (phase.value === "on") stop(); });
  // Recording doesn't wait for the speech reader: what's said meanwhile is kept and read once it's here.
  prepare().catch(() => {});
  try { await rec.start(what.value); } catch (e) { phase.value = "ready"; rec = null; return say(e); }
  phase.value = "on";
  state.busy = true;
  desktop?.recording(true);
  let last = Date.now();
  tick = setInterval(() => {
    const t = Date.now();
    if (!paused.value) secs.value += (t - last) / 1000;
    last = t;
    level.value = rec?.level ?? 0;
    quiet.value = paused.value || level.value > 0.004 ? 0 : quiet.value + 0.12;
  }, 120);
}
function pause() { paused.value = !paused.value; rec?.pause(paused.value); }

async function stop() {
  if (phase.value !== "on") return;
  phase.value = "finishing";
  clearInterval(tick);
  desktop?.recording(false);
  await rec!.stop();
  await Promise.all(jobs);
  if (gone) return;
  await save();
}
async function save() {
  if (text.value.length < 40) {
    state.busy = false;
    phase.value = speech.status === "failed" || lost ? "failed" : "ready";
    if (phase.value === "ready") toast("Notefinch didn't hear any talking, so there's nothing to save.");
    return;
  }
  try {
    const name = `Recorded ${new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
    let id = into;
    if (into) await api.post(`/api/sets/${into}/sources`, { kind: "audio", name, text: text.value });
    else id = (await api.post("/api/sets", { kind: "audio", name, title: name, text: text.value, course_id: course.value })).id;
    forget();
    state.busy = false;
    if (lost) toast("A part of the recording couldn't be read. The rest is here.");
    go(into ? `/set/${id}` : `/set/${id}?fresh`);
  } catch (e) { say(e); state.busy = false; phase.value = "failed"; }
}
async function useDraft() {
  try { const { id } = await api.post("/api/sets", { kind: "audio", name: "Recording", title: "Recording", text: draft.value }); forget(); go(`/set/${id}?fresh`); } catch (e) { say(e); }
}
function saveSound() {
  if (!rec?.audio) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(rec.audio);
  a.download = `Lecture ${new Date().toISOString().slice(0, 10)}.${/mp4/.test(rec.audio.type) ? "m4a" : "webm"}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
let gone = false;
onUnmounted(() => { gone = true; clearInterval(tick); desktop?.recording(false); rec?.stop(); state.busy = false; });
onMounted(() => { if (new URLSearchParams(state.query).has("start")) start(); });
const clock = computed(() => { const s = Math.floor(secs.value), p = (n: number) => String(n).padStart(2, "0"); return s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${p(Math.floor(s / 60))}:${p(s % 60)}`; });
const bars = computed(() => Array.from({ length: 17 }, (_, i) => Math.max(5, Math.min(44, level.value * 90 * (1 - Math.abs(i - 8) / 10) * (0.6 + 0.4 * Math.abs(Math.sin(i * 2.1 + secs.value * 5)))))));
</script>
<template>
  <h1>Record a lecture</h1>
  <p v-if="into && intoTitle" class="soft clip" style="margin-top: 6px">It goes into {{ intoTitle }}.</p>

  <template v-if="phase === 'ready' || phase === 'failed'">
    <div v-if="phase === 'failed'" class="note bad stack" style="margin-top: 18px"><p>{{ speech.error || "The recording couldn't be turned into text." }}</p><div class="row wrap"><button v-if="rec?.audio" class="btn small" @click="saveSound">Save the sound as a file</button><button v-if="text.length >= 40" class="btn small" @click="save">Make a set from what was heard</button></div></div>
    <div v-else-if="draft" class="note row wrap" style="margin-top: 18px"><span class="grow">Your last recording wasn't saved. Its words are still here.</span><button class="btn small" @click="useDraft">Make a set</button><button class="btn small quiet" @click="forget">Throw away</button></div>
    <div class="stack" style="margin-top: 22px">
      <div v-if="hears" class="choice" role="group" aria-label="What to record">
        <button v-for="[id, icon, name, hint] in WHAT" :key="id" :aria-pressed="what === id" @click="what = id"><component :is="icon" :size="22" /><strong>{{ name }}</strong><span class="soft small">{{ hint }}</span></button>
      </div>
      <p v-if="what !== 'mic' && !desktop" class="note">A window will ask what to share. Pick the tab that's playing, and turn on <b>Share audio</b>. Apps like Zoom need the Notefinch Mac app.</p>
      <div class="row wrap" style="gap: 16px">
        <div style="min-width: 190px"><label class="lab" for="rl">Language</label><select id="rl" v-model="lang" class="field"><option v-for="(n, k) in LANGUAGES" :key="k" :value="k">{{ n }}</option></select></div>
        <div v-if="state.me?.courses.length && !into" style="min-width: 190px"><label class="lab" for="rc">Course</label><select id="rc" v-model="course" class="field"><option :value="null">None</option><option v-for="c in state.me.courses" :key="c.id" :value="c.id">{{ c.name }}</option></select></div>
      </div>
      <button class="btn main" style="min-height: 52px; padding: 12px 26px" @click="start"><Mic :size="20" />Start recording</button>
      <p class="soft small" style="max-width: 62ch">Your device turns the talking into text itself, so the sound never leaves it and recording is free. The first time, it downloads a speech reader (about 80 MB). On a phone, keep the screen on. Check that your school and teacher are OK with recording.</p>
    </div>
  </template>

  <div v-else class="rec">
    <div class="clock">{{ clock }}</div>
    <div class="meter" aria-hidden="true"><i v-for="(h, i) in bars" :key="i" :style="{ height: `${paused || phase !== 'on' ? 5 : h}px` }" /></div>
    <p class="soft" role="status">{{ phase === "starting" ? "Starting…" : phase === "finishing" ? (speech.status === "loading" ? `Getting the speech reader ready… ${Math.round(speech.progress * 100)}%` : speech.waiting ? `Finishing up: ${plural(speech.waiting, "part")} left to read` : "Saving…") : paused ? "Paused" : speech.status === "loading" ? `Recording. The speech reader is still downloading (${Math.round(Math.min(1, speech.progress) * 100)}%).` : speech.status === "failed" ? "Recording, but the speech reader couldn't start. You can save the sound when you stop." : speech.waiting > 3 ? `Recording. Reading is ${plural(speech.waiting, "part")} behind and will catch up.` : "Recording" }}</p>
    <p v-if="unheard" class="note" role="alert" style="max-width: 56ch; margin: 16px auto 0">Notefinch can't hear anything. {{ what === "mic" ? "Check that the right microphone is chosen and isn't muted." : desktop ? "Check that something's playing and that Notefinch is on in System Settings, under Privacy & Security, Screen & System Audio Recording." : "Check that the tab you shared is playing something." }}</p>
    <div v-if="phase === 'on'" class="row" style="justify-content: center; margin-top: 22px">
      <button class="btn" @click="pause"><component :is="paused ? Play : Pause" :size="18" />{{ paused ? "Carry on" : "Pause" }}</button>
      <button class="btn dark" @click="stop"><Square :size="16" fill="currentColor" />Stop recording</button>
    </div>
    <div ref="live" class="box live" aria-live="polite"><template v-if="text">{{ text }}</template><span v-else class="soft">The words appear here as the lecture goes on, about half a minute behind.</span></div>
  </div>
</template>
