<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { X } from "lucide-vue-next";
import { api } from "../lib/api";
import { dayStart, go, plural, say, state } from "../lib/store";
import Flip from "../parts/Flip.vue";
import Link from "../parts/Link.vue";

type K = { id: number; set_id: number; set_title: string; front: string; back: string; next: string[] };
const params = new URLSearchParams(state.query);
const all = params.get("all") === "1", one = Number(params.get("set")) || 0;
const queue = ref<K[] | null>(null), shown = ref(false), done = ref(0), right = ref(0), held = ref(0), saving = ref(false), total = ref(0);
const card = computed(() => queue.value?.[0] ?? null);
const back = one ? `/set/${one}/cards` : params.get("course") ? `/course/${params.get("course")}` : "/";

onMounted(async () => {
  params.set("day", String(dayStart()));
  try {
    const r = await api.get(`/api/study?${params}`);
    queue.value = all ? r.cards.map((x: K) => [Math.random(), x] as const).sort((a: any, b: any) => a[0] - b[0]).map((x: any) => x[1]) : r.cards;
    held.value = r.held_back;
    total.value = r.cards.length;
  } catch (e) { say(e); go(back); }
});
const RATES = ["Again", "Hard", "Good", "Easy"];

async function rate(n: number) {
  const k = card.value;
  if (!k || !shown.value || saving.value) return;
  let again = n === 1;
  if (!all) {
    saving.value = true;
    try {
      const r = await api.post(`/api/cards/${k.id}/review`, { rating: n });
      k.next = r.next;
      // Still being learned: it's due again within the session.
      again = r.due - Date.now() < 20 * 60_000;
    } catch (e) { saving.value = false; return say(e); }
    saving.value = false;
  }
  shown.value = false;
  if (n > 1) right.value++;
  done.value++;
  const rest = queue.value!.slice(1);
  // Not straight away: a few cards later, or at the end.
  if (again) rest.splice(Math.min(rest.length, n === 1 ? 4 : 10), 0, k);
  queue.value = rest;
}
function key(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === " " || e.key === "Enter") { if (card.value) { e.preventDefault(); if (shown.value && e.key === "Enter") rate(3); else shown.value = !shown.value; } }
  else if (/^[1-4]$/.test(e.key)) { if (all) { if (e.key === "1" || e.key === "2") rate(e.key === "1" ? 1 : 3); } else rate(Number(e.key)); }
  else if (e.key === "Escape") go(back);
}
addEventListener("keydown", key);
onUnmounted(() => removeEventListener("keydown", key));
</script>
<template>
  <div class="session">
    <div class="row"><div class="bar grow" role="progressbar" :aria-valuenow="done" :aria-valuemax="done + (queue?.length ?? 0)" aria-label="Progress"><i :style="{ width: `${queue ? (done / Math.max(1, done + queue.length)) * 100 : 0}%` }" /></div><span class="soft small">{{ queue ? `${queue.length} left` : "" }}</span><Link :to="back" class="btn quiet" aria-label="Stop studying"><X :size="20" /></Link></div>
    <template v-if="card">
      <Flip :key="`${card.id}-${done}`" :front="card.front" :back="card.back" :label="one ? '' : card.set_title" :on="shown" @flip="shown = !shown" />
      <div v-if="!shown" class="rates" style="grid-template-columns: 1fr"><button class="btn main" @click="shown = true">Show answer</button></div>
      <div v-else-if="all" class="rates" style="grid-template-columns: 1fr 1fr"><button class="btn" @click="rate(1)">Still learning</button><button class="btn main" @click="rate(3)">Got it</button></div>
      <div v-else class="rates"><button v-for="(r, i) in RATES" :key="r" class="btn" :class="{ main: i === 2 }" :disabled="saving" @click="rate(i + 1)">{{ r }}<small :style="i === 2 ? 'color: inherit' : ''">{{ card.next[i] }}</small></button></div>
    </template>
    <div v-else-if="queue" style="margin: auto; text-align: center" class="stack">
      <h1>{{ done ? "That's it for now" : "Nothing to review" }}</h1>
      <p class="soft">{{ done ? `You went through ${plural(total, "card")} and knew the answer ${right} of ${plural(done, "time")}.` : "Cards show up here when it's time to see them again." }}</p>
      <p v-if="held && !all" class="soft">{{ plural(held, "new card") }} {{ held === 1 ? "is" : "are" }} saved for tomorrow: 20 a day sticks better.</p>
      <div class="row" style="justify-content: center"><Link :to="back" class="btn main">Done</Link><Link v-if="one && !all" :to="`/study?set=${one}&all=1`" class="btn">Go through all</Link></div>
    </div>
  </div>
</template>
