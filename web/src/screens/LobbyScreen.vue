<script setup lang="ts">
import { PREPICK_ROLES, type LobbyView, type PrepickRole, type RunesView } from "@shared/phone-api";
import { computed, ref } from "vue";
import AutoAcceptToggle from "../components/AutoAcceptToggle.vue";
import ChampSlots from "../components/ChampSlots.vue";
import ChampIcon from "../components/ChampIcon.vue";
import ChatButton from "../components/ChatButton.vue";
import FriendsSheet from "../components/FriendsSheet.vue";
import ModeSheet from "../components/ModeSheet.vue";
import PartySheet from "../components/PartySheet.vue";
import PartyStrip from "../components/PartyStrip.vue";
import PrepickSheet from "../components/PrepickSheet.vue";
import RolePicker from "../components/RolePicker.vue";
import RunesButton from "../components/RunesButton.vue";
import { roleName, t, tMsg } from "../i18n";
import { app, clock, penaltyLabel, penaltySecondsLeft, run } from "../store";

const props = defineProps<{ lobby: LobbyView | null; runes: RunesView | null }>();
const busy = ref(false);
const inviting = ref(false);
const choosingMode = ref(false);
const prepicking = ref(false);
const showingParty = ref(false);

// The pre-picks for my first role (or for any role), shown on the Pre-picks card.
const prepickRole = computed<PrepickRole>(() => {
  const first = props.lobby?.roles[0];
  return props.lobby?.showRoles && first && (PREPICK_ROLES as readonly string[]).includes(first) ? (first as PrepickRole) : "ANY";
});
const prepickIds = computed(() => app.state?.prepicks?.[prepickRole.value]?.picks ?? []);
const prepickText = computed(() => {
  const n = prepickIds.value.length;
  if (!n) return t("prepicksNone");
  return t("prepicksCount", { n, role: prepickRole.value === "ANY" ? t("roleAny") : roleName(prepickRole.value) });
});

const rolesMissing = computed(() => {
  const l = props.lobby;
  if (!l?.showRoles) return false;
  const [first, second] = l.roles;
  return first === "UNSELECTED" || (first !== "FILL" && second === "UNSELECTED");
});

const slotsMissing = computed(() => !!props.lobby?.needsSlots && props.lobby.slots.some((s) => !s.championId));

// A delay League reported earlier (say, after cancelling a queue with a dodge timer). The queue can
// still be started; League holds the search until the timer ends.
const penalty = computed(() => {
  const kind = app.state?.penalty?.kind;
  const left = penaltySecondsLeft();
  return kind && left > 0 ? t("penaltyLeft", { label: penaltyLabel(kind), time: clock(left) }) : null;
});

const blocker = computed(() => {
  if (!props.lobby) return t("loadingLobby");
  if (props.lobby.partyIssue && props.lobby.partyIssueStops) return tMsg(props.lobby.partyIssue);
  if (!props.lobby.isLeader) return rolesMissing.value ? t("pickRolesLeaderStarts") : slotsMissing.value ? t("slotsLeaderStarts") : t("onlyLeaderStarts");
  if (props.lobby.canStartActivity) return null;
  if (rolesMissing.value) return t("pickRolesFirst");
  if (slotsMissing.value) return t("needsSlots");
  return t("cantStartYet");
});

// A party problem that may not matter in this mode: said, but I can still try.
const hint = computed(() => (!blocker.value && props.lobby?.partyIssue ? tMsg(props.lobby.partyIssue) : null));

async function startQueue() {
  busy.value = true;
  await run("queue/start");
  busy.value = false;
}
</script>

<template>
  <main class="screen lobby">
    <div class="top">
      <p class="eyebrow">{{ t("lobby") }}</p>
      <button v-if="lobby?.canChangeMode" class="mode" :aria-label="t('changeMode')" @click="choosingMode = true">
        <span class="title">{{ lobby.queueName ?? t("lobby") }}</span>
        <span class="change">{{ t("changeModeShort") }}</span>
      </button>
      <h1 v-else class="title">{{ lobby?.queueName ?? t("lobby") }}</h1>
      <PartyStrip v-if="lobby?.members.length" :lobby="lobby" @manage="showingParty = true" @invite="inviting = true" />
      <template v-else-if="lobby">
        <button class="party" @click="showingParty = true">
          <span class="sub">{{ t("playersInParty", { n: lobby.memberCount }) }}</span>
          <span class="change">{{ t("partyShort") }}</span>
        </button>
        <!-- Without a member list there are no open slots to invite from. -->
        <button v-if="lobby.canInvite" class="btn btn-ghost invite" @click="inviting = true">{{ t("inviteFriends") }}</button>
      </template>
      <p class="penalty mono" v-if="penalty" role="status">{{ penalty }}</p>
    </div>
    <div class="grow"></div>
    <RolePicker v-if="lobby?.showRoles" :roles="lobby.roles" />
    <ChampSlots v-if="lobby?.needsSlots" :slots="lobby.slots" />
    <div class="cards">
      <RunesButton v-if="runes" :runes="runes" card />
      <button class="prepicks" :aria-label="`${t('prepicks')}: ${prepickText}`" @click="prepicking = true">
        <span v-if="prepickIds.length" class="champs">
          <ChampIcon v-for="id in prepickIds.slice(0, 2)" :key="id" :id="id" :size="30" />
        </span>
        <span class="text">
          <span class="label">{{ t("prepicks") }}</span>
          <span class="name">{{ prepickText }}</span>
        </span>
      </button>
    </div>
    <ChatButton line />
    <div class="grow"></div>
    <AutoAcceptToggle bare />
    <div class="actions">
      <p v-if="blocker ?? hint" class="blocker">{{ blocker ?? hint }}</p>
      <button class="btn btn-accept btn-huge find" :disabled="!!blocker || busy" @click="startQueue">{{ t("findMatch") }}</button>
    </div>
    <FriendsSheet v-if="inviting" @close="inviting = false" />
    <PrepickSheet v-if="prepicking" :my-role="lobby?.roles[0] ?? null" @close="prepicking = false" />
    <PartySheet v-if="showingParty && lobby" :lobby="lobby" @close="showingParty = false" />
    <ModeSheet v-if="choosingMode" :current-id="lobby?.queueId ?? null" :party-size="lobby?.memberCount ?? 1" @close="choosingMode = false" />
  </main>
</template>

<style scoped>
/* Everything fits one phone screen: the two spacers take what's left (or nothing on a short screen). */
.lobby {
  gap: 12px;
}
.top {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 12px;
}
.grow {
  flex: 1;
  min-height: 0;
}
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
.invite {
  min-height: 44px;
  width: 100%;
}
.cards {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
}
.prepicks {
  min-width: 0;
  min-height: 60px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--surface);
  text-align: left;
}
.prepicks:active {
  background: var(--surface-2);
}
.champs {
  display: flex;
  gap: 4px;
  flex: none;
}
.champs :deep(.champ-icon) {
  border-radius: 8px;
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
  font-size: 15px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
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
/* Short screens (a browser with its bars showing): a smaller Find Match keeps it all on screen. */
@media (max-height: 720px) {
  .find {
    min-height: 76px;
    font-size: 24px;
  }
}
@media (max-height: 680px) {
  .lobby,
  .top {
    gap: 8px;
  }
  .find {
    min-height: 64px;
    font-size: 22px;
  }
  .blocker {
    font-size: 13px;
  }
}
</style>
