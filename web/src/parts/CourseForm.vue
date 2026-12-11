<script setup lang="ts">
import { ref } from "vue";
import { api } from "../lib/api";
import { say, type Course } from "../lib/store";
import Modal from "./Modal.vue";
const p = defineProps<{ course?: Course }>();
const emit = defineEmits<{ close: []; saved: [id: number] }>();
const COLORS = ["yellow", "blue", "green", "pink", "purple", "orange"];
const name = ref(p.course?.name ?? ""), color = ref(p.course?.color ?? COLORS[Math.floor(Math.random() * COLORS.length)]), exam = ref(p.course?.exam_date ?? "");
const saving = ref(false);
async function save() {
  saving.value = true;
  const b = { name: name.value, color: color.value, exam_date: exam.value || null };
  try {
    const id = p.course ? (await api.patch(`/api/courses/${p.course.id}`, b), p.course.id) : (await api.post("/api/courses", b)).id;
    emit("saved", id);
  } catch (e) { say(e); }
  saving.value = false;
}
</script>
<template>
  <Modal @close="emit('close')">
    <form class="stack" @submit.prevent="save">
      <h2>{{ course ? "Edit course" : "Add a course" }}</h2>
      <div><label class="lab" for="cn">Name</label><input id="cn" v-model="name" class="field" maxlength="80" placeholder="Biology 101" required autofocus /></div>
      <div><label class="lab" for="ce">Next exam <span class="soft">(optional)</span></label><input id="ce" v-model="exam" class="field" type="date" /><p class="soft small" style="margin-top: 6px">Flashcards are planned so each one comes back before this day.</p></div>
      <fieldset style="border: 0; padding: 0; margin-inline: 0"><legend class="lab">Color</legend><div class="row"><button v-for="c in COLORS" :key="c" type="button" class="btn small" :class="`c-${c}`" :aria-label="c" :aria-pressed="color === c" :style="color === c ? 'border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink)' : ''" @click="color = c"><span class="dot" /></button></div></fieldset>
      <div class="row" style="justify-content: flex-end"><button type="button" class="btn" @click="emit('close')">Cancel</button><button class="btn main" :disabled="saving || !name.trim()">{{ course ? "Save" : "Add course" }}</button></div>
    </form>
  </Modal>
</template>
