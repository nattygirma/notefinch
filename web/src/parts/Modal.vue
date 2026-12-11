<script setup lang="ts">
import { onMounted, ref } from "vue";
const emit = defineEmits<{ close: [] }>();
const el = ref<HTMLDialogElement>();
onMounted(() => el.value!.showModal());
</script>
<template>
  <dialog ref="el" @close="emit('close')" @click="(e) => e.target === el && el!.close()"><slot /></dialog>
</template>
