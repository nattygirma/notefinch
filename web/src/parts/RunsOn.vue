<script setup lang="ts">
// The switch between the AppKeep balance and the student's own Claude or ChatGPT plan. Mac app only.
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from "vue";
import { Check, ChevronDown, LoaderCircle } from "lucide-vue-next";
import { desktop, say, state, toast, type Plan } from "../lib/store";
import AiLogo from "./AiLogo.vue";
import Modal from "./Modal.vue";

const CHOICES = [["appkeep", "AppKeep balance"], ["claude", "Claude Code"], ["codex", "ChatGPT"]] as const;
const HELP = {
  claude: { name: "Claude Code", plan: "Claude", get: "https://claude.com/code", run: "claude", missing: "Install Claude Code" },
  codex: { name: "Codex", plan: "ChatGPT", get: "https://developers.openai.com/codex/cli", run: "codex login", missing: "Install Codex, OpenAI's helper for ChatGPT plans" },
};
const setup = ref<{ which: Plan; state: string; again: boolean } | null>(null), checking = ref<Plan | null>(null);

const label = useId(), root = ref<HTMLElement>(), open = ref(false);
/** While it checks a plan, the one being checked. */
const shown = computed(() => checking.value ?? state.runsOn);
const items = () => [...(root.value?.querySelectorAll<HTMLElement>("[role=menuitemradio]") ?? [])];
const outside = (e: Event) => { if (!root.value?.contains(e.target as Node)) open.value = false; };
watch(open, async (on) => {
  document[on ? "addEventListener" : "removeEventListener"]("pointerdown", outside);
  if (!on) return;
  await nextTick();
  items()[CHOICES.findIndex(([id]) => id === state.runsOn)]?.focus();
});
onBeforeUnmount(() => document.removeEventListener("pointerdown", outside));
function close() { open.value = false; root.value?.querySelector<HTMLElement>(".pick")?.focus(); }
function keys(e: KeyboardEvent) {
  if (!open.value) { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); open.value = true; } return; }
  if (e.key === "Tab") { open.value = false; return; }
  if (e.key === "Escape") { e.preventDefault(); close(); return; }
  const all = items(), at = all.indexOf(document.activeElement as HTMLElement);
  const to = ({ ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 } as Record<string, number>)[e.key];
  if (to === undefined) return;
  e.preventDefault();
  all[(to + all.length) % all.length]?.focus();
}
function pick(which: typeof state.runsOn) { close(); if (which !== state.runsOn) choose(which); }

function use(which: typeof state.runsOn) {
  state.runsOn = which;
  localStorage.setItem("ai-runs-on", which);
  setup.value = null;
}
async function choose(which: typeof state.runsOn) {
  if (which === "appkeep") return use(which);
  if (checking.value) return;
  checking.value = which;
  try {
    const now = (await desktop!.ai!.status())[which];
    if (now === "ready") { use(which); toast(`Notefinch now uses your ${HELP[which].plan} plan.`); }
    else setup.value = { which, state: now, again: setup.value?.which === which };
  } catch (e) { say(e); }
  checking.value = null;
}
</script>
<template>
  <div v-if="desktop?.ai" ref="root" class="runs">
    <h3 :id="label">AI runs on</h3>
    <div class="runs-box" @keydown="keys">
      <button :id="`${label}-pick`" class="pick" aria-haspopup="menu" :aria-expanded="open" :aria-labelledby="`${label} ${label}-pick`" :disabled="!!checking" @click="open = !open"><AiLogo :of="shown" /><span class="grow clip">{{ checking ? "Checking…" : CHOICES.find(([id]) => id === shown)![1] }}</span><LoaderCircle v-if="checking" :size="16" class="spin" /><ChevronDown v-else :size="16" /></button>
      <div v-if="open" class="runs-menu" role="menu" :aria-labelledby="label"><button v-for="[id, name] in CHOICES" :key="id" role="menuitemradio" tabindex="-1" :aria-checked="state.runsOn === id" @click="pick(id)"><AiLogo :of="id" /><span class="grow clip">{{ name }}</span><Check v-if="state.runsOn === id" :size="16" /></button></div>
    </div>
    <Modal v-if="setup" @close="setup = null">
      <h2>Use your {{ HELP[setup.which].plan }} plan</h2>
      <p class="soft">Notefinch asks {{ HELP[setup.which].name }} on this Mac, so it counts toward your own plan and not your AppKeep balance. Notefinch never sees that sign-in.</p>
      <ol style="margin: 16px 0 0; padding-left: 1.3em">
        <li v-if="setup.state === 'missing'"><a :href="HELP[setup.which].get" target="_blank" rel="noopener">{{ HELP[setup.which].missing }}</a></li>
        <li>Open Terminal and run <code>{{ HELP[setup.which].run }}</code></li>
        <li>Sign in with your {{ HELP[setup.which].plan }} account, then come back</li>
      </ol>
      <p v-if="setup.again && !checking" class="note" role="status" style="margin-top: 16px">{{ HELP[setup.which].name }} {{ setup.state === "missing" ? "isn't on this Mac yet." : `isn't signed in with a ${HELP[setup.which].plan} plan yet.` }}</p>
      <div class="row" style="margin-top: 20px; justify-content: flex-end"><button class="btn" @click="setup = null">Not now</button><button class="btn main" :disabled="!!checking" @click="choose(setup!.which)">{{ checking ? "Checking…" : "Check again" }}</button></div>
    </Modal>
  </div>
</template>
