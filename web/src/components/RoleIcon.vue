<script setup lang="ts">
import type { Role } from "@shared/phone-api";

/**
 * A lobby role drawn in League's style: the lane lit, the rest of the map faint. UNSELECTED is a
 * question mark. Sized by its parent; colored by `color` (currentColor).
 */
defineProps<{ role: Role }>();
</script>

<template>
  <svg class="role-icon" viewBox="0 0 32 32" aria-hidden="true">
    <template v-if="role === 'TOP'">
      <path d="M4 4h18l-4.6 4.6H8.6v8.8L4 22z" />
      <path class="dim" d="M28 10v18H10l4.6-4.6h8.8v-8.8z" />
      <path class="dim" d="M12.5 12.5h7v7h-7z" />
    </template>
    <template v-else-if="role === 'BOTTOM'">
      <path d="M28 28H10l4.6-4.6h8.8v-8.8L28 10z" />
      <path class="dim" d="M4 22V4h18l-4.6 4.6H8.6v8.8z" />
      <path class="dim" d="M12.5 12.5h7v7h-7z" />
    </template>
    <template v-else-if="role === 'MIDDLE'">
      <path class="dim" d="M4 4h13l-4.4 4.4H8.4v4.2L4 17z" />
      <path class="dim" d="M28 28H15l4.4-4.4h4.2v-4.2L28 15z" />
      <path d="M22.5 4H28v5.5L9.5 28H4v-5.5z" />
    </template>
    <template v-else-if="role === 'JUNGLE'">
      <path d="M7 3.5c5.6 4.2 8.3 9.8 8.6 16.6V28h3.1v-7.4C18.5 12.4 14.4 6.6 7 3.5z" />
      <path d="M25.5 3.5c-4.3 3.2-6.4 7.3-6.9 11.6 1 1.6 1.7 3.4 2.1 5.3.3-6.4 1.7-11.6 4.8-16.9z" />
      <path class="dim" d="M6 13c3.1 2 5.3 4.6 6.4 8.2-2.9-1.6-5-4.2-6.4-8.2z" />
    </template>
    <template v-else-if="role === 'UTILITY'">
      <path d="M12.2 3.5h7.6l-1.4 3.6h-4.8z" />
      <path d="M16 8.6l5 3.6-1.4 8.6L16 28.5l-3.6-7.7L11 12.2z" />
      <path class="dim" d="M1.5 8.8h8.4l-1.2 3.8-2.6 1.4.9 3.6L2.5 15l1.6-2.8zM30.5 8.8h-8.4l1.2 3.8 2.6 1.4-.9 3.6 4.5-2.6-1.6-2.8z" />
    </template>
    <template v-else-if="role === 'FILL'">
      <path d="M16 2.5l3.4 6.2h-6.8zM16 29.5l-3.4-6.2h6.8zM2.5 16l6.2-3.4v6.8zM29.5 16l-6.2 3.4v-6.8z" />
      <path class="dim" d="M16 11l5 5-5 5-5-5z" />
    </template>
    <text v-else x="16" y="23" text-anchor="middle" font-size="20" font-weight="800">?</text>
  </svg>
</template>

<style scoped>
.role-icon {
  display: block;
  width: 100%;
  height: 100%;
  fill: currentColor;
}
.dim {
  opacity: 0.38;
}
</style>
