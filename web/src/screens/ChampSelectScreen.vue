<script setup lang="ts">
import { AUTO_LOCK_BEFORE_MS, SWAP_KINDS, type ChampSelectView, type RunesView } from "@shared/phone-api";
import { computed, ref, watch } from "vue";
import { hurryAlert, myTurnAlert, swapRequestAlert } from "../alerts";
import BenchPanel from "../components/BenchPanel.vue";
import ChampGrid from "../components/ChampGrid.vue";
import ChampIcon from "../components/ChampIcon.vue";
import ChatButton from "../components/ChatButton.vue";
import LoadoutBar from "../components/LoadoutBar.vue";
import SwapRequests, { type SwapRequest } from "../components/SwapRequests.vue";
import SwapSheet from "../components/SwapSheet.vue";
import TeamColumn from "../components/TeamColumn.vue";
import { displayName, t } from "../i18n";
import { app, champSelectSecondsLeft, championName, run } from "../store";

const props = defineProps<{ cs: ChampSelectView; runes: RunesView | null }>();

const me = computed(() => props.cs.myTeam.find((p) => p.isMe) ?? null);
const mode = computed<"pick" | "ban">(() => props.cs.myTurn?.type ?? "pick");
const canChoose = computed(() => !!props.cs.myTurn || props.cs.canHoverIntent);

// What the client says is hovered for me right now.
const serverSelected = computed(() =>
  props.cs.myTurn ? props.cs.myTurn.championId : props.cs.canHoverIntent ? (me.value?.pickIntentId ?? 0) : 0,
);
// Optimistic selection between tap and the client confirming it.
const pending = ref(0);
watch(serverSelected, () => (pending.value = 0));
watch(
  () => props.cs.myTurn?.type,
  (type, prev) => {
    pending.value = 0;
    if (type && type !== prev) myTurnAlert();
  },
  { immediate: true },
);
const selected = computed(() => pending.value || serverSelected.value);

const listsKnown = computed(() => props.cs.pickableChampionIds.length > 0 && props.cs.bannableChampionIds.length > 0);
// The client's champion list also contains special-mode copies (e.g. id 60051 "Caitlyn"),
// so only show ids the client lists as pickable or bannable in this champ select.
const playable = computed(() => new Set([...props.cs.pickableChampionIds, ...props.cs.bannableChampionIds]));
const champions = computed(() =>
  [...app.champions.values()]
    .filter((c) => (listsKnown.value ? playable.value.has(c.id) : c.id < 10000))
    .sort((a, b) => a.name.localeCompare(b.name)),
);
// If the list for this turn hasn't arrived, don't grey everything out: the connector re-checks
// every choice against League's live list and answers with a clear error.
const enabled = computed(() => {
  const list = mode.value === "ban" ? props.cs.bannableChampionIds : props.cs.pickableChampionIds;
  return new Set(list.length ? list : champions.value.map((c) => c.id));
});

// League refuses to ban a champion a teammate is hovering or plans to play
// (BAN_LOCK_FAILED_TEAMMATE_HOVERING_CHAMPION on a live client, 2026-11-12).
const teammateWants = computed(() => {
  const ids = new Set<number>();
  for (const p of props.cs.myTeam) {
    if (p.isMe) continue;
    if (p.championId > 0) ids.add(p.championId);
    if (p.pickIntentId > 0) ids.add(p.pickIntentId);
  }
  return ids;
});
// League's pickable list keeps banned champions, so mark them (and locked-in ones) ourselves.
type Reason = "teammate" | "picked" | "banned";
const reasons = computed(() => {
  if (mode.value === "ban") return new Map<number, Reason>([...teammateWants.value].map((id) => [id, "teammate"]));
  const why = new Map<number, Reason>();
  for (const id of props.cs.lockedChampionIds) why.set(id, "picked");
  for (const id of [...props.cs.bans.myTeam, ...props.cs.bans.theirTeam]) why.set(id, "banned");
  return why;
});
const REASON_KEYS = { teammate: "reasonTeammate", picked: "reasonPicked", banned: "reasonBanned" } as const;
const reasonLabels = computed(() => new Map([...reasons.value].map(([id, r]) => [id, t(REASON_KEYS[r])])));
// Modes that offer each player only a few champions show just those, as big tiles.
const choices = computed(() => props.cs.choices);
const hasBench = computed(() => props.cs.bench !== null || !!props.cs.rerollsLeft);

// Why the hovered champion can't be locked in (teammate's pick when banning; banned or taken when picking).
const blocked = computed(() => (props.cs.myTurn ? (reasons.value.get(serverSelected.value) ?? null) : null));

// Swap requests (role, pick order, champion trade) in both directions.
const swapRequests = computed<SwapRequest[]>(() =>
  props.cs.myTeam.flatMap((player) =>
    SWAP_KINDS.flatMap((kind) => {
      const state = player.swaps[kind];
      return state === "sent" || state === "received" ? [{ player, kind, state }] : [];
    }),
  ),
);
const receivedKeys = computed(() =>
  swapRequests.value.filter((r) => r.state === "received").map((r) => `${r.kind}:${r.player.cellId}`),
);
watch(receivedKeys, (now, before) => {
  if (now.some((k) => !before?.includes(k))) swapRequestAlert();
});

// Tapping a teammate opens the offers you can send them. Follow the live player data while open.
const sheetCell = ref<number | null>(null);
const sheetPlayer = computed(() => props.cs.myTeam.find((p) => p.cellId === sheetCell.value && !p.isMe) ?? null);

const busy = ref(false);

async function choose(id: number) {
  if (!canChoose.value || busy.value) return;
  pending.value = id;
  const ok = await run("champ-select/hover", { championId: id });
  if (!ok) pending.value = 0;
}

async function lock() {
  busy.value = true;
  // Says which champion, so one hovered on the PC in this moment isn't locked in instead.
  await run("champ-select/lock", { championId: serverSelected.value });
  busy.value = false;
}

// Auto-lock: say when Ward will lock in my turn, or that it's off for this game.
const autoLock = computed(() => {
  const al = app.state?.autoLock;
  const type = props.cs.myTurn?.type;
  if (!al || !type) return null;
  if (al.armed) return "armed";
  return al.skipped && al[type] ? "skipped" : null;
});
const lockSeconds = AUTO_LOCK_BEFORE_MS / 1000;
const autoLockBusy = ref(false);
async function skipAutoLock(skip: boolean) {
  autoLockBusy.value = true;
  await run("settings/auto-lock/skip", { skip });
  autoLockBusy.value = false;
}

const canLock = computed(() => !!props.cs.myTurn && serverSelected.value > 0 && !busy.value && !blocked.value);

const headline = computed(() => {
  const cs = props.cs;
  if (cs.myTurn) return cs.myTurn.type === "ban" ? t("yourTurnBan") : t("yourTurnPick");
  if (choices.value.length && !cs.hasLockedPick) return t("chooseYourChampion");
  if (hasBench.value && cs.phase !== "GAME_STARTING") {
    return me.value?.championId ? t("youArePlaying", { name: championName(me.value.championId) }) : t("champSelect");
  }
  switch (cs.phase) {
    case "PLANNING":
      return t("planning");
    case "FINALIZATION":
      return t("finalizing");
    case "GAME_STARTING":
      return t("gameStarting");
  }
  const allyActive = cs.myTeam.filter((p) => p.activeAction);
  const enemyActive = cs.theirTeam.filter((p) => p.activeAction);
  const ban = (allyActive[0] ?? enemyActive[0])?.activeAction === "ban";
  if (allyActive.length && enemyActive.length) return t(ban ? "everyoneBanning" : "everyonePicking");
  if (allyActive.length === 1) return t(ban ? "playerBanning" : "playerPicking", { name: displayName(allyActive[0]!.name) });
  if (allyActive.length) return t(ban ? "teamBanning" : "teamPicking");
  if (enemyActive.length) return t(ban ? "enemyBanning" : "enemyPicking");
  return t("champSelect");
});

const subline = computed(() => {
  const cs = props.cs;
  if (cs.myTurn) return cs.myTurn.type === "ban" ? t("tapThenBan") : t("tapThenLock");
  if (choices.value.length && !cs.hasLockedPick && !canChoose.value) return t("offeredChooseOnPc");
  if (hasBench.value && cs.phase !== "GAME_STARTING") {
    if (cs.bench?.length) return cs.rerollsLeft ? t("benchOrReroll") : t("tapBench");
    if (cs.rerollsLeft) return t("rerollBelow");
  }
  if (cs.canHoverIntent && cs.phase === "PLANNING") return t("planningNote");
  if (cs.canHoverIntent) return t("showIntent");
  if (cs.phase === "FINALIZATION") return cs.hasLockedPick ? t("finalizationLocked") : "";
  if (cs.hasLockedPick) return t("lockedIn");
  return "";
});

const tone = computed(() => (props.cs.myTurn ? props.cs.myTurn.type : "idle"));
const seconds = computed(() => champSelectSecondsLeft());

// The last 10 seconds of my pick or ban: the screen flashes red so it's hard to miss.
const HURRY_SECONDS = 10;
const hurry = computed(() => !!props.cs.myTurn && !props.cs.isInfinite && seconds.value <= HURRY_SECONDS);
watch(hurry, (now, before) => {
  if (now && !before) hurryAlert();
});
</script>

<template>
  <main class="screen cs" :class="{ hurry }">
    <div v-if="hurry" class="hurry-flash" aria-hidden="true"></div>
    <header class="head" :class="tone">
      <div class="head-text">
        <h1 class="headline">{{ headline }}</h1>
        <p v-if="subline" class="subline">{{ subline }}</p>
      </div>
      <div v-if="!cs.isInfinite" class="clock mono" :class="{ low: hurry || seconds <= 5 }">{{ seconds }}</div>
      <ChatButton compact />
    </header>

    <div class="bans" v-if="cs.bans.myTeam.length || cs.bans.theirTeam.length">
      <div class="ban-row">
        <ChampIcon v-for="(id, i) in cs.bans.myTeam" :key="'a' + i" :id="id" :size="28" banned />
      </div>
      <span class="ban-label">{{ t("bans") }}</span>
      <div class="ban-row right">
        <ChampIcon v-for="(id, i) in cs.bans.theirTeam" :key="'e' + i" :id="id" :size="28" banned />
      </div>
    </div>

    <SwapRequests v-if="swapRequests.length" :requests="swapRequests" :me="me" />

    <section class="teams">
      <TeamColumn :players="cs.myTeam" side="ally" @select="(p) => (sheetCell = p.cellId)" />
      <TeamColumn :players="cs.theirTeam" side="enemy" />
    </section>

    <LoadoutBar
      v-if="me"
      :spells="cs.mySpells"
      :skin-id="cs.mySkinId"
      :champion-id="me.championId"
      :runes-champion-id="me.championId || me.pickIntentId"
      :can-pick-skin="cs.hasLockedPick"
      :position="me.position"
      :runes="runes"
    />

    <SwapSheet v-if="sheetPlayer" :player="sheetPlayer" :me="me" @close="sheetCell = null" />

    <BenchPanel v-if="hasBench" :bench="cs.bench" :locked="cs.benchLocked ?? []" :rerolls-left="cs.rerollsLeft" />

    <section v-if="choices.length && !cs.hasLockedPick" class="choices">
      <button
        v-for="id in choices"
        :key="id"
        class="choice"
        :class="{ on: selected === id }"
        :disabled="!canChoose"
        @click="choose(id)"
      >
        <ChampIcon :id="id" :size="88" />
        <span class="choice-name">{{ championName(id) }}</span>
      </button>
    </section>

    <ChampGrid
      v-else-if="canChoose"
      :key="cs.myTurn?.type ?? 'intent'"
      :champions="champions"
      :enabled="enabled"
      :selected="selected"
      :mode="mode"
      :reasons="reasonLabels"
      @choose="choose"
    />

    <div v-if="cs.myTurn" class="action-bar">
      <div v-if="autoLock" class="auto-lock" role="status">
        <span class="auto-lock-text">{{
          autoLock === "skipped"
            ? t("autoLockSkipped")
            : t(cs.myTurn.type === "ban" ? "autoLockArmedBan" : "autoLockArmedPick", { seconds: lockSeconds })
        }}</span>
        <button class="btn btn-ghost auto-lock-btn" :disabled="autoLockBusy" @click="skipAutoLock(autoLock === 'armed')">
          {{ autoLock === "skipped" ? t("autoLockResume") : t("autoLockSkip") }}
        </button>
      </div>
      <ChampIcon :id="serverSelected" :size="52" />
      <button class="btn btn-huge lock" :class="cs.myTurn.type === 'ban' ? 'btn-danger' : 'btn-accept'" :disabled="!canLock" @click="lock">
        <template v-if="busy">{{ t(cs.myTurn.type === "ban" ? "banningChampion" : "lockingInChampion", { name: championName(serverSelected) }) }}</template>
        <template v-else-if="!serverSelected">{{ cs.myTurn.type === "ban" ? t("chooseBan") : t("chooseChampion") }}</template>
        <template v-else-if="blocked === 'banned'">{{ t("isBanned", { name: championName(serverSelected) }) }}</template>
        <template v-else-if="blocked === 'picked'">{{ t("isTaken", { name: championName(serverSelected) }) }}</template>
        <template v-else-if="blocked">{{ t("teammateWants", { name: championName(serverSelected) }) }}</template>
        <template v-else>{{ t(cs.myTurn.type === "ban" ? "banChampion" : "lockInChampion", { name: championName(serverSelected) }) }}</template>
      </button>
    </div>
  </main>
</template>

<style scoped>
.cs {
  gap: 12px;
  padding-bottom: calc(16px + var(--safe-bottom));
}
.head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--radius);
  background: var(--surface);
  border: 1px solid var(--border);
}
.head.pick {
  background: rgba(34, 195, 120, 0.14);
  border-color: var(--accept);
}
.head.ban {
  background: rgba(229, 72, 77, 0.14);
  border-color: var(--danger);
}
/* Last 10 seconds of my turn: a red glow around the whole screen and a pulsing header. */
.hurry-flash {
  position: fixed;
  inset: 0;
  z-index: 40;
  pointer-events: none;
  box-shadow: inset 0 0 0 4px var(--danger), inset 0 0 60px 16px rgba(229, 72, 77, 0.55);
  animation: hurry-flash 0.8s ease-in-out infinite alternate;
}
@keyframes hurry-flash {
  from {
    opacity: 0.25;
  }
  to {
    opacity: 1;
  }
}
.hurry .head {
  border-color: var(--danger);
  animation: hurry-head 0.8s ease-in-out infinite alternate;
}
@keyframes hurry-head {
  from {
    background: rgba(229, 72, 77, 0.12);
  }
  to {
    background: rgba(229, 72, 77, 0.42);
  }
}
.hurry .clock {
  font-size: 38px;
}
@media (prefers-reduced-motion: reduce) {
  .hurry-flash,
  .hurry .head {
    animation: none;
  }
  .hurry .head {
    background: rgba(229, 72, 77, 0.3);
  }
}
.head-text {
  flex: 1;
  min-width: 0;
}
.headline {
  margin: 0;
  font-size: 20px;
  font-weight: 800;
}
.subline {
  margin: 2px 0 0;
  color: var(--muted);
  font-size: 13px;
}
.clock {
  font-size: 30px;
  font-weight: 800;
  min-width: 48px;
  text-align: right;
}
.clock.low {
  color: var(--danger);
}
.bans {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ban-row {
  flex: 1;
  display: flex;
  gap: 4px;
}
.ban-row.right {
  justify-content: flex-end;
}
.ban-label {
  font-size: 11px;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.1em;
}
.choices {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
}
.choice {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 10px;
  min-width: 112px;
  border-radius: var(--radius);
  background: var(--surface);
  border: 2px solid var(--border);
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.choice.on {
  border-color: var(--accept);
  background: rgba(34, 195, 120, 0.14);
}
.choice:disabled {
  cursor: default;
  opacity: 0.8;
}
.choice-name {
  font-size: 15px;
  font-weight: 700;
}
.teams {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.action-bar {
  position: sticky;
  bottom: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 0 var(--safe-bottom);
  margin-top: auto;
  flex-wrap: wrap;
  background: linear-gradient(to top, var(--bg) 75%, transparent);
}
.auto-lock {
  flex-basis: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 6px 6px 12px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--surface);
  font-size: 14px;
}
.auto-lock-text {
  flex: 1;
  min-width: 0;
}
.auto-lock-btn {
  flex: none;
  width: auto;
  min-height: 40px;
  padding: 6px 12px;
  font-size: 14px;
}
.lock {
  flex: 1;
  min-height: 64px;
  font-size: 20px;
}
</style>
