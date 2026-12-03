<script setup lang="ts">
import { ref } from "vue";
import { t } from "../i18n";
import { app, run } from "../store";
import SwitchRow from "./SwitchRow.vue";

const busy = ref(false);

async function toggle() {
  if (!app.state) return;
  busy.value = true;
  await run("settings/auto-accept", { on: !app.state.autoAccept });
  busy.value = false;
}
</script>

<template>
  <SwitchRow
    class="auto"
    :label="t('autoAccept')"
    :hint="t('autoAcceptHint')"
    :on="!!app.state?.autoAccept"
    :disabled="busy || !app.state"
    @toggle="toggle"
  />
</template>

<style scoped>
.auto {
  margin-bottom: 12px;
}
</style>
