<script setup lang="ts">
import { go } from "../lib/store";
const p = defineProps<{ to: string }>();
function click(e: MouseEvent) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  go(p.to);
}
</script>
<template><a :href="to" @click="click"><slot /></a></template>
