<script setup lang="ts">
import { computed, ref } from "vue";
import { ChevronRight, ClipboardPaste, FileUp, ImagePlus, Mic, Pencil, Trash2, Youtube } from "lucide-vue-next";
import { api } from "../lib/api";
import { daysUntil, go, KIND, plural, say, state } from "../lib/store";
import CourseForm from "../parts/CourseForm.vue";
import Link from "../parts/Link.vue";

const p = defineProps<{ course: number }>();
const me = computed(() => state.me);
const course = computed(() => me.value?.courses.find((c) => c.id === p.course));
const sets = computed(() => (me.value?.sets ?? []).filter((s) => !p.course || s.course_id === p.course));
const due = computed(() => sets.value.reduce((n, s) => n + s.due, 0));
const fresh = computed(() => Math.min(me.value?.new_left ?? 0, sets.value.reduce((n, s) => n + s.fresh, 0)));
const exams = computed(() => (me.value?.courses ?? []).filter((c) => !p.course || c.id === p.course).map((c) => ({ ...c, days: daysUntil(c.exam_date) })).filter((c) => c.days !== null && c.days >= 0).sort((a, b) => a.days! - b.days!));
const when = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);
const hello = (() => { const h = new Date().getHours(); return h < 5 ? "Still up" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; })();
const q = computed(() => (p.course ? `?course=${p.course}` : ""));
const courseOf = (id: number | null) => me.value?.courses.find((c) => c.id === id);
const editing = ref(false);
async function remove() {
  if (!confirm(`Delete the course “${course.value!.name}”? Its sets stay.`)) return;
  try { await api.del(`/api/courses/${p.course}`); go("/"); } catch (e) { say(e); }
}
</script>
<template>
  <template v-if="me">
    <div class="row">
      <h1 class="grow">{{ p.course ? course?.name ?? "Course" : `${hello}, ${me.user.name.split(" ")[0]}` }}</h1>
      <template v-if="course"><button class="btn quiet" aria-label="Edit course" @click="editing = true"><Pencil :size="18" /></button><button class="btn quiet" aria-label="Delete course" @click="remove"><Trash2 :size="18" /></button></template>
    </div>
    <p v-if="exams.length" class="soft" style="margin-top: 8px"><span v-for="(c, i) in exams.slice(0, 3)" :key="c.id">{{ i ? " · " : "" }}{{ p.course ? "Exam" : `${c.name} exam` }} <b style="color: var(--ink)">{{ when(c.days!) }}</b></span></p>

    <div v-if="due || fresh" class="today">
      <div class="grow">
        <h2>{{ due ? `${plural(due, "card")} to review` : `${plural(fresh, "new card")} to learn` }}</h2>
        <p>{{ due ? (fresh ? `Plus up to ${plural(fresh, "new card")}. ` : "") + "You're about to forget these, so now's the best time." : "A few minutes now saves an hour before the exam." }}</p>
      </div>
      <Link :to="`/study${q}`" class="btn">Study now</Link>
    </div>
    <div v-else-if="sets.some((s) => s.cards)" class="today done"><div class="grow"><h2>All caught up</h2><p class="soft">Nothing's due right now.{{ me.streak > 1 ? ` You've studied ${me.streak} days in a row.` : "" }}</p></div></div>

    <div class="adds">
      <Link to="/record" class="add"><Mic />Record a lecture</Link>
      <Link :to="`/new?file${p.course ? `&course=${p.course}` : ''}`" class="add"><FileUp />Add a file</Link>
      <Link :to="`/new?youtube${p.course ? `&course=${p.course}` : ''}`" class="add"><Youtube />YouTube link</Link>
      <Link :to="`/new?photo${p.course ? `&course=${p.course}` : ''}`" class="add"><ImagePlus />Photos of notes</Link>
      <Link :to="`/new?text${p.course ? `&course=${p.course}` : ''}`" class="add"><ClipboardPaste />Paste text</Link>
    </div>

    <div class="row"><h2 class="grow">{{ p.course ? "Sets" : "Your sets" }}</h2><span v-if="me.streak && !p.course" class="soft small">{{ plural(me.streak, "day") }} in a row · {{ plural(me.reviewed_today, "card") }} today</span></div>
    <ul v-if="sets.length" class="sets">
      <li v-for="s in sets" :key="s.id">
        <Link :to="`/set/${s.id}`">
          <span class="dot" :class="courseOf(s.course_id) ? `c-${courseOf(s.course_id)!.color}` : ''" />
          <span class="grow"><strong class="clip">{{ s.title }}</strong><span class="soft small">{{ [!p.course && courseOf(s.course_id)?.name, KIND[s.source_kind], s.cards ? plural(s.cards, "card") : ""].filter(Boolean).join(" · ") }}</span></span>
          <span v-if="s.due" class="count">{{ s.due }} due</span>
          <ChevronRight :size="18" class="soft" />
        </Link>
      </li>
    </ul>
    <div v-else class="empty"><p>{{ p.course ? "No sets in this course yet." : "Nothing here yet. Add a lecture, a chapter or a video, and Notefinch makes the notes." }}</p></div>
    <CourseForm v-if="editing && course" :course="course" @close="editing = false" @saved="editing = false; state.version++" />
  </template>
</template>
