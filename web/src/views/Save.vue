<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { BookmarkPlus, LoaderCircle } from "lucide-vue-next";
import { api } from "../lib/api";
import { md, mdInline } from "../lib/md";
import { readShared, type Shared } from "../lib/share";
import { go, plural, say, state, toast } from "../lib/store";
import Link from "../parts/Link.vue";

const set = ref<Shared | null>(null), missing = ref(false), saving = ref(false), course = ref<number | null>(null);
const from = new URLSearchParams(state.query).get("from") ?? "";
onMounted(async () => { set.value = await readShared(from); missing.value = !set.value || (!set.value.notes && !set.value.cards.length); });
const has = computed(() => [set.value?.notes ? "notes" : "", set.value?.cards.length ? plural(set.value.cards.length, "flashcard") : ""].filter(Boolean).join(" and "));
async function save() {
  if (saving.value) return;
  saving.value = true;
  try {
    const { id } = await api.post("/api/sets", { kind: "shared", title: set.value!.title, notes: set.value!.notes, cards: set.value!.cards, course_id: course.value });
    toast("Saved. It's yours to change.");
    go(set.value!.notes ? `/set/${id}` : `/set/${id}/cards`);
  } catch (e) { say(e); saving.value = false; }
}
</script>
<template>
  <div v-if="missing" class="empty"><p>That link doesn't work any more. Ask for a new one.</p><Link to="/" class="btn">Go home</Link></div>
  <p v-else-if="!set" class="row soft" role="status"><LoaderCircle :size="18" class="spin" />Getting the set</p>
  <div v-else class="stack">
    <p class="soft">A friend shared this with you</p>
    <h1 style="margin-top: 4px">{{ set.title }}</h1>
    <p class="soft">Saving it puts the {{ has }} in your Notefinch. What you change or review stays yours.</p>
    <div class="row wrap" style="align-items: flex-end; gap: 16px">
      <div v-if="state.me?.courses.length" style="min-width: 190px"><label class="lab" for="sc">Course</label><select id="sc" v-model="course" class="field"><option :value="null">None</option><option v-for="c in state.me.courses" :key="c.id" :value="c.id">{{ c.name }}</option></select></div>
      <button class="btn main" :disabled="saving" style="min-height: 44px" @click="save"><BookmarkPlus :size="18" />Save a copy</button>
    </div>
    <div v-if="set.notes" class="box notes" style="padding: 22px; max-height: 340px; overflow: auto; margin-top: 24px" v-html="md(set.notes)" />
    <ul v-if="set.cards.length" class="cardlist"><li v-for="(k, i) in set.cards.slice(0, 8)" :key="i"><div class="notes small-md" style="font-weight: 600" v-html="mdInline(k.front)" /><div class="notes small-md" v-html="mdInline(k.back)" /></li></ul>
    <p v-if="set.cards.length > 8" class="soft small">And {{ plural(set.cards.length - 8, "more card") }}.</p>
  </div>
</template>
