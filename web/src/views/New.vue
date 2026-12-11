<script setup lang="ts">
import { computed, onUnmounted, ref } from "vue";
import { ClipboardPaste, FileUp, ImagePlus, LoaderCircle, Mic, Youtube } from "lucide-vue-next";
import { api } from "../lib/api";
import { ACCEPT, isPicture, isSound, readDocument, readImages } from "../lib/read";
import { LANGUAGES, speech, spoken, transcribeFile } from "../lib/speech";
import { go, say, state } from "../lib/store";
import Link from "../parts/Link.vue";

type Mode = "file" | "youtube" | "photo" | "text";
const params = computed(() => new URLSearchParams(state.query));
const mode = computed<Mode>(() => (["youtube", "photo", "text"] as const).find((m) => params.value.has(m)) ?? "file");
const course = ref<number | null>(Number(params.value.get("course")) || null);
const text = ref(""), url = ref(""), over = ref(false), lang = ref(spoken.get());
const work = ref<{ message: string; part: number } | null>(null);
let stopped = false;
onUnmounted(() => { stopped = true; });

const progress = (message: string, part = 0) => { work.value = { message, part }; };
const bare = (name: string) => name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();

async function finish(b: Record<string, unknown>) {
  progress("Saving", 1);
  const { id } = await api.post("/api/sets", { ...b, course_id: course.value });
  if (!stopped) go(`/set/${id}?fresh`);
}
async function run(fn: () => Promise<void>) {
  if (work.value) return;
  stopped = false;
  progress("Starting");
  try { await fn(); } catch (e) { if (!stopped) say(e); }
  work.value = null;
}

const files = (list: FileList | null | undefined) => run(async () => {
  const all = [...(list ?? [])];
  if (!all.length) return;
  if (all.every(isPicture)) {
    if (all.length > 20) throw new Error("Add up to 20 pictures at a time.");
    return finish({ kind: "photo", name: all[0].name, text: await readImages(all, progress) });
  }
  if (all.length > 1) throw new Error("Add one file at a time. (Pictures can go in together.)");
  const f = all[0];
  if (isSound(f)) {
    if (f.size > 800_000_000) throw new Error("That recording is over 800 MB. Try just its sound, as an MP3 or M4A.");
    progress("Getting the speech reader ready");
    const t = await transcribeFile(f, lang.value, (part) => progress("Listening", part), () => stopped);
    if (t.length < 40) throw new Error("Notefinch couldn't hear any talking in that.");
    return finish({ kind: "audio", name: f.name, title: bare(f.name), text: t });
  }
  const d = await readDocument(f, progress);
  if (d.text.trim().length < 40) throw new Error("There wasn't any text in that file.");
  await finish({ kind: d.kind, name: f.name, title: bare(f.name), text: d.text });
});
const youtube = () => run(async () => {
  progress("Getting the video's words");
  const r = await api.post("/api/youtube", { url: url.value });
  await finish({ kind: "youtube", url: r.url, title: r.title, text: r.text });
});
const paste = () => run(() => finish({ kind: "text", text: text.value }));
const setLang = () => spoken.set(lang.value);
const MODES = [["file", "File", FileUp], ["youtube", "YouTube", Youtube], ["photo", "Photos", ImagePlus], ["text", "Text", ClipboardPaste]] as const;
</script>
<template>
  <h1>New set</h1>
  <div v-if="work" class="box" style="padding: 30px; margin-top: 24px" role="status">
    <div class="row"><LoaderCircle class="spin" /><strong class="grow">{{ work.message === "Getting the speech reader ready" && speech.status === "loading" && speech.progress > 0.01 && speech.progress < 1 ? "Downloading the speech reader (once, about 80 MB)" : work.message }}</strong><span class="soft">{{ work.part && work.part < 1 ? `${Math.round(work.part * 100)}%` : "" }}</span></div>
    <div class="bar" style="margin-top: 16px"><i :style="{ width: `${Math.max(3, (work.message.startsWith('Getting the speech') ? speech.progress : work.part) * 100)}%` }" /></div>
    <p v-if="work.message === 'Listening'" class="soft small" style="margin-top: 12px">This happens on your device, so keep this page open.</p>
  </div>
  <template v-else>
    <div class="tabs"><Link v-for="[id, name, icon] in MODES" :key="id" :to="`/new?${id}`" :class="{ on: mode === id }"><span class="row" style="gap: 8px; color: inherit; margin: 0; font-weight: 600"><component :is="icon" :size="17" />{{ name }}</span></Link></div>
    <div class="stack">
      <label v-if="mode === 'file' || mode === 'photo'" class="drop" :class="{ over }" style="display: block; cursor: pointer" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="over = false; files($event.dataTransfer?.files)">
        <component :is="mode === 'photo' ? ImagePlus : FileUp" :size="34" />
        <p style="font-weight: 600; margin-top: 12px">{{ mode === "photo" ? "Choose or take photos" : "Choose a file, or drop it here" }}</p>
        <p class="soft small" style="margin-top: 4px">{{ mode === "photo" ? "Handwritten notes, a whiteboard, textbook pages. Up to 20." : "PDF, Word, PowerPoint, text, or a recording or video" }}</p>
        <input class="sr" type="file" :accept="mode === 'photo' ? 'image/*' : ACCEPT" multiple @change="files(($event.target as HTMLInputElement).files); ($event.target as HTMLInputElement).value = ''" />
      </label>
      <form v-else-if="mode === 'youtube'" class="stack" @submit.prevent="youtube">
        <div><label class="lab" for="yt">Link to the video</label><input id="yt" v-model="url" class="field" inputmode="url" placeholder="https://www.youtube.com/watch?v=…" autofocus required /></div>
        <p class="soft small">The video needs captions. Most lectures have them.</p>
        <button class="btn main">Make notes</button>
      </form>
      <form v-else class="stack" @submit.prevent="paste">
        <div><label class="lab" for="tx">Your text</label><textarea id="tx" v-model="text" class="field" rows="12" placeholder="Paste a chapter, an article, or your own rough notes" autofocus /></div>
        <button class="btn main" :disabled="text.trim().length < 40">Make notes</button>
      </form>
      <div class="row wrap" style="gap: 16px">
        <div v-if="state.me?.courses.length" style="min-width: 200px"><label class="lab" for="co">Course</label><select id="co" v-model="course" class="field"><option :value="null">None</option><option v-for="c in state.me.courses" :key="c.id" :value="c.id">{{ c.name }}</option></select></div>
        <div v-if="mode === 'file'" style="min-width: 200px"><label class="lab" for="la">Language of recordings</label><select id="la" v-model="lang" class="field" @change="setLang"><option v-for="(n, k) in LANGUAGES" :key="k" :value="k">{{ n }}</option></select></div>
      </div>
      <p class="soft small row"><Mic :size="16" /><span>Going to class? <Link to="/record">Record it live</Link> instead.</span></p>
    </div>
  </template>
</template>
