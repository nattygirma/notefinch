<script setup lang="ts">
// A heading and a menu that shows what's picked. The sidebar's "AI runs on" and "Model".
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from "vue";
import { Check, ChevronDown, LoaderCircle } from "lucide-vue-next";
import AiLogo from "./AiLogo.vue";

const p = defineProps<{ label: string; value: string; choices: readonly { id: string; name: string; note?: string; logo?: "appkeep" | "claude" | "codex" }[];
  /** Shown instead of what's picked while something is being found out. */
  busy?: string; disabled?: boolean; }>();
const emit = defineEmits<{ pick: [id: string] }>();

const id = useId(), root = ref<HTMLElement>(), open = ref(false);
const picked = computed(() => p.choices.find((c) => c.id === p.value));
const items = () => [...(root.value?.querySelectorAll<HTMLElement>("[role=menuitemradio]") ?? [])];
const outside = (e: Event) => { if (!root.value?.contains(e.target as Node)) open.value = false; };
watch(open, async (on) => {
  document[on ? "addEventListener" : "removeEventListener"]("pointerdown", outside);
  if (!on) return;
  await nextTick();
  const all = items();
  (all[p.choices.findIndex((c) => c.id === p.value)] ?? all[0])?.focus();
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
function pick(to: string) { close(); if (to !== p.value) emit("pick", to); }
</script>
<template>
  <div ref="root" class="runs">
    <h3 :id="id">{{ label }}<slot /></h3>
    <div class="runs-box" @keydown="keys">
      <button :id="`${id}-pick`" class="pick" aria-haspopup="menu" :aria-expanded="open" :aria-labelledby="`${id} ${id}-pick`" :disabled="!!busy || disabled" @click="open = !open"><AiLogo v-if="picked?.logo" :of="picked.logo" /><span class="grow clip">{{ busy || picked?.name }}</span><LoaderCircle v-if="busy" :size="16" class="spin" /><ChevronDown v-else-if="!disabled" :size="16" /></button>
      <div v-if="open" class="runs-menu" role="menu" :aria-labelledby="id"><button v-for="c in choices" :key="c.id" role="menuitemradio" tabindex="-1" :aria-checked="c.id === value" @click="pick(c.id)"><AiLogo v-if="c.logo" :of="c.logo" /><span class="grow clip">{{ c.name }}</span><span v-if="c.note" class="soft small">{{ c.note }}</span><Check v-if="c.id === value" :size="16" /></button></div>
    </div>
  </div>
</template>
