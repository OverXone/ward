<script setup lang="ts">
import type { FriendOption } from "@shared/phone-api";
import { onBeforeUnmount, ref } from "vue";
import * as api from "../api";
import { displayName, friendStatus, t } from "../i18n";
import { run } from "../store";
import BottomSheet from "./BottomSheet.vue";

/**
 * Online League friends, each with an Invite button. Like the PC, friends League won't take an invite
 * for (in game, League not open, on mobile, already invited) get a greyed-out button and the reason
 * as their status. Refreshes while open so "Invited" / "Declined your invite" / "In your lobby" stay current.
 */
const emit = defineEmits<{ close: [] }>();

const friends = ref<FriendOption[] | null>(null);
const error = ref<string | null>(null);
const busy = ref<string | null>(null);

async function load() {
  try {
    friends.value = await api.fetchFriends();
    error.value = null;
  } catch (e) {
    error.value = (e as Error).message;
  }
}
void load();
const timer = window.setInterval(() => void load(), 4000);
onBeforeUnmount(() => clearInterval(timer));

const FREE = new Set<FriendOption["status"]>(["online", "hosting"]);
const FAILED = new Set<FriendOption["status"]>(["declined", "inviteFailed"]);
const statusClass = (f: FriendOption) => (FAILED.has(f.status) ? "failed" : f.canInvite && FREE.has(f.status) ? "" : "busy");

async function invite(f: FriendOption) {
  if (busy.value) return;
  busy.value = f.handle;
  await run("lobby/invite", { friend: f.handle });
  await load();
  busy.value = null;
}
</script>

<template>
  <BottomSheet :title="t('inviteFriends')" @close="emit('close')">
    <p v-if="error" class="note">{{ error }}</p>
    <p v-else-if="!friends" class="note">{{ t("loadingFriends") }}</p>
    <p v-else-if="!friends.length" class="note">{{ t("noFriendsOnline") }}</p>
    <div v-for="f in friends ?? []" :key="f.handle" class="friend">
      <span class="text">
        <span class="name">{{ displayName(f.name) }}</span>
        <span class="status" :class="statusClass(f)">{{ friendStatus(f.status) }}</span>
      </span>
      <button v-if="f.status !== 'inLobby'" class="btn invite" :class="f.canInvite ? 'btn-accept' : 'off'" :disabled="!f.canInvite || !!busy" @click="invite(f)">
        {{ busy === f.handle ? t("inviting") : t("invite") }}
      </button>
    </div>
  </BottomSheet>
</template>

<style scoped>
.friend {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  padding: 6px 4px 6px 12px;
  border-radius: 12px;
  background: var(--surface-2);
  flex: none;
}
.text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.name {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.status {
  font-size: 12px;
  color: var(--accept);
}
.status.busy {
  color: var(--muted);
}
.status.failed {
  color: var(--danger);
}
.invite {
  width: auto;
  flex: none;
  min-height: 44px;
  padding: 0 18px;
  font-size: 16px;
}
/* Greyed out like the PC's "Invite to Game" for friends who can't take an invite. */
.invite.off {
  background: transparent;
  color: var(--muted);
  opacity: 0.6;
}
.note {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
}
</style>
