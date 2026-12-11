<script setup lang="ts">
import { mdInline } from "../lib/md";
defineProps<{ front: string; back: string; label?: string; on: boolean }>();
const emit = defineEmits<{ flip: [] }>();
</script>
<template>
  <button class="flip" :class="{ on }" :aria-label="on ? 'Answer. Show the question' : 'Question. Show the answer'" @click="emit('flip')">
    <span>
      <span class="face front" :aria-hidden="on"><small class="clip">{{ label }}</small><div v-html="mdInline(front)" /></span>
      <span class="face back" :aria-hidden="!on"><small>Answer</small><div v-html="mdInline(back)" /></span>
    </span>
  </button>
</template>
