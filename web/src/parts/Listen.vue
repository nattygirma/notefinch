<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from "vue";
import { Download, Headphones, LoaderCircle, Pause, Play, RotateCcw, RotateCw, Trash2 } from "lucide-vue-next";
import { api, askAi } from "../lib/api";
import { DEFAULT } from "../../../server/lib/voices";
import { cents as centsFor, clock, usePlayer, voice } from "../lib/player";
import { plural, say, type Lesson, type StudySet } from "../lib/store";
import Seek from "./Seek.vue";
import Voice from "./Voice.vue";

const p = defineProps<{ set: StudySet; reload: () => Promise<void> }>();
const style = ref<"talk" | "solo">("talk"), minutes = ref(5), making = ref(false), setup = ref(false), writing = ref(false);
const chosen = ref(p.set.lessons[0]?.id ?? 0);
const lesson = computed<Lesson | null>(() => p.set.lessons.find((l) => l.id === chosen.value) ?? p.set.lessons[0] ?? null);
const STYLES = [["talk", "Two people talking", "One explains, the other asks"], ["solo", "One teacher", "Straight to the point"]] as const;
const voices = ref({ a: voice.get("a", DEFAULT.a), b: voice.get("b", DEFAULT.b) });
const pick = (who: "a" | "b", name: string) => { voices.value[who] = name; voice.set(who, name); };
/** Two people with one voice couldn't be told apart. */
const alike = computed(() => style.value === "talk" && voices.value.a === voices.value.b);
const cents = computed(() => centsFor(minutes.value));
const { at, on, loading, speed, total, position, saying, ensure, start, pause, stop, seek, skip, faster, url } = usePlayer(() => lesson.value);

async function make() {
  writing.value = making.value = true;
  try {
    const r = await askAi(`/api/sets/${p.set.id}/lessons`, { style: style.value, minutes: minutes.value, voices: voices.value });
    await p.reload();
    choose(r.id);
    setup.value = false;
  } catch (e) { writing.value = making.value = false; return say(e); }
  writing.value = false;
  await record();
}
let gone = false;
/** Records what's left, a part at a time. The first is ready to play while the rest are made. */
async function record() {
  const l = lesson.value;
  if (!l) return;
  making.value = true;
  try {
    for (const n of l.parts.keys()) {
      if (gone) return;
      await ensure(n);
    }
  } catch (e) { say(e); }
  making.value = false;
}
const missing = computed(() => lesson.value?.parts.filter((x) => !x.seconds).length ?? 0);
async function remove() {
  if (!confirm(`Delete “${lesson.value!.title}”? You'd have to pay to make it again.`)) return;
  stop();
  try { await api.del(`/api/lessons/${lesson.value!.id}`); await p.reload(); choose(p.set.lessons[0]?.id ?? 0); } catch (e) { say(e); }
}

function choose(id: number) { stop(); chosen.value = id; }
onUnmounted(() => { gone = true; });
const script = ref<HTMLElement>();
watch(() => [at.value, saying.value, on.value], () => { if (on.value) nextTick(() => { const el = script.value?.querySelector<HTMLElement>(".now"); if (el && script.value) script.value.scrollTo({ top: el.offsetTop - script.value.offsetTop - 60, behavior: "smooth" }); }); });

const saving = ref(false);
/** The whole lesson as one file: the parts' sound end to end. */
async function download() {
  if (saving.value) return;
  saving.value = true;
  try {
    const l = lesson.value!, parts: Uint8Array[] = [];
    let head: Uint8Array | null = null;
    for (const n of l.parts.keys()) {
      const res = await fetch(url(n));
      if (!res.ok) throw new Error("That couldn't be downloaded. Try again.");
      const b = new Uint8Array(await res.arrayBuffer()), v = new DataView(b.buffer);
      let i = 12;
      while (i + 8 < b.length && v.getUint32(i) !== 0x64617461) i += 8 + v.getUint32(i + 4, true);
      head ??= b.slice(0, i + 8);
      parts.push(b.subarray(i + 8));
    }
    const size = parts.reduce((n, b) => n + b.length, 0), h = new DataView(head!.buffer);
    h.setUint32(4, head!.length - 8 + size, true);
    h.setUint32(head!.length - 4, size, true);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([head!, ...parts] as BlobPart[], { type: "audio/wav" }));
    a.download = `${l.title.replace(/[\\/:*?"<>|]/g, "")}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  } catch (e) { say(e); }
  saving.value = false;
}
const done = computed(() => (lesson.value?.parts.length ?? 0) - missing.value);
</script>
<template>
  <div v-if="writing || !lesson || setup" class="stack" style="max-width: 620px">
    <p v-if="!lesson" class="soft">Turn this set into something to listen to on the way to class.</p>
    <div class="choice" role="group" aria-label="Kind of lesson"><button v-for="[id, name, hint] in STYLES" :key="id" :aria-pressed="style === id" :disabled="writing" @click="style = id"><strong style="margin: 0">{{ name }}</strong><span class="soft small">{{ hint }}</span></button></div>
    <div><label class="lab" for="lm">Length</label><select id="lm" v-model="minutes" class="field" style="max-width: 190px" :disabled="writing"><option v-for="n in [3, 5, 10, 15]" :key="n" :value="n">About {{ n }} minutes</option></select></div>
    <div class="row wrap" style="gap: 16px; align-items: flex-start">
      <Voice :label="style === 'talk' ? 'Explains' : 'Voice'" :model-value="voices.a" :disabled="writing" style="flex: 1 1 200px; max-width: 260px" @update:model-value="pick('a', $event)" />
      <Voice v-if="style === 'talk'" label="Asks" :model-value="voices.b" :disabled="writing" style="flex: 1 1 200px; max-width: 260px" @update:model-value="pick('b', $event)" />
    </div>
    <p v-if="alike" class="note">Pick two different voices, so you can tell them apart.</p>
    <div class="row"><button class="btn main" :disabled="writing || !set.ai_on || alike" @click="make"><component :is="writing ? LoaderCircle : Headphones" :size="18" :class="{ spin: writing }" />{{ writing ? "Writing the lesson" : "Make the lesson" }}</button><button v-if="setup && !writing" class="btn" @click="setup = false">Cancel</button></div>
    <p class="soft small">Read by Gemini's voices. About {{ plural(cents, "cent") }} from your AppKeep balance, once. Listening again is free.</p>
  </div>
  <div v-else class="stack" style="max-width: 720px">
    <div v-if="set.lessons.length > 1"><label class="sr" for="ll">Lesson</label><select id="ll" class="field" :value="lesson.id" style="max-width: 420px" @change="choose(Number(($event.target as HTMLSelectElement).value))"><option v-for="l in set.lessons" :key="l.id" :value="l.id">{{ l.title }}</option></select></div>
    <div class="box player">
      <h2>{{ lesson.title }}</h2>
      <p class="soft small" role="status">{{ missing ? (making ? `Recording: ${done} of ${lesson.parts.length} parts ready` : `${done} of ${lesson.parts.length} parts recorded`) : lesson.style === "talk" ? `${lesson.voices.a} and ${lesson.voices.b}` : lesson.voices.a }}</p>
      <Seek :position="position" :total="total" style="margin-top: 22px" @seek="seek" />
      <div class="row soft small" style="justify-content: space-between; font-variant-numeric: tabular-nums"><span>{{ clock(position) }}</span><span>{{ clock(total) }}</span></div>
      <div class="row" style="justify-content: center">
        <button class="btn quiet" aria-label="Back 15 seconds" @click="skip(-15)"><RotateCcw :size="22" /></button>
        <button class="btn main play" :aria-label="on ? 'Pause' : 'Play'" @click="on ? pause() : start()"><LoaderCircle v-if="loading" class="spin" /><component :is="on ? Pause : Play" v-else :size="26" fill="currentColor" /></button>
        <button class="btn quiet" aria-label="Forward 15 seconds" @click="skip(15)"><RotateCw :size="22" /></button>
      </div>
      <div class="row wrap" style="justify-content: center; margin-top: 10px">
        <button class="btn small" aria-label="Speed" @click="faster">{{ speed }}×</button>
        <button v-if="missing && !making" class="btn small" @click="record">Record the rest</button>
        <button v-if="!missing" class="btn quiet small" :disabled="saving" @click="download"><component :is="saving ? LoaderCircle : Download" :size="16" :class="{ spin: saving }" />Download</button>
        <button class="btn quiet small" :disabled="making" @click="setup = true"><Headphones :size="16" />New lesson</button>
        <button class="btn quiet small" :disabled="making" @click="remove"><Trash2 :size="16" />Delete</button>
      </div>
    </div>
    <div ref="script" class="script"><template v-for="(part, n) in lesson.parts" :key="n"><p v-for="(t, i) in part.turns" :key="i" :class="[t.who, { now: n === at && i === saying && (on || position > 0), off: !part.seconds }]">{{ t.text }}</p></template></div>
  </div>
</template>
