<script setup lang="ts">
// The switch between the AppKeep balance and the student's own Claude or ChatGPT plan. Mac app only.
import { asking, connect, PLANS } from "../lib/plans";
import { desktop, state, toast } from "../lib/store";
import PickMenu from "./PickMenu.vue";

const CHOICES = [{ id: "appkeep", name: "AppKeep balance", logo: "appkeep" }, { id: "claude", name: "Claude Code", logo: "claude" }, { id: "codex", name: "ChatGPT", logo: "codex" }] as const;
async function choose(to: string) {
  const which = to as typeof state.runsOn;
  if (which !== "appkeep" && !(await connect(which))) return;
  state.runsOn = which;
  localStorage.setItem("ai-runs-on", which);
  if (which !== "appkeep") toast(`Notefinch now uses your ${PLANS[which].name} plan.`);
}
</script>
<template>
  <PickMenu v-if="desktop?.ai" label="AI runs on" :value="asking.checking ?? state.runsOn" :choices="CHOICES" :busy="asking.checking ? 'Checking…' : ''" @pick="choose" />
</template>
