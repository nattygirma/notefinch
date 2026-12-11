<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { DEFAULT } from "../../../server/lib/voices";
import { api } from "../lib/api";
import { voice } from "../lib/player";
import { LANGUAGES, spoken } from "../lib/speech";
import { desktop, macApp, plural, say, state, toast } from "../lib/store";
import RunsOn from "../parts/RunsOn.vue";
import Link from "../parts/Link.vue";
import Mcp from "../parts/Mcp.vue";
import Voice from "../parts/Voice.vue";

const p = defineProps<{ tab: string }>();
const TABS = [["", "General"], ["ai", "AI"], ["mcp", "MCP"]] as const;
const lang = ref(spoken.get());

// ---- AI
type Ai = { enabled: boolean; model: string; effort: "low" | "medium" | "high"; default_model: string; can_change: boolean; used: { n: number; micros: number; waiting: number }; appkeep: { model: string | null; effort: string | null }; models: { id: string; name: string; images: boolean; times: number | null }[] };
const ai = ref<Ai | null>(null), failed = ref(false);
async function loadAi() { failed.value = false; try { ai.value = await api.get<Ai>("/api/settings/ai"); } catch (e) { failed.value = true; say(e); } }
async function change(b: Partial<Pick<Ai, "enabled" | "model" | "effort">>) {
  const was = { ...ai.value! };
  Object.assign(ai.value!, b);
  try { Object.assign(ai.value!, await api.put("/api/settings/ai", b)); toast("Saved."); } catch (e) { ai.value = was; say(e); }
}
const nameOf = (id: string) => ai.value?.models.find((m) => m.id === id)?.name ?? id;
const others = computed(() => ai.value?.models.filter((m) => m.id !== ai.value!.default_model) ?? []);
const spent = computed(() => {
  const u = ai.value?.used;
  if (!u?.n) return "Nothing in the last 30 days.";
  const cents = u.micros / 10_000;
  const sum = u.waiting === u.n ? "the price is still being worked out" : cents < 1 ? "under a cent" : cents < 100 ? `about ${Math.round(cents)}¢` : `about $${(cents / 100).toFixed(2)}`;
  return `${plural(u.n, "AI reply", "AI replies")} in the last 30 days: ${sum}.`;
});

const extra = (m: Ai["models"][number]) => [m.times && m.times > 1 ? `, costs about ${m.times} times more` : "", m.images ? "" : ", can't read photos"].join("");

// ---- voices
const SPEAKERS = [["read", "Read aloud"], ["a", "Lesson: explains"], ["b", "Lesson: asks"]] as const;
const voices = ref({ read: voice.get("read", DEFAULT.a), a: voice.get("a", DEFAULT.a), b: voice.get("b", DEFAULT.b) });
const pick = (who: "read" | "a" | "b", name: string) => { voices.value[who] = name; voice.set(who, name); };

watch(() => p.tab, (t) => { if (t === "ai") loadAi(); }, { immediate: true });
</script>
<template>
  <h1>Settings</h1>
  <div class="tabs"><Link v-for="[id, name] in TABS" :key="id" :to="id ? `/settings/${id}` : '/settings'" :class="{ on: tab === id }">{{ name }}</Link></div>

  <div v-if="tab === 'ai'" class="settings">
    <p v-if="!ai" class="soft">{{ failed ? "Couldn't load this." : "Loading…" }} <button v-if="failed" class="btn small" @click="loadAi">Try again</button></p>
    <template v-else>
      <section class="group"><h2 class="sr">AI</h2><div class="rows">
        <label class="set switch"><span class="name">Use AI</span><input type="checkbox" role="switch" :checked="ai.enabled" :disabled="!ai.can_change" @change="change({ enabled: ($event.target as HTMLInputElement).checked })" /></label>
        <div v-if="desktop?.ai" class="set"><RunsOn /></div>
        <div class="set"><label class="name" for="am">Model<span v-if="ai.appkeep.model" class="soft small">Set on AppKeep</span></label>
          <select id="am" class="field" :value="ai.appkeep.model ?? ai.model" :disabled="!ai.can_change || !ai.enabled || !!ai.appkeep.model" @change="change({ model: ($event.target as HTMLSelectElement).value })">
            <option v-if="ai.appkeep.model" :value="ai.appkeep.model">{{ nameOf(ai.appkeep.model) }}</option>
            <template v-else><option value="">{{ nameOf(ai.default_model) }} (recommended)</option><option v-for="m in others" :key="m.id" :value="m.id">{{ m.name }}{{ extra(m) }}</option></template>
          </select></div>
        <div class="set"><label class="name" for="ae">Thinking<span v-if="ai.appkeep.effort" class="soft small">Set on AppKeep</span></label>
          <select id="ae" class="field" :value="ai.appkeep.effort ?? ai.effort" :disabled="!ai.can_change || !ai.enabled || !!ai.appkeep.effort" @change="change({ effort: ($event.target as HTMLSelectElement).value as Ai['effort'] })">
            <option value="low">Quick (recommended)</option><option value="medium">Careful</option><option value="high">Most careful</option>
            <option v-if="ai.appkeep.effort && !['low', 'medium', 'high'].includes(ai.appkeep.effort)" :value="ai.appkeep.effort">{{ ai.appkeep.effort }}</option>
          </select></div>
        <p v-if="!ai.can_change" class="set soft small">Only an owner or admin can change these.</p>
      </div></section>
      <section class="group"><h2>What it costs</h2><div class="rows">
        <p class="set soft">Recording and studying are free. Everything else uses your AppKeep AI balance, and nothing renews by itself.{{ desktop ? "" : " In the Notefinch Mac app you can use your own Claude or ChatGPT plan instead." }}</p>
        <p class="set">{{ spent }}</p>
      </div></section>
    </template>
  </div>

  <div v-else-if="tab === 'mcp'" class="settings"><Mcp /></div>

  <div v-else class="settings">
    <section class="group"><h2>Recording</h2><div class="rows">
      <div class="set"><label class="name" for="sl">Lecture language</label><select id="sl" v-model="lang" class="field" @change="spoken.set(lang)"><option v-for="(n, k) in LANGUAGES" :key="k" :value="k">{{ n }}</option></select></div>
    </div></section>
    <section v-if="state.me?.can_listen" class="group"><h2>Voices</h2><div class="rows">
      <div v-for="[who, name] in SPEAKERS" :key="who" class="set"><span class="name">{{ name }}</span><Voice bare :label="name" :model-value="voices[who]" @update:model-value="pick(who, $event)" /></div>
    </div></section>
    <section v-if="macApp" class="group"><h2>Desktop app</h2><div class="rows">
      <div class="set"><span class="name grow">Notefinch for Mac</span><a class="btn small" :href="macApp" target="_blank" rel="noopener">Download</a></div>
    </div></section>
    <section class="group"><h2>Account</h2><div class="rows">
      <div class="set"><span class="name">Signed in as</span><span class="soft grow clip" style="text-align: right">{{ state.me?.user.email }}</span><a class="btn small" href="/_altstack/logout">Sign out</a></div>
    </div></section>
  </div>
</template>
