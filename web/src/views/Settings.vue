<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { api } from "../lib/api";
import { LANGUAGES, spoken } from "../lib/speech";
import { desktop, plural, say, state, toast } from "../lib/store";
import RunsOn from "../parts/RunsOn.vue";
import Link from "../parts/Link.vue";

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
const picked = computed(() => others.value.find((m) => m.id === ai.value?.model));
const spent = computed(() => {
  const u = ai.value?.used;
  if (!u?.n) return "Nothing in the last 30 days.";
  const cents = u.micros / 10_000;
  const sum = u.waiting === u.n ? "the price is still being worked out" : cents < 1 ? "under a cent" : cents < 100 ? `about ${Math.round(cents)}¢` : `about $${(cents / 100).toFixed(2)}`;
  return `${plural(u.n, "AI reply", "AI replies")} in the last 30 days: ${sum}.`;
});

// ---- MCP: AppKeep runs Notefinch's MCP server and serves <appkeep-mcp>, with the address, the student's keys and the steps.
function loadMcp() {
  if (!document.querySelector('script[src="/_altstack/mcp.js"]')) document.head.append(Object.assign(document.createElement("script"), { src: "/_altstack/mcp.js" }));
}
watch(() => p.tab, (t) => { if (t === "ai") loadAi(); if (t === "mcp") loadMcp(); }, { immediate: true });
</script>
<template>
  <h1>Settings</h1>
  <div class="tabs"><Link v-for="[id, name] in TABS" :key="id" :to="id ? `/settings/${id}` : '/settings'" :class="{ on: tab === id }">{{ name }}</Link></div>

  <div v-if="tab === 'ai'" class="settings">
    <p v-if="!ai" class="soft">{{ failed ? "Couldn't load this." : "Loading…" }} <button v-if="failed" class="btn small" @click="loadAi">Try again</button></p>
    <template v-else>
      <section v-if="desktop?.ai"><RunsOn /><p class="soft small">Your own plan works through Claude Code or Codex on this Mac, signed in as you. YouTube links still use your AppKeep balance.</p></section>
      <p v-if="!ai.can_change" class="note">Only an owner or admin of this account can change what's below.</p>
      <label class="switch"><input type="checkbox" role="switch" :checked="ai.enabled" :disabled="!ai.can_change" @change="change({ enabled: ($event.target as HTMLInputElement).checked })" /><span><strong>Use AI in Notefinch</strong><span class="soft small">Writes notes, flashcards and quizzes, runs the tutor and reads photos. Recording and studying work without it.</span></span></label>
      <section>
        <label class="lab" for="am">{{ desktop?.ai ? "Model for your AppKeep balance" : "Model" }}</label>
        <select id="am" class="field" :value="ai.model" :disabled="!ai.can_change || !ai.enabled || !!ai.appkeep.model" @change="change({ model: ($event.target as HTMLSelectElement).value })">
          <option value="">{{ nameOf(ai.default_model) }} (recommended)</option>
          <option v-for="m in others" :key="m.id" :value="m.id">{{ m.name }}{{ m.times && m.times > 1 ? `, costs about ${m.times} times more` : "" }}</option>
        </select>
        <p class="soft small">{{ ai.appkeep.model ? `${nameOf(ai.appkeep.model)} was chosen for this app on AppKeep, so it's used instead.` : picked && !picked.images ? "This one can't read photos of notes." : "The recommended one is the cheapest, and good at notes." }}</p>
      </section>
      <section>
        <label class="lab" for="ae">Thinking</label>
        <select id="ae" class="field" :value="ai.effort" :disabled="!ai.can_change || !ai.enabled || !!ai.appkeep.effort" @change="change({ effort: ($event.target as HTMLSelectElement).value as Ai['effort'] })">
          <option value="low">Quick (recommended)</option><option value="medium">Careful</option><option value="high">Most careful</option>
        </select>
        <p class="soft small">{{ ai.appkeep.effort ? `Set to ${ai.appkeep.effort} for this app on AppKeep, which is used instead.` : "More thinking takes longer and costs more. It can help with math and hard subjects." }}</p>
      </section>
      <section><h2>What it costs</h2><p class="soft">Recording and studying are free. Everything else uses your AppKeep AI balance, and nothing renews by itself.{{ desktop ? "" : " In the Notefinch Mac app you can use your own Claude or ChatGPT plan instead." }}</p><p style="margin-top: 8px">{{ spent }}</p></section>
    </template>
  </div>

  <div v-else-if="tab === 'mcp'" class="settings">
    <p class="soft">Connect Claude, Cursor or another AI assistant to Notefinch. It can read your notes, tell you what's due, and write sets and flashcards for you.</p>
    <appkeep-mcp><a href="/_altstack/mcp" target="_blank">Set it up on AppKeep</a></appkeep-mcp>
  </div>

  <div v-else class="settings">
    <section><h2>Recording</h2>
      <div style="max-width: 260px; margin-top: 12px"><label class="lab" for="sl">Language of your lectures</label><select id="sl" v-model="lang" class="field" @change="spoken.set(lang)"><option v-for="(n, k) in LANGUAGES" :key="k" :value="k">{{ n }}</option></select></div>
      <p v-if="!desktop" class="soft small">The Notefinch Mac app can also record what's playing on your Mac, like Zoom or Teams.</p>
    </section>
    <section><h2>Account</h2><p class="soft" style="margin: 6px 0 12px">Signed in as {{ state.me?.user.email }}</p><a class="btn" href="/_altstack/logout">Sign out</a></section>
  </div>
</template>
