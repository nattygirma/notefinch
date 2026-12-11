<script setup lang="ts">
import { onMounted, ref } from "vue";
import { BookmarkPlus, ChevronLeft, ChevronRight } from "lucide-vue-next";
import { api } from "../lib/api";
import { md } from "../lib/md";
import { saveLink } from "../lib/share";
import Flip from "../parts/Flip.vue";
const p = defineProps<{ token: string }>();
const set = ref<{ title: string; notes: string; cards: { front: string; back: string }[] } | null>(null), missing = ref(false), i = ref(0), on = ref(false), tab = ref("notes");
onMounted(async () => {
  try { set.value = await api.get(`/public/${encodeURIComponent(p.token)}`); document.title = `${set.value!.title} · Notefinch`; if (!set.value!.notes) tab.value = "cards"; } catch { missing.value = true; }
});
const step = (n: number) => { on.value = false; i.value = (i.value + n + set.value!.cards.length) % set.value!.cards.length; };
</script>
<template>
  <main class="page" style="max-width: 820px">
    <div v-if="missing" class="empty"><p>This link has been turned off.</p></div>
    <template v-else-if="set">
      <div class="brand" style="padding: 0 0 22px"><img src="/icon.svg" alt="" />Notefinch</div>
      <div class="row wrap" style="justify-content: space-between; gap: 14px"><h1>{{ set.title }}</h1><a v-if="set.notes || set.cards.length" class="btn main" :href="saveLink()"><BookmarkPlus :size="18" />Save to my Notefinch</a></div>
      <div v-if="set.notes && set.cards.length" class="tabs"><a href="#notes" :class="{ on: tab === 'notes' }" @click.prevent="tab = 'notes'">Notes</a><a href="#cards" :class="{ on: tab === 'cards' }" @click.prevent="tab = 'cards'">Flashcards<span>{{ set.cards.length }}</span></a></div>
      <div v-if="tab === 'notes'" class="notes" style="margin-top: 22px" v-html="md(set.notes)" />
      <template v-else-if="set.cards.length"><div style="display: grid"><Flip :key="i" :front="set.cards[i].front" :back="set.cards[i].back" :on="on" @flip="on = !on" /></div><div class="row" style="justify-content: center"><button class="btn" aria-label="Previous card" @click="step(-1)"><ChevronLeft /></button><span class="soft">{{ i + 1 }} of {{ set.cards.length }}</span><button class="btn" aria-label="Next card" @click="step(1)"><ChevronRight /></button></div></template>
    </template>
  </main>
</template>
