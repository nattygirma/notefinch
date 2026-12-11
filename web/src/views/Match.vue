<script setup lang="ts">
import { computed, onUnmounted, ref } from "vue";
import { X } from "lucide-vue-next";
import { mdInline } from "../lib/md";
import { bare, shuffle } from "../lib/practice";
import { go, plural, type StudySet } from "../lib/store";
import Link from "../parts/Link.vue";

const p = defineProps<{ set: StudySet }>();
const back = `/set/${p.set.id}/cards`, KEY = `nf-match-${p.set.id}`;
type Tile = { id: number; card: number; text: string; words: string; gone: boolean };
const tiles = ref<Tile[]>([]), first = ref<Tile | null>(null), wrong = ref<number[]>([]), began = ref(0), time = ref(0), misses = ref(0);
const best = ref(Number(localStorage.getItem(KEY)) || 0), record = ref(false);
const left = computed(() => tiles.value.filter((t) => !t.gone).length);
const PENALTY = 2;

function start() {
  // Short cards make the best tiles, and each side may only show up once.
  const seen = new Set<string>(), fits = (n: number) => p.set.cards.filter((k) => Math.max(k.front.length, k.back.length) <= n);
  const pool = [fits(90), fits(180)].find((l) => l.length >= 6) ?? p.set.cards;
  const chosen = shuffle(pool).filter((k) => { const a = bare(k.front) || k.front, b = bare(k.back) || k.back; if (seen.has(a) || seen.has(b) || a === b) return false; seen.add(a); seen.add(b); return true; }).slice(0, 6);
  tiles.value = shuffle(chosen.flatMap((k) => [k.front, k.back].map((text) => ({ card: k.id, text })))).map((t, id) => ({ ...t, id, words: bare(t.text) || t.text, gone: false }));
  first.value = null;
  wrong.value = [];
  misses.value = 0;
  record.value = false;
  time.value = 0;
  began.value = 0;
}
const clock = setInterval(() => { if (began.value && left.value) time.value = (Date.now() - began.value) / 1000 + misses.value * PENALTY; }, 100);
onUnmounted(() => clearInterval(clock));
function tap(t: Tile) {
  if (t.gone || wrong.value.length) return;
  began.value ||= Date.now();
  if (!first.value) { first.value = t; return; }
  if (first.value.id === t.id) { first.value = null; return; }
  const a = first.value;
  first.value = null;
  if (a.card === t.card) {
    a.gone = t.gone = true;
    if (!left.value) {
      time.value = (Date.now() - began.value) / 1000 + misses.value * PENALTY;
      if (!best.value || time.value < best.value) { record.value = true; best.value = time.value; try { localStorage.setItem(KEY, String(time.value)); } catch {} }
    }
  } else {
    misses.value++;
    wrong.value = [a.id, t.id];
    setTimeout(() => { wrong.value = []; }, 500);
  }
}
const key = (e: KeyboardEvent) => { if (e.key === "Escape") go(back); };
addEventListener("keydown", key);
onUnmounted(() => removeEventListener("keydown", key));
start();
</script>
<template>
  <div class="session" style="max-width: 1000px">
    <div class="row"><strong class="grow clip">Match</strong><span style="font-variant-numeric: tabular-nums; font-weight: 600" aria-live="off">{{ time.toFixed(1) }}s</span><span v-if="best" class="soft small">Best {{ best.toFixed(1) }}s</span><Link :to="back" class="btn quiet" aria-label="Stop"><X :size="20" /></Link></div>
    <template v-if="left">
      <p v-if="!began" class="soft small" style="margin-top: 14px">Tap a card and its answer. A miss costs {{ PENALTY }} seconds.</p>
      <div class="tiles"><button v-for="t in tiles" :key="t.id" class="tile" :class="{ gone: t.gone, on: first?.id === t.id, wrong: wrong.includes(t.id) }" :disabled="t.gone" :aria-hidden="t.gone" :aria-pressed="first?.id === t.id" @click="tap(t)"><span v-html="mdInline(t.text)" /></button></div>
    </template>
    <div v-else style="margin: auto; text-align: center" class="stack">
      <h1>{{ time.toFixed(1) }} seconds</h1>
      <p class="soft">{{ record ? "That's your best yet." : `Your best is ${best.toFixed(1)} seconds.` }} {{ misses ? `${plural(misses, "miss", "misses")} added ${misses * PENALTY} seconds.` : "Not one miss." }}</p>
      <div class="row" style="justify-content: center"><button class="btn main" @click="start">Play again</button><Link :to="back" class="btn">Done</Link></div>
    </div>
  </div>
</template>
