/**
 * Holds the raw LCU resources we care about and derives the sanitised PhoneState.
 *
 * Fed by (a) a snapshot of every watched endpoint when we connect or the
 * gameflow phase changes, and (b) live websocket events in between.
 */

import { PLACEHOLDER_NAMES, type Msg } from "../shared/messages";
import { EventEmitter } from "node:events";
import type { LcuHttp } from "../lcu/http";
import { log } from "../log";
import type { LcuEvent } from "../lcu/socket";
import { Handles } from "../handles";
import { Chat, CHAT_CONVERSATIONS, chatRoomFor, type ChatMember, type ChatRoom } from "../chat";
import type { AutoLockView, InvitationView, LcuStatus, LobbyMemberView, LobbyView, PenaltyKind, PenaltyView, PhoneState, Prepicks, QueueView, ReadyCheckView, Role, RunesView } from "../shared/phone-api";
import { emptyPrepicks } from "../prepicks";
import { readPlayableChampions } from "../ownership";
import { slotViews } from "../slots";
import { deriveChampSelect, describeMode, type LcuSession } from "./champ-select";
import { LiveGameWatch, type LiveGameOptions } from "../live-game";
import { derivePostGame, gameIdOf, postGameChatMembers, type RawBallot, type RawEog, type RawMastery } from "../post-game";

/** Phases in which a game has been launched: the game itself says whether it's still loading. */
const GAME_PHASES: ReadonlySet<string> = new Set(["GameStart", "InProgress"]);
/** League's end-of-game screens: honor vote (PreEndOfGame), then the scoreboard (EndOfGame). */
const POST_GAME_PHASES: ReadonlySet<string> = new Set(["PreEndOfGame", "EndOfGame"]);
/** How often the end-of-game data is read again while League hasn't sent all of it. */
const POST_GAME_POLL_MS = 2500;
/** How many full reads in a row are repeated because League left some of it unanswered. */
const MAX_MISSED_READS = 5;

export const URI = {
  phase: "/lol-gameflow/v1/gameflow-phase",
  lobby: "/lol-lobby/v2/lobby",
  search: "/lol-matchmaking/v1/search",
  /** The lobby's view of the search: may still list a queue delay after the search was cancelled. */
  searchState: "/lol-lobby/v2/lobby/matchmaking/search-state",
  readyCheck: "/lol-matchmaking/v1/ready-check",
  session: "/lol-champ-select/v1/session",
  pickable: "/lol-champ-select/v1/pickable-champion-ids",
  bannable: "/lol-champ-select/v1/bannable-champion-ids",
  runePages: "/lol-perks/v1/pages",
  currentRunePage: "/lol-perks/v1/currentpage",
  invitations: "/lol-lobby/v2/received-invitations",
  /** The few champions League offers me in choose-from-a-few modes (allowSubsetChampionPicks). */
  subset: "/lol-lobby-team-builder/champ-select/v1/subset-champion-list",
  /** League's end-of-game screen (see post-game.ts). */
  eog: "/lol-end-of-game/v1/eog-stats-block",
  ballot: "/lol-honor-v2/v1/ballot",
  mastery: "/lol-end-of-game/v1/champion-mastery-updates",
} as const;

type Key = keyof typeof URI;
export const WATCHED_URIS: ReadonlySet<string> = new Set(Object.values(URI));
const KEY_BY_URI = new Map<string, Key>(Object.entries(URI).map(([k, v]) => [v, k as Key]));

export interface RawLobby {
  canStartActivity?: boolean;
  localMember?: {
    isLeader?: boolean;
    summonerId?: unknown;
    puuid?: unknown;
    allowedInviteOthers?: boolean;
    allowedKickOthers?: boolean;
    allowedChangeActivity?: boolean;
    firstPositionPreference?: unknown;
    secondPositionPreference?: unknown;
    playerSlots?: unknown;
  };
  gameConfig?: { queueId?: number; gameMode?: unknown; showPositionSelector?: boolean; showQuickPlaySlotSelection?: boolean };
  members?: unknown[];
  multiUserChatId?: unknown;
  /** Party problems that stop the queue. League still says canStartActivity: true with these. */
  restrictions?: { restrictionCode?: unknown }[];
}

const ROLE_SET: ReadonlySet<string> = new Set<Role>(["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY", "FILL", "UNSELECTED"]);
/** League's role string, or UNSELECTED for anything else (empty, missing, unknown). */
export const roleOf = (v: unknown): Role => (typeof v === "string" && ROLE_SET.has(v) ? (v as Role) : "UNSELECTED");

export interface RawSearch {
  searchState?: string;
  timeInQueue?: number;
  estimatedQueueTime?: number;
  isCurrentlyInQueue?: boolean;
  errors?: { errorType?: string; message?: string; penaltyTimeRemaining?: number }[];
  lowPriorityData?: { penaltyTimeRemaining?: number };
}

interface RawReadyCheck {
  state?: string;
  playerResponse?: string;
  timer?: number;
}

/** The subset of a /lol-perks/v1/pages entry we read. */
export interface RawRunePage {
  id?: unknown;
  name?: unknown;
  isEditable?: unknown;
  isValid?: unknown;
  current?: unknown;
  primaryStyleId?: unknown;
  subStyleId?: unknown;
  selectedPerkIds?: unknown;
  isTemporary?: unknown;
  isDeletable?: unknown;
}

/** The subset of a /lol-lobby/v2/received-invitations entry we read. */
export interface RawInvitation {
  invitationId?: unknown;
  state?: unknown;
  canAcceptInvitation?: unknown;
  fromSummonerId?: unknown;
  fromSummonerName?: unknown;
  gameConfig?: { queueId?: unknown };
}

type Raw = {
  phase: string | null;
  lobby: RawLobby | null;
  search: RawSearch | null;
  searchState: RawSearch | null;
  readyCheck: RawReadyCheck | null;
  session: LcuSession | null;
  pickable: number[] | null;
  bannable: number[] | null;
  runePages: RawRunePage[] | null;
  currentRunePage: RawRunePage | null;
  invitations: RawInvitation[] | null;
  subset: number[] | null;
  eog: RawEog | null;
  ballot: RawBallot | null;
  mastery: RawMastery | null;
};

const emptyRaw = (): Raw => ({
  phase: null,
  lobby: null,
  search: null,
  searchState: null,
  readyCheck: null,
  session: null,
  pickable: null,
  bannable: null,
  runePages: null,
  currentRunePage: null,
  invitations: null,
  subset: null,
  eog: null,
  ballot: null,
  mastery: null,
});

/** Champion ids from a list the client sent (integers, or integer strings), or null if it isn't a list. */
export function championIds(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const ids: number[] = [];
  for (const v of value) {
    const n = typeof v === "string" && /^\d{1,6}$/.test(v) ? Number(v) : v;
    if (Number.isInteger(n) && (n as number) > 0) ids.push(n as number);
  }
  return ids;
}

/** Short description of an unexpected answer's shape for the log (no secrets in these endpoints). */
function describeAnswer(value: unknown): string {
  if (value === null || value === undefined) return "nothing (error or 404)";
  if (Array.isArray(value)) {
    const sample = JSON.stringify(value.slice(0, 3)).slice(0, 80);
    return `a list of ${value.length} (${sample})`;
  }
  if (typeof value === "object") return `an object with keys ${Object.keys(value).slice(0, 8).join(",") || "(none)"}`;
  return `a ${typeof value} (${String(value).slice(0, 40)})`;
}

/** A lobby member as League sends it (LolLobbyLobbyParticipantDto); the name is often missing. */
export interface RawLobbyMember {
  summonerId?: unknown;
  puuid?: unknown;
  isLeader?: unknown;
  isBot?: unknown;
  gameName?: unknown;
  summonerName?: unknown;
  summonerIconId?: unknown;
  firstPositionPreference?: unknown;
  secondPositionPreference?: unknown;
}

/** The lobby's members, read from League's raw list. Who's who is matched by summoner id or puuid. */
export function lobbyMembers(lobby: RawLobby | null): RawLobbyMember[] {
  const list = Array.isArray(lobby?.members) ? lobby.members : [];
  return list.filter((m): m is RawLobbyMember => !!m && typeof m === "object");
}

export function isMyMember(lobby: RawLobby, m: RawLobbyMember): boolean {
  const me = lobby.localMember;
  return (isId(m.summonerId) && m.summonerId === me?.summonerId) || (typeof m.puuid === "string" && m.puuid !== "" && m.puuid === me?.puuid);
}

/** Whether League lets me remove players. Clients without allowedKickOthers: the leader only. */
export function canKick(lobby: RawLobby | null): boolean {
  const me = lobby?.localMember;
  return typeof me?.allowedKickOthers === "boolean" ? me.allowedKickOthers : !!me?.isLeader;
}

function memberView(lobby: RawLobby, m: RawLobbyMember, handles: Handles | undefined, names: ReadonlyMap<number, string>): LobbyMemberView {
  const isMe = isMyMember(lobby, m);
  const bot = m.isBot === true;
  const own = [m.gameName, m.summonerName].find((n): n is string => typeof n === "string" && n.trim() !== "");
  const looked = isId(m.summonerId) ? names.get(m.summonerId) : undefined;
  const name = isMe ? PLACEHOLDER_NAMES.you : bot ? PLACEHOLDER_NAMES.bot : (own?.trim().slice(0, 32) ?? looked ?? PLACEHOLDER_NAMES.teammate);
  return {
    handle: handles && !bot && isId(m.summonerId) ? handles.handle("member", m.summonerId) : "",
    name,
    isMe,
    isLeader: m.isLeader === true,
    iconId: isId(m.summonerIconId) ? m.summonerIconId : 0,
    // My own roles come from localMember, like LobbyView.roles, so the two never disagree.
    roles: isMe
      ? [roleOf(lobby.localMember?.firstPositionPreference), roleOf(lobby.localMember?.secondPositionPreference)]
      : [roleOf(m.firstPositionPreference), roleOf(m.secondPositionPreference)],
  };
}

export function deriveLobby(
  lobby: RawLobby | null,
  queueName: string | null,
  handles?: Handles,
  names: ReadonlyMap<number, string> = new Map(),
): LobbyView | null {
  if (!lobby) return null;
  const queueId = lobby.gameConfig?.queueId;
  return {
    queueId: Number.isInteger(queueId) ? (queueId as number) : null,
    queueName,
    isLeader: !!lobby.localMember?.isLeader,
    canKick: canKick(lobby),
    members: lobbyMembers(lobby).map((m) => memberView(lobby, m, handles, names)),
    canStartActivity: !!lobby.canStartActivity,
    memberCount: Array.isArray(lobby.members) ? lobby.members.length : 1,
    // Older clients don't send allowedInviteOthers; then only the leader is assumed to be allowed.
    canInvite: typeof lobby.localMember?.allowedInviteOthers === "boolean" ? lobby.localMember.allowedInviteOthers : !!lobby.localMember?.isLeader,
    canChangeMode: canChangeMode(lobby),
    showRoles: !!lobby.gameConfig?.showPositionSelector,
    roles: [roleOf(lobby.localMember?.firstPositionPreference), roleOf(lobby.localMember?.secondPositionPreference)],
    needsSlots: !!lobby.gameConfig?.showQuickPlaySlotSelection,
    slots: lobby.gameConfig?.showQuickPlaySlotSelection ? slotViews(lobby.localMember?.playerSlots) : [],
    partyIssue: partyIssue(lobby),
    partyIssueStops: partyIssueStops(lobby),
  };
}

const REAL_ROLES: ReadonlySet<Role> = new Set(["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"]);

const FLEX_QUEUE_ID = 440;
const rolesRestricted = (lobby: RawLobby) =>
  (Array.isArray(lobby.restrictions) ? lobby.restrictions : []).some(
    (r) => typeof r?.restrictionCode === "string" && /PartyPositionCoverage/.test(r.restrictionCode),
  );

/** Whether partyIssue surely stops the queue: League says so, or it's Ranked Flex, where that was seen. */
export function partyIssueStops(lobby: RawLobby): boolean {
  return partyIssue(lobby) !== null && (rolesRestricted(lobby) || lobby.gameConfig?.queueId === FLEX_QUEUE_ID);
}

/**
 * Live client, 2026-12-01 (Ranked Flex): two players with Jungle first gave the lobby restriction
 * QPPartyPositionCoverageRestriction with canStartActivity still true; starting the queue then
 * failed with GATEKEEPER_RESTRICTED and the PC said primary selections must be unique.
 */
export function partyIssue(lobby: RawLobby): Msg | null {
  const restricted = rolesRestricted(lobby);
  // Modes without roles (ARAM) may still carry everyone's old choice.
  if (!restricted && !lobby.gameConfig?.showPositionSelector) return null;
  const members = Array.isArray(lobby.members) ? lobby.members : [];
  const firsts = members.map((m) => roleOf((m as { firstPositionPreference?: unknown } | null)?.firstPositionPreference));
  const mine = roleOf(lobby.localMember?.firstPositionPreference);
  const doubled = firsts.find((r, i) => REAL_ROLES.has(r) && firsts.indexOf(r) !== i);
  if (doubled) return { code: doubled === mine ? "partySameRoleMine" : "partySameRoleOthers", params: { role: doubled } };
  if (restricted) return { code: "partyRolesDontFit" };
  return null;
}

/** Whether League lets me switch this lobby's mode. Clients without allowedChangeActivity: the leader only. */
export function canChangeMode(lobby: RawLobby | null): boolean {
  const me = lobby?.localMember;
  return typeof me?.allowedChangeActivity === "boolean" ? me.allowedChangeActivity : !!me?.isLeader;
}

const isId = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;
const styleId = (v: unknown) => (isId(v) ? v : 0);

/** Pages the phone can choose from. Custom pages first, then League's presets, each in the client's order. */
export function deriveRunes(pages: RawRunePage[] | null, current: RawRunePage | null, handles: Handles): RunesView | null {
  if (!Array.isArray(pages)) return null;
  // Live client (2026-11-13): there's no /currentpage event, but every pages event carries `current`,
  // so the flag wins; the /currentpage answer is only used when no page is flagged.
  const flagged = pages.some((p) => p?.current === true);
  const currentId = isId(current?.id) ? current.id : null;
  const list = pages
    .filter((p) => p && isId(p.id) && typeof p.name === "string" && p.isTemporary !== true)
    .map((p) => ({
      handle: handles.handle("page", p.id as number),
      name: (p.name as string).trim().slice(0, 40) || "Rune page",
      primaryStyleId: styleId(p.primaryStyleId),
      subStyleId: styleId(p.subStyleId),
      isEditable: p.isEditable !== false,
      isDeletable: p.isEditable !== false && p.isDeletable !== false,
      isValid: p.isValid !== false,
      isCurrent: flagged ? p.current === true : p.id === currentId,
      perkIds: Array.isArray(p.selectedPerkIds) ? p.selectedPerkIds.filter(isId).slice(0, 9) : [],
    }));
  return { pages: [...list.filter((p) => p.isEditable), ...list.filter((p) => !p.isEditable)] };
}

/** Pending invitations in League's order. Names and queues come from caches filled elsewhere. */
export function deriveInvitations(
  raw: RawInvitation[] | null,
  names: ReadonlyMap<number, string>,
  queueNames: ReadonlyMap<number, string>,
  handles: Handles,
): InvitationView[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((i) => i && typeof i.invitationId === "string" && i.invitationId.length > 0 && i.state === "Pending")
    .map((i) => {
      const sent = typeof i.fromSummonerName === "string" ? i.fromSummonerName.trim() : "";
      const looked = isId(i.fromSummonerId) ? names.get(i.fromSummonerId) : undefined;
      const queueId = i.gameConfig?.queueId;
      return {
        handle: handles.handle("invite", i.invitationId as string),
        from: (looked || sent || PLACEHOLDER_NAMES.aFriend).slice(0, 32),
        queueName: isId(queueId) ? (queueNames.get(queueId) ?? null) : null,
        canAccept: i.canAcceptInvitation !== false,
      };
    });
}

/** The longest wait a search answer reports, and what kind it is (null = none). */
export function penaltyOf(search: RawSearch | null): { seconds: number; kind: PenaltyKind } | null {
  if (!search || typeof search !== "object") return null;
  let best: { seconds: number; kind: PenaltyKind } | null = null;
  for (const e of Array.isArray(search.errors) ? search.errors : []) {
    const seconds = Number(e?.penaltyTimeRemaining);
    if (seconds > 0 && (!best || seconds > best.seconds)) {
      best = { seconds, kind: /DODGE|READY_CHECK/i.test(String(e?.errorType ?? "")) ? "dodge" : "delay" };
    }
  }
  const low = Number(search.lowPriorityData?.penaltyTimeRemaining);
  if (low > 0 && (!best || low > best.seconds)) best = { seconds: low, kind: "lowPriority" };
  return best;
}

/** Phases in which League can report a queue delay; outside them, a search answer is left over from before. */
const PENALTY_PHASES: ReadonlySet<string> = new Set(["Lobby", "Matchmaking"]);
/** Phases that mean a match was found, so any queue delay is over. */
const MATCH_PHASES: ReadonlySet<string> = new Set(["ReadyCheck", "ChampSelect", "GameStart", "InProgress", "Reconnect"]);

export function deriveQueue(search: RawSearch | null): QueueView | null {
  if (!search) return null;
  const errors = Array.isArray(search.errors) ? search.errors : [];
  const penalty = penaltyOf(search);
  return {
    searchState: String(search.searchState ?? "Invalid"),
    timeInQueue: Math.max(0, Number(search.timeInQueue) || 0),
    estimatedQueueTime: Math.max(0, Number(search.estimatedQueueTime) || 0),
    penaltySeconds: penalty ? Math.ceil(penalty.seconds) : 0,
    errors: errors
      .map((e) => String(e.message || e.errorType || ""))
      .filter(Boolean)
      .map((s) => s.slice(0, 120)),
  };
}

export function deriveReadyCheck(rc: RawReadyCheck | null): ReadyCheckView | null {
  if (!rc) return null;
  return {
    state: String(rc.state ?? "Invalid"),
    playerResponse: String(rc.playerResponse ?? "None"),
    timer: Math.max(0, Number(rc.timer) || 0),
  };
}

export declare interface Store {
  on(event: "change", listener: (state: PhoneState) => void): this;
  on(event: "phase", listener: (phase: string | null) => void): this;
}

export class Store extends EventEmitter {
  private raw: Raw = emptyRaw();
  private http: LcuHttp | null = null;
  private lcuStatus: LcuStatus = "searching";
  private queueNames = new Map<number, string>();
  /** The client's language ("es_ES"), read once per connection. */
  private locale: string | null = null;
  private lastJson = "";
  private snapshotRetry: NodeJS.Timeout | null = null;
  /** Bumped by every live event, so a slower HTTP snapshot never overwrites newer event data. */
  private versions = new Map<Key, number>();
  private listsFetchedAt = 0;
  private listsFetching = false;
  private lastCsPhase: string | null = null;
  private oddListsLogged = new Set<string>();
  private lastModeLine = "";
  private subsetFetchedAt = 0;
  /** Champions I can play (see ownership.ts), read once per champ select that has a bench. */
  private playable: ReadonlySet<number> | null = null;
  private playableFetchedAt = 0;
  /** Riot ID game names of people who invited me and of lobby members, by summoner id. */
  private summonerNames = new Map<number, string>();
  private summonerLookups = new Set<number>();
  private invitationPoll: NodeJS.Timeout | null = null;
  private postGamePoll: NodeJS.Timeout | null = null;
  /** The mode of the last lobby, for the end-of-game screen (League drops the lobby during the game). */
  private lastQueueId: number | null = null;
  /** The honor votes League gave me for a game before I used any (see honorsLeft in post-game.ts). */
  private startVotes: { gameId: number; votes: number } | null = null;
  /**
   * The end-of-game stats League still served when the last game started. League keeps serving a
   * game's stats until the next game's arrive (live client, 2026-12-17), so they're never shown again.
   */
  private staleEogGameId: number | null = null;
  /** Opaque names the phone uses for rune pages, invitations and friends (see handles.ts). */
  readonly handles = new Handles();
  /** The lobby's or champ select's chat. */
  readonly chat = new Chat(() => this.recompute());
  /** Loading screen or started, while a game runs (see live-game.ts). */
  private readonly liveGame: LiveGameWatch;
  /** The queue delay League last reported, kept after a cancelled search drops it (see notePenalty). */
  private penalty: { endsAt: number; kind: PenaltyKind } | null = null;
  /** The last delay read from each search endpoint: a left-over answer repeats it exactly. */
  private penaltyReadings = new Map<Key, number>();
  private penaltyTimer: NodeJS.Timeout | null = null;
  /** Full reads in a row that League didn't answer completely. */
  private missedReads = 0;
  private readonly now: () => number;
  private autoAccept = false;
  private prepicks: Prepicks = emptyPrepicks();
  private autoLock: AutoLockView = { pick: false, ban: false, skipped: false, armed: false };
  state: PhoneState;

  constructor(opts: { liveGame?: LiveGameOptions; now?: () => number } = {}) {
    super();
    this.now = opts.now ?? Date.now;
    this.liveGame = new LiveGameWatch(() => this.recompute(), opts.liveGame);
    this.state = this.derive();
  }

  /** Shown on the phone (the setting itself lives in auto-accept.ts). */
  setAutoAccept(on: boolean): void {
    this.autoAccept = on;
    this.recompute();
  }

  /** Shown on the phone (the lists themselves live in prepicks.ts). */
  setPrepicks(prepicks: Prepicks): void {
    this.prepicks = prepicks;
    this.recompute();
  }

  /** Shown on the phone (the setting itself lives in prepicks.ts). */
  setAutoLock(view: AutoLockView): void {
    // prepicks.ts calls this after every change here. Recomputing for nothing would make another
    // change (the turn timer moved a millisecond), and the two would keep each other going.
    const now = this.autoLock;
    if (view.pick === now.pick && view.ban === now.ban && view.skipped === now.skipped && view.armed === now.armed) return;
    this.autoLock = view;
    this.recompute();
  }

  setLcuStatus(status: LcuStatus): void {
    this.lcuStatus = status;
    this.recompute();
  }

  attach(http: LcuHttp): void {
    this.http = http;
    this.raw = emptyRaw();
    this.lastCsPhase = null;
    this.playable = null;
    this.playableFetchedAt = 0;
    this.queueNames.clear();
    this.locale = null;
    this.summonerNames.clear();
    this.summonerLookups.clear();
    this.lastQueueId = null;
    this.handles.clear();
    this.clearPenalty();
    this.chat.attach(http);
    void this.refreshAll();
    // The client's API list names no event for received invitations, so also re-read them (GET only).
    if (this.invitationPoll) clearInterval(this.invitationPoll);
    this.invitationPoll = setInterval(() => void this.pollInvitations(), 5000);
    this.invitationPoll.unref?.();
  }

  detach(): void {
    this.http = null;
    this.raw = emptyRaw();
    this.chat.detach();
    this.clearPenalty();
    if (this.invitationPoll) clearInterval(this.invitationPoll);
    this.invitationPoll = null;
    this.stopPostGamePoll();
    if (this.snapshotRetry) clearTimeout(this.snapshotRetry);
    this.snapshotRetry = null;
    this.recompute();
  }

  /** The champion lists as League pushed them (events win over HTTP answers, see applyFetched). */
  championLists(): { pickable: readonly number[]; bannable: readonly number[] } {
    // Only while champ select is on, so a list left over from an earlier one is never used.
    if (!this.raw.session) return { pickable: [], bannable: [] };
    return { pickable: this.raw.pickable ?? [], bannable: this.raw.bannable ?? [] };
  }

  /** Champions I can play, or null when not known (no bench champ select, or the client won't say). */
  playableChampions(): ReadonlySet<number> | null {
    return this.raw.session ? this.playable : null;
  }

  /** Latest raw session (used by actions as a fallback; actions normally re-fetch). */
  get session(): LcuSession | null {
    return this.raw.session;
  }

  handleEvent(e: LcuEvent): void {
    if (e.uri.startsWith(CHAT_CONVERSATIONS)) return this.chat.handleEvent(e);
    const key = KEY_BY_URI.get(e.uri);
    if (!key) return;
    const value = e.eventType === "Delete" ? null : e.data;
    this.versions.set(key, (this.versions.get(key) ?? 0) + 1);
    this.setRaw(key, value);
    if (key === "session") this.checkChampionLists();
    if (key === "currentRunePage") this.followCurrentRunePage(value);
  }

  /** Reads the rune pages again (after the phone saved or deleted one, so it sees the change at once). */
  refreshRunePages(): void {
    const http = this.http;
    if (!http) return;
    const before = this.versions.get("runePages") ?? 0;
    void http.getOrNull(URI.runePages).then((value) => {
      // A /pages event that arrived meanwhile is newer; null (error) keeps what we have.
      if (http !== this.http || value === null || (this.versions.get("runePages") ?? 0) !== before) return;
      this.setRaw("runePages", value);
    });
  }

  /**
   * Live client (2026-12-06): switching to a page, or creating one, sends only a /currentpage
   * event, with no /pages event. So the page list's `current` flags follow that event at once, and
   * the list is read again for pages that were created or renamed.
   */
  private followCurrentRunePage(current: unknown): void {
    const id = (current as RawRunePage | null)?.id;
    if (this.raw.runePages && isId(id)) {
      this.raw.runePages = this.raw.runePages.map((p) => ({ ...p, current: p?.id === id }));
      this.recompute();
    }
    this.refreshRunePages();
  }

  /** Logs how this champ select works whenever that changes, so a new mode can be supported from the log. */
  private noteMode(): void {
    const session = this.raw.session;
    if (!session) {
      this.lastModeLine = "";
      return;
    }
    const line = describeMode(session, this.raw.subset);
    if (line === this.lastModeLine) return;
    this.lastModeLine = line;
    log.info(`Champ select mode: ${line}`);
  }

  /** The subset list may have no event of its own, so fetch it while a mode that uses it has none. */
  private checkSubset(): void {
    const session = this.raw.session;
    if (!session?.allowSubsetChampionPicks || this.raw.subset?.length || Date.now() - this.subsetFetchedAt < 2000) return;
    const http = this.http;
    if (!http) return;
    this.subsetFetchedAt = Date.now();
    const before = this.versions.get("subset") ?? 0;
    void http.getOrNull(URI.subset).then((value) => {
      if (http !== this.http || (this.versions.get("subset") ?? 0) !== before || !this.raw.session) return;
      this.setRaw("subset", value);
    });
  }

  /** Ownership only matters for bench swaps, so it's read when a bench mode starts (and retried while unknown). */
  private checkPlayable(): void {
    if (!this.raw.session?.benchEnabled || this.playable || Date.now() - this.playableFetchedAt < 5000) return;
    const http = this.http;
    if (!http) return;
    this.playableFetchedAt = Date.now();
    void readPlayableChampions(http).then((found) => {
      if (http !== this.http || !this.raw.session || !found) return;
      this.playable = found.ids;
      log.info(`Bench: you can play ${found.ids.size} champions (from the ${found.source})`);
      this.recompute();
    });
  }

  /**
   * The pickable/bannable lists only get events when they change, so if one is ever missed or a
   * snapshot came back empty, the phone would grey out every champion for the whole champ select.
   * Re-fetch them when the champ-select phase changes (planning -> bans -> picks) and whenever
   * one is missing, at most every 2 s.
   */
  private checkChampionLists(): void {
    const session = this.raw.session;
    this.noteMode();
    if (!session) {
      this.lastCsPhase = null;
      this.oddListsLogged.clear();
      this.raw.subset = null;
      this.playable = null;
      this.playableFetchedAt = 0;
      return;
    }
    this.checkSubset();
    this.checkPlayable();
    const csPhase = session.timer?.phase ?? null;
    const phaseChanged = csPhase !== this.lastCsPhase;
    this.lastCsPhase = csPhase;
    const missing = !this.raw.pickable?.length || !this.raw.bannable?.length;
    if (!phaseChanged && !missing) return;
    if (this.listsFetching || (!phaseChanged && Date.now() - this.listsFetchedAt < 2000)) return;
    void this.refreshChampionLists(csPhase);
  }

  private async refreshChampionLists(csPhase: string | null): Promise<void> {
    const http = this.http;
    if (!http) return;
    this.listsFetching = true;
    this.listsFetchedAt = Date.now();
    try {
      const before = { pickable: this.versions.get("pickable") ?? 0, bannable: this.versions.get("bannable") ?? 0 };
      const [pickable, bannable] = await Promise.all([http.getOrNull(URI.pickable), http.getOrNull(URI.bannable)]);
      if (http !== this.http) return;
      if ((this.versions.get("pickable") ?? 0) === before.pickable) this.applyFetched("pickable", pickable);
      if ((this.versions.get("bannable") ?? 0) === before.bannable) this.applyFetched("bannable", bannable);
      this.recompute();
      const cs = this.state.champSelect;
      if (cs) log.info(`Champ select ${csPhase ?? "?"}: ${cs.pickableChampionIds.length} pickable, ${cs.bannableChampionIds.length} bannable`);
      this.noteMode();
    } finally {
      this.listsFetching = false;
    }
  }

  /** Fetches every watched endpoint. Retries until the client's plugins are up. */
  async refreshAll(): Promise<void> {
    const http = this.http;
    if (!http) return;
    const before = new Map(this.versions);
    const entries = await Promise.all(
      (Object.keys(URI) as Key[]).map(async (k) => [k, await http.read(URI[k])] as const),
    );
    if (http !== this.http) return; // reconnected meanwhile
    // Skip anything a live event updated while these requests were in flight: the event is newer.
    // One that League didn't answer (a timeout) keeps its value and is read again below.
    for (const [k, r] of entries) if (r.answered && (this.versions.get(k) ?? 0) === (before.get(k) ?? 0)) this.applyFetched(k, r.value);
    this.recompute();
    this.checkChampionLists();
    if (!this.locale) void this.readLocale(http);

    if (this.snapshotRetry) clearTimeout(this.snapshotRetry);
    this.snapshotRetry = null;
    const missed = entries.some(([, r]) => !r.answered);
    this.missedReads = missed ? this.missedReads + 1 : 0;
    // No phase: the gameflow plugin isn't loaded yet (client still booting).
    if (this.raw.phase === null || (missed && this.missedReads <= MAX_MISSED_READS)) {
      this.snapshotRetry = setTimeout(() => void this.refreshAll(), 3000);
    }
  }

  /** The client's language, so the phone can match it. Retried with the snapshot until the client says. */
  private async readLocale(http: LcuHttp): Promise<void> {
    const res = await http.getOrNull<{ locale?: unknown }>("/riotclient/region-locale");
    const locale = typeof res?.locale === "string" && /^[a-z]{2}_[A-Z]{2}$/.test(res.locale) ? res.locale : null;
    if (http !== this.http || !locale || locale === this.locale) return;
    this.locale = locale;
    log.info(`League client language: ${locale}`);
    this.recompute();
  }

  /** Applies an HTTP snapshot value (no recompute). */
  private applyFetched(key: Key, value: unknown): void {
    if (key === "pickable" || key === "bannable") {
      const ids = championIds(value);
      if (!ids?.length) this.noteOddListAnswer(key, value);
      // On a live client (2026-11-12) the websocket event carried every bannable id while the HTTP
      // answer for the same list didn't (and wiped it, so every ban was refused). The lists only
      // empty when champ select ends, and a Delete event (or a reconnect) clears them then, so an
      // HTTP answer never empties a list League pushed.
      if (this.raw[key]?.length && !ids?.length) return;
      this.raw[key] = ids;
      return;
    }
    this.setRaw(key, value, false);
  }

  /** Logs (once per champ select) what the client answered when a list GET wasn't a list of ids. */
  private noteOddListAnswer(key: "pickable" | "bannable", value: unknown): void {
    if (!this.raw.session || this.oddListsLogged.has(key)) return;
    this.oddListsLogged.add(key);
    log.info(`GET ${key}-champion-ids answered ${describeAnswer(value)}; using League's pushed list instead`);
  }

  private setRaw(key: Key, value: unknown, recompute = true): void {
    const prevPhase = this.raw.phase;
    switch (key) {
      case "phase":
        this.raw.phase = typeof value === "string" ? value : null;
        break;
      case "pickable":
      case "bannable":
      case "subset":
        this.raw[key] = championIds(value);
        break;
      case "runePages":
      case "invitations":
        this.raw[key] = Array.isArray(value) ? (value as never) : null;
        break;
      case "session": {
        const s = value as LcuSession | null;
        this.raw.session = s && typeof s === "object" && Array.isArray(s.myTeam) ? s : null;
        break;
      }
      default:
        this.raw[key] = value && typeof value === "object" ? (value as never) : null;
    }

    if (key === "search" || key === "searchState") this.notePenalty(key, this.raw[key]);
    if (key === "ballot") this.noteStartVotes(this.raw.ballot);
    if (key === "phase" && this.raw.phase !== null && GAME_PHASES.has(this.raw.phase)) this.staleEogGameId = gameIdOf(this.raw.eog) ?? this.staleEogGameId;
    if (key === "phase" && this.raw.phase !== null && MATCH_PHASES.has(this.raw.phase)) this.clearPenalty();
    if (key === "lobby") {
      const queueId = this.raw.lobby?.gameConfig?.queueId;
      if (Number.isInteger(queueId)) this.lastQueueId = queueId as number;
      void this.ensureQueueName(queueId);
      this.lookUpMembers();
    }
    if (key === "invitations") this.lookUpInvitations();

    if (recompute) {
      this.recompute();
      if (key === "phase" && prevPhase !== this.raw.phase) {
        this.emit("phase", this.raw.phase);
        // Resync everything on phase transitions so a missed event can't leave stale state.
        void this.refreshAll();
      }
    }
  }

  /**
   * Remembers a queue delay League reports, so the lobby can still show it after the search is
   * cancelled (League then stops sending it). Each reading sets the end time; a reading that
   * repeats the last one exactly is ignored, since the real client keeps old search answers around.
   */
  private notePenalty(key: Key, search: RawSearch | null): void {
    const phase = this.raw.phase;
    if (phase === null || !PENALTY_PHASES.has(phase)) return;
    const found = penaltyOf(search);
    if (!found) {
      // Searching with nothing in the way: whatever delay there was is over.
      if (key === "search" && phase === "Matchmaking" && search?.searchState === "Searching") this.clearPenalty();
      return;
    }
    if (this.penaltyReadings.get(key) === found.seconds) return;
    this.penaltyReadings.set(key, found.seconds);
    const endsAt = this.now() + found.seconds * 1000;
    if (this.penalty?.kind !== found.kind || Math.abs(this.penalty.endsAt - endsAt) > 1500) {
      log.info(`Queue delay (${found.kind}): ${Math.ceil(found.seconds)} s left`);
    }
    this.penalty = { endsAt, kind: found.kind };
    if (this.penaltyTimer) clearTimeout(this.penaltyTimer);
    // Drop it from the phone's state once it runs out.
    this.penaltyTimer = setTimeout(() => this.recompute(), found.seconds * 1000 + 500);
    this.penaltyTimer.unref?.();
  }

  private clearPenalty(): void {
    this.penalty = null;
    this.penaltyReadings.clear();
    if (this.penaltyTimer) clearTimeout(this.penaltyTimer);
    this.penaltyTimer = null;
  }

  private penaltyView(): PenaltyView | null {
    if (!this.penalty) return null;
    const secondsLeft = Math.ceil((this.penalty.endsAt - this.now()) / 1000);
    return secondsLeft > 0 ? { kind: this.penalty.kind, secondsLeft } : null;
  }

  private async pollInvitations(): Promise<void> {
    const http = this.http;
    if (!http) return;
    const before = this.versions.get("invitations") ?? 0;
    const value = await http.getOrNull(URI.invitations);
    // A live event that arrived meanwhile is newer; null (error) keeps what we have.
    if (http !== this.http || value === null || (this.versions.get("invitations") ?? 0) !== before) return;
    this.setRaw("invitations", value, false);
    this.recompute();
  }

  /** Fetches the inviter's name and the queue name for each new pending invitation. */
  private lookUpInvitations(): void {
    for (const inv of this.raw.invitations ?? []) {
      if (inv?.state !== "Pending") continue;
      void this.ensureQueueName(inv.gameConfig?.queueId);
      const id = inv.fromSummonerId;
      if (isId(id) && !this.summonerLookups.has(id) && this.summonerLookups.size < 200) {
        this.summonerLookups.add(id);
        void this.lookUpSummoner(id);
      }
    }
  }

  /** Lobby members usually come without a name: look each one up once (not me, not bots). */
  private lookUpMembers(): void {
    const lobby = this.raw.lobby;
    if (!lobby) return;
    for (const m of lobbyMembers(lobby)) {
      const id = m.summonerId;
      if (!isId(id) || m.isBot === true || isMyMember(lobby, m) || this.summonerLookups.has(id) || this.summonerLookups.size >= 200) continue;
      this.summonerLookups.add(id);
      void this.lookUpSummoner(id);
    }
  }

  private async lookUpSummoner(summonerId: number): Promise<void> {
    const http = this.http;
    if (!http) return;
    const s = await http.getOrNull<{ gameName?: unknown; displayName?: unknown }>(`/lol-summoner/v1/summoners/${summonerId}`);
    const name = [s?.gameName, s?.displayName].find((n): n is string => typeof n === "string" && n.trim() !== "");
    if (name && http === this.http) {
      this.summonerNames.set(summonerId, name.trim().slice(0, 32));
      this.recompute();
    }
  }

  private async ensureQueueName(id: unknown): Promise<void> {
    const http = this.http;
    if (!http || !Number.isInteger(id) || (id as number) < 0 || this.queueNames.has(id as number)) return;
    const q = await http.getOrNull<{ description?: string; name?: string; shortName?: string }>(
      `/lol-game-queues/v1/queues/${id as number}`,
    );
    const name = q?.description || q?.name || q?.shortName;
    if (name && http === this.http) {
      this.queueNames.set(id as number, String(name).slice(0, 60));
      this.recompute();
    }
  }

  /**
   * On the end-of-game screens, reads the stats, the honor ballot and mastery again every few
   * seconds until League has them (GET only): they may arrive after the phase does, and an event
   * for them could be missed. The ballot keeps being read while I can still honor someone.
   */
  /** League's end-of-game stats, unless they're the last game's (see staleEogGameId). */
  private currentEog(): RawEog | null {
    const id = gameIdOf(this.raw.eog);
    return id !== null && id === this.staleEogGameId ? null : this.raw.eog;
  }

  private checkPostGamePoll(): void {
    const r = this.raw;
    const onScreen = this.lcuStatus === "connected" && r.phase !== null && POST_GAME_PHASES.has(r.phase);
    const gameId = gameIdOf(this.currentEog());
    const needed = onScreen && (!gameId || gameIdOf(r.mastery) !== gameId || r.phase === "PreEndOfGame");
    if (!needed) return this.stopPostGamePoll();
    if (this.postGamePoll) return;
    this.postGamePoll = setInterval(() => void this.pollPostGame(), POST_GAME_POLL_MS);
    this.postGamePoll.unref?.();
  }

  private noteStartVotes(ballot: RawBallot | null): void {
    const gameId = gameIdOf(ballot);
    if (!ballot || !gameId || this.startVotes?.gameId === gameId) return;
    const given = Array.isArray(ballot.honoredPlayers) ? ballot.honoredPlayers.length : 0;
    const votes = ballot.votePool?.votes;
    if (given === 0 && typeof votes === "number" && Number.isInteger(votes) && votes >= 0) this.startVotes = { gameId, votes };
  }

  private stopPostGamePoll(): void {
    if (this.postGamePoll) clearInterval(this.postGamePoll);
    this.postGamePoll = null;
  }

  private async pollPostGame(): Promise<void> {
    const http = this.http;
    if (!http) return;
    const keys = ["eog", "ballot", "mastery"] as const;
    const before = keys.map((k) => this.versions.get(k) ?? 0);
    const values = await Promise.all(keys.map((k) => http.getOrNull(URI[k])));
    if (http !== this.http) return;
    // A live event that arrived meanwhile is newer; null (not there yet) keeps what we have.
    keys.forEach((k, i) => {
      if (values[i] !== null && (this.versions.get(k) ?? 0) === before[i]) this.setRaw(k, values[i], false);
    });
    this.recompute();
  }

  private derive(): PhoneState {
    const r = this.raw ?? emptyRaw();
    const connected = this.lcuStatus === "connected";
    const queueId = r.lobby?.gameConfig?.queueId;
    // The real client keeps the search object around during champ select, so only report it while queued.
    const search = r.phase === "Matchmaking" && r.search && (r.search.isCurrentlyInQueue ?? true) ? r.search : null;
    return {
      lcu: this.lcuStatus ?? "searching",
      phase: connected ? r.phase : null,
      lobby: connected ? deriveLobby(r.lobby, Number.isInteger(queueId) ? (this.queueNames?.get(queueId as number) ?? null) : null, this.handles, this.summonerNames) : null,
      queue: connected ? deriveQueue(search) : null,
      readyCheck: connected ? deriveReadyCheck(r.readyCheck) : null,
      champSelect: connected && r.session ? deriveChampSelect(r.session, r.pickable, r.bannable, Date.now(), r.subset, this.playable) : null,
      runes: connected ? deriveRunes(r.runePages, r.currentRunePage, this.handles) : null,
      invitations: connected ? deriveInvitations(r.invitations, this.summonerNames, this.queueNames, this.handles) : [],
      game: connected && r.phase !== null && GAME_PHASES.has(r.phase) ? (this.liveGame?.stage ?? null) : null,
      postGame:
        connected && r.phase !== null && POST_GAME_PHASES.has(r.phase)
          ? derivePostGame(this.currentEog(), r.ballot, r.mastery, this.handles, {
              queueName: this.lastQueueId !== null ? (this.queueNames?.get(this.lastQueueId) ?? null) : null,
              honorOpen: r.phase === "PreEndOfGame",
              startVotes: this.startVotes?.gameId === gameIdOf(r.ballot) ? this.startVotes.votes : null,
            })
          : null,
      chat: null,
      // derive() also runs from the constructor, before the fields above are set.
      penalty: connected && this.penalty ? this.penaltyView() : null,
      autoAccept: !!this.autoAccept,
      prepicks: this.prepicks ?? emptyPrepicks(),
      autoLock: this.autoLock ?? { pick: false, ban: false, skipped: false, armed: false },
      locale: connected ? (this.locale ?? null) : null,
    };
  }

  /** The chat room for the current phase, with who's in it (names as the phone shows them elsewhere). */
  private chatRoom(state: PhoneState): ChatRoom | null {
    const r = this.raw;
    if (state.lcu !== "connected") return null;
    const eog = this.currentEog();
    const room = chatRoomFor(r.phase, r.lobby, r.session, eog);
    if (!room) return null;
    let members: ChatMember[] = [];
    if (room.kind === "champSelect" && r.session) {
      const session = r.session;
      const shown = new Map((state.champSelect?.myTeam ?? []).map((p) => [p.cellId, p]));
      members = session.myTeam.map((m) => {
        const extra = m as unknown as Record<string, unknown>;
        const p = shown.get(m.cellId);
        return {
          ids: [extra.puuid, m.summonerId, extra.obfuscatedPuuid, extra.obfuscatedSummonerId],
          name: p?.name ?? "",
          championId: p?.championId ?? 0,
          isMe: m.cellId === session.localPlayerCellId,
        };
      });
    } else if (room.kind === "lobby" && r.lobby) {
      const local = r.lobby.localMember as Record<string, unknown> | undefined;
      const mine = new Set([local?.puuid, local?.summonerId].filter((v) => v !== undefined && v !== null && v !== ""));
      members = (Array.isArray(r.lobby.members) ? r.lobby.members : []).flatMap((raw) => {
        const m = raw as Record<string, unknown> | null;
        if (!m || typeof m !== "object") return [];
        const name = [m.gameName, m.summonerName].find((n): n is string => typeof n === "string" && n.trim() !== "");
        return [{ ids: [m.puuid, m.summonerId], name: name?.trim() ?? "", championId: 0, isMe: mine.has(m.puuid) || mine.has(m.summonerId) }];
      });
    } else if (room.kind === "postGame" && eog) {
      // Everyone from the game can write here; names and champions as the scoreboard shows them.
      members = postGameChatMembers(eog);
    }
    return { ...room, members };
  }

  private recompute(): void {
    const inGame = this.lcuStatus === "connected" && this.raw.phase !== null && GAME_PHASES.has(this.raw.phase);
    if (inGame) this.liveGame.start();
    else this.liveGame.stop();
    this.checkPostGamePoll();
    const next = this.derive();
    this.chat.setRoom(this.chatRoom(next));
    next.chat = this.chat.view();
    const json = JSON.stringify(next);
    if (json === this.lastJson) return;
    this.lastJson = json;
    this.state = next;
    this.emit("change", next);
  }
}
