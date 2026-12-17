<script setup lang="ts">
/** An on/off switch with a label and a hint underneath. */
defineProps<{ label: string; hint?: string; on: boolean; disabled?: boolean; bare?: boolean }>();
defineEmits<{ toggle: [] }>();
</script>

<template>
  <button class="switch" :class="{ bare }" type="button" role="switch" :aria-checked="on" :disabled="disabled" @click="$emit('toggle')">
    <span class="text">
      <span class="label">{{ label }}</span>
      <span v-if="hint" class="hint">{{ hint }}</span>
    </span>
    <span class="track" :class="{ on }" aria-hidden="true"><span class="knob"></span></span>
  </button>
</template>

<style scoped>
.switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 52px;
  padding: 8px 14px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--surface);
  color: inherit;
  font: inherit;
  text-align: left;
}
.switch.bare {
  min-height: 40px;
  padding: 0 4px;
  border: 0;
  background: none;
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
