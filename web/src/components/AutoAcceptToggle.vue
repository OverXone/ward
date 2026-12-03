<script setup lang="ts">
import { ref } from "vue";
import { t } from "../i18n";
import { app, run } from "../store";

const busy = ref(false);

async function toggle() {
  if (!app.state) return;
  busy.value = true;
  await run("settings/auto-accept", { on: !app.state.autoAccept });
  busy.value = false;
}
</script>

<template>
  <button
    class="auto"
    type="button"
    role="switch"
    :aria-checked="!!app.state?.autoAccept"
    :disabled="busy || !app.state"
    @click="toggle"
  >
    <span class="text">
      <span class="label">{{ t("autoAccept") }}</span>
      <span class="hint">{{ t("autoAcceptHint") }}</span>
    </span>
    <span class="track" :class="{ on: app.state?.autoAccept }" aria-hidden="true"><span class="knob"></span></span>
  </button>
</template>

<style scoped>
.auto {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 52px;
  margin-bottom: 12px;
  padding: 8px 14px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--surface);
  color: inherit;
  font: inherit;
  text-align: left;
}
.text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.label {
  font-weight: 600;
}
.hint {
  font-size: 12px;
  color: var(--muted);
}
.track {
  flex: none;
  position: relative;
  width: 46px;
  height: 28px;
  border-radius: 14px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  transition: background 0.15s;
}
.track.on {
  background: var(--gold);
  border-color: var(--gold);
}
.knob {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.15s;
}
.track.on .knob {
  transform: translateX(18px);
}
</style>
