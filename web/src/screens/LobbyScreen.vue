<script setup lang="ts">
import type { LobbyView, RunesView } from "@shared/phone-api";
import { computed, ref } from "vue";
import AutoAcceptToggle from "../components/AutoAcceptToggle.vue";
import ChatButton from "../components/ChatButton.vue";
import FriendsSheet from "../components/FriendsSheet.vue";
import ModeSheet from "../components/ModeSheet.vue";
import PartySheet from "../components/PartySheet.vue";
import PartyStrip from "../components/PartyStrip.vue";
import PrepickSheet from "../components/PrepickSheet.vue";
import RolePicker from "../components/RolePicker.vue";
import RunesButton from "../components/RunesButton.vue";
import { t, tMsg } from "../i18n";
import { app, clock, penaltyLabel, penaltySecondsLeft, run } from "../store";

const props = defineProps<{ lobby: LobbyView | null; runes: RunesView | null }>();
const busy = ref(false);
const inviting = ref(false);
const choosingMode = ref(false);
const prepicking = ref(false);
const showingParty = ref(false);
// The party strip's open slots invite friends, so the button is only needed when it has none.
const stripInvites = computed(() => !!props.lobby?.members.length && props.lobby.members.length < 5);

const rolesMissing = computed(() => {
  const l = props.lobby;
  if (!l?.showRoles) return false;
  const [first, second] = l.roles;
  return first === "UNSELECTED" || (first !== "FILL" && second === "UNSELECTED");
});

// A delay League reported earlier (say, after cancelling a queue with a dodge timer). The queue can
// still be started; League holds the search until the timer ends.
const penalty = computed(() => {
  const kind = app.state?.penalty?.kind;
  const left = penaltySecondsLeft();
  return kind && left > 0 ? t("penaltyLeft", { label: penaltyLabel(kind), time: clock(left) }) : null;
});

const blocker = computed(() => {
  if (!props.lobby) return t("loadingLobby");
  if (props.lobby.partyIssue) return tMsg(props.lobby.partyIssue);
  if (!props.lobby.isLeader) return rolesMissing.value ? t("pickRolesLeaderStarts") : t("onlyLeaderStarts");
  if (props.lobby.canStartActivity) return null;
  if (rolesMissing.value) return t("pickRolesFirst");
  if (props.lobby.needsSlots) return t("needsSlots");
  return t("cantStartYet");
});

async function startQueue() {
  busy.value = true;
  await run("queue/start");
  busy.value = false;
}
</script>

<template>
  <main class="screen">
    <div class="center">
      <p class="eyebrow">{{ t("lobby") }}</p>
      <button v-if="lobby?.canChangeMode" class="mode" :aria-label="t('changeMode')" @click="choosingMode = true">
        <span class="title">{{ lobby.queueName ?? t("lobby") }}</span>
        <span class="change">{{ t("changeModeShort") }}</span>
      </button>
      <h1 v-else class="title">{{ lobby?.queueName ?? t("lobby") }}</h1>
      <PartyStrip v-if="lobby?.members.length" :lobby="lobby" @manage="showingParty = true" @invite="inviting = true" />
      <button v-else-if="lobby" class="party" @click="showingParty = true">
        <span class="sub">{{ t("playersInParty", { n: lobby.memberCount }) }}</span>
        <span class="change">{{ t("partyShort") }}</span>
      </button>
      <p class="penalty mono" v-if="penalty" role="status">{{ penalty }}</p>
    </div>
    <RolePicker v-if="lobby?.showRoles" :roles="lobby.roles" />
    <ChatButton />
    <AutoAcceptToggle />
    <div class="tools">
      <button v-if="lobby?.canInvite && !stripInvites" class="btn btn-ghost invite" @click="inviting = true">{{ t("inviteFriends") }}</button>
      <button class="btn btn-ghost invite" @click="prepicking = true">{{ t("prepicks") }}</button>
    </div>
    <div v-if="runes" class="tools">
      <RunesButton :runes="runes" />
    </div>
    <div class="actions">
      <p v-if="blocker" class="blocker">{{ blocker }}</p>
      <button class="btn btn-accept btn-huge" :disabled="!!blocker || busy" @click="startQueue">{{ t("findMatch") }}</button>
    </div>
    <FriendsSheet v-if="inviting" @close="inviting = false" />
    <PrepickSheet v-if="prepicking" :my-role="lobby?.roles[0] ?? null" @close="prepicking = false" />
    <PartySheet v-if="showingParty && lobby" :lobby="lobby" @close="showingParty = false" />
    <ModeSheet v-if="choosingMode" :current-id="lobby?.queueId ?? null" :party-size="lobby?.memberCount ?? 1" @close="choosingMode = false" />
  </main>
</template>

<style scoped>
.eyebrow {
  margin: 0;
  color: var(--gold);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.12em;
  font-size: 13px;
}
.mode {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 10px 18px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--surface);
  max-width: 100%;
}
.mode .title {
  overflow-wrap: anywhere;
}
.party {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: transparent;
}
.change {
  font-size: 13px;
  font-weight: 600;
  color: var(--gold);
}
.tools {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}
.invite {
  flex: 1;
  min-height: 48px;
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-bottom: var(--safe-bottom);
}
.penalty {
  margin: 0;
  color: var(--danger);
  font-weight: 600;
}
.blocker {
  margin: 0;
  text-align: center;
  color: var(--muted);
  font-size: 14px;
}
</style>
