<script setup lang="ts">
import { computed, onUnmounted, ref } from "vue";
import { ClipboardPaste, FileUp, ImagePlus, Layers, LoaderCircle, Mic, Youtube } from "lucide-vue-next";
import { api } from "../lib/api";
import type { Pair } from "../lib/cards";
import { ACCEPT, isPicture, isSound, readDocument, readImages } from "../lib/read";
import { LANGUAGES, speech, spoken, transcribeFile } from "../lib/speech";
import { go, plural, say, state, toast } from "../lib/store";
import ImportCards from "../parts/ImportCards.vue";
import Link from "../parts/Link.vue";

type Mode = "file" | "youtube" | "photo" | "text" | "cards";
/** One thing to study from. */
type Source = { kind: string; name?: string; url?: string; title?: string; text: string };
const params = computed(() => new URLSearchParams(state.query));
const mode = computed<Mode>(() => (["youtube", "photo", "text", "cards"] as const).find((m) => params.value.has(m)) ?? "file");
/** The set this is being added to, if it's one that's already there. */
const into = computed(() => Number(params.value.get("set")) || 0);
const intoTitle = computed(() => state.me?.sets.find((s) => s.id === into.value)?.title ?? "your set");
const at = (m: string) => `/new?${m}${into.value ? `&set=${into.value}` : ""}`;
const course = ref<number | null>(Number(params.value.get("course")) || null);
const text = ref(""), url = ref(""), over = ref(false), lang = ref(spoken.get());
const work = ref<{ message: string; part: number } | null>(null);
let stopped = false;
onUnmounted(() => { stopped = true; });

/** Which of several files it's on. */
let which = "";
const progress = (message: string, part = 0) => { work.value = { message: which + message, part }; };
const bare = (name: string) => name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();

async function finish(list: Source[], problem = "") {
  which = "";
  progress("Saving", 1);
  let id = into.value, rest = list;
  if (!id) {
    id = (await api.post("/api/sets", { ...list[0], course_id: course.value })).id;
    rest = list.slice(1);
  }
  let added = list.length - rest.length;
  for (const s of rest) { try { await api.post(`/api/sets/${id}/sources`, s); added++; } catch (e: any) { problem = e.message; if (!added) throw e; } }
  if (problem) toast(`${added === 1 ? "One is in" : `${added} are in`}, but not everything. ${problem}`);
  if (!stopped) go(into.value ? `/set/${id}` : `/set/${id}?fresh`);
}
async function run(fn: () => Promise<void>) {
  if (work.value) return;
  stopped = false;
  which = "";
  progress("Starting");
  try { await fn(); } catch (e) { if (!stopped) say(e); }
  work.value = null;
}

async function readOne(f: File): Promise<Source> {
  if (isSound(f)) {
    if (f.size > 800_000_000) throw new Error("That recording is over 800 MB. Try just its sound, as an MP3 or M4A.");
    progress("Getting the speech reader ready");
    const t = await transcribeFile(f, lang.value, (part) => progress("Listening", part), () => stopped);
    if (t.length < 40) throw new Error("Notefinch couldn't hear any talking in that.");
    return { kind: "audio", name: f.name, title: bare(f.name), text: t };
  }
  const d = await readDocument(f, progress);
  if (d.text.trim().length < 40) throw new Error("There wasn't any text in that file.");
  return { kind: d.kind, name: f.name, title: bare(f.name), text: d.text };
}
const files = (list: FileList | null | undefined) => run(async () => {
  const all = [...(list ?? [])], pictures = all.filter(isPicture), others = all.filter((f) => !isPicture(f));
  if (!all.length) return;
  if (pictures.length > 20) throw new Error("Add up to 20 pictures at a time.");
  if (others.length > 10) throw new Error("Add up to 10 files at a time.");
  const jobs = [...others.map((f) => ({ name: f.name, read: () => readOne(f) })), ...(pictures.length ? [{ name: "The pictures", read: async () => ({ kind: "photo", name: pictures[0].name, title: all.length === pictures.length ? "" : bare(pictures[0].name), text: await readImages(pictures, progress) }) }] : [])];
  const read: Source[] = [];
  let problem = "";
  for (const [i, j] of jobs.entries()) {
    if (stopped) return;
    which = jobs.length > 1 ? `File ${i + 1} of ${jobs.length}: ` : "";
    // One bad file out of several doesn't lose the rest.
    try {
      const r = await j.read();
      if (r.text.trim().length < 40) throw new Error("There wasn't any text to read.");
      read.push(r);
    } catch (e: any) { if (jobs.length === 1) throw e; problem = `${j.name}: ${e.message}`; }
  }
  if (!read.length) throw new Error(problem);
  await finish(read, problem);
});
async function cards(list: Pair[], name: string) {
  await run(async () => {
    progress(`Adding ${plural(list.length, "card")}`, 0.3);
    if (into.value) { await api.post(`/api/sets/${into.value}/cards/import`, { cards: list }); return go(`/set/${into.value}/cards`); }
    const groups = Array.from({ length: Math.ceil(list.length / 1000) }, (_, i) => list.slice(i * 1000, (i + 1) * 1000));
    let id = 0;
    for (const [i, g] of groups.entries()) {
      progress(`Adding ${plural(list.length, "card")}`, (i + 1) / (groups.length + 1));
      const r = await api.post("/api/sets", { kind: "cards", title: groups.length > 1 ? `${name} ${i + 1}` : name, cards: g, course_id: course.value });
      id ||= r.id;
    }
    state.version++;
    go(groups.length > 1 ? "/" : `/set/${id}/cards`);
  });
}
const youtube = () => run(async () => {
  progress("Getting the video's words");
  const r = await api.post("/api/youtube", { url: url.value });
  await finish([{ kind: "youtube", name: r.title, url: r.url, title: r.title, text: r.text }]);
});
const paste = () => run(() => finish([{ kind: "text", text: text.value }]));
const setLang = () => spoken.set(lang.value);
const MODES = [["file", "File", FileUp], ["youtube", "YouTube", Youtube], ["photo", "Photos", ImagePlus], ["text", "Text", ClipboardPaste], ["cards", "Flashcards", Layers]] as const;
</script>
<template>
  <h1>{{ into ? "Add to this set" : "New set" }}</h1>
  <p v-if="into" class="soft clip" style="margin-top: 6px"><Link :to="`/set/${into}`">{{ intoTitle }}</Link></p>
  <div v-if="work" class="box" style="padding: 30px; margin-top: 24px" role="status">
    <div class="row"><LoaderCircle class="spin" /><strong class="grow">{{ work.message.endsWith("Getting the speech reader ready") && speech.status === "loading" && speech.progress > 0.01 && speech.progress < 1 ? "Downloading the speech reader (once, about 80 MB)" : work.message }}</strong><span class="soft">{{ work.part && work.part < 1 ? `${Math.round(work.part * 100)}%` : "" }}</span></div>
    <div class="bar" style="margin-top: 16px"><i :style="{ width: `${Math.max(3, (work.message.endsWith('Getting the speech reader ready') ? speech.progress : work.part) * 100)}%` }" /></div>
    <p v-if="work.message.endsWith('Listening')" class="soft small" style="margin-top: 12px">This happens on your device, so keep this page open.</p>
  </div>
  <template v-else>
    <div class="tabs"><Link v-for="[id, name, icon] in MODES" :key="id" :to="at(id)" :class="{ on: mode === id }"><span class="row" style="gap: 8px; color: inherit; margin: 0; font-weight: 600"><component :is="icon" :size="17" />{{ name }}</span></Link></div>
    <div class="stack">
      <label v-if="mode === 'file' || mode === 'photo'" class="drop" :class="{ over }" style="display: block; cursor: pointer" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="over = false; files($event.dataTransfer?.files)">
        <component :is="mode === 'photo' ? ImagePlus : FileUp" :size="34" />
        <p style="font-weight: 600; margin-top: 12px">{{ mode === "photo" ? "Choose or take photos" : "Choose files, or drop them here" }}</p>
        <p class="soft small" style="margin-top: 4px">{{ mode === "photo" ? "Handwritten notes, a whiteboard, textbook pages. Up to 20." : into ? "Slides, a chapter, a recording: it all goes in one set" : "PDF, Word, PowerPoint, text, or a recording or video. Pick several and they go in one set." }}</p>
        <input class="sr" type="file" :accept="mode === 'photo' ? 'image/*' : ACCEPT" multiple @change="files(($event.target as HTMLInputElement).files); ($event.target as HTMLInputElement).value = ''" />
      </label>
      <form v-else-if="mode === 'youtube'" class="stack" @submit.prevent="youtube">
        <div><label class="lab" for="yt">Link to the video</label><input id="yt" v-model="url" class="field" inputmode="url" placeholder="https://www.youtube.com/watch?v=…" autofocus required /></div>
        <p class="soft small">The video needs captions. Most lectures have them.</p>
        <button class="btn main">{{ into ? "Add it" : "Make notes" }}</button>
      </form>
      <form v-else-if="mode === 'text'" class="stack" @submit.prevent="paste">
        <div><label class="lab" for="tx">Your text</label><textarea id="tx" v-model="text" class="field" rows="12" placeholder="Paste a chapter, an article, or your own rough notes" autofocus /></div>
        <button class="btn main" :disabled="text.trim().length < 40">{{ into ? "Add it" : "Make notes" }}</button>
      </form>
      <ImportCards v-else :into="into ? intoTitle : undefined" @cards="cards">
        <div v-if="state.me?.courses.length && !into" style="max-width: 240px"><label class="lab" for="cc">Course</label><select id="cc" v-model="course" class="field"><option :value="null">None</option><option v-for="c in state.me.courses" :key="c.id" :value="c.id">{{ c.name }}</option></select></div>
      </ImportCards>
      <div v-if="mode !== 'cards'" class="row wrap" style="gap: 16px">
        <div v-if="state.me?.courses.length && !into" style="min-width: 200px"><label class="lab" for="co">Course</label><select id="co" v-model="course" class="field"><option :value="null">None</option><option v-for="c in state.me.courses" :key="c.id" :value="c.id">{{ c.name }}</option></select></div>
        <div v-if="mode === 'file'" style="min-width: 200px"><label class="lab" for="la">Language of recordings</label><select id="la" v-model="lang" class="field" @change="setLang"><option v-for="(n, k) in LANGUAGES" :key="k" :value="k">{{ n }}</option></select></div>
      </div>
      <p v-if="mode !== 'cards'" class="soft small row"><Mic :size="16" /><span>Going to class? <Link :to="into ? `/record?set=${into}` : '/record'">Record it live</Link> instead.</span></p>
    </div>
  </template>
</template>
