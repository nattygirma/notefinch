<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { BookOpen, Download, House, Mic, Plus, Settings as Gear } from "lucide-vue-next";
import { api } from "./lib/api";
import { desktop, go, macApp, say, state, utcOffset, type Me } from "./lib/store";
import Link from "./parts/Link.vue";
import Modal from "./parts/Modal.vue";
import ModelMenu from "./parts/ModelMenu.vue";
import PlanModal from "./parts/PlanModal.vue";
import RunsOn from "./parts/RunsOn.vue";
import CourseForm from "./parts/CourseForm.vue";
import Home from "./views/Home.vue";
import New from "./views/New.vue";
import Practice from "./views/Practice.vue";
import Record from "./views/Record.vue";
import Save from "./views/Save.vue";
import SetView from "./views/SetView.vue";
import Study from "./views/Study.vue";
import Settings from "./views/Settings.vue";
import Shared from "./views/Shared.vue";

const at = computed(() => {
  const [, a = "", b = "", c = ""] = state.path.split("/");
  return { screen: a, id: b, tab: c };
});
const shared = computed(() => at.value.screen === "s");
const practice = computed(() => at.value.screen === "set" && ["learn", "match", "test"].includes(at.value.tab));
const adding = ref(false);

async function load() { try { state.me = await api.get<Me>(`/api/me?tz=${utcOffset()}`); } catch (e) { say(e); } }
// Counts and lists change with nearly every screen, so each one starts fresh.
watch(() => [state.path, state.version], () => { if (!shared.value) load(); }, { immediate: true });
watch(() => state.path, () => { document.title = "Notefinch"; });
desktop?.onToggle(() => { if (state.path !== "/record") go("/record?start"); });
const topUp = () => { if (state.topUp) location.href = state.topUp; };
</script>

<template>
  <div class="drag" />
  <Shared v-if="shared" :key="at.id" :token="at.id" />
  <Study v-else-if="at.screen === 'study'" :key="state.query" />
  <Practice v-else-if="practice" :key="state.path" :id="Number(at.id)" :way="at.tab" />
  <div v-else class="frame">
    <nav class="side" aria-label="Main">
      <Link to="/" class="brand"><img src="/icon.svg" alt="" />Notefinch</Link>
      <Link to="/new" class="btn main" style="margin-bottom: 14px"><Plus :size="18" />New set</Link>
      <Link to="/" class="nav" :class="{ on: at.screen === '' }"><House :size="18" />Home</Link>
      <Link to="/record" class="nav" :class="{ on: at.screen === 'record' }"><Mic :size="18" />Record</Link>
      <Link to="/study" class="nav"><BookOpen :size="18" />Study<span v-if="state.me?.due" class="count">{{ state.me.due }}</span></Link>
      <h3>Courses <button class="btn quiet" style="min-height: 28px; padding: 2px 6px" aria-label="Add a course" @click="adding = true"><Plus :size="16" /></button></h3>
      <Link v-for="c in state.me?.courses" :key="c.id" :to="`/course/${c.id}`" class="nav" :class="{ on: state.path === `/course/${c.id}` }"><span class="dot" :class="`c-${c.color}`" /><span class="clip">{{ c.name }}</span></Link>
      <button v-if="state.me && !state.me.courses.length" class="nav" @click="adding = true"><span class="dot" />Add your first course</button>
      <span class="grow" />
      <RunsOn />
      <ModelMenu />
      <!-- In its own tab: a download in this one would ask to lose a recording in progress. -->
      <a v-if="macApp" :href="macApp" target="_blank" rel="noopener" class="btn" style="margin: 8px 0" title="For Macs with an Apple chip"><Download :size="18" />Download desktop app</a>
      <Link to="/settings" class="nav" :class="{ on: at.screen === 'settings' }"><Gear :size="18" />Settings</Link>
    </nav>
    <main class="page">
      <New v-if="at.screen === 'new'" />
      <Save v-else-if="at.screen === 'save'" :key="state.query" />
      <Record v-else-if="at.screen === 'record'" />
      <SetView v-else-if="at.screen === 'set'" :key="at.id" :id="Number(at.id)" :tab="at.tab" />
      <Settings v-else-if="at.screen === 'settings'" :tab="at.id" />
      <Home v-else :key="state.path" :course="at.screen === 'course' ? Number(at.id) : 0" />
    </main>
    <nav class="tabbar" aria-label="Main">
      <Link to="/" :class="{ on: at.screen === '' }"><House :size="22" />Home</Link>
      <Link to="/study"><BookOpen :size="22" />Study<span v-if="state.me?.due" class="count">{{ state.me.due }}</span></Link>
      <Link to="/new" :class="{ on: at.screen === 'new' }"><Plus :size="22" />New</Link>
      <Link to="/record" :class="{ on: at.screen === 'record' }"><Mic :size="22" />Record</Link>
      <Link to="/settings" :class="{ on: at.screen === 'settings' }"><Gear :size="22" />Settings</Link>
    </nav>
  </div>
  <CourseForm v-if="adding" @close="adding = false" @saved="(id) => { adding = false; load(); go(`/course/${id}`); }" />
  <Modal v-if="state.topUp && !shared" @close="state.topUp = null">
    <h2>Your AI balance is empty</h2>
    <p class="soft">Notes, flashcards, quizzes and the tutor use a little AI, usually a cent or two a set. Your sets and flashcards keep working either way.<template v-if="desktop?.ai"> Or use your own Claude or ChatGPT plan: choose it in the sidebar.</template></p>
    <div class="row" style="margin-top: 20px; justify-content: flex-end"><button class="btn" @click="state.topUp = null">Not now</button><button class="btn main" @click="topUp">Add money</button></div>
  </Modal>
  <PlanModal />
  <div v-if="state.toast" class="toast" role="status">{{ state.toast }}</div>
</template>
