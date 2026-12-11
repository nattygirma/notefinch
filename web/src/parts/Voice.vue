<script setup lang="ts">
import { onUnmounted, ref } from "vue";
import { LoaderCircle, Square, Volume2 } from "lucide-vue-next";
import { VOICES } from "../../../server/lib/voices";
import { api } from "../lib/api";
import { say } from "../lib/store";

defineProps<{ label: string; modelValue: string; disabled?: boolean; /** In a settings row, which has the label already. */ bare?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [name: string] }>();
const state = ref<"" | "loading" | "playing">("");
const audio = new Audio();
audio.addEventListener("ended", () => { state.value = ""; });
let gone = false;
function quiet() { audio.pause(); state.value = ""; }
onUnmounted(() => { gone = true; quiet(); });
async function hear(name: string) {
  if (state.value) return quiet();
  state.value = "loading";
  try {
    await api.post(`/api/voices/${name}`);
    if (gone || state.value !== "loading") return;
    audio.src = `/api/voices/${name}`;
    state.value = "playing";
    await audio.play();
  } catch (e: any) { state.value = ""; if (e.name !== "AbortError") say(e.name === "NotAllowedError" ? new Error("It's ready. Press it again to hear it.") : e); }
}
</script>
<template>
  <div :class="{ row: bare }">
    <label class="lab" :style="bare ? 'margin: 0' : ''"><span :class="{ sr: bare }">{{ label }}</span><select class="field" :style="bare ? '' : 'margin-top: 6px'" :value="modelValue" :disabled="disabled" @change="quiet(); emit('update:modelValue', ($event.target as HTMLSelectElement).value)"><option v-for="(how, name) in VOICES" :key="name" :value="name">{{ name }}, {{ how }}</option></select></label>
    <button type="button" class="btn small" :class="{ quiet: !bare }" :style="bare ? '' : 'margin-top: 4px'" :disabled="disabled" :aria-label="bare ? `${state === 'playing' ? 'Stop' : 'Hear'} ${modelValue}` : undefined" @click="hear(modelValue)"><component :is="state === 'loading' ? LoaderCircle : state === 'playing' ? Square : Volume2" :size="16" :class="{ spin: state === 'loading' }" /><template v-if="!bare">{{ state === "playing" ? "Stop" : "Hear it" }}</template></button>
  </div>
</template>
