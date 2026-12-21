/** Test helpers: mounts a component with Vue itself, and builds the state Ward would send. */

import type { ChampSelectView, LobbyView, PhoneState } from "@shared/phone-api";
import { createApp, h, nextTick, reactive, type Component } from "vue";

export function mount<P extends object>(component: Component, props: P) {
  const live = reactive({ ...props }) as P;
  const el = document.createElement("div");
  document.body.append(el);
  const app = createApp({ render: () => h(component, live) });
  app.mount(el);
  return {
    el,
    /** Change these to update the component. */
    props: live,
    text: () => el.textContent ?? "",
    button: (label: string | RegExp) => {
      const found = [...el.querySelectorAll("button")].find((b) => {
        const text = `${b.textContent} ${b.getAttribute("aria-label") ?? ""}`;
        return typeof label === "string" ? text.includes(label) : label.test(text);
      });
      if (!found) throw new Error(`no button "${label}" in: ${el.textContent}`);
      return found;
    },
    unmount: () => (app.unmount(), el.remove()),
  };
}

export async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await nextTick();
}

export const lobby = (extra: Partial<LobbyView> = {}): LobbyView => ({
  queueId: 440,
  queueName: "Ranked Flex",
  isLeader: true,
  canKick: true,
  members: [],
  canStartActivity: true,
  memberCount: 1,
  canInvite: true,
  canChangeMode: true,
  showRoles: true,
  roles: ["TOP", "JUNGLE"],
  needsSlots: false,
  slots: [],
  partyIssue: null,
  partyIssueStops: false,
  ...extra,
});

export const champSelect = (extra: Partial<ChampSelectView> = {}): ChampSelectView => ({
  phase: "BAN_PICK",
  timeLeftMs: 20_000,
  isInfinite: false,
  myTeam: [
    { cellId: 0, name: "You", position: "top", championId: 0, pickIntentId: 0, isMe: true, activeAction: "pick", isBot: false, pickTurn: 1, swaps: {} },
  ],
  theirTeam: [],
  bans: { myTeam: [], theirTeam: [] },
  myTurn: { type: "pick", championId: 0 },
  canHoverIntent: true,
  hasLockedPick: false,
  pickableChampionIds: [1, 2],
  bannableChampionIds: [1, 2],
  mySpells: [4, 12],
  mySkinId: 0,
  lockedChampionIds: [],
  bench: null,
  benchLocked: [],
  rerollsLeft: null,
  choices: [],
  ...extra,
});

export const phoneState = (extra: Partial<PhoneState> = {}): PhoneState => ({
  lcu: "connected",
  phase: "Lobby",
  lobby: null,
  queue: null,
  readyCheck: null,
  champSelect: null,
  runes: null,
  invitations: [],
  game: null,
  postGame: null,
  chat: null,
  penalty: null,
  autoAccept: false,
  prepicks: Object.fromEntries(["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY", "ANY"].map((r) => [r, { picks: [], pickBans: [], bans: [] }])) as unknown as PhoneState["prepicks"],
  autoLock: { pick: false, ban: false, skipped: false, armed: false },
  locale: "en_US",
  ...extra,
});
