<script setup lang="ts">
import { onMounted, ref } from "vue";
import { api } from "../lib/api";
import { go, say, toast, type StudySet } from "../lib/store";
import Learn from "./Learn.vue";
import Match from "./Match.vue";
import Test from "./Test.vue";
const p = defineProps<{ id: number; way: string }>();
const set = ref<StudySet | null>(null);
onMounted(async () => {
  try {
    const s = await api.get<StudySet>(`/api/sets/${p.id}`);
    document.title = `${s.title} · Notefinch`;
    if (p.way !== "test" && s.cards.length < 2) { toast("Add a few flashcards first."); return go(`/set/${p.id}/cards`); }
    set.value = s;
  } catch (e) { say(e); go("/"); }
});
</script>
<template>
  <template v-if="set"><Learn v-if="way === 'learn'" :set="set" /><Match v-else-if="way === 'match'" :set="set" /><Test v-else :set="set" /></template>
</template>
