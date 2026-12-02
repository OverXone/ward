<script setup lang="ts">
import type { QueueView } from "@shared/phone-api";
import { computed, ref } from "vue";
import AutoAcceptToggle from "../components/AutoAcceptToggle.vue";
import ChatButton from "../components/ChatButton.vue";
import { t } from "../i18n";
import { app, clock, penaltyLabel, penaltySecondsLeft, queueSeconds, run } from "../store";

const props = defineProps<{ queue: QueueView | null; queueName: string | null }>();
const busy = ref(false);

const elapsed = computed(() => clock(queueSeconds()));
const estimate = computed(() => (props.queue?.estimatedQueueTime ? clock(props.queue.estimatedQueueTime) : null));
// Counted down on the phone; the queue's own snapshot only changes when League sends a new one.
const penalty = computed(() => {
  const kind = app.state?.penalty?.kind;
  const left = penaltySecondsLeft();
  if (kind && left > 0) return t("penaltyLeft", { label: penaltyLabel(kind), time: clock(left) });
  return props.queue && props.queue.penaltySeconds > 0 ? t("penaltyLeft", { label: t("penaltyDelay"), time: clock(props.queue.penaltySeconds) }) : null;
});

async function cancel() {
  busy.value = true;
  await run("queue/cancel");
  busy.value = false;
}
</script>

<template>
  <main class="screen">
    <div class="center">
      <div class="pulse" aria-hidden="true"></div>
      <p class="eyebrow">{{ t("inQueue") }}{{ queueName ? ` · ${queueName}` : "" }}</p>
      <div class="timer mono" aria-live="off">{{ elapsed }}</div>
      <p class="sub" v-if="estimate">{{ t("estimated", { time: estimate }) }}</p>
      <p class="penalty mono" v-if="penalty">{{ penalty }}</p>
      <p class="penalty" v-for="err in queue?.errors ?? []" :key="err">{{ err }}</p>
      <p class="sub small">{{ t("keepOpen") }}</p>
    </div>
    <ChatButton />
    <AutoAcceptToggle />
    <div class="actions">
      <button class="btn btn-ghost" :disabled="busy" @click="cancel">{{ t("cancelQueue") }}</button>
    </div>
  </main>
</template>

<style scoped>
.eyebrow {
  margin: 0;
  color: var(--gold);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.12em;
  font-size: 13px;
}
.timer {
  font-size: 72px;
  font-weight: 800;
  line-height: 1;
}
.pulse {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--gold);
  animation: pulse 1.6s ease-out infinite;
}
@keyframes pulse {
  0% {
    box-shadow: 0 0 0 0 rgba(214, 180, 106, 0.6);
  }
  100% {
    box-shadow: 0 0 0 28px rgba(214, 180, 106, 0);
  }
}
.penalty {
  margin: 0;
  color: var(--danger);
  font-weight: 600;
}
.small {
  font-size: 13px;
}
.actions {
  padding-bottom: var(--safe-bottom);
}
</style>
