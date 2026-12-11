<script setup lang="ts">
// Signing in to the student's own Claude or ChatGPT plan, when one is needed. The Mac app does it (lib/plans.ts).
import { computed } from "vue";
import { asking, check, end, PLANS, signIn } from "../lib/plans";
import Modal from "./Modal.vue";

const plan = computed(() => PLANS[asking.plan!]);
</script>
<template>
  <Modal v-if="asking.plan" @close="end(false)">
    <template v-if="asking.step === 'steps'">
      <h2>Use your {{ plan.name }} plan</h2>
      <p class="soft">Notefinch asks {{ plan.app }} on this Mac, so it counts toward your own plan and not your AppKeep balance. Notefinch never sees that sign-in.</p>
      <ol style="margin: 16px 0 0; padding-left: 1.3em">
        <li v-if="asking.missing"><a :href="plan.get" target="_blank" rel="noopener">Get {{ plan.app }}</a></li>
        <li>Open Terminal and run <code>{{ plan.run }}</code></li>
        <li>Sign in with your {{ plan.name }} account, then come back</li>
      </ol>
      <p v-if="asking.again && !asking.checking" class="note" role="status" style="margin-top: 16px">{{ plan.app }} {{ asking.missing ? "isn't on this Mac yet." : `isn't signed in with a ${plan.name} plan yet.` }}</p>
      <div class="row end"><button class="btn" @click="end(false)">Not now</button><button class="btn main" :disabled="!!asking.checking" @click="check(asking.plan!, true)">{{ asking.checking ? "Checking…" : "Check again" }}</button></div>
    </template>
    <template v-else-if="asking.step === 'missing'">
      <h2>Get {{ plan.app }}</h2>
      <p class="soft">Notefinch uses your {{ plan.name }} plan through {{ plan.app }}, a free app. Install it, then check again.</p>
      <p v-if="asking.again && !asking.checking" class="note" role="status" style="margin-top: 16px">{{ plan.app }} isn't on this Mac yet.</p>
      <div class="row wrap end"><button class="btn" @click="end(false)">Cancel</button><button class="btn" :disabled="!!asking.checking" @click="check(asking.plan!, true)">{{ asking.checking ? "Checking…" : "Check again" }}</button><a class="btn main" :href="plan.get" target="_blank" rel="noopener">Get {{ plan.app }}</a></div>
    </template>
    <template v-else>
      <h2>Sign in to {{ plan.name }}</h2>
      <template v-if="asking.step === 'offer'">
        <p class="soft">Your {{ plan.name }} plan is signed out on this Mac.</p>
        <div class="row end"><button class="btn" @click="end(false)">Cancel</button><button class="btn main" @click="signIn(asking.plan!)">Sign in</button></div>
      </template>
      <template v-else-if="asking.step === 'failed'">
        <p class="note" role="alert" style="margin-top: 16px">{{ asking.error }}</p>
        <div class="row end"><button class="btn" @click="end(false)">Cancel</button><button class="btn main" @click="signIn(asking.plan!)">Try again</button></div>
      </template>
      <template v-else>
        <p class="soft" role="status">Finish in your browser. Notefinch never sees your password.</p>
        <div class="row end"><button class="btn" @click="end(false)">Cancel</button><button class="btn" @click="signIn(asking.plan!)">Open it again</button></div>
      </template>
    </template>
  </Modal>
</template>
