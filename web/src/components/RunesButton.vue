<script setup lang="ts">
import type { RunesView } from "@shared/phone-api";
import { computed, ref } from "vue";
import { t } from "../i18n";
import AssetImage from "./AssetImage.vue";
import RunesSheet from "./RunesSheet.vue";

/** Shows the current rune page (its keystone); tapping opens the page picker and editor. */
const props = withDefaults(defineProps<{ runes: RunesView; championId?: number; card?: boolean }>(), { championId: 0, card: false });
const open = ref(false);
const current = computed(() => props.runes.pages.find((p) => p.isCurrent) ?? null);
</script>

<template>
  <button class="runes" :class="{ card }" :aria-label="t('runesLabel', { name: current?.name ?? t('runesNone') })" @click="open = true">
    <AssetImage v-if="current?.perkIds[0]" kind="perk" :id="current.perkIds[0]" :width="card ? 32 : 28" class="icon key" />
    <AssetImage v-else-if="current?.primaryStyleId" kind="style" :id="current.primaryStyleId" :width="26" class="icon" />
    <span class="text">
      <span class="label">{{ t("runes") }}</span>
      <span class="name">{{ current?.name ?? t("runesChoose") }}</span>
    </span>
  </button>
  <RunesSheet v-if="open" :runes="runes" :champion-id="championId" @close="open = false" />
</template>

<style scoped>
.runes {
  flex: 1;
  min-width: 0;
  min-height: 42px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  text-align: left;
}
.runes.card {
  min-height: 60px;
  gap: 10px;
  padding: 8px 12px;
  border-radius: var(--radius);
}
.runes.card .name {
  font-size: 15px;
  font-weight: 700;
}
.runes:active {
  background: var(--surface-2);
}
.runes .icon {
  border-radius: 50%;
}
.runes .key {
  background: transparent;
}
.text {
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.label {
  font-size: 11px;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
.name {
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
