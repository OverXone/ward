<script setup lang="ts">
import { PICKABLE_ROLES, type Role } from "@shared/phone-api";
import { ref } from "vue";
import { roleName, t } from "../i18n";
import { run } from "../store";
import BottomSheet from "./BottomSheet.vue";
import RoleIcon from "./RoleIcon.vue";

/** My first and second role in the lobby, each opening a sheet with the six choices. */
const props = defineProps<{ roles: [Role, Role] }>();

const slotName = (at: 0 | 1) => (at === 0 ? t("firstRole") : t("secondRole"));

const slot = ref<0 | 1 | null>(null);
const busy = ref(false);

/** Fill as first role needs no second one; and there's no second role before there's a first. */
const secondOpen = () => props.roles[0] !== "FILL" && props.roles[0] !== "UNSELECTED";

/** The roles after choosing `role` for `at`. Choosing the other slot's role swaps them, like League does. */
function next(at: 0 | 1, role: Exclude<Role, "UNSELECTED">): [Role, Role] {
  const [first, second] = props.roles;
  if (at === 0) {
    if (role === "FILL") return ["FILL", "UNSELECTED"];
    if (role === second) return [role, first === "FILL" ? "UNSELECTED" : first];
    return [role, first === "FILL" ? "UNSELECTED" : second];
  }
  if (role === first) return second === "UNSELECTED" ? [first, second] : [second, first];
  return [first, role];
}

async function choose(role: Exclude<Role, "UNSELECTED">) {
  if (slot.value === null || busy.value) return;
  const [first, second] = next(slot.value, role);
  if (first === props.roles[0] && second === props.roles[1]) return void (slot.value = null);
  busy.value = true;
  const ok = await run("lobby/roles", { first, second });
  busy.value = false;
  if (ok) slot.value = null;
}
</script>

<template>
  <section class="roles" :aria-label="t('yourRoles')">
    <button v-for="at in [0, 1] as const" :key="at" class="role" :class="{ empty: roles[at] === 'UNSELECTED' }" :disabled="at === 1 && !secondOpen()" @click="slot = at">
      <span class="ring" :class="{ on: roles[at] !== 'UNSELECTED' }"><RoleIcon :role="at === 1 && roles[0] === 'FILL' ? 'FILL' : roles[at]" /></span>
      <span class="text">
        <span class="label">{{ slotName(at) }}</span>
        <span class="value">{{ at === 1 && roles[0] === "FILL" ? t("notNeeded") : roleName(roles[at]) }}</span>
      </span>
    </button>
  </section>
  <BottomSheet v-if="slot !== null" :title="slotName(slot)" :done-label="t('cancel')" @close="slot = null">
    <div class="grid">
      <button
        v-for="r in PICKABLE_ROLES"
        :key="r"
        class="option"
        :class="{ current: roles[slot] === r, other: roles[1 - slot] === r }"
        :disabled="busy || (slot === 1 && r === roles[0] && roles[1] === 'UNSELECTED')"
        @click="choose(r)"
      >
        <span class="option-icon"><RoleIcon :role="r" /></span>
        {{ roleName(r) }}
        <span v-if="roles[1 - slot] === r" class="hint">{{ slot === 0 ? t("yourSecond") : t("yourFirst") }}</span>
      </button>
    </div>
  </BottomSheet>
</template>

<style scoped>
.roles {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
}
.role {
  min-width: 0;
  min-height: 62px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px 8px 8px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--surface);
  text-align: left;
}
.role.empty {
  border-color: var(--gold);
}
.ring {
  flex: none;
  width: 44px;
  height: 44px;
  padding: 9px;
  border-radius: 50%;
  color: var(--muted);
  background: radial-gradient(circle at 50% 35%, #1d2638, #0e131d 70%);
  border: 2px solid rgba(214, 180, 106, 0.35);
}
.ring.on {
  color: var(--gold);
  border-color: var(--gold);
  box-shadow: 0 0 0 3px rgba(214, 180, 106, 0.12), inset 0 0 14px rgba(214, 180, 106, 0.18);
}
.text {
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.role:disabled {
  opacity: 0.45;
}
.label {
  font-size: 11px;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
.value {
  font-size: 15px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.role.empty .value {
  color: var(--gold);
}
.grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  flex: none;
}
.option {
  min-height: 78px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  border-radius: 12px;
  background: var(--surface-2);
  border: 1px solid transparent;
  font-weight: 700;
  font-size: 16px;
}
.option-icon {
  width: 26px;
  height: 26px;
  color: var(--gold);
}
.option.current {
  border-color: var(--gold);
}
.option:disabled {
  opacity: 0.45;
}
.hint {
  font-size: 11px;
  font-weight: 500;
  color: var(--muted);
}
</style>
