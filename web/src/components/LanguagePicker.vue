<script setup lang="ts">
import { i18n, LANGUAGES, setLanguage, t, type LangChoice } from "../i18n";

/** Automatic (League's language) or a fixed one. Kept on this phone. */
const options = Object.entries(LANGUAGES) as [LangChoice, string][];
</script>

<template>
  <label class="lang">
    <span>{{ t("language") }}</span>
    <select :value="i18n.choice" @change="setLanguage(($event.target as HTMLSelectElement).value as LangChoice)">
      <option value="auto">{{ t("languageAuto") }}</option>
      <option v-for="[code, name] in options" :key="code" :value="code" :lang="code">{{ name }}</option>
    </select>
  </label>
</template>

<style scoped>
.lang {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
  color: var(--muted);
  font-size: 13px;
}
select {
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-2);
  color: var(--text, inherit);
  font: inherit;
}
</style>
