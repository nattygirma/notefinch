<script setup lang="ts">
import { computed, onUnmounted, reactive, ref } from "vue";
import { LoaderCircle, X } from "lucide-vue-next";
import { api, askAi } from "../lib/api";
import { mdInline } from "../lib/md";
import { close, makeTest, shuffle, type Item } from "../lib/practice";
import { go, plural, say, type StudySet } from "../lib/store";
import Link from "../parts/Link.vue";

const p = defineProps<{ set: StudySet }>();
const back = `/set/${p.set.id}/quiz`;
const KINDS = [["choice", "Multiple choice"], ["true", "True or false"], ["write", "Written"]] as const;
const count = ref(20), kinds = ref<Item["kind"][]>(["choice", "true", "write"]), minutes = ref(0);
/** The most it could ask, so the choices on offer are ones it can keep. */
const most = computed(() => makeTest(p.set.cards, p.set.questions, 999, kinds.value).length);
const items = ref<Item[]>([]), given = reactive<Record<string, string>>({}), result = reactive<Record<string, boolean>>({}), phase = ref<"setup" | "on" | "marking" | "done">("setup");
const left = ref(0);
let until = 0;
const clock = setInterval(() => {
  if (phase.value !== "on" || !until) return;
  left.value = Math.max(0, Math.ceil((until - Date.now()) / 1000));
  if (!left.value) handIn();
}, 250);
const key = (e: KeyboardEvent) => { if (e.key === "Escape" && phase.value !== "on") go(back); };
addEventListener("keydown", key);
onUnmounted(() => { clearInterval(clock); removeEventListener("keydown", key); });

function begin(list: Item[]) {
  if (!list.length) return;
  for (const o of [given, result]) for (const k of Object.keys(o)) delete o[k];
  items.value = list;
  until = minutes.value ? Date.now() + minutes.value * 60_000 : 0;
  left.value = minutes.value * 60;
  phase.value = "on";
  scrollTo(0, 0);
}
const answered = computed(() => items.value.filter((q) => given[q.key]?.trim()).length);
const score = computed(() => items.value.filter((q) => result[q.key]).length);
const missed = computed(() => items.value.filter((q) => !result[q.key]));
async function handIn() {
  if (phase.value !== "on") return;
  const blank = items.value.length - answered.value, outOfTime = until > 0 && Date.now() >= until;
  if (blank && !outOfTime && !confirm(`${plural(blank, "question")} ${blank === 1 ? "isn't" : "aren't"} answered. Hand it in anyway?`)) return;
  phase.value = "marking";
  await Promise.all(items.value.map(async (q) => {
    const g = given[q.key]?.trim() ?? "";
    result[q.key] = !!g && (q.kind === "write" ? close(g, q.answer) : g === q.answer);
    // A written explanation needs reading. If it can't be, "I was right" settles it.
    if (q.graded && g && !result[q.key] && p.set.ai_on) try { result[q.key] = (await askAi(`/api/questions/${q.graded}/grade`, { answer: g })).correct; } catch {}
  }));
  phase.value = "done";
  scrollTo(0, 0);
  save();
}
const save = () => api.post(`/api/sets/${p.set.id}/attempts`, { score: score.value, total: items.value.length }).catch(() => {});
const right = (q: Item) => { result[q.key] = true; };
const again = () => begin(shuffle(missed.value).map((q) => ({ ...q, options: q.kind === "choice" ? shuffle(q.options) : q.options })));
async function write() {
  phase.value = "marking";
  try { await askAi(`/api/sets/${p.set.id}/quiz/make`, { count: 15 }); location.reload(); } catch (e) { say(e); phase.value = "setup"; }
}
const mark = computed(() => `${Math.floor(left.value / 60)}:${String(left.value % 60).padStart(2, "0")}`);
</script>
<template>
  <div class="session" style="max-width: 760px">
    <div class="row test-bar"><strong class="grow clip">Practice test</strong><template v-if="phase === 'on'"><span class="soft small">{{ answered }} of {{ items.length }}</span><strong v-if="until" :style="{ fontVariantNumeric: 'tabular-nums', color: left < 60 ? 'var(--bad)' : '' }">{{ mark }}</strong></template><Link :to="back" class="btn quiet" aria-label="Stop"><X :size="20" /></Link></div>

    <div v-if="phase === 'setup'" class="stack" style="margin-top: 26px">
      <h1>{{ set.title }}</h1>
      <p class="soft">Like the real thing: no hints, and your mark at the end. It's made from your cards and quiz questions.</p>
      <template v-if="set.cards.length + set.questions.length >= 4">
        <fieldset style="border: 0; padding: 0; margin: 22px 0 0"><legend class="lab" style="font-weight: 600; font-size: 14px">Questions</legend><label v-for="[id, name] in KINDS" :key="id" class="row" style="padding: 5px 0"><input v-model="kinds" type="checkbox" :value="id" style="width: 18px; height: 18px; accent-color: var(--ink)" />{{ name }}</label></fieldset>
        <div class="row wrap" style="gap: 16px">
          <div style="min-width: 160px"><label class="lab" for="tc">How many</label><select id="tc" v-model="count" class="field"><option v-for="n in [10, 20, 30, 50]" :key="n" :value="n">{{ n }}</option></select></div>
          <div style="min-width: 160px"><label class="lab" for="tm">Time</label><select id="tm" v-model="minutes" class="field"><option :value="0">No limit</option><option v-for="n in [5, 10, 20, 30, 60]" :key="n" :value="n">{{ n }} minutes</option></select></div>
        </div>
        <p v-if="most < count" class="soft small">There's enough here for {{ plural(most, "question") }}.</p>
        <button class="btn main" :disabled="!most" @click="begin(makeTest(set.cards, set.questions, count, kinds))">Start</button>
      </template>
      <template v-else><p class="note">There isn't enough in this set yet. Make some flashcards or quiz questions first.</p><button v-if="set.ai_on && set.chars" class="btn main" @click="write">Write questions</button></template>
    </div>

    <div v-else-if="phase === 'marking'" class="row soft" role="status" style="margin: auto"><LoaderCircle class="spin" />One moment</div>

    <template v-else>
      <div v-if="phase === 'done'" class="today" :class="{ done: score < items.length * 0.6 }" style="margin-bottom: 22px"><div class="grow"><h2>{{ Math.round((score / items.length) * 100) }}%</h2><p>{{ score }} of {{ items.length }} right</p></div><button v-if="missed.length" class="btn" @click="again">Try the {{ missed.length === 1 ? "one" : missed.length }} you missed</button><button v-else class="btn" @click="phase = 'setup'">Another test</button></div>
      <div v-for="(q, n) in items" :key="q.key" class="q" :style="n ? '' : 'margin-top: 16px'">
        <p style="font-weight: 600"><span class="soft">{{ n + 1 }}.</span> <span class="pre" v-html="mdInline(q.prompt.replace(/(?<!\\)_{2,}/g, '\\_\\_\\_\\_\\_'))" /></p>
        <p v-if="q.claim" class="note pre" style="margin-top: 10px" v-html="mdInline(q.claim)" />
        <template v-if="q.kind !== 'write'"><button v-for="o in q.options" :key="o" class="opt" :disabled="phase === 'done'" :aria-pressed="given[q.key] === o" :class="phase === 'done' ? (o === q.answer ? 'right' : o === given[q.key] ? 'wrong' : '') : given[q.key] === o ? 'picked' : ''" @click="given[q.key] = given[q.key] === o ? '' : o"><span class="pre" v-html="mdInline(o)" /></button></template>
        <textarea v-else-if="q.graded" v-model="given[q.key]" class="field" rows="3" style="margin-top: 12px" :disabled="phase === 'done'" aria-label="Your answer" />
        <input v-else v-model="given[q.key]" class="field" style="margin-top: 12px" :disabled="phase === 'done'" aria-label="Your answer" autocomplete="off" />
        <div v-if="phase === 'done'" class="why"><b :class="result[q.key] ? 'good' : 'no'">{{ result[q.key] ? "Right." : given[q.key]?.trim() ? "Not quite." : "Not answered." }}</b> <span v-if="q.explain" class="pre" v-html="mdInline(q.explain)" /><p v-if="q.kind === 'write' && !result[q.key]" style="margin-top: 6px"><span class="soft">Answer:</span> <span class="pre" v-html="mdInline(q.answer)" /> <button v-if="given[q.key]?.trim()" class="btn quiet small" style="min-height: 28px; text-decoration: underline" @click="right(q)">I was right</button></p></div>
      </div>
      <div class="row wrap" style="margin-top: 22px"><button v-if="phase === 'on'" class="btn main" @click="handIn">Hand it in</button><template v-else><button class="btn main" @click="phase = 'setup'">Another test</button><Link :to="back" class="btn">Done</Link></template></div>
    </template>
  </div>
</template>
