<script setup lang="ts">
import type { ChampSelectPlayer, SwapKind } from "@shared/phone-api";
import { ref } from "vue";
import { run } from "../store";
import { displayName, t } from "../i18n";
import { swapOutcome, swapTitle } from "../swaps";
import RichText from "./RichText.vue";

export interface SwapRequest {
  player: ChampSelectPlayer;
  kind: SwapKind;
  state: "sent" | "received";
}

defineProps<{ requests: SwapRequest[]; me: ChampSelectPlayer | null }>();

const busy = ref<string | null>(null);
const key = (r: SwapRequest) => `${r.kind}:${r.player.cellId}`;

async function respond(r: SwapRequest, verb: "accept" | "decline" | "cancel") {
  if (busy.value) return;
  busy.value = key(r);
  await run(`champ-select/swap/${verb}`, { kind: r.kind, cellId: r.player.cellId });
  busy.value = null;
}
</script>

<template>
  <section class="swaps" aria-live="polite">
    <article v-for="r in requests" :key="key(r)" class="swap card" :class="r.state">
      <p class="what">
        <RichText :text="t(r.state === 'received' ? 'swapAsks' : 'swapWaiting', { name: displayName(r.player.name), kind: swapTitle(r.kind).toLowerCase() })" />
      </p>
      <p class="outcome">{{ swapOutcome(r.kind, me, r.player) }}</p>
      <div class="buttons">
        <template v-if="r.state === 'received'">
          <button class="btn btn-accept" :disabled="!!busy" @click="respond(r, 'accept')">{{ t("accept") }}</button>
          <button class="btn btn-ghost" :disabled="!!busy" @click="respond(r, 'decline')">{{ t("decline") }}</button>
        </template>
        <button v-else class="btn btn-ghost" :disabled="!!busy" @click="respond(r, 'cancel')">{{ t("cancelRequest") }}</button>
      </div>
    </article>
  </section>
</template>

<style scoped>
.swaps {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.swap {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px;
}
.swap.received {
  border-color: var(--ally);
  background: rgba(76, 141, 255, 0.12);
}
.what,
.outcome {
  margin: 0;
}
.what {
  font-size: 15px;
}
.outcome {
  font-size: 13px;
  color: var(--muted);
}
.buttons {
  display: flex;
  gap: 8px;
  margin-top: 4px;
}
.buttons .btn {
  flex: 1;
  min-height: 48px;
}
</style>
