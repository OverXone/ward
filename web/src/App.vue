<script setup lang="ts">
import { computed, ref, watchEffect } from "vue";
import InvitationCards from "./components/InvitationCards.vue";
import ModeSheet from "./components/ModeSheet.vue";
import ChampSelectScreen from "./screens/ChampSelectScreen.vue";
import LobbyScreen from "./screens/LobbyScreen.vue";
import PairScreen from "./screens/PairScreen.vue";
import QueueScreen from "./screens/QueueScreen.vue";
import ReadyCheckScreen from "./screens/ReadyCheckScreen.vue";
import StatusScreen from "./screens/StatusScreen.vue";
import { app, unpairPhone } from "./store";
import { keepAwake } from "./wake";

type View =
  | { kind: "pair" }
  | { kind: "status"; title: string; sub?: string; spinner?: boolean; emoji?: string }
  | { kind: "lobby" }
  | { kind: "queue" }
  | { kind: "ready" }
  | { kind: "champ" };

const view = computed<View>(() => {
  if (app.pairing) return { kind: "status", title: "Signing in…", spinner: true };
  if (!app.paired) return { kind: "pair" };
  const s = app.state;
  if (!s) return { kind: "status", title: "Connecting to your PC…", sub: "Make sure Ward is running and you're on the same Wi-Fi. If the Ward window says the PC's address changed, scan its QR code.", spinner: true };
  if (s.lcu !== "connected")
    return { kind: "status", title: "Waiting for League", sub: "Start the League of Legends client on your PC.", spinner: true };
  if (s.readyCheck?.state === "InProgress") return { kind: "ready" };
  switch (s.phase) {
    case "ChampSelect":
      return s.champSelect ? { kind: "champ" } : { kind: "status", title: "Champion select", spinner: true };
    case "Lobby":
      return { kind: "lobby" };
    case "Matchmaking":
      return { kind: "queue" };
    case "ReadyCheck":
      return { kind: "status", title: "Match found", spinner: true };
    case "GameStart":
    case "InProgress":
      if (s.game === "loading") return { kind: "status", title: "Loading into game", sub: "Your game starts once everyone has loaded in.", spinner: true };
      return { kind: "status", title: "Game in progress", sub: "Good luck, have fun!", emoji: "⚔️" };
    case "Reconnect":
      return { kind: "status", title: "Game in progress", sub: "Good luck, have fun!", emoji: "⚔️" };
    case "WaitingForStats":
    case "PreEndOfGame":
    case "EndOfGame":
      return { kind: "status", title: "Game over", sub: "Head back to the lobby on your PC to play again.", emoji: "🏁" };
    case null:
      return { kind: "status", title: "League is starting…", spinner: true };
    case "None":
      return { kind: "status", title: "Not in a lobby", sub: "Pick a game mode to open a lobby, or open one on your PC.", emoji: "🎮" };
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

// Offered on the calm status screens (not mid champ select), where a stray tap can't cost anything.
async function unpair() {
  if (window.confirm("Unpair this phone? The PC forgets it, and you'll need to scan the QR code or enter a code again.")) await unpairPhone();
}
</script>

<template>
  <div v-if="reconnecting" class="banner" role="status">Reconnecting to your PC…</div>
  <InvitationCards
    v-if="view.kind !== 'pair' && app.state?.lcu === 'connected' && app.state.invitations?.length"
    :invitations="app.state.invitations"
    :phase="app.state.phase"
  />
  <PairScreen v-if="view.kind === 'pair'" />
  <StatusScreen v-else-if="view.kind === 'status'" :title="view.title" :sub="view.sub" :spinner="view.spinner" :emoji="view.emoji">
    <button v-if="noLobby" class="btn btn-accept open-lobby" type="button" @click="choosingMode = true">Choose a game mode</button>
    <button v-if="app.paired && !app.pairing" class="unpair" type="button" @click="unpair">Unpair this phone</button>
  </StatusScreen>
  <ModeSheet v-if="choosingMode && noLobby" :current-id="null" :party-size="1" @close="choosingMode = false" />
  <LobbyScreen v-else-if="view.kind === 'lobby'" :lobby="app.state!.lobby" />
  <QueueScreen v-else-if="view.kind === 'queue'" :queue="app.state!.queue" :queue-name="app.state!.lobby?.queueName ?? null" />
  <ReadyCheckScreen v-else-if="view.kind === 'ready'" :ready-check="app.state!.readyCheck!" />
  <ChampSelectScreen v-else-if="view.kind === 'champ'" :cs="app.state!.champSelect!" />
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
  z-index: 20;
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
