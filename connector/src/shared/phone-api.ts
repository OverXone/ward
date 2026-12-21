/**
 * Types shared between the connector and the phone UI.
 *
 * PhoneState is a *sanitised* view of the League client: it never contains
 * puuids, summoner/account ids, chat credentials or anything else the phone
 * doesn't need to render the screens.
 */

import type { FriendStatus, Msg, MsgCode } from "./messages";

export type LcuStatus = "searching" | "connecting" | "connected";

/** Gameflow phases reported by /lol-gameflow/v1/gameflow-phase. Unknown values pass through as strings. */
export type GameflowPhase =
  | "None"
  | "Lobby"
  | "Matchmaking"
  | "CheckedIntoTournament"
  | "ReadyCheck"
  | "ChampSelect"
  | "GameStart"
  | "FailedToLaunch"
  | "InProgress"
  | "Reconnect"
  | "WaitingForStats"
  | "PreEndOfGame"
  | "EndOfGame"
  | "TerminatedInError"
  | (string & {});

/** A lobby role as League names it. UNSELECTED = not chosen yet (also the second role when the first is FILL). */
export type Role = "TOP" | "JUNGLE" | "MIDDLE" | "BOTTOM" | "UTILITY" | "FILL" | "UNSELECTED";
/** The roles a player can choose, in League's order. */
export const PICKABLE_ROLES: readonly Exclude<Role, "UNSELECTED">[] = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY", "FILL"];

/** Someone in my lobby. `handle` is an opaque per-run name for them ("" for bots, which can't be picked). */
export interface LobbyMemberView {
  handle: string;
  /** "You" for me, their Riot ID game name, or "Teammate" while it isn't known. */
  name: string;
  isMe: boolean;
  isLeader: boolean;
  /** Their profile icon id (0 when League doesn't say), for /api/profiles/{id}/image. */
  iconId: number;
  /** Their first and second role (UNSELECTED when not chosen, or in modes without roles). */
  roles: [Role, Role];
}

export interface LobbyView {
  queueId: number | null;
  queueName: string | null;
  isLeader: boolean;
  /** League lets me remove players from this lobby (the party leader). */
  canKick: boolean;
  /** Everyone in the lobby, me included, in League's order. */
  members: LobbyMemberView[];
  canStartActivity: boolean;
  memberCount: number;
  /** League lets me invite friends to this lobby. */
  canInvite: boolean;
  /** League lets me switch this lobby to another game mode (the party leader). */
  canChangeMode: boolean;
  /** This mode asks each player for a first and second role. */
  showRoles: boolean;
  /** My first and second role. */
  roles: [Role, Role];
  /** This mode needs champion and role slots (Quickplay, Swiftplay). */
  needsSlots: boolean;
  /** My champion slots in such a mode, in order of preference; [] in other modes. */
  slots: LobbySlot[];
  /**
   * Why League won't (or may not) start the queue for this party even though it says it can
   * (canStartActivity stays true): e.g. two players with the same first role. Null when there's no
   * such problem.
   */
  partyIssue: Msg | null;
  /** That problem is known to stop the queue. If not, it's a hint and I may still try. */
  partyIssueStops: boolean;
}

/** Roles a champion slot can have (League's codes). */
export const SLOT_ROLES = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"] as const;
export type SlotRole = (typeof SLOT_ROLES)[number];

/** One champion slot of a Quickplay or Swiftplay lobby. */
export interface LobbySlot {
  /** 0 = not chosen yet. */
  championId: number;
  role: SlotRole | null;
  /** 0 = not set. */
  spells: [number, number];
}

/** What can go into a champion slot (GET /api/slots/options). */
export interface SlotOptions {
  /** Champions I can play, or null when League doesn't say (then League decides). */
  champions: number[] | null;
  /** Spells for this mode. Smite is only for junglers, who have to take it. */
  spells: SpellOption[];
}

/** A game mode I could switch my lobby to (GET /api/queues). */
export interface QueueOption {
  id: number;
  name: string;
  group: "PvP" | "Co-op vs AI" | "Teamfight Tactics";
  /** League would let me (and my party) play it right now. */
  canPick: boolean;
  /** Why not, in a few words (null when canPick). */
  reason: MsgCode | null;
}

export interface QueueView {
  searchState: string;
  /** Seconds in queue at the moment the snapshot was taken. */
  timeInQueue: number;
  estimatedQueueTime: number;
  /** Largest penalty (queue dodge / low priority) in seconds, 0 if none. */
  penaltySeconds: number;
  errors: string[];
}

/** dodge = left a champ select or missed ready checks; lowPriority = League's leaver queue; delay = any other wait League puts on queueing. */
export type PenaltyKind = "dodge" | "lowPriority" | "delay";

/** A wait League puts on my next queue, remembered from the last time League reported it. */
export interface PenaltyView {
  kind: PenaltyKind;
  /** Seconds left when this state was sent. */
  secondsLeft: number;
}

export interface ReadyCheckView {
  state: string; // "InProgress" | "Invalid" | ...
  playerResponse: string; // "None" | "Accepted" | "Declined"
  /** Seconds elapsed in the ready check (LCU counts up to ~12). */
  timer: number;
}

export type ActionType = "pick" | "ban";

/** The three kinds of swap League offers between teammates in champ select. */
export type SwapKind = "position" | "pickOrder" | "champion";
/** available = I can offer it; sent = I asked, waiting; received = they asked me. */
export type SwapState = "available" | "sent" | "received";
export const SWAP_KINDS: readonly SwapKind[] = ["position", "pickOrder", "champion"];

export interface ChampSelectPlayer {
  cellId: number;
  /** Display label; teammates' Riot ID game name when the client exposes it, otherwise "Player N". */
  name: string;
  position: string; // "top" | "jungle" | "middle" | "bottom" | "utility" | ""
  championId: number; // locked/hovered champion (0 = none)
  pickIntentId: number; // planning-phase intent (0 = none)
  isMe: boolean;
  /** This player currently has an in-progress action. */
  activeAction: ActionType | null;
  isBot: boolean;
  /** 1-based order of this player's pick within their team (0 = unknown). */
  pickTurn: number;
  /** Swaps between me and this teammate (empty for me and for enemies). */
  swaps: Partial<Record<SwapKind, SwapState>>;
}

export interface MyTurn {
  /** What I'm doing right now. */
  type: ActionType;
  /** Champion currently hovered on that action (0 = none). */
  championId: number;
}

export interface ChampSelectView {
  /** Timer phase: "PLANNING" | "BAN_PICK" | "FINALIZATION" | "GAME_STARTING". */
  phase: string;
  timeLeftMs: number;
  isInfinite: boolean;
  myTeam: ChampSelectPlayer[];
  theirTeam: ChampSelectPlayer[];
  bans: { myTeam: number[]; theirTeam: number[] };
  /** Set when it's my turn (I have an in-progress, uncompleted action). */
  myTurn: MyTurn | null;
  /** True when I can declare/change a pick intent (hover without locking). */
  canHoverIntent: boolean;
  /** True once all my pick actions are completed. */
  hasLockedPick: boolean;
  pickableChampionIds: number[];
  bannableChampionIds: number[];
  /** My summoner spells [D, F] (0 = none) and selected skin (0 = default / none yet). */
  mySpells: [number, number];
  mySkinId: number;
  /** Champions someone has locked in, either team (they can't be picked again). */
  lockedChampionIds: number[];
  /** ARAM-style bench: champions I can swap mine for (null = this mode has no bench). */
  bench: number[] | null;
  /** Bench champions I can't swap for because I don't own them (League shows a lock). Empty when unknown. */
  benchLocked: number[];
  /** Rerolls I have left (null = this mode doesn't allow rerolling). */
  rerollsLeft: number | null;
  /** Modes that offer each player a few champions: the ones League offers me (empty otherwise). */
  choices: number[];
}

/** Smite's spell id. Junglers have to take it; with roles assigned, nobody else can. */
export const SMITE_SPELL_ID = 11;

/** A summoner spell I can take into this game (GET /api/spells). */
export interface SpellOption {
  id: number;
  name: string;
}

/** A skin I can use on my current champion, with its usable chromas (GET /api/skins). */
export interface SkinOption {
  id: number;
  name: string;
  isBase: boolean;
  chromas: { id: number; name: string; color: string | null }[];
}

/** One of my rune pages. `handle` is an opaque per-run name for it, never the client's page id. */
export interface RunePageView {
  handle: string;
  name: string;
  primaryStyleId: number;
  subStyleId: number;
  /** false for League's preset pages. */
  isEditable: boolean;
  /** League lets me delete it. */
  isDeletable: boolean;
  /** false when the page isn't complete. */
  isValid: boolean;
  isCurrent: boolean;
  /** The runes on it, in League's order (see shared/runes.ts); public game data, not account data. */
  perkIds: number[];
}

export interface RunesView {
  pages: RunePageView[];
}

/** A rune path (Precision, Domination, ...) for labels and icons (GET /api/runes/styles). */
export interface RuneStyleOption {
  id: number;
  name: string;
}

/** A rune page League recommends for my champion (GET /api/runes/recommended). */
export interface RecommendedRunes {
  championId: number;
  /** Position in League's list; sent back with the champion id to apply it. */
  index: number;
  primaryStyleId: number;
  subStyleId: number;
  keystoneId: number;
  keystoneName: string;
  /** Role it's made for: "top" | "jungle" | "middle" | "bottom" | "utility" | "". */
  position: string;
}

/** A lobby invitation someone sent me. */
export interface InvitationView {
  handle: string;
  /** The inviter's Riot ID game name, or "A friend" when the client doesn't say. */
  from: string;
  queueName: string | null;
  canAccept: boolean;
}

/** A friend I could invite to my lobby (GET /api/friends). */
export interface FriendOption {
  handle: string;
  name: string;
  status: FriendStatus;
  canInvite: boolean;
}

/** Which group chat: my lobby's (also while queued), my team's in champ select, or the end-of-game screen's. */
export type ChatRoomKind = "lobby" | "champSelect" | "postGame";

export interface ChatMessage {
  /** Grows with every new message the connector sees, so a higher id is newer. */
  id: number;
  /** joined / left: someone came into or left the lobby (lobby chat only). */
  kind: "message" | "joined" | "left";
  /** "You", the sender's Riot ID game name, their champ-select label ("Ally 2"), or "Someone". */
  from: string;
  isMe: boolean;
  /** The sender's champion in champ select (0 = none, and always 0 in the lobby). */
  championId: number;
  text: string;
  /** Epoch ms (0 = League didn't say). */
  time: number;
}

export interface ChatView {
  /** Opaque name for this room; a new lobby or champ select gets a new one. */
  room: string;
  kind: ChatRoomKind;
  /** League has joined the room's chat, so messages can be sent. */
  ready: boolean;
  /** Oldest first, at most the last 60. */
  messages: ChatMessage[];
}

/** One player on League's end-of-game scoreboard. */
export interface PostGamePlayer {
  /** Riot ID game name (bots: their name), or "Player N" when League doesn't say. */
  name: string;
  championId: number;
  isMe: boolean;
  isBot: boolean;
  /** Left the game or went AFK. */
  left: boolean;
  /** Champion level at the end. */
  level: number;
  kills: number;
  deaths: number;
  assists: number;
  /** Minions plus monsters. */
  cs: number;
  gold: number;
  /** Damage dealt to champions. */
  damage: number;
  visionScore: number;
  /** Item ids: six slots, then the trinket (0 = empty slot). */
  items: number[];
  spells: [number, number];
  /** Role this game: "top" | "jungle" | "middle" | "bottom" | "utility" | "". */
  position: string;
  /** Mastery grade League gave this player (S+, A-, ...), when it says; null otherwise. */
  grade: string | null;
  /** Opaque handle to honor this player with; null when League doesn't let me honor them. */
  honor: string | null;
  /** I honored this player this game. */
  honored: boolean;
}

export interface PostGameTeam {
  isMine: boolean;
  won: boolean;
  kills: number;
  gold: number;
  players: PostGamePlayer[];
}

/** League's end-of-game screen (PreEndOfGame, EndOfGame): result, scoreboard, honor and mastery. */
export interface PostGameView {
  result: "victory" | "defeat" | "remake";
  queueName: string | null;
  /** Seconds. */
  gameLength: number;
  /** My team first. */
  teams: PostGameTeam[];
  /** Honors I can still give this game (0 when voting is over or League offers none). */
  honorsLeft: number;
  /** What my champion got from this game, when League says. */
  mastery: { championId: number; grade: string | null; points: number; level: number; leveledUp: boolean } | null;
}

export interface PhoneState {
  lcu: LcuStatus;
  phase: GameflowPhase | null;
  lobby: LobbyView | null;
  queue: QueueView | null;
  readyCheck: ReadyCheckView | null;
  champSelect: ChampSelectView | null;
  runes: RunesView | null;
  invitations: InvitationView[];
  /**
   * While a game has launched (GameStart, InProgress): still on the loading screen, or started.
   * Null in every other phase. League's own phase can't tell these apart; the game's live data can.
   */
  game: "loading" | "playing" | null;
  /** League's end-of-game screen (null in every other phase, and until League has the stats). */
  postGame: PostGameView | null;
  /** The chat of the lobby or champ select I'm in (null when there's none). */
  chat: ChatView | null;
  /** A queue delay still running (null when none is known). */
  penalty: PenaltyView | null;
  /** Ward accepts ready checks by itself while a phone is connected. */
  autoAccept: boolean;
  /** My pre-picks and pre-bans per role (see prepicks.ts). */
  prepicks: Prepicks;
  /** Locking in pre-picks and pre-bans by myself (see prepicks.ts). */
  autoLock: AutoLockView;
  /** The League client's language, e.g. "es_ES" (null until it says). */
  locale: string | null;
}

/** The five roles, in the order League's champion grid filter shows them. */
export const CHAMPION_POSITIONS = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"] as const;
export type ChampionPosition = (typeof CHAMPION_POSITIONS)[number];

export interface ChampionSummary {
  id: number;
  name: string;
  alias: string;
  /** Roles League recommends the champion for (its grid filter uses the same list); [] if unknown. */
  positions: ChampionPosition[];
}

/** How often Ward sends something over the phone websocket, even when nothing changed. */
export const PING_EVERY_MS = 20_000;

/** Messages sent over the phone websocket. */
export type ServerMessage =
  | { type: "state"; state: PhoneState }
  /** Sent every PING_EVERY_MS so the phone notices a connection that died without closing. */
  | { type: "ping" }
  | { type: "error"; message: string };

export type ClientMessage = { type: "auth"; token: string };

export interface ApiError {
  /** English text (shown when the phone has no translation). */
  error: string;
  /** Set when the phone can translate the message. */
  code?: MsgCode;
  params?: Msg["params"];
}

/** Roles pre-picks are set for. ANY is used when champ select gives me no role (blind pick), and as a fallback. */
export const PREPICK_ROLES = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY", "ANY"] as const;
export type PrepickRole = (typeof PREPICK_ROLES)[number];
/** At most this many picks and bans per role; Ward tries them in order. */
export const MAX_PREPICKS = 3;

/** Champions Ward hovers for me in champ select, in order of preference. */
export interface PrepickList {
  picks: number[];
  /** Bans for each pick (same order as picks): used when that pick is my intent on my ban turn. */
  pickBans: number[][];
  /** The role's own bans: used after a pick's bans, or when my intent isn't one of my picks. */
  bans: number[];
}
export type Prepicks = Record<PrepickRole, PrepickList>;

/** Lock in what Ward hovered when my turn is almost over: saved on the PC, picks and bans apart. */
export interface AutoLockSetting {
  pick: boolean;
  ban: boolean;
}
export interface AutoLockView extends AutoLockSetting {
  /** Turned off for this champ select only (back on in the next one). */
  skipped: boolean;
  /** Ward will lock in what's on my current turn when time's almost up. */
  armed: boolean;
}
/** How long before my turn ends Ward locks in (the same margin is shown on the phone). */
export const AUTO_LOCK_BEFORE_MS = 3000;
