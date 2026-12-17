<script setup lang="ts">
import type { LobbyMemberView, LobbyView } from "@shared/phone-api";
import { computed } from "vue";
import { displayName, roleName, t } from "../i18n";
import AssetImage from "./AssetImage.vue";
import RoleIcon from "./RoleIcon.vue";

/**
 * The party at a glance, like League's lobby: one slot per player (leader crowned, me in gold),
 * then open slots that invite friends. In modes with roles, each portrait carries that player's
 * first and second role. Tapping a player opens the party sheet.
 */
const props = defineProps<{ lobby: LobbyView }>();
const emit = defineEmits<{ manage: []; invite: [] }>();

const PARTY_SLOTS = 5;
const members = computed(() => props.lobby.members);
const openSlots = computed(() => (props.lobby.canInvite ? Math.max(0, PARTY_SLOTS - members.value.length) : 0));
const label = (m: LobbyMemberView) => displayName(m.name);
const roles = computed(() => props.lobby.showRoles);
/** Fill needs no second role, so it shows alone. */
const badgeRoles = (m: LobbyMemberView) => (m.roles[0] === "FILL" ? [m.roles[0]] : m.roles);
const roleText = (m: LobbyMemberView) => m.roles.filter((r) => r !== "UNSELECTED").map(roleName).join(" / ") || roleName("UNSELECTED");
function slotLabel(m: LobbyMemberView): string {
  const parts = [label(m)];
  if (m.isLeader) parts.push(t("partyLeader"));
  if (roles.value) parts.push(roleText(m));
  return parts.join(", ");
}
</script>

<template>
  <div class="strip" :class="{ roles }" role="list" :aria-label="t('party')">
    <button
      v-for="(m, i) in members"
      :key="m.handle || `m-${i}`"
      type="button"
      role="listitem"
      class="slot"
      :class="{ me: m.isMe, leader: m.isLeader }"
      :aria-label="slotLabel(m)"
      @click="emit('manage')"
    >
      <span class="avatar">
        <AssetImage class="icon" kind="profile" :id="m.iconId" :width="52">
          <span class="initial">{{ label(m).slice(0, 1).toUpperCase() }}</span>
        </AssetImage>
        <span v-if="m.isLeader" class="crown" aria-hidden="true">♛</span>
        <span v-if="roles" class="badges" aria-hidden="true">
          <span v-for="(r, at) in badgeRoles(m)" :key="at" class="badge" :class="{ empty: r === 'UNSELECTED' }"><RoleIcon :role="r" /></span>
        </span>
      </span>
      <span class="name">{{ label(m) }}</span>
    </button>
    <button v-for="n in openSlots" :key="`open-${n}`" type="button" role="listitem" class="slot open" :aria-label="t('inviteFriends')" @click="emit('invite')">
      <span class="avatar"><span class="plus" aria-hidden="true">+</span></span>
      <span class="name">{{ t("invite") }}</span>
    </button>
  </div>
  <button type="button" class="manage" @click="emit('manage')">{{ t("manageParty") }}</button>
</template>

<style scoped>
.strip {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px 6px;
  width: 100%;
  margin-top: 6px;
}
.slot {
  width: 62px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 0;
  background: none;
  border: 0;
}
.avatar {
  position: relative;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--surface);
  border: 2px solid var(--border);
}
.slot.me .avatar {
  border-color: var(--gold);
  box-shadow: 0 0 0 3px rgba(214, 180, 106, 0.14);
}
.icon {
  border-radius: 50%;
  background: var(--surface);
}
.initial {
  font-size: 22px;
  font-weight: 800;
  color: var(--text);
}
.slot.me .initial {
  color: var(--gold);
}
.crown {
  position: absolute;
  top: -11px;
  left: 50%;
  transform: translateX(-50%);
  font-size: 15px;
  line-height: 1;
  color: var(--gold);
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
}
.badges {
  position: absolute;
  bottom: -12px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 1px;
}
.badge {
  width: 26px;
  height: 26px;
  padding: 4px;
  border-radius: 50%;
  background: #0e131d;
  border: 1.5px solid #3a4660;
  color: var(--gold);
}
.badge.empty {
  color: var(--muted);
}
.slot.me .badge {
  border-color: var(--gold);
}
.strip.roles .name {
  margin-top: 10px;
}
.slot.open .avatar {
  border-style: dashed;
  background: transparent;
}
.plus {
  font-size: 24px;
  font-weight: 300;
  color: var(--muted);
}
.name {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 600;
}
.slot.me .name {
  color: var(--gold);
}
.slot.open .name {
  color: var(--muted);
  font-weight: 500;
}
.slot:active .avatar {
  transform: scale(0.95);
}
.manage {
  min-height: 36px;
  padding: 4px 12px;
  border: 0;
  background: none;
  color: var(--gold);
  font-size: 13px;
  font-weight: 600;
}
</style>
