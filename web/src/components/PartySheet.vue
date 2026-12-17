<script setup lang="ts">
import type { LobbyMemberView, LobbyView } from "@shared/phone-api";
import { computed, ref, watch } from "vue";
import { displayName, t } from "../i18n";
import { run } from "../store";
import BottomSheet from "./BottomSheet.vue";

/**
 * Who's in the lobby. The leader can tap someone to hand them the lead or remove them; anyone can
 * leave. Kicking, promoting and leaving ask first.
 */
const props = defineProps<{ lobby: LobbyView }>();
const emit = defineEmits<{ close: [] }>();

const open = ref<string | null>(null);
const busy = ref(false);

/** Members I can act on: not me, not bots, and only while I lead. */
const canManage = (m: LobbyMemberView) => !m.isMe && !!m.handle && (props.lobby.isLeader || props.lobby.canKick);
const opened = computed(() => props.lobby.members.find((m) => m.handle === open.value && canManage(m)) ?? null);
// Someone left or I lost the lead: close their actions.
watch(opened, (m) => {
  if (!m) open.value = null;
});

function toggle(m: LobbyMemberView) {
  if (!canManage(m) || busy.value) return;
  open.value = open.value === m.handle ? null : m.handle;
}

async function act(m: LobbyMemberView, what: "kick" | "promote") {
  const name = displayName(m.name);
  if (!window.confirm(what === "kick" ? t("kickConfirm", { name }) : t("promoteConfirm", { name }))) return;
  busy.value = true;
  if (await run(what === "kick" ? "lobby/kick" : "lobby/promote", { member: m.handle })) open.value = null;
  busy.value = false;
}

async function leave() {
  if (!window.confirm(t("leaveLobbyConfirm"))) return;
  busy.value = true;
  const ok = await run("lobby/leave");
  busy.value = false;
  if (ok) emit("close");
}
</script>

<template>
  <BottomSheet :title="t('party')" @close="emit('close')">
    <p v-if="lobby.isLeader && lobby.members.length > 1" class="note">{{ t("partyLeaderHint") }}</p>
    <div v-for="(m, i) in lobby.members" :key="m.handle || `bot-${i}`" class="member" :class="{ open: opened === m }">
      <button
        class="row"
        :disabled="!canManage(m)"
        :aria-expanded="canManage(m) ? opened === m : undefined"
        @click="toggle(m)"
      >
        <span class="name">{{ displayName(m.name) }}</span>
        <span v-if="m.isLeader" class="tag">{{ t("partyLeader") }}</span>
        <span v-if="canManage(m)" class="chev" aria-hidden="true">{{ opened === m ? "▴" : "▾" }}</span>
      </button>
      <div v-if="opened === m" class="member-actions">
        <button v-if="lobby.isLeader" class="btn small" :disabled="busy" @click="act(m, 'promote')">{{ t("makeLeader") }}</button>
        <button v-if="lobby.canKick" class="btn btn-danger small" :disabled="busy" @click="act(m, 'kick')">{{ t("kick") }}</button>
      </div>
    </div>
    <button class="btn btn-ghost leave" :disabled="busy" @click="leave">{{ t("leaveLobby") }}</button>
  </BottomSheet>
</template>

<style scoped>
.member {
  border-radius: 12px;
  background: var(--surface-2);
  flex: none;
}
.row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 52px;
  padding: 6px 14px;
  text-align: left;
  background: transparent;
  border-radius: 12px;
}
.row:disabled {
  opacity: 1;
}
.name {
  flex: 1;
  min-width: 0;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tag {
  flex: none;
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--gold);
}
.chev {
  flex: none;
  color: var(--muted);
  font-size: 14px;
}
.member-actions {
  display: flex;
  gap: 8px;
  padding: 0 10px 10px;
}
.small {
  flex: 1;
  min-height: 44px;
  font-size: 15px;
  padding: 0 12px;
}
.leave {
  min-height: 48px;
  flex: none;
  margin-top: 6px;
  font-size: 16px;
  color: var(--danger);
}
.note {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
}
</style>
