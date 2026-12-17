<script setup lang="ts">
import { computed, ref, watchEffect } from "vue";
import InvitationCards from "./components/InvitationCards.vue";
import LanguagePicker from "./components/LanguagePicker.vue";
import ModeSheet from "./components/ModeSheet.vue";
import ChampSelectScreen from "./screens/ChampSelectScreen.vue";
import LobbyScreen from "./screens/LobbyScreen.vue";
import PairScreen from "./screens/PairScreen.vue";
import QueueScreen from "./screens/QueueScreen.vue";
import ReadyCheckScreen from "./screens/ReadyCheckScreen.vue";
import PostGameScreen from "./screens/PostGameScreen.vue";
import StatusScreen from "./screens/StatusScreen.vue";
import { t } from "./i18n";
import { app, run, unpairPhone } from "./store";
import { keepAwake } from "./wake";

type View =
  | { kind: "pair" }
  | { kind: "status"; title: string; sub?: string; spinner?: boolean; emoji?: string }
  | { kind: "lobby" }
  | { kind: "queue" }
  | { kind: "ready" }
  | { kind: "champ" }
  | { kind: "postGame" };

const view = computed<View>(() => {
  if (app.pairing) return { kind: "status", title: t("signingIn"), spinner: true };
  if (!app.paired) return { kind: "pair" };
  const s = app.state;
  if (!s) return { kind: "status", title: t("connecting"), sub: t("connectingSub"), spinner: true };
  if (s.lcu !== "connected")
    return { kind: "status", title: t("waitingLeague"), sub: t("waitingLeagueSub"), spinner: true };
  if (s.readyCheck?.state === "InProgress") return { kind: "ready" };
  switch (s.phase) {
    case "ChampSelect":
      return s.champSelect ? { kind: "champ" } : { kind: "status", title: t("champSelect"), spinner: true };
    case "Lobby":
      return { kind: "lobby" };
    case "Matchmaking":
      return { kind: "queue" };
    case "ReadyCheck":
      return { kind: "status", title: t("matchFound"), spinner: true };
    case "GameStart":
    case "InProgress":
      if (s.game === "loading") return { kind: "status", title: t("loadingGame"), sub: t("loadingGameSub"), spinner: true };
      return { kind: "status", title: t("inGame"), sub: t("glhf"), emoji: "⚔️" };
    case "Reconnect":
      return { kind: "status", title: t("inGame"), sub: t("glhf"), emoji: "⚔️" };
    case "WaitingForStats":
      return { kind: "status", title: t("gameOver"), sub: t("gameOverStats"), spinner: true };
    case "PreEndOfGame":
    case "EndOfGame":
      if (s.postGame) return { kind: "postGame" };
      return { kind: "status", title: t("gameOver"), sub: t("gameOverSub"), emoji: "🏁" };
    case null:
      return { kind: "status", title: t("leagueStarting"), spinner: true };
    case "None":
      return { kind: "status", title: t("notInLobby"), sub: t("notInLobbySub"), emoji: "🎮" };
    default:
      return { kind: "status", title: String(s.phase), emoji: "⏳" };
  }
});

// The screen stays on everywhere except while a game is being played (the loading screen counts as waiting).
const playing = computed(() => {
  const s = app.state;
  if (!s || s.lcu !== "connected") return false;
  if (s.phase === "Reconnect") return true;
  return (s.phase === "GameStart" || s.phase === "InProgress") && s.game !== "loading";
});
watchEffect(() => keepAwake(!playing.value));

const reconnecting = computed(() => app.paired && app.state && app.socket !== "open");

// No lobby open: the phone can open one in any mode.
const noLobby = computed(() => app.state?.lcu === "connected" && app.state.phase === "None");
const choosingMode = ref(false);

// League's end-of-game screens (honor vote, stats): "Play again" goes back to the lobby.
const gameOver = computed(() => {
  const phase = app.state?.lcu === "connected" ? app.state.phase : null;
  return phase === "PreEndOfGame" || phase === "EndOfGame";
});
const playingAgain = ref(false);
async function playAgain() {
  playingAgain.value = true;
  await run("lobby/play-again");
  playingAgain.value = false;
}

// Offered on the calm status screens (not mid champ select), where a stray tap can't cost anything.
async function unpair() {
  if (window.confirm(t("unpairConfirm"))) await unpairPhone();
}
</script>

<template>
  <div v-if="reconnecting" class="banner" role="status">{{ t("reconnecting") }}</div>
  <InvitationCards
    v-if="view.kind !== 'pair' && app.state?.lcu === 'connected' && app.state.invitations?.length"
    :invitations="app.state.invitations"
    :phase="app.state.phase"
  />
  <PairScreen v-if="view.kind === 'pair'" />
  <StatusScreen v-else-if="view.kind === 'status'" :title="view.title" :sub="view.sub" :spinner="view.spinner" :emoji="view.emoji">
    <button v-if="gameOver" class="btn btn-accept open-lobby" type="button" :disabled="playingAgain" @click="playAgain">{{ t("playAgain") }}</button>
    <button v-if="noLobby" class="btn btn-accept open-lobby" type="button" @click="choosingMode = true">{{ t("chooseMode") }}</button>
    <button v-if="app.paired && !app.pairing" class="unpair" type="button" @click="unpair">{{ t("unpair") }}</button>
    <LanguagePicker />
  </StatusScreen>
  <ModeSheet v-if="choosingMode && noLobby" :current-id="null" :party-size="1" @close="choosingMode = false" />
  <LobbyScreen v-else-if="view.kind === 'lobby'" :lobby="app.state!.lobby" :runes="app.state!.runes" />
  <QueueScreen v-else-if="view.kind === 'queue'" :queue="app.state!.queue" :queue-name="app.state!.lobby?.queueName ?? null" />
  <ReadyCheckScreen v-else-if="view.kind === 'ready'" :ready-check="app.state!.readyCheck!" />
  <ChampSelectScreen v-else-if="view.kind === 'champ'" :cs="app.state!.champSelect!" :runes="app.state!.runes" />
  <PostGameScreen v-else-if="view.kind === 'postGame'" :post="app.state!.postGame!" />
  <Transition name="toast">
    <div v-if="app.toast" class="toast" :class="app.toast.kind" role="alert">{{ app.toast.text }}</div>
  </Transition>
</template>

<style>
.open-lobby {
  width: auto;
  margin-top: 12px;
}
.unpair {
  margin-top: 28px;
  padding: 8px 12px;
  border: 0;
  background: none;
  color: var(--muted);
  font: inherit;
  font-size: 13px;
  text-decoration: underline;
}
.banner {
  position: sticky;
  top: 0;
  z-index: 10;
  padding: calc(6px + var(--safe-top)) 12px 6px;
  text-align: center;
  font-size: 13px;
  font-weight: 600;
  background: #3a2f12;
  color: var(--gold);
}
.toast {
  position: fixed;
  left: 16px;
  right: 16px;
  bottom: calc(96px + var(--safe-bottom));
  /* Above sheets and the rune editor, so their errors aren't hidden behind them. */
  z-index: 60;
  margin: 0 auto;
  max-width: 520px;
  padding: 12px 14px;
  border-radius: 12px;
  font-size: 15px;
  overflow-wrap: anywhere;
  background: #3b1416;
  border: 1px solid var(--danger);
}
.toast.info {
  background: var(--surface-2);
  border-color: var(--border);
}
.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
