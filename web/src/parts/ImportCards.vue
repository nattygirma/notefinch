<script setup lang="ts">
import { computed, ref } from "vue";
import { ArrowLeftRight, FileUp } from "lucide-vue-next";
import { parseCards, type Pair } from "../lib/cards";
import { mdInline } from "../lib/md";
import { plural, say, toast } from "../lib/store";

/** Where they're going, when it's a set that's already there. */
const p = defineProps<{ into?: string }>();
const emit = defineEmits<{ cards: [cards: Pair[], name: string] }>();
const text = ref(""), name = ref(""), over = ref(false), busy = ref(false), swapped = ref(false), pictures = ref(0);
const read = ref<Pair[] | null>(null);
const found = computed(() => { const list = read.value ?? parseCards(text.value); return swapped.value ? list.map((k) => ({ front: k.back, back: k.front })) : list; });
/** More than this is too much to bring in at once. */
const MOST = 5000;

async function file(f: File | undefined) {
  if (!f) return;
  busy.value = true;
  try {
    let list: Pair[];
    pictures.value = 0;
    if (/\.(apkg|colpkg)$/i.test(f.name)) { const r = await (await import("../lib/anki")).readAnki(f); list = r.cards; pictures.value = r.pictures; }
    else if (f.size > 20_000_000) throw new Error("That file is over 20 MB.");
    else list = parseCards(await f.text(), /\.csv$/i.test(f.name) ? "csv" : "paste");
    if (!list.length) throw new Error("No flashcards found in that file.");
    if (list.length > MOST) { toast(`That's ${list.length.toLocaleString()} cards. The first ${MOST.toLocaleString()} are here.`); list = list.slice(0, MOST); }
    read.value = list;
    name.value ||= f.name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
  } catch (e) { say(e); }
  busy.value = false;
}
const clear = () => { read.value = null; text.value = ""; swapped.value = false; };
</script>
<template>
  <form class="stack" @submit.prevent="emit('cards', found.slice(0, MOST), name.trim())">
    <template v-if="!read">
      <label class="drop" :class="{ over }" style="display: block; cursor: pointer; padding: 28px 20px" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="over = false; file($event.dataTransfer?.files[0])">
        <FileUp :size="30" />
        <p style="font-weight: 600; margin-top: 10px">{{ busy ? "Opening the deck" : "Choose an Anki deck or a CSV file" }}</p>
        <p class="soft small" style="margin-top: 4px">In Anki: File, Export, then “Anki Deck Package”</p>
        <input class="sr" type="file" accept=".apkg,.colpkg,.csv,.tsv,.txt" @change="file(($event.target as HTMLInputElement).files?.[0]); ($event.target as HTMLInputElement).value = ''" />
      </label>
      <div>
        <label class="lab" for="ic">Or paste from Quizlet</label>
        <textarea id="ic" v-model="text" class="field" rows="7" placeholder="mitosis	when one cell splits into two" />
        <p class="soft small" style="margin-top: 6px">On Quizlet, open your set, choose ••• and Export, then Copy text. One card on each line works too.</p>
      </div>
    </template>
    <template v-if="found.length">
      <div class="row wrap"><h2 class="grow">{{ plural(found.length, "card") }} found</h2><button type="button" class="btn small" @click="swapped = !swapped"><ArrowLeftRight :size="16" />Swap sides</button><button type="button" class="btn quiet small" @click="clear">Start over</button></div>
      <p v-if="pictures" class="note">{{ plural(pictures, "note") }} had pictures, which can't come along. Cards that were only a picture are left out.</p>
      <ul class="cardlist" style="margin-top: 10px"><li v-for="(k, i) in found.slice(0, 5)" :key="i"><div class="notes small-md" style="font-weight: 600" v-html="mdInline(k.front)" /><div class="notes small-md" v-html="mdInline(k.back)" /></li></ul>
      <p v-if="found.length > 5" class="soft small">And {{ (found.length - 5).toLocaleString() }} more.</p>
      <div v-if="!p.into"><label class="lab" for="in">Name of the set</label><input id="in" v-model="name" class="field" maxlength="150" required placeholder="Spanish verbs" /></div>
      <slot />
      <button class="btn main">Add {{ plural(Math.min(found.length, MOST), "card") }}</button>
      <p v-if="found.length > 1000" class="soft small">A set holds 1,000 cards, so these go into {{ Math.ceil(Math.min(found.length, MOST) / 1000) }} sets.</p>
    </template>
    <p v-else-if="text.trim()" class="note">No cards found yet. Put a tab, a comma or a dash between the two sides of each card.</p>
  </form>
</template>
