<script setup lang="ts">
// Which model answers, for whatever AI runs on.
import { computed, watch } from "vue";
import { ai, balanceModels, changeAi, FIRST, loadCodex, loadModel, planModel, planModels, setPlanModel, toSave, usedModel } from "../lib/models";
import { state } from "../lib/store";
import PickMenu from "./PickMenu.vue";

/** `all`: in Settings, every model the account can use. The sidebar has Claude's. */
const p = defineProps<{ all?: boolean }>();
const plan = computed(() => (state.runsOn === "appkeep" ? null : state.runsOn));
const choices = computed(() => (plan.value ? planModels(plan.value) : ai.value ? balanceModels(ai.value, p.all) : []));
const value = computed(() => (plan.value ? planModel[plan.value] || FIRST[plan.value] : ai.value ? usedModel(ai.value) : ""));
/** On the balance it's the whole copy's choice, so it's an owner's or admin's to make. */
const fixed = computed(() => !plan.value && !!ai.value && (!ai.value.can_change || !ai.value.enabled || !!ai.value.appkeep.model));
// Going somewhere else tries again, if it couldn't be found out.
watch([plan, () => state.path], ([to]) => { if (!to) loadModel(); else if (to === "codex") loadCodex(); }, { immediate: true });
function pick(id: string) { if (plan.value) setPlanModel(plan.value, id); else changeAi({ model: toSave(ai.value!, id) }); }
</script>
<template>
  <PickMenu label="Model" :value="value" :choices="choices" :disabled="fixed || !choices.length" @pick="pick"><slot /></PickMenu>
</template>
