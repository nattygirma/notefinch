<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { LoaderCircle, Pause, Play, RotateCcw, RotateCw, X } from "lucide-vue-next";
import { api } from "../lib/api";
import { DEFAULT, VOICES } from "../../../server/lib/voices";
import { cents, clock, usePlayer, voice } from "../lib/player";
import { plural, say, type Lesson } from "../lib/store";
import Seek from "./Seek.vue";

const p = defineProps<{ id: number }>();
const emit = defineEmits<{ close: [] }>();
const lesson = ref<Lesson | null>(null);
const { at, on, loading, speed, total, position, saying, unlock, start, pause, swap, seek, skip, faster } = usePlayer(() => lesson.value);
let gone = false;
// Straight from the click, while the browser still lets it make a sound.
unlock();
const name = ref(voice.get("read", DEFAULT.a));
async function open() {
  const l = await api.post<Lesson>(`/api/sets/${p.id}/read`, { voice: name.value });
  if (!gone) lesson.value = l;
}
onMounted(async () => { try { await open(); if (!gone) start(); } catch (e) { say(e); emit("close"); } });
/** Another voice carries on from the part it's on. */
async function change(to: string) {
  const was = name.value, playing = on.value;
  name.value = to;
  swap();
  if (playing) unlock();
  try { await open(); voice.set("read", to); if (playing && !gone) start(); } catch (e) { name.value = was; say(e); }
}
function close() { gone = true; emit("close"); }
const busy = computed(() => !lesson.value || loading.value);
const line = computed(() => lesson.value?.parts[at.value]?.turns[saying.value]?.text ?? "");
const left = computed(() => cents((lesson.value?.parts.filter((x) => !x.seconds).reduce((n, x) => n + x.turns.reduce((m, t) => m + t.text.length, 0), 0) ?? 0) / 900));
const paid = computed(() => !!lesson.value?.parts.every((x) => x.seconds));
</script>
<template>
  <div class="readbar noprint" role="region" aria-label="Read aloud">
    <button class="btn main play" :disabled="busy && !on" :aria-label="on ? 'Pause' : 'Play'" @click="on ? pause() : start()"><LoaderCircle v-if="busy" class="spin" :size="22" /><component :is="on ? Pause : Play" v-else :size="22" fill="currentColor" /></button>
    <div class="grow">
      <div class="clip small" role="status">{{ busy ? "Getting the voice ready" : line }}</div>
      <Seek :position="position" :total="total" @seek="seek" />
      <div class="row soft times"><span>{{ clock(position) }}</span><select class="voice" aria-label="Voice" :value="name" :disabled="!lesson" @change="change(($event.target as HTMLSelectElement).value)"><option v-for="(how, v) in VOICES" :key="v" :value="v">{{ v }}, {{ how }}</option></select><span v-if="lesson && !paid" class="clip">About {{ plural(left, "cent") }} to hear it all</span><span>{{ clock(total) }}</span></div>
    </div>
    <div class="row" style="gap: 0">
      <button class="btn quiet wide" aria-label="Back 15 seconds" :disabled="!lesson" @click="skip(-15)"><RotateCcw :size="19" /></button>
      <button class="btn quiet wide" aria-label="Forward 15 seconds" :disabled="!lesson" @click="skip(15)"><RotateCw :size="19" /></button>
      <button class="btn quiet" aria-label="Speed" style="min-width: 54px" @click="faster">{{ speed }}×</button>
      <button class="btn quiet" aria-label="Stop reading" @click="close"><X :size="19" /></button>
    </div>
  </div>
</template>
