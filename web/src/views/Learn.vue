<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref } from "vue";
import { X } from "lucide-vue-next";
import { mdInline } from "../lib/md";
import { choices, close, DONE, next, shuffle, typable } from "../lib/practice";
import { go, plural, type StudySet } from "../lib/store";
import Link from "../parts/Link.vue";

const p = defineProps<{ set: StudySet }>();
const back = `/set/${p.set.id}/cards`, KEY = `nf-learn-${p.set.id}`;
/** How far along each card is. Kept on this device, so learning a set can take a few sittings. */
const levels = ref<Record<number, number>>({});
try { levels.value = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch {}
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(levels.value)); } catch {} };
const cards = p.set.cards, by = new Map(cards.map((k) => [k.id, k]));
const level = (id: number) => levels.value[id] ?? 0;
const queue = ref<number[]>([]);
function start(again = false) {
  if (again) { levels.value = {}; keep(); }
  // Ones that are nearly known come first, so each sitting starts where the last one stopped.
  queue.value = shuffle(cards.filter((k) => level(k.id) < DONE)).sort((a, b) => level(b.id) - level(a.id)).map((k) => k.id);
  ask();
}
const card = computed(() => by.get(queue.value[0]) ?? null);
const left = computed(() => cards.filter((k) => level(k.id) < DONE).length);
const progress = computed(() => cards.reduce((n, k) => n + Math.min(DONE, level(k.id)), 0) / (cards.length * DONE));

type Way = "choice" | "type" | "recall";
const way = ref<Way>("choice"), options = ref<string[]>([]), given = ref(""), right = ref<boolean | null>(null), shown = ref(false);
const box = ref<HTMLInputElement>(), on = ref<HTMLButtonElement>();
function ask() {
  right.value = null;
  shown.value = false;
  given.value = "";
  const k = card.value;
  if (!k) return;
  options.value = choices(k, cards);
  way.value = level(k.id) === 0 && options.value.length > 2 ? "choice" : typable(k.back) ? "type" : "recall";
  if (way.value === "type") nextTick(() => box.value?.focus());
}
function mark(ok: boolean) { right.value = ok; nextTick(() => on.value?.focus()); }
function pick(o: string) { if (right.value === null) { given.value = o; mark(o === card.value!.back); } }
function type() { if (right.value === null && given.value.trim()) mark(close(given.value, card.value!.back)); }
function carryOn(ok = right.value!) {
  const id = card.value!.id, r = next(queue.value, ok, level(id));
  levels.value[id] = r.level;
  keep();
  queue.value = r.queue;
  ask();
}
function key(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === "Escape") go(back);
  else if (way.value === "choice" && right.value === null && /^[1-4]$/.test(e.key) && options.value[Number(e.key) - 1]) pick(options.value[Number(e.key) - 1]);
}
addEventListener("keydown", key);
onUnmounted(() => removeEventListener("keydown", key));
start();
</script>
<template>
  <div class="session">
    <div class="row"><div class="bar grow" role="progressbar" :aria-valuenow="Math.round(progress * 100)" aria-valuemax="100" aria-label="Learned"><i :style="{ width: `${progress * 100}%` }" /></div><span class="soft small">{{ left ? `${left} to learn` : "" }}</span><Link :to="back" class="btn quiet" aria-label="Stop learning"><X :size="20" /></Link></div>
    <div v-if="card" :key="`${card.id}-${queue.length}-${level(card.id)}`" class="learn">
      <p class="soft small">{{ way === "choice" ? "Pick the answer" : way === "type" ? "Type the answer" : "Say it to yourself first" }}</p>
      <div class="prompt" v-html="mdInline(card.front)" />
      <template v-if="way === 'choice'">
        <button v-for="(o, i) in options" :key="i" class="opt" :disabled="right !== null" :class="right !== null && (o === card.back ? 'right' : o === given ? 'wrong' : '')" @click="pick(o)"><span class="soft">{{ i + 1 }}</span><span class="pre" v-html="mdInline(o)" /></button>
      </template>
      <form v-else-if="way === 'type' && right === null" class="row" @submit.prevent="type"><input ref="box" v-model="given" class="field grow" aria-label="Your answer" autocomplete="off" autocapitalize="off" spellcheck="false" /><button class="btn main" :disabled="!given.trim()">Check</button><button type="button" class="btn quiet" @click="mark(false)">I don't know</button></form>
      <template v-else-if="way === 'recall'">
        <button v-if="!shown" class="btn main" @click="shown = true">Show answer</button>
        <template v-else><div class="why pre" v-html="mdInline(card.back)" /><div class="row" style="margin-top: 14px"><button class="btn" @click="carryOn(false)">Not yet</button><button class="btn main" @click="carryOn(true)">I knew it</button></div></template>
      </template>
      <div v-if="right !== null" class="why" role="status">
        <b :class="right ? 'good' : 'no'">{{ right ? "Right." : "Not quite." }}</b>
        <p v-if="way === 'type'" style="margin-top: 4px"><template v-if="!right && given.trim()"><span class="soft">You wrote:</span> {{ given }}<br /></template><span class="soft">Answer:</span> <span v-html="mdInline(card.back)" /></p>
        <div class="row" style="margin-top: 12px"><button ref="on" class="btn main" @click="carryOn()">Carry on</button><button v-if="way === 'type' && !right && given.trim()" class="btn quiet" @click="carryOn(true)">I was right</button></div>
      </div>
    </div>
    <div v-else style="margin: auto; text-align: center" class="stack">
      <h1>You know all {{ cards.length }}</h1>
      <p class="soft">You got {{ cards.length === 1 ? "it" : "every one" }} right twice. To keep {{ plural(cards.length, "card") }} for good, study what's due each day.</p>
      <div class="row wrap" style="justify-content: center"><Link :to="`/set/${set.id}/test`" class="btn main">Take a practice test</Link><button class="btn" @click="start(true)">Learn again</button><Link :to="back" class="btn">Done</Link></div>
    </div>
  </div>
</template>
