<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { Brain, CircleHelp, Copy, FileUp, Grid2x2, Layers, ListChecks, LoaderCircle, MessageCircle, NotebookText, Pencil, Plus, Printer, RefreshCw, Share2, Sparkles, Trash2, Volume2, VolumeX } from "lucide-vue-next";
import { api, askAi, stream } from "../lib/api";
import { md, mdInline } from "../lib/md";
import { go, KIND, plural, replace, say, state, toast, type Source, type StudySet } from "../lib/store";
import Link from "../parts/Link.vue";
import Listen from "../parts/Listen.vue";
import ReadAloud from "../parts/ReadAloud.vue";
import Modal from "../parts/Modal.vue";
import Quiz from "../parts/Quiz.vue";

const p = defineProps<{ id: number; tab: string }>();
const set = ref<StudySet | null>(null), missing = ref(false);
const tab = computed(() => p.tab || "notes");
const base = `/set/${p.id}`;
const working = ref<"" | "notes" | "cards" | "quiz" | "chat">(""), draft = ref("");
const error = ref("");
let gone = false;
onUnmounted(() => { gone = true; });

async function load() {
  try { set.value = await api.get<StudySet>(`/api/sets/${p.id}`); document.title = `${set.value.title} · Notefinch`; }
  catch (e: any) { if (e.status === 404) missing.value = true; else say(e); }
}
onMounted(async () => {
  const fresh = new URLSearchParams(state.query).has("fresh");
  if (fresh) replace(base);
  await load();
  // A new set makes its own notes, then its cards. Reopening one that got interrupted picks up where it stopped.
  // A recording asks what to make first.
  if (set.value && !["audio", "cards", "shared"].includes(set.value.source_kind) && !set.value.notes && set.value.chars && !set.value.busy && set.value.ai_on) { if (await makeNotes() && !set.value.cards.length) await makeCards(); }
});

async function job(kind: typeof working.value, fn: () => Promise<void>): Promise<boolean> {
  if (working.value) return false;
  working.value = kind;
  error.value = "";
  let ok = false;
  try { await fn(); ok = true; } catch (e: any) { if (!gone) { error.value = e.message; say(e); } }
  working.value = "";
  return ok && !gone;
}
const makeNotes = () => job("notes", async () => {
  draft.value = "";
  try { const r = await stream(`/api/sets/${p.id}/notes`, {}, (t) => { draft.value = t; }); if (set.value) { set.value.notes = draft.value.trim(); set.value.title = r.title; set.value.notes_stale = false; } } finally { draft.value = ""; }
});
const remake = () => { if (confirm("Write the notes again? This replaces the ones you have, with any changes you made.")) makeNotes(); };
const makeCards = () => job("cards", async () => { const r = await askAi(`/api/sets/${p.id}/cards/make`, { count: 20 }); await load(); toast(`Made ${plural(r.added, "flashcard")}.`); });

const makeQuiz = () => job("quiz", async () => { await askAi(`/api/sets/${p.id}/quiz/make`, { count: 10 }); await load(); });

// ---- after a recording
const FIRST = [["cards", Layers, "Flashcards", "Learn it by heart"], ["quiz", CircleHelp, "A quiz", "See what stuck"], ["ask", MessageCircle, "Ask about it", "Start with a question"]] as const;
const asking = computed(() => { const s = set.value; return !!s && s.source_kind === "audio" && !s.notes && s.chars > 0 && s.ai_on && !s.busy && !working.value; });
const firsts = computed(() => FIRST.filter(([id]) => (id === "cards" ? !set.value!.cards.length : id === "quiz" ? !set.value!.questions.length : true)));
/** Over about three hours of talking, only the notes are short enough to make the rest from. */
const LONG = 150_000;
async function first(what: "notes" | "cards" | "quiz" | "ask") {
  if (what === "notes") return void makeNotes();
  go(`${base}/${what}`);
  if (what === "ask") return;
  const make = what === "cards" ? makeCards : makeQuiz;
  if (set.value!.chars > LONG) { if (await makeNotes()) await make(); } else if (await make()) await makeNotes();
}

// ---- notes
const editing = ref(false), text = ref(""), reading = ref(false);
const edit = () => { reading.value = false; text.value = set.value!.notes; editing.value = true; };
async function saveNotes() { try { await api.patch(`/api/sets/${p.id}`, { notes: text.value }); set.value!.notes = text.value; editing.value = false; } catch (e) { say(e); } }
const copy = (t: string, done: string) => navigator.clipboard.writeText(t).then(() => toast(done), () => toast("Couldn't copy that."));
const print = () => window.print();

// ---- title, course, sharing, deleting
const save = (b: Record<string, unknown>) => api.patch(`/api/sets/${p.id}`, b).catch(say);
function rename(e: Event) { const t = (e.target as HTMLTextAreaElement).value.replace(/\n/g, " ").trim(); if (t && t !== set.value!.title) { set.value!.title = t; save({ title: t }); } }
const sharing = ref(false);
async function share(on: boolean) { try { set.value!.share_url = (await api.post(`/api/sets/${p.id}/share`, { on })).share_url; } catch (e) { say(e); } }
async function remove() {
  if (!confirm(`Delete “${set.value!.title}”, with its notes and cards? This can't be undone.`)) return;
  try { await api.del(`/api/sets/${p.id}`); go("/"); } catch (e) { say(e); }
}

// ---- cards
const card = ref<{ id: number; front: string; back: string } | null>(null);
async function saveCard() {
  const k = card.value!;
  try { await (k.id ? api.patch(`/api/cards/${k.id}`, k) : api.post(`/api/sets/${p.id}/cards`, k)); card.value = null; await load(); } catch (e) { say(e); }
}
async function dropCard() { try { await api.del(`/api/cards/${card.value!.id}`); card.value = null; await load(); } catch (e) { say(e); } }
const WAYS = [["learn", Brain, "Learn", "Until you know them all"], ["match", Grid2x2, "Match", "Against the clock"], ["test", ListChecks, "Practice test", "Marked at the end"]] as const;
const due = computed(() => set.value?.cards.filter((k) => k.state === 0 || k.due <= Date.now()).length ?? 0);

// ---- chat
const question = ref(""), reply = ref(""), end = ref<HTMLElement>();
const toEnd = () => nextTick(() => end.value?.scrollIntoView({ block: "end" }));
const send = (q = question.value) => {
  q = q.trim();
  if (!q) return;
  job("chat", async () => {
    question.value = "";
    reply.value = "";
    set.value!.messages.push({ role: "user", content: q });
    toEnd();
    try { await stream(`/api/sets/${p.id}/chat`, { message: q }, (t) => { reply.value = t; toEnd(); }); set.value!.messages.push({ role: "assistant", content: reply.value }); }
    catch (e) { set.value!.messages.pop(); question.value = q; throw e; } finally { reply.value = ""; }
  });
};
async function clearChat() { if (confirm("Clear this chat?")) try { await api.del(`/api/sets/${p.id}/chat`); set.value!.messages = []; } catch (e) { say(e); } }
const IDEAS = ["Explain the hardest idea here simply", "What's most likely to be on the exam?", "Ask me questions until I get one wrong"];

// ---- source
const source = ref<string | null>(null), open = ref(0);
async function loadSource() { try { source.value = (await api.get(`/api/sets/${p.id}/source${open.value ? `?source=${open.value}` : ""}`)).text; } catch (e) { say(e); } }
function show(id: number) { open.value = id; source.value = null; }
const called = (s: Source) => s.name || KIND[s.kind] || "Something else";
async function drop(s: Source) {
  if (!confirm(`Take “${called(s)}” out of this set?`)) return;
  try { await api.del(`/api/sets/${p.id}/sources/${s.id}`); open.value = 0; source.value = null; await load(); } catch (e) { say(e); }
}
</script>

<template>
  <div v-if="missing" class="empty"><p>This set isn't here. It may have been deleted.</p><Link to="/" class="btn">Go home</Link></div>
  <template v-else-if="set">
    <div class="row noprint" style="align-items: flex-start">
      <textarea class="title grow" rows="1" :value="set.title" aria-label="Title" maxlength="160" @blur="rename" @keydown.enter.prevent="($event.target as HTMLElement).blur()" />
      <button class="btn quiet" aria-label="Share" @click="sharing = true"><Share2 :size="18" /></button>
      <button class="btn quiet" aria-label="Delete set" @click="remove"><Trash2 :size="18" /></button>
    </div>
    <div class="row wrap soft small noprint" style="margin-top: 8px">
      <Link v-if="set.sources.length > 1" :to="`${base}/source`">{{ plural(set.sources.length, "source") }}</Link>
      <a v-else-if="set.source_url" :href="set.source_url" target="_blank" rel="noopener">{{ KIND[set.source_kind] }}</a><span v-else class="clip" style="max-width: 100%">{{ (set.source_name !== set.title && set.source_name) || KIND[set.source_kind] }}</span>
      <label v-if="state.me?.courses.length" class="row" style="gap: 6px"><span class="sr">Course</span><select class="field" style="min-height: 34px; padding: 3px 34px 3px 11px; background-position: right 10px center; font-size: 14px; width: auto" :value="set.course_id ?? ''" @change="set.course_id = Number(($event.target as HTMLSelectElement).value) || null; save({ course_id: set.course_id })"><option value="">No course</option><option v-for="c in state.me.courses" :key="c.id" :value="c.id">{{ c.name }}</option></select></label>
    </div>
    <div class="tabs">
      <Link :to="base" :class="{ on: tab === 'notes' }">Notes</Link>
      <Link :to="`${base}/cards`" :class="{ on: tab === 'cards' }">Flashcards<span v-if="set.cards.length">{{ set.cards.length }}</span></Link>
      <Link :to="`${base}/quiz`" :class="{ on: tab === 'quiz' }">Quiz</Link>
      <Link v-if="set.can_listen" :to="`${base}/listen`" :class="{ on: tab === 'listen' }">Listen</Link>
      <Link :to="`${base}/ask`" :class="{ on: tab === 'ask' }">Ask</Link>
      <Link :to="`${base}/source`" :class="{ on: tab === 'source' }">Original<span v-if="set.sources.length > 1">{{ set.sources.length }}</span></Link>
    </div>

    <template v-if="tab === 'notes'">
      <template v-if="working === 'notes'">
        <p class="row soft" role="status" style="margin-bottom: 18px"><LoaderCircle :size="18" class="spin" />{{ draft ? "Writing your notes" : "Reading it through" }}</p>
        <!-- eslint-disable-next-line vue/no-v-html: cleaned in md() -->
        <div class="notes" v-html="md(draft)" />
      </template>
      <template v-else-if="editing">
        <textarea v-model="text" class="field" rows="24" aria-label="Notes" style="font-size: 15.5px" />
        <div class="row" style="margin-top: 12px"><button class="btn main" @click="saveNotes">Save</button><button class="btn" @click="editing = false">Cancel</button><span class="soft small">**Two stars** highlight a word. ## starts a heading.</span></div>
      </template>
      <template v-else-if="set.notes">
        <div class="row wrap noprint" style="gap: 2px; margin: -14px 0 18px -10px">
          <button class="btn quiet small" @click="edit"><Pencil :size="16" />Edit</button>
          <button v-if="set.can_listen && set.ai_on" class="btn quiet small" :aria-pressed="reading" @click="reading = !reading"><component :is="reading ? VolumeX : Volume2" :size="16" />{{ reading ? "Stop reading" : "Read aloud" }}</button>
          <button class="btn quiet small" @click="copy(set.notes, 'Notes copied.')"><Copy :size="16" />Copy</button>
          <button class="btn quiet small" @click="print"><Printer :size="16" />Print</button>
          <button v-if="set.chars" class="btn quiet small" :disabled="!!working" @click="remake"><RefreshCw :size="16" />Write again</button>
        </div>
        <div v-if="set.notes_stale" class="note row wrap noprint" style="margin-bottom: 18px"><span class="grow">You've changed what this set is made from since these notes were written.</span><button class="btn small" :disabled="!!working" @click="remake">Write them again</button></div>
        <div class="notes" v-html="md(set.notes)" />
        <p v-if="working === 'cards'" class="row soft noprint" role="status" style="margin-top: 26px"><LoaderCircle :size="18" class="spin" />Making flashcards</p>
        <div v-else-if="!working" class="row wrap noprint" style="margin-top: 30px"><Link v-if="set.cards.length" :to="`/study?set=${set.id}`" class="btn main">Study {{ plural(set.cards.length, "flashcard") }}</Link><button v-else class="btn main" @click="makeCards"><Sparkles :size="18" />Make flashcards</button><Link :to="`${base}/quiz`" class="btn">Take a quiz</Link></div>
        <ReadAloud v-if="reading" :id="set.id" :key="set.notes" @close="reading = false" />
      </template>
      <div v-else-if="asking" class="first">
        <p v-if="error" class="note bad" style="margin-bottom: 18px">{{ error }}</p>
        <h2>Your recording is saved. What do you want first?</h2>
        <p class="soft" style="margin: 6px 0 18px">{{ set.chars > LONG ? "It's a long one, so its notes are written before anything else." : "If you pick flashcards or a quiz, your notes are written right after." }}</p>
        <div class="choice">
          <button v-for="[id, icon, name, hint] in firsts" :key="id" @click="first(id)"><component :is="icon" :size="22" /><strong>{{ name }}</strong><span class="soft small">{{ hint }}</span></button>
        </div>
        <div class="row wrap" style="margin-top: 18px"><button class="btn main" @click="first('notes')"><NotebookText :size="18" />Just save the notes</button><span class="soft small">Or come back to this later.</span></div>
      </div>
      <div v-else class="empty"><p>{{ set.busy ? "Notes are being written in another tab." : error || (set.ai_on ? "No notes yet." : "No notes yet. AI is turned off in Settings, so nothing is written by itself.") }}</p><button class="btn main" @click="makeNotes"><Sparkles :size="18" />Make notes</button></div>
    </template>

    <template v-else-if="tab === 'cards'">
      <div class="row wrap">
        <Link v-if="due" :to="`/study?set=${set.id}`" class="btn main">Study {{ plural(Math.min(due, 300), "card") }}</Link>
        <Link v-if="set.cards.length" :to="`/study?set=${set.id}&all=1`" class="btn" title="Every card, without changing when it comes back">Go through all</Link>
        <button class="btn" :class="{ main: !set.cards.length }" :disabled="!!working" @click="makeCards"><component :is="working === 'cards' ? LoaderCircle : Sparkles" :size="18" :class="{ spin: working === 'cards' }" />{{ working === "cards" ? "Making cards" : set.cards.length ? "Make more" : "Make flashcards" }}</button>
        <Link :to="`/new?cards&set=${set.id}`" class="btn quiet"><FileUp :size="18" />Import</Link>
        <button class="btn quiet" @click="card = { id: 0, front: '', back: '' }"><Plus :size="18" />Add one</button>
      </div>
      <div v-if="set.cards.length > 1" class="row wrap ways"><Link v-for="[id, icon, name, hint] in WAYS" :key="id" :to="`${base}/${id}`"><component :is="icon" :size="20" /><span><strong>{{ name }}</strong><span class="soft small">{{ hint }}</span></span></Link></div>
      <p v-if="!set.cards.length" class="soft" style="margin-top: 18px">Flashcards come back just before you'd forget them, so a few minutes a day is enough.</p>
      <ul v-else class="cardlist">
        <li v-for="k in set.cards" :key="k.id"><div class="notes small-md" style="font-weight: 600" v-html="mdInline(k.front)" /><div class="notes small-md" v-html="mdInline(k.back)" /><button class="btn quiet small" aria-label="Edit card" @click="card = { ...k }"><Pencil :size="16" /></button></li>
      </ul>
    </template>

    <Listen v-else-if="tab === 'listen' && set.can_listen" :set="set" :reload="load" />
    <Quiz v-else-if="tab === 'quiz'" :set="set" :reload="load" :busy="working === 'quiz'" />

    <template v-else-if="tab === 'ask'">
      <div class="msgs">
        <div v-if="!set.messages.length" class="stack"><p class="soft">Ask about anything in this set.</p><div class="row wrap"><button v-for="i in IDEAS" :key="i" class="btn small" style="white-space: normal; text-align: left" @click="send(i)">{{ i }}</button></div></div>
        <template v-for="(m, i) in set.messages" :key="i"><div v-if="m.role === 'user'" class="msg user">{{ m.content }}</div><div v-else class="notes small-md" v-html="md(m.content)" /></template>
        <div v-if="working === 'chat'" class="notes small-md" v-html="reply ? md(reply) : '<p>…</p>'" />
        <span ref="end" style="scroll-margin-bottom: 170px" />
      </div>
      <form class="ask" @submit.prevent="send()">
        <textarea v-model="question" class="field grow" rows="1" placeholder="Ask a question" aria-label="Ask a question" @keydown.enter.exact.prevent="send()" />
        <button class="btn main" :disabled="!!working || !question.trim()">Ask</button>
        <button v-if="set.messages.length" type="button" class="btn quiet" aria-label="Clear chat" @click="clearChat"><Trash2 :size="18" /></button>
      </form>
    </template>

    <template v-else>
      <div class="row wrap" style="margin-bottom: 18px"><Link :to="`/new?file&set=${set.id}`" class="btn"><Plus :size="18" />Add to this set</Link><span class="soft small">Slides, a chapter, another recording</span></div>
      <ul v-if="set.sources.length > 1" class="sourcelist">
        <li v-for="s in set.sources" :key="s.id" :class="{ on: open === s.id }"><button class="grow clip" :aria-pressed="open === s.id" @click="show(open === s.id ? 0 : s.id)">{{ called(s) }}<span class="soft small">{{ KIND[s.kind] }}</span></button><button class="btn quiet small" :aria-label="`Take out ${called(s)}`" @click="drop(s)"><Trash2 :size="16" /></button></li>
      </ul>
      <div v-if="source === null" :key="open" :ref="() => { if (source === null) loadSource(); }" class="soft">Loading…</div>
      <div v-else class="notes" style="white-space: pre-wrap; font-size: 16px">{{ source }}</div>
    </template>

    <Modal v-if="sharing" @close="sharing = false">
      <h2>Share this set</h2>
      <p class="soft">Anyone with the link can read the notes and flip through the cards. They can save a copy to their own Notefinch. They can't see your chat or the original.</p>
      <div class="stack" style="margin-top: 18px">
        <template v-if="set.share_url"><input class="field" readonly :value="set.share_url" aria-label="Link" @focus="($event.target as HTMLInputElement).select()" /><div class="row"><button class="btn main" @click="copy(set!.share_url!, 'Link copied.')">Copy link</button><button class="btn" @click="share(false)">Turn off</button></div></template>
        <button v-else class="btn main" @click="share(true)">Make a link</button>
      </div>
    </Modal>
    <Modal v-if="card" @close="card = null">
      <form class="stack" @submit.prevent="saveCard">
        <h2>{{ card.id ? "Edit card" : "Add a card" }}</h2>
        <div><label class="lab" for="kf">Front</label><textarea id="kf" v-model="card.front" class="field" rows="3" required /></div>
        <div><label class="lab" for="kb">Back</label><textarea id="kb" v-model="card.back" class="field" rows="3" required /></div>
        <div class="row"><button class="btn main">Save</button><button type="button" class="btn" @click="card = null">Cancel</button><span class="grow" /><button v-if="card.id" type="button" class="btn bad" @click="dropCard">Delete</button></div>
      </form>
    </Modal>
  </template>
</template>
