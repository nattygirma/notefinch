<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { LoaderCircle, Sparkles } from "lucide-vue-next";
import { api, askAi } from "../lib/api";
import { mdInline } from "../lib/md";
import Link from "./Link.vue";
import { plural, say, type Question, type StudySet } from "../lib/store";

const p = defineProps<{ set: StudySet; reload: () => Promise<void>; /** Being made from outside. */ busy?: boolean }>();
type Answer = { text: string; done: boolean; right: boolean; feedback: string; checking: boolean };
const answers = reactive<Record<number, Answer>>({});
const orders = reactive<Record<number, string[]>>({});
const asked = ref(false), making = computed(() => asked.value || p.busy), count = ref(10), kinds = ref(["choice", "blank", "short"]), setup = ref(false);
const KINDS = [["choice", "Multiple choice"], ["blank", "Fill in the blank"], ["short", "Short answer"]];

const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
function reset() {
  for (const k of Object.keys(answers)) delete answers[Number(k)];
  // Models like to put the right answer first.
  for (const q of p.set.questions) { answers[q.id] = { text: "", done: false, right: false, feedback: "", checking: false }; orders[q.id] = shuffle(q.options); }
  saved = false;
}
let saved = false;
watch(() => p.set.questions, reset, { immediate: true });
const left = computed(() => p.set.questions.filter((q) => !answers[q.id]?.done).length);
const score = computed(() => p.set.questions.filter((q) => answers[q.id]?.right).length);

const same = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").replace(/^(the|a|an) /, "").trim();
async function answer(q: Question, text: string) {
  const a = answers[q.id];
  if (a.done || a.checking || !text.trim()) return;
  a.text = text;
  if (q.kind === "short") {
    a.checking = true;
    try { const r = await askAi(`/api/questions/${q.id}/grade`, { answer: text }); a.right = r.correct; a.feedback = r.feedback; } catch (e) { a.checking = false; return say(e); }
    a.checking = false;
  } else a.right = q.kind === "choice" ? text === q.answer : same(text) === same(q.answer);
  finish(a);
}
function giveUp(q: Question) { const a = answers[q.id]; a.right = false; a.feedback = ""; finish(a); }
/** "I was right": spelling and wording shouldn't cost a point. */
function override(q: Question) { answers[q.id].right = true; }
function finish(a: Answer) {
  a.done = true;
  if (left.value === 0 && !saved) { saved = true; api.post(`/api/sets/${p.set.id}/attempts`, { score: score.value, total: p.set.questions.length }).catch(() => {}); }
}
async function make() {
  asked.value = true;
  try { await askAi(`/api/sets/${p.set.id}/quiz/make`, { count: count.value, kinds: kinds.value }); await p.reload(); setup.value = false; } catch (e) { say(e); }
  asked.value = false;
}
</script>
<template>
  <div v-if="!set.questions.length || setup || making" class="stack" style="max-width: 560px">
    <p v-if="!set.questions.length" class="soft">A quick test shows what you know and what to go back over.</p>
    <div><label class="lab" for="qn">How many questions</label><select id="qn" v-model="count" class="field" style="max-width: 140px"><option :value="5">5</option><option :value="10">10</option><option :value="15">15</option><option :value="20">20</option></select></div>
    <fieldset style="border: 0; padding: 0; margin-inline: 0"><legend class="lab">What kind</legend><label v-for="[id, name] in KINDS" :key="id" class="row" style="padding: 5px 0"><input v-model="kinds" type="checkbox" :value="id" style="width: 18px; height: 18px; accent-color: var(--ink)" />{{ name }}</label></fieldset>
    <div class="row"><button class="btn main" :disabled="making || !kinds.length" @click="make"><component :is="making ? LoaderCircle : Sparkles" :size="18" :class="{ spin: making }" />{{ making ? "Writing questions" : "Make a quiz" }}</button><button v-if="setup && !making" class="btn" @click="setup = false">Cancel</button></div>
    <p v-if="set.cards.length > 3 && !making" class="soft small">Or take a timed <Link :to="`/set/${set.id}/test`">practice test</Link> made from your cards.</p>
  </div>
  <template v-else>
    <p v-if="set.last_quiz" class="soft small" style="margin-bottom: 14px">Last time: {{ set.last_quiz.score }} of {{ set.last_quiz.total }}</p>
    <div v-for="(q, n) in set.questions" :key="q.id" class="q">
      <p style="font-weight: 600"><span class="soft">{{ n + 1 }}.</span> <span v-html="mdInline(q.prompt.replace(/_{2,}/g, '\\_\\_\\_\\_\\_'))" /></p>
      <template v-if="q.kind === 'choice'">
        <button v-for="o in orders[q.id]" :key="o" class="opt" :disabled="answers[q.id].done" :class="answers[q.id].done && (o === q.answer ? 'right' : o === answers[q.id].text ? 'wrong' : '')" @click="answer(q, o)"><span v-html="mdInline(o)" /></button>
      </template>
      <form v-else class="row wrap" style="margin-top: 12px; align-items: flex-start" @submit.prevent="answer(q, answers[q.id].text)">
        <input v-if="q.kind === 'blank'" v-model="answers[q.id].text" class="field grow" :disabled="answers[q.id].done" aria-label="Your answer" autocomplete="off" />
        <textarea v-else v-model="answers[q.id].text" class="field" rows="3" :disabled="answers[q.id].done || answers[q.id].checking" aria-label="Your answer" />
        <template v-if="!answers[q.id].done"><button class="btn" :disabled="answers[q.id].checking || !answers[q.id].text.trim()"><LoaderCircle v-if="answers[q.id].checking" :size="18" class="spin" />Check</button><button type="button" class="btn quiet" :disabled="answers[q.id].checking" @click="giveUp(q)">I don't know</button></template>
      </form>
      <div v-if="answers[q.id].done" class="why" role="status">
        <b :class="answers[q.id].right ? 'good' : 'no'">{{ answers[q.id].right ? "Right." : "Not quite." }}</b> <span v-if="answers[q.id].feedback">{{ answers[q.id].feedback }}</span><span v-else v-html="mdInline(q.explain)" />
        <p v-if="q.kind !== 'choice' && (q.kind === 'short' || !answers[q.id].right)" style="margin-top: 6px"><span class="soft">Answer:</span> <span v-html="mdInline(q.answer)" /> <button v-if="!answers[q.id].right" class="btn quiet small" style="min-height: 28px; text-decoration: underline" @click="override(q)">I was right</button></p>
      </div>
    </div>
    <div class="row wrap" style="margin-top: 22px">
      <h2 v-if="!left" class="grow">{{ score }} of {{ set.questions.length }} right</h2><span v-else class="soft grow">{{ plural(left, "question") }} to go</span>
      <Link :to="`/set/${set.id}/test`" class="btn">Practice test</Link><button class="btn" @click="reset">Start over</button><button class="btn" :class="{ main: !left }" @click="setup = true">New quiz</button>
    </div>
  </template>
</template>
