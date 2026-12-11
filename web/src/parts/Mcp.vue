<script setup lang="ts">
// Connecting an AI assistant. AppKeep runs Notefinch's MCP server and keeps each student's keys.
import { onMounted, ref } from "vue";
import { Copy } from "lucide-vue-next";
import { say, toast } from "../lib/store";

type Setup = { url: string; note?: string; keys: { id: string; name: string; created_at: number; last_used_at: number | null }[]; setups: { label: string; steps: { where: string; text: string }[] }[]; tools: { name: string; risk: string }[]; new_key?: string; new_key_id?: string };
const s = ref<Setup | null>(null), failed = ref(false), busy = ref(false), name = ref(""), which = ref(0);
async function load(method: string, path = "", b?: unknown) {
  busy.value = true;
  try {
    const res = await fetch(`/_altstack/mcp/keys${path}`, { method, headers: { accept: "application/json", ...(b ? { "content-type": "application/json" } : {}) }, body: b ? JSON.stringify(b) : undefined });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(d.keys)) throw new Error(d.error || "That didn't work. Try again in a moment.");
    // A new key stays up until this page is left: AppKeep only says it once.
    if (!d.new_key && s.value?.new_key && d.keys.some((k: any) => k.id === s.value!.new_key_id)) Object.assign(d, { new_key: s.value.new_key, new_key_id: s.value.new_key_id, setups: s.value.setups });
    s.value = d;
    failed.value = false;
    return true;
  } catch (e) { if (!s.value) failed.value = true; say(e); } finally { busy.value = false; }
}
onMounted(() => load("GET"));
async function create() { if (name.value.trim() && (await load("POST", "", { name: name.value.trim() }))) name.value = ""; }
const revoke = (id: string, n: string) => { if (confirm(`Revoke “${n}”? Anything using it stops working.`)) load("DELETE", `/${id}`); };
async function copy(text: string) { try { await navigator.clipboard.writeText(text); toast("Copied."); } catch { toast("Select it and copy it yourself."); } }
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
</script>
<template>
  <p v-if="!s" class="soft">{{ failed ? "Couldn't load this." : "Loading…" }} <button v-if="failed" class="btn small" @click="load('GET')">Try again</button></p>
  <template v-else>
    <p v-if="s.note" class="note">{{ s.note }}</p>
    <section class="group"><h2>Server</h2><div class="rows">
      <div class="set"><span class="name">Address</span><code class="grow clip mono">{{ s.url }}</code><button class="btn small" @click="copy(s.url)"><Copy :size="15" />Copy</button></div>
    </div></section>

    <section class="group"><h2>Keys</h2><div class="rows">
      <div v-for="k in s.keys" :key="k.id" class="set"><span class="name grow clip">{{ k.name }}</span><span class="soft small">{{ k.last_used_at ? `Used ${day(k.last_used_at)}` : "Not used yet" }}</span><button class="btn small" :disabled="busy" :aria-label="`Revoke ${k.name}`" @click="revoke(k.id, k.name)">Revoke</button></div>
      <div v-if="s.new_key" class="set fresh" role="status"><span class="name">New key<span class="soft small">Shown once</span></span><code class="grow mono wrapped">{{ s.new_key }}</code><button class="btn small" @click="copy(s.new_key)"><Copy :size="15" />Copy</button></div>
      <form class="set" @submit.prevent="create"><input v-model="name" class="field grow" maxlength="60" placeholder="Claude on my laptop" aria-label="Name for a new key" autocomplete="off" /><button class="btn main small" :disabled="busy || !name.trim()">Create key</button></form>
    </div></section>

    <section class="group"><h2>Setup</h2><div class="rows">
      <div class="set"><label class="name" for="mc">Assistant</label><select id="mc" v-model="which" class="field"><option v-for="(x, i) in s.setups" :key="x.label" :value="i">{{ x.label }}</option></select></div>
      <div v-for="(x, i) in s.setups[which]?.steps" :key="i" class="set tall"><div class="row"><span class="soft small grow">{{ x.where }}</span><button class="btn small" @click="copy(x.text)"><Copy :size="15" />Copy</button></div><pre class="mono">{{ x.text }}</pre></div>
    </div></section>

    <section v-if="s.tools.length" class="group"><h2>Tools</h2><div class="rows">
      <div v-for="t in s.tools" :key="t.name" class="set"><code class="grow clip mono">{{ t.name }}</code><span class="soft small">{{ t.risk === "read" ? "Reads" : "Makes changes" }}</span></div>
    </div></section>
  </template>
</template>
