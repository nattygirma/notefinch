<script setup lang="ts">
import { computed, ref } from "vue";
import { clock } from "../lib/player";
const p = defineProps<{ position: number; total: number }>();
const emit = defineEmits<{ seek: [to: number] }>();
/** Where it's being dragged to. It only moves there once let go, since a part that isn't recorded costs money. */
const drag = ref<number | null>(null);
const shown = computed(() => Math.min(p.total, drag.value ?? p.position));
function drop(e: Event) { emit("seek", Number((e.target as HTMLInputElement).value)); drag.value = null; }
</script>
<template>
  <input class="seek" type="range" min="0" :max="Math.max(1, total)" step="any" :value="shown" aria-label="Position" :aria-valuetext="`${clock(shown)} of ${clock(total)}`" :style="{ '--at': `${total ? (shown / total) * 100 : 0}%` }" @input="drag = Number(($event.target as HTMLInputElement).value)" @change="drop" @keydown.left.prevent="emit('seek', position - 5)" @keydown.right.prevent="emit('seek', position + 5)" />
</template>
