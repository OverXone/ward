<script setup lang="ts">
import { computed } from "vue";

/** Text with **bold** parts, rendered without v-html (names inside come from other players). */
const props = defineProps<{ text: string }>();
const parts = computed(() => props.text.split("**").map((s, i) => ({ s, bold: i % 2 === 1 })));
</script>

<template>
  <template v-for="(p, i) in parts" :key="i"><strong v-if="p.bold">{{ p.s }}</strong><template v-else>{{ p.s }}</template></template>
</template>
