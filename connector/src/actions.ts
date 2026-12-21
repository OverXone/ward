/**
 * The complete list of things the phone is allowed to make the League client do.
 *
 * This is deliberately NOT a proxy: each action has a fixed LCU method + path,
 * validates its input, and re-checks the client's current state before acting.
 * The phone never chooses an LCU path or an action id.
 *
 * Adding a feature later (summoner spells, runes, skins, lobby) = add an entry here.
 */

import { cleanText, conversationPath, currentConversation, MAX_CHAT_TEXT } from "./chat";
import { friendKey, readFriends, SENT_INVITES, sentInviteStates, type RawSentInvite } from "./friends";
import { HANDLE_RE, type HandleKind, type Handles } from "./handles";
import { lcuErrorMessage, type HttpMethod, type LcuHttp } from "./lcu/http";
import type { RuneRecommendation } from "./loadout";
import { listQueues } from "./queues";
import { honorablePlayers, honorsLeft, samePuuid, type RawBallot } from "./post-game";
import { english, type Msg, type MsgCode, type MsgParams } from "./shared/messages";
import { PICKABLE_ROLES, SMITE_SPELL_ID, SWAP_KINDS, type Role, type SlotRole, type SwapKind } from "./shared/phone-api";
import { PAGE_PERKS, pageProblem, RUNE_PAGE_NAME_MAX, type RunePageDraft, type RuneTree } from "./shared/runes";
import {
  bannedChampions,
  benchChampions,
  findHoverTarget,
  findMyActiveAction,
  findSwap,
  lockedChampions,
  pickOrderSwapPossible,
  rerollsLeft,
  type LcuAction,
  type LcuSession,
} from "./state/champ-select";
import { log } from "./log";
import { benchAllowed, readPlayableChampions } from "./ownership";
import { baseSkin, hasRunes, isSlotRole, SLOTS_PATH, slotView, suggestedRunes, type RawSlot } from "./slots";
import { canChangeMode, canKick, championIds, isMyMember, lobbyMembers, URI, type RawLobby } from "./state/store";

/**
 * A refused action. Carries a message code the phone translates; `{ text }` is for answers only a
 * broken or hand-made request gets, which stay English.
 */
export class ActionError extends Error {
  readonly msg: Msg | null;
  constructor(
    readonly status: number,
    what: MsgCode | Msg | { text: string },
    params?: MsgParams,
  ) {
    const msg = typeof what === "string" ? { code: what, ...(params ? { params } : {}) } : "code" in what ? what : null;
    super(msg ? english(msg) : (what as { text: string }).text);
    this.msg = msg;
  }
}

export interface ActionContext {
  http: LcuHttp | null;
  /**
   * The pickable/bannable lists League pushed over its websocket. On a live client (2026-11-12)
   * GET /bannable-champion-ids answered an empty list for the whole champ select while the
   * event carried all 174 ids, so validation accepts an id if either source lists it.
   */
  lists?: () => { pickable: readonly number[]; bannable: readonly number[] };
  /**
   * Every real champion id, from the client's champion summary. Only used when League has given
   * no usable list at all: League pushes the lists once, at the start of champ select, and answers
   * GET /bannable-champion-ids with [-1], so a connector that (re)connects mid champ select has none.
   */
  knownChampions?: () => Promise<readonly { id: number; name?: string }[] | null>;
  /** Spells, skins and rune recommendations the client offers right now (see loadout.ts). */
  loadout?: {
    availableSpells(): Promise<readonly { id: number }[] | null>;
    selectableSkinIds(): Promise<Set<number> | null>;
    recommendations?(): Promise<{ championId: number; list: RuneRecommendation[] } | null>;
    runeTree?(): Promise<RuneTree | null>;
    slotSpells?(mode: unknown): Promise<readonly { id: number }[] | null>;
  };
  /** Champions I can play (owned, rented, free), or null when not known. See ownership.ts. */
  playable?: () => ReadonlySet<number> | null;
  /** Maps the phone's opaque handles back to rune pages, invitations, friends and lobby members. */
  handles?: Handles;
}

const MY_SELECTION = "/lol-champ-select/v1/session/my-selection";

function positiveInt(input: Input, key: string): number {
  const v = input[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v <= 0 || v > 100_000_000) {
    throw new ActionError(400, { text: `${key} must be a positive integer` });
  }
  return v;
}

function spellsFrom(input: Input): [number, number] {
  const spells: [number, number] = [positiveInt(input, "spell1Id"), positiveInt(input, "spell2Id")];
  if (spells[0] === spells[1]) throw new ActionError(400, "spellsSame");
  return spells;
}

async function assertInChampSelect(http: LcuHttp): Promise<void> {
  const s = await getSession(http);
  if (s.isSpectating) throw new ActionError(409, "spectating");
}

type Input = Record<string, unknown>;

interface ActionDef {
  /** Allowed body keys; anything else is rejected. */
  keys: readonly string[];
  /** Pure input checks, run before we even look at the client. */
  validate?(input: Input): void;
  run(input: Input, http: LcuHttp, ctx: ActionContext): Promise<void>;
}

// ---------- validation helpers ----------

function championIdFrom(input: Input): number {
  const v = input.championId;
  if (typeof v !== "number" || !Number.isInteger(v) || v <= 0 || v > 1_000_000) {
    throw new ActionError(400, { text: "championId must be a positive integer" });
  }
  return v;
}

export function parseInput(body: unknown, keys: readonly string[]): Input {
  if (body === undefined || body === null) return {};
  if (typeof body !== "object" || Array.isArray(body)) throw new ActionError(400, { text: "body must be a JSON object" });
  for (const k of Object.keys(body)) {
    if (!keys.includes(k)) throw new ActionError(400, { text: `unexpected field "${k}"` });
  }
  return body as Input;
}

// ---------- LCU helpers ----------

async function call(http: LcuHttp, method: HttpMethod, path: string, body?: unknown): Promise<number> {
  const res = await http.request(method, path, body);
  if (res.status >= 200 && res.status < 300) return res.status;
  if (res.status === 404 && method !== "GET") return 404;
  throw new ActionError(502, friendlyLcuError(lcuErrorMessage(res.body)) ?? { code: "lcuStatus", params: { status: res.status } });
}

/** League error codes seen on a live client, in words a player understands. */
const LCU_ERRORS: Record<string, MsgCode> = {
  // 2026-11-12: banning the champion a teammate had as their planned pick.
  BAN_LOCK_FAILED_TEAMMATE_HOVERING_CHAMPION: "banTeammateHovering",
  // 2026-12-01: starting the queue with a lobby restriction, e.g. two players with the same first role.
  GATEKEEPER_RESTRICTED: "gatekeeperRestricted",
};

/**
 * Turns "Error response for PATCH /lol-.../actions/8: SOME_CODE" into a short sentence for the
 * phone: known codes get a plain explanation, others become words, and the endpoint path is dropped.
 */
export function friendlyLcuError(message: string | null): Msg | { text: string } | null {
  if (!message) return null;
  const text = message.replace(/^Error response for [A-Z]+ \S+?:\s*/, "").trim();
  const known = LCU_ERRORS[text];
  if (known) return { code: known };
  if (/^[A-Z][A-Z0-9_]{3,}$/.test(text)) {
    const words = text.toLowerCase().replace(/_/g, " ");
    return { code: "lcuRefused", params: { words } };
  }
  return text ? { text } : null;
}

async function getPhase(http: LcuHttp): Promise<string | null> {
  return http.getOrNull<string>(URI.phase);
}

async function getSession(http: LcuHttp): Promise<LcuSession> {
  const s = await http.getOrNull<LcuSession>(URI.session);
  if (!s || !Array.isArray(s.actions)) throw new ActionError(409, "notInChampSelect");
  return s;
}

async function allowedChampions(http: LcuHttp, ctx: ActionContext, type: string, session?: LcuSession): Promise<Set<number>> {
  const ids = championIds(await http.getOrNull(type === "ban" ? URI.bannable : URI.pickable)) ?? [];
  const pushed = ctx.lists?.()[type === "ban" ? "bannable" : "pickable"] ?? [];
  // Choose-from-a-few modes: the champions League offers me are pickable even if the list lags.
  const offered = type === "pick" && session?.allowSubsetChampionPicks ? (championIds(await http.getOrNull(URI.subset)) ?? []) : [];
  const allowed = new Set([...ids, ...pushed, ...offered].filter((n) => Number.isInteger(n) && n > 0));
  if (allowed.size || !ctx.knownChampions) return allowed;

  // No list from League: accept any real champion and let League refuse what it won't allow
  // (its error is shown on the phone). Ids from 10000 up are special-mode copies (e.g. 60051).
  const known = (await ctx.knownChampions()) ?? [];
  const fallback = new Set(known.map((c) => c.id).filter((n) => Number.isInteger(n) && n > 0 && n < 10_000));
  if (fallback.size) noteFallback(type);
  return fallback;
}

let fallbackLoggedAt = 0;
function noteFallback(type: string): void {
  if (Date.now() - fallbackLoggedAt < 60_000) return;
  fallbackLoggedAt = Date.now();
  log.info(`League gave no ${type} list (connector joined mid champ select?); letting League check the champion`);
}

async function assertAllowed(http: LcuHttp, ctx: ActionContext, action: LcuAction, championId: number, session?: LcuSession): Promise<void> {
  // League's pickable list doesn't drop banned champions (live draft, 2026-11-14), so say why here.
  if (action.type === "pick" && session) {
    if (bannedChampions(session).includes(championId)) throw new ActionError(400, "championBanned");
    if (lockedChampions(session).includes(championId)) throw new ActionError(400, "championTaken");
  }
  const allowed = await allowedChampions(http, ctx, action.type, session);
  if (!allowed.has(championId)) {
    throw new ActionError(400, action.type === "ban" ? "cantBan" : "notPickable");
  }
}

/** League's state for my invitation to this friend (by puuid or summoner id), or null if none. */
async function inviteState(http: LcuHttp, ids: unknown[]): Promise<string | null> {
  const states = sentInviteStates(await http.getOrNull<RawSentInvite[]>(SENT_INVITES));
  return ids.map((id) => states.get(id)).find((s) => s !== undefined) ?? null;
}

/**
 * The state League gives a just-sent invitation, polled briefly while it's Requested, not listed
 * yet, or still showing the refusal from an earlier invite (League reuses one entry per invitee).
 * Null if it doesn't settle in time; the friends list keeps showing it after that.
 */
export async function inviteOutcome(http: LcuHttp, ids: unknown[], before: string | null, tries = 5, delayMs = 200): Promise<string | null> {
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, delayMs));
    const state = await inviteState(http, ids);
    const stale = state === before && (state === "Declined" || state === "Error");
    if (state && state !== "Requested" && !stale) return state;
  }
  return null;
}

/** Polls the session briefly until the action is completed (or gone, e.g. phase moved on). */
export async function waitCompleted(http: LcuHttp, actionId: number, tries = 8, delayMs = 100): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    const { answered, value: s } = await http.read<LcuSession>(URI.session);
    const a = s?.actions?.flat().find((x) => x.id === actionId);
    // No answer says nothing about the action: look again.
    if (answered && (!a || a.completed)) return true;
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return false;
}

const actionPath = (id: number) => {
  if (!Number.isInteger(id) || id < 0) throw new ActionError(500, { text: "invalid action id from client" });
  return `/lol-champ-select/v1/session/actions/${id}`;
};

// ---------- invitations ----------

const INVITATIONS = "/lol-lobby/v2/received-invitations";
const INVITATION_ID = /^[A-Za-z0-9_.-]{1,80}$/;

function invitationAction(verb: "accept" | "decline"): ActionDef {
  return {
    keys: ["invitation"],
    validate: (input) => void handleFrom(input, "invitation"),
    async run(input, http, ctx) {
      const id = resolveHandle(ctx, "invite", handleFrom(input, "invitation"));
      if (typeof id !== "string" || !INVITATION_ID.test(id)) throw new ActionError(500, { text: "invalid invitation id from client" });
      const list = await http.getOrNull<{ invitationId?: unknown; state?: unknown; canAcceptInvitation?: unknown }[]>(INVITATIONS);
      const inv = Array.isArray(list) ? list.find((i) => i?.invitationId === id) : undefined;
      if (!inv || inv.state !== "Pending") throw new ActionError(409, HANDLE_GONE.invite);
      if (verb === "accept") {
        const phase = (await getPhase(http)) ?? "";
        if (phase === "ChampSelect" || IN_GAME.has(phase)) throw new ActionError(409, "finishGameFirst");
        if (inv.canAcceptInvitation === false) throw new ActionError(409, "cantJoinLobby");
      }
      if ((await call(http, "POST", `${INVITATIONS}/${id}/${verb}`)) === 404) throw new ActionError(409, HANDLE_GONE.invite);
    },
  };
}

// ---------- swaps ----------

function swapInput(input: Input): { kind: SwapKind; cellId: number } {
  const { kind, cellId } = input;
  if (typeof kind !== "string" || !SWAP_KINDS.includes(kind as SwapKind)) {
    throw new ActionError(400, { text: `kind must be one of ${SWAP_KINDS.join(", ")}` });
  }
  if (typeof cellId !== "number" || !Number.isInteger(cellId) || cellId < 0 || cellId > 99) {
    throw new ActionError(400, { text: "cellId must be a small non-negative integer" });
  }
  return { kind: kind as SwapKind, cellId };
}

/**
 * Endpoint bases from the client's own API list (2026-11-12). Champion trades are "champion-swaps"
 * on current clients (the session still calls them trades); older clients used /session/trades.
 */
const SWAP_PATHS: Record<SwapKind, readonly string[]> = {
  position: ["/lol-champ-select/v1/session/position-swaps"],
  pickOrder: ["/lol-champ-select/v1/session/pick-order-swaps"],
  champion: ["/lol-champ-select/v1/session/champion-swaps", "/lol-champ-select/v1/session/trades"],
};

type SwapVerb = "accept" | "decline" | "request" | "cancel";
/** The state the swap must be in for each verb, and what to say when it isn't. */
const SWAP_NEEDS: Record<SwapVerb, { state: string; error: MsgCode }> = {
  accept: { state: "RECEIVED", error: "swapNotOpen" },
  decline: { state: "RECEIVED", error: "swapNotOpen" },
  request: { state: "AVAILABLE", error: "swapUnavailable" },
  cancel: { state: "SENT", error: "noSwapToCancel" },
};

function swapAction(verb: SwapVerb): ActionDef {
  return {
    keys: ["kind", "cellId"],
    validate: (input) => void swapInput(input),
    async run(input, http) {
      const { kind, cellId } = swapInput(input);
      const session = await getSession(http);
      // The phone names a teammate; the swap id always comes from the client's own session.
      const swap = findSwap(session, kind, cellId);
      const need = SWAP_NEEDS[verb];
      if (!swap || swap.state !== need.state) throw new ActionError(409, need.error);
      if (verb === "request" && kind === "pickOrder" && !pickOrderSwapPossible(session, cellId)) {
        throw new ActionError(409, "pickOrderPicked");
      }
      if (!Number.isInteger(swap.id) || swap.id < 0) throw new ActionError(500, { text: "invalid swap id from client" });
      for (const base of SWAP_PATHS[kind]) {
        if ((await call(http, "POST", `${base}/${swap.id}/${verb}`)) !== 404) return;
      }
      throw new ActionError(502, "swapUnsupported");
    },
  };
}

// ---------- honor ----------

const HONOR_BALLOT = "/lol-honor-v2/v1/ballot";
/** The honor League's own vote records: the live ballot listed honorType "HEART" (2026-12-17). */
export const HONOR_TYPE = "HEART";

/**
 * Honors through POST /lol-honor/v1/honor { recipientPuuid, honorType }, the shape the ballot lists
 * honors in. The client also lists POST /lol-honor-v2/v1/honor-player, but on the live client
 * (2026-12-17) it answered 200, recorded nothing and closed the vote at once, so it is never called.
 * The honor only counts once the ballot lists it.
 */
async function sendHonor(http: LcuHttp, target: { puuid?: unknown }): Promise<void> {
  const puuid = target.puuid as string;
  const path = "/lol-honor/v1/honor";
  const status = await call(http, "POST", path, { recipientPuuid: puuid, honorType: HONOR_TYPE });
  for (let i = 0; i < 4 && status !== 404; i++) {
    if (i) await new Promise((r) => setTimeout(r, 300));
    const now = await http.getOrNull<RawBallot>(HONOR_BALLOT);
    if ((now?.honoredPlayers ?? []).some((h) => samePuuid(h?.recipientPuuid, puuid))) {
      log.info("Honored a player");
      return;
    }
  }
  log.info(`Honor: POST ${path} answered ${status}, but the ballot doesn't list the honor`);
  throw new ActionError(502, "honorNotTaken");
}

// ---------- chat ----------

/** The message the phone wants to send, as one line of plain text. */
function chatText(input: Input): string {
  const v = input.text;
  if (typeof v !== "string") throw new ActionError(400, { text: "text must be a string" });
  const text = cleanText(v, MAX_CHAT_TEXT + 1);
  if (!text) throw new ActionError(400, "chatEmpty");
  if ([...text].length > MAX_CHAT_TEXT) throw new ActionError(400, "chatTooLong", { max: MAX_CHAT_TEXT });
  return text;
}

// ---------- handles (rune pages, invitations, friends, lobby members) ----------

const HANDLE_GONE: Record<HandleKind, MsgCode> = {
  page: "pageGone",
  invite: "inviteGone",
  friend: "friendGone",
  member: "memberGone",
  player: "playerGone",
};

function handleFrom(input: Input, key: string): string {
  const v = input[key];
  if (typeof v !== "string" || !HANDLE_RE.test(v)) throw new ActionError(400, { text: `${key} must be a handle from the connector` });
  return v;
}

/** The League object behind a handle the phone sent. Every caller re-checks it against a fresh list. */
function resolveHandle(ctx: ActionContext, kind: HandleKind, handle: string): string | number {
  if (!ctx.handles) throw new ActionError(500, { text: "connector misconfigured (no handles)" });
  const key = ctx.handles.resolve(kind, handle);
  if (key === null) throw new ActionError(409, HANDLE_GONE[kind]);
  return key;
}

/** League's in-game phases: nothing here should change loadout or lobby then. */
const IN_GAME = new Set(["GameStart", "InProgress", "Reconnect"]);
/** The phases that show League's end-of-game screens, where "Play again" is offered. */
export const AFTER_GAME = new Set(["PreEndOfGame", "EndOfGame"]);

// ---------- lobby mode and roles ----------

const ROLE_PATH = "/lol-lobby/v2/lobby/members/localMember/position-preferences";

/** First and second role from the phone. FILL as first role means no second one. */
function rolesFrom(input: Input): [Role, Role] {
  const { first, second } = input;
  const ok = (v: unknown): v is Role => typeof v === "string" && (PICKABLE_ROLES as readonly string[]).includes(v);
  if (!ok(first)) throw new ActionError(400, { text: `first must be one of ${PICKABLE_ROLES.join(", ")}` });
  if (first === "FILL") {
    if (second !== undefined && second !== "UNSELECTED") throw new ActionError(400, { text: "Fill takes no second role" });
    return ["FILL", "UNSELECTED"];
  }
  if (second !== "UNSELECTED" && !ok(second)) throw new ActionError(400, { text: `second must be one of ${PICKABLE_ROLES.join(", ")} or UNSELECTED` });
  if (second === first) throw new ActionError(400, "rolesSame");
  return [first, second];
}

/** A champion slot from the phone. Junglers have to take Smite and nobody else can, like in League. */
function slotFrom(input: Input): { slot: number; championId: number; role: SlotRole; spells: [number, number] } {
  const { slot, role } = input;
  if (typeof slot !== "number" || !Number.isInteger(slot) || slot < 0 || slot > 3) throw new ActionError(400, { text: "slot must be 0 to 3" });
  if (!isSlotRole(role)) throw new ActionError(400, { text: "role must be one of League's five roles" });
  const spells = spellsFrom(input);
  if (spells.includes(SMITE_SPELL_ID) !== (role === "JUNGLE")) throw new ActionError(400, role === "JUNGLE" ? "smiteRequired" : "spellUnavailable");
  return { slot, championId: positiveInt(input, "championId"), role, spells };
}

const memberCount = (lobby: RawLobby | null) => (Array.isArray(lobby?.members) ? lobby.members.length : 0);

// ---------- leaving the lobby, removing players, handing over the lead ----------

/** The lobby I'm in, read again from the client. Not while queued: League wants the queue left first. */
async function myLobby(http: LcuHttp): Promise<RawLobby> {
  const phase = await getPhase(http);
  if (phase === "Matchmaking") throw new ActionError(409, "leaveQueueFirst");
  if (phase === "ChampSelect" || IN_GAME.has(phase ?? "")) throw new ActionError(409, "finishGameFirst");
  if (phase !== "Lobby") throw new ActionError(409, "notInLobby");
  const lobby = await http.getOrNull<RawLobby>(URI.lobby);
  if (!lobby) throw new ActionError(409, "notInLobby");
  return lobby;
}

/** Kick or promote a member the phone points at by handle. Endpoints from the client's API list (2026-12-17). */
function memberAction(verb: "kick" | "promote"): ActionDef {
  return {
    keys: ["member"],
    validate: (input) => void handleFrom(input, "member"),
    async run(input, http, ctx) {
      const summonerId = resolveHandle(ctx, "member", handleFrom(input, "member"));
      if (typeof summonerId !== "number" || !Number.isSafeInteger(summonerId) || summonerId <= 0) {
        throw new ActionError(500, { text: "invalid summoner id" });
      }
      const lobby = await myLobby(http);
      if (verb === "kick" ? !canKick(lobby) : !lobby.localMember?.isLeader) {
        throw new ActionError(409, verb === "kick" ? "leaderKicks" : "leaderPromotes");
      }
      // Re-check against the live member list: still in this lobby, and not me.
      const member = lobbyMembers(lobby).find((m) => m.summonerId === summonerId);
      if (!member) throw new ActionError(409, "memberGone");
      if (isMyMember(lobby, member)) throw new ActionError(400, "notYourself");
      if (verb === "promote" && member.isLeader === true) return;
      const status = await call(http, "POST", `/lol-lobby/v2/lobby/members/${summonerId}/${verb}`);
      if (status === 404) throw new ActionError(502, verb === "kick" ? "kickUnsupported" : "promoteUnsupported");
    },
  };
}

// ---------- runes ----------

const RUNE_PAGES = "/lol-perks/v1/pages";
const CURRENT_PAGE = "/lol-perks/v1/currentpage";
/** Pages the connector may overwrite with a recommendation: ones it made, or ones you named "Phone…". */
const PHONE_PAGE = /^phone\b/i;
const PAGE_NAME_MAX = RUNE_PAGE_NAME_MAX;

interface LcuRunePage {
  id: number;
  name?: unknown;
  isEditable?: unknown;
  isTemporary?: unknown;
  isDeletable?: unknown;
  [k: string]: unknown;
}

async function runePages(http: LcuHttp): Promise<LcuRunePage[]> {
  const pages = await http.getOrNull<LcuRunePage[]>(RUNE_PAGES);
  if (!Array.isArray(pages)) throw new ActionError(503, "runesUnreadable");
  return pages.filter((p) => p && Number.isInteger(p.id) && p.id > 0);
}

async function setCurrentPage(http: LcuHttp, id: number): Promise<void> {
  if ((await call(http, "PUT", CURRENT_PAGE, id)) === 404) throw new ActionError(502, "runesUnsupported");
}

function recommendationInput(input: Input): { championId: number; index: number } {
  const index = input.index;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index > 5) throw new ActionError(400, { text: "index must be 0-5" });
  return { championId: championIdFrom(input), index };
}

const isEditablePage = (p: LcuRunePage) => p.isEditable !== false && p.isTemporary !== true;

/** A page name from the phone: one line, trimmed, 1 to RUNE_PAGE_NAME_MAX characters. */
function pageNameFrom(v: unknown): string {
  if (typeof v !== "string") throw new ActionError(400, { text: "name must be a string" });
  const name = cleanText(v, RUNE_PAGE_NAME_MAX + 1).replace(/\s+/g, " ");
  if (!name) throw new ActionError(400, "runePageNameEmpty");
  if ([...name].length > RUNE_PAGE_NAME_MAX) throw new ActionError(400, "runePageNameTooLong", { max: RUNE_PAGE_NAME_MAX });
  return name;
}

/** The page the rune editor sent. `name` is null when it keeps the page's name. */
function runePageInput(input: Input): RunePageDraft & { page: string | null; name: string | null } {
  const page = input.page === undefined ? null : handleFrom(input, "page");
  const name = input.name === undefined ? null : pageNameFrom(input.name);
  if (!page && name === null) throw new ActionError(400, { text: "a new page needs a name" });
  const perkIds = input.perkIds;
  if (!Array.isArray(perkIds) || perkIds.length !== PAGE_PERKS || !perkIds.every((v) => Number.isInteger(v) && v > 0 && v < 100_000)) {
    throw new ActionError(400, { text: `perkIds must be ${PAGE_PERKS} rune ids` });
  }
  return { page, name, primaryStyleId: positiveInt(input, "primaryStyleId"), subStyleId: positiveInt(input, "subStyleId"), perkIds: perkIds as number[] };
}

/** Refuses when League has no room for one more custom page. */
async function assertRoomForPage(http: LcuHttp, pages: LcuRunePage[], full: MsgCode): Promise<void> {
  // Live client (2026-11-13): {"canAddCustomPage":true,"customPageCount":1,"ownedPageCount":3,...}
  const inventory = await http.getOrNull<{ canAddCustomPage?: unknown; ownedPageCount?: unknown }>("/lol-perks/v1/inventory");
  const owned = inventory?.ownedPageCount;
  const isFull =
    typeof inventory?.canAddCustomPage === "boolean"
      ? !inventory.canAddCustomPage
      : Number.isInteger(owned) && pages.filter(isEditablePage).length >= (owned as number);
  if (isFull) throw new ActionError(409, full);
}

/** Creates a page and makes it the current one. */
async function createPage(http: LcuHttp, page: Record<string, unknown>): Promise<void> {
  const created = await http.json<{ id?: unknown }>("POST", RUNE_PAGES, page);
  if (created.status < 200 || created.status >= 300) {
    throw new ActionError(502, friendlyLcuError(lcuErrorMessage(Buffer.from(JSON.stringify(created.data ?? {})))) ?? { code: "lcuStatus", params: { status: created.status } });
  }
  const id = created.data?.id;
  if (Number.isInteger(id) && (id as number) > 0) await setCurrentPage(http, id as number);
}

/** One of my own pages, read again from the client, that a handle stands for. */
async function myPage(http: LcuHttp, ctx: ActionContext, handle: string): Promise<LcuRunePage> {
  const id = resolveHandle(ctx, "page", handle);
  const page = (await runePages(http)).find((p) => p.id === id);
  if (!page) throw new ActionError(409, HANDLE_GONE.page);
  if (!isEditablePage(page)) throw new ActionError(409, "runePageReadOnly");
  return page;
}

// ---------- the whitelist ----------

const ACTIONS = {
  "ready-check/accept": {
    keys: [],
    async run(_input, http) {
      const rc = await http.getOrNull<{ state?: string }>(URI.readyCheck);
      if (rc?.state !== "InProgress") throw new ActionError(409, "noReadyCheck");
      if ((await call(http, "POST", "/lol-matchmaking/v1/ready-check/accept")) === 404) throw new ActionError(409, "noReadyCheck");
    },
  },
  "ready-check/decline": {
    keys: [],
    async run(_input, http) {
      const rc = await http.getOrNull<{ state?: string }>(URI.readyCheck);
      if (rc?.state !== "InProgress") throw new ActionError(409, "noReadyCheck");
      if ((await call(http, "POST", "/lol-matchmaking/v1/ready-check/decline")) === 404) throw new ActionError(409, "noReadyCheck");
    },
  },
  /**
   * The end-of-game screen's "Play again": back to a lobby in the same mode, with the same party
   * (each player's client rejoins on its own). League offers it on the honor and stats screens.
   */
  "lobby/play-again": {
    keys: [],
    async run(_input, http) {
      if (!AFTER_GAME.has((await getPhase(http)) ?? "")) throw new ActionError(409, "gameNotOver");
      if ((await call(http, "POST", "/lol-lobby/v2/play-again")) === 404) throw new ActionError(502, "playAgainUnsupported");
    },
  },
  /** Honors a player from the end-of-game screen, like clicking them in League's honor vote. */
  "honor/player": {
    keys: ["player"],
    validate: (input) => void handleFrom(input, "player"),
    async run(input, http, ctx) {
      const puuid = resolveHandle(ctx, "player", handleFrom(input, "player"));
      // League's honor vote is open only on its first end-of-game screen.
      if ((await getPhase(http)) !== "PreEndOfGame") throw new ActionError(409, "honorClosed");
      const ballot = await http.getOrNull<RawBallot>(HONOR_BALLOT);
      if (honorsLeft(ballot) <= 0) throw new ActionError(409, "noHonorsLeft");
      const target = honorablePlayers(ballot).find((p) => samePuuid(p.puuid, puuid));
      if (!target) throw new ActionError(409, "cantHonorPlayer");
      await sendHonor(http, target);
    },
  },
  "queue/start": {
    keys: [],
    async run(_input, http) {
      if ((await getPhase(http)) !== "Lobby") throw new ActionError(409, "notInLobby");
      const status = await call(http, "POST", "/lol-lobby/v2/lobby/matchmaking/search");
      if (status === 404) throw new ActionError(502, "noMatchmaking");
    },
  },
  "queue/cancel": {
    keys: [],
    async run(_input, http) {
      if ((await getPhase(http)) !== "Matchmaking") throw new ActionError(409, "notInQueue");
      const status = await call(http, "DELETE", "/lol-lobby/v2/lobby/matchmaking/search");
      if (status === 404) throw new ActionError(502, "noMatchmaking");
    },
  },
  "champ-select/hover": {
    keys: ["championId"],
    validate: (input) => void championIdFrom(input),
    async run(input, http, ctx) {
      const championId = championIdFrom(input);
      const session = await getSession(http);
      const target = findHoverTarget(session);
      if (!target) throw new ActionError(409, "nothingToDo");
      await assertAllowed(http, ctx, target, championId, session);
      const status = await call(http, "PATCH", actionPath(target.id), { championId });
      if (status === 404) throw new ActionError(409, "actionGone");
    },
  },
  /** `championId` is what the phone shows as mine: anything else on my turn by now isn't locked in. */
  "champ-select/lock": {
    keys: ["championId"],
    validate: (input) => void (input.championId === undefined || championIdFrom(input)),
    async run(input, http, ctx) {
      const session = await getSession(http);
      const action = findMyActiveAction(session);
      if (!action) throw new ActionError(409, "notYourTurn");
      if (!(action.championId > 0)) throw new ActionError(409, "selectFirst");
      const championId = action.championId;
      // Optional: a page loaded before an update of Ward doesn't send it.
      if (input.championId !== undefined && input.championId !== championId) throw new ActionError(409, "hoverChanged");
      await assertAllowed(http, ctx, action, championId, session);
      const path = actionPath(action.id);

      // On a live client (2026-11-12) POST .../complete answered 204 without locking, every time,
      // while PATCH { championId, completed: true } (what Mimic does) worked. So PATCH first, then
      // check the session really changed; POST /complete is only the fallback.
      const status = await call(http, "PATCH", path, { championId, completed: true });
      if (status === 404) throw new ActionError(409, "actionGone");
      if (await waitCompleted(http, action.id)) return;
      log.warn("Lock-in: PATCH {completed:true} didn't lock; trying POST /complete");

      const fallback = await call(http, "POST", `${path}/complete`);
      if (fallback !== 404 && (await waitCompleted(http, action.id))) return;
      throw new ActionError(502, "lockFailed");
    },
  },
  "champ-select/spells": {
    keys: ["spell1Id", "spell2Id"],
    validate: (input) => void spellsFrom(input),
    async run(input, http, ctx) {
      const [spell1Id, spell2Id] = spellsFrom(input);
      const session = await getSession(http);
      if (session.isSpectating) throw new ActionError(409, "spectating");
      const me = session.myTeam?.find((m) => m.cellId === session.localPlayerCellId);
      const jungle = typeof me?.assignedPosition === "string" && me.assignedPosition.toLowerCase() === "jungle";
      if (jungle && spell1Id !== SMITE_SPELL_ID && spell2Id !== SMITE_SPELL_ID) {
        throw new ActionError(400, "smiteRequired");
      }
      const available = await ctx.loadout?.availableSpells();
      if (!available?.length) throw new ActionError(503, "spellsUnreadable");
      const ids = new Set(available.map((s) => s.id));
      if (!ids.has(spell1Id) || !ids.has(spell2Id)) throw new ActionError(400, "spellUnavailable");
      if ((await call(http, "PATCH", MY_SELECTION, { spell1Id, spell2Id })) === 404) throw new ActionError(409, "notInChampSelect");
    },
  },
  "champ-select/skin": {
    keys: ["skinId"],
    validate: (input) => void positiveInt(input, "skinId"),
    async run(input, http, ctx) {
      const skinId = positiveInt(input, "skinId");
      await assertInChampSelect(http);
      const ids = await ctx.loadout?.selectableSkinIds();
      if (!ids?.has(skinId)) throw new ActionError(400, "skinUnavailable");
      if ((await call(http, "PATCH", MY_SELECTION, { selectedSkinId: skinId })) === 404) throw new ActionError(409, "notInChampSelect");
    },
  },
  "champ-select/bench": {
    keys: ["championId"],
    validate: (input) => void championIdFrom(input),
    async run(input, http, ctx) {
      const championId = championIdFrom(input);
      const session = await getSession(http);
      if (session.isSpectating) throw new ActionError(409, "spectating");
      const bench = benchChampions(session);
      if (!bench) throw new ActionError(409, "noBench");
      if (!bench.includes(championId)) throw new ActionError(409, "notOnBench");
      // A swap for a champion I can't take did nothing and showed no error (ARAM, 2026-11-17); the PC locks those.
      const allowed = benchAllowed(ctx.lists?.().pickable, ctx.playable?.());
      if (allowed && !allowed.has(championId)) throw new ActionError(409, "benchNotOwned");
      const status = await call(http, "POST", `/lol-champ-select/v1/session/bench/swap/${championId}`);
      if (status === 404) throw new ActionError(502, "benchUnsupported");
    },
  },
  "champ-select/reroll": {
    keys: [],
    async run(_input, http) {
      const session = await getSession(http);
      const left = rerollsLeft(session);
      if (left === null) throw new ActionError(409, "noRerolls");
      if (left < 1) throw new ActionError(409, "rerollsUsed");
      const status = await call(http, "POST", "/lol-champ-select/v1/session/my-selection/reroll");
      if (status === 404) throw new ActionError(502, "rerollUnsupported");
    },
  },
  "runes/select": {
    keys: ["page"],
    validate: (input) => void handleFrom(input, "page"),
    async run(input, http, ctx) {
      const id = resolveHandle(ctx, "page", handleFrom(input, "page"));
      if (IN_GAME.has((await getPhase(http)) ?? "")) throw new ActionError(409, "runesInGame");
      const page = (await runePages(http)).find((p) => p.id === id);
      if (!page) throw new ActionError(409, HANDLE_GONE.page);
      await setCurrentPage(http, page.id);
    },
  },
  "runes/recommended": {
    keys: ["championId", "index"],
    validate: (input) => void recommendationInput(input),
    async run(input, http, ctx) {
      const { championId, index } = recommendationInput(input);
      await assertInChampSelect(http);
      const rec = await ctx.loadout?.recommendations?.();
      if (!rec) throw new ActionError(409, "runesNoChampion");
      if (rec.championId !== championId) throw new ActionError(409, "runesChampionChanged");
      const r = rec.list[index];
      if (!r) throw new ActionError(409, "runesRecGone");

      const champ = (await ctx.knownChampions?.())?.find((c) => c.id === championId)?.name ?? "recommended";
      const page = {
        name: `Phone: ${champ}`.slice(0, PAGE_NAME_MAX),
        primaryStyleId: r.primaryStyleId,
        subStyleId: r.subStyleId,
        selectedPerkIds: r.perkIds,
        current: true,
      };
      const pages = await runePages(http);
      // Only ever overwrite a page that's the connector's (or that you named "Phone…" for it).
      const own = pages.find((p) => isEditablePage(p) && typeof p.name === "string" && PHONE_PAGE.test(p.name));
      if (own) {
        if ((await call(http, "PUT", `${RUNE_PAGES}/${own.id}`, { ...own, ...page })) === 404) throw new ActionError(409, HANDLE_GONE.page);
        await setCurrentPage(http, own.id);
        return;
      }
      await assertRoomForPage(http, pages, "runePagesFull");
      await createPage(http, page);
    },
  },
  /**
   * The rune editor: saves the runes (and name) on one of my pages, or makes a new page when no
   * page is given. Like picking a page in League's own editor, the saved page becomes the current one.
   */
  "runes/save": {
    keys: ["page", "name", "primaryStyleId", "subStyleId", "perkIds"],
    validate: (input) => void runePageInput(input),
    async run(input, http, ctx) {
      const draft = runePageInput(input);
      if (IN_GAME.has((await getPhase(http)) ?? "")) throw new ActionError(409, "runesInGame");
      const tree = await ctx.loadout?.runeTree?.();
      if (!tree) throw new ActionError(503, "runeTreeUnreadable");
      const problem = pageProblem(tree, draft);
      if (problem) {
        log.info(`Rune page refused: ${problem}`);
        throw new ActionError(400, "runePageInvalid");
      }
      const runes = { primaryStyleId: draft.primaryStyleId, subStyleId: draft.subStyleId, selectedPerkIds: draft.perkIds, current: true };
      if (draft.page) {
        const page = await myPage(http, ctx, draft.page);
        const body = { ...page, ...runes, name: draft.name ?? page.name };
        if ((await call(http, "PUT", `${RUNE_PAGES}/${page.id}`, body)) === 404) throw new ActionError(409, HANDLE_GONE.page);
        await setCurrentPage(http, page.id);
        return;
      }
      await assertRoomForPage(http, await runePages(http), "runePagesFullNew");
      await createPage(http, { name: draft.name, ...runes });
    },
  },
  "runes/delete": {
    keys: ["page"],
    validate: (input) => void handleFrom(input, "page"),
    async run(input, http, ctx) {
      const handle = handleFrom(input, "page");
      if (IN_GAME.has((await getPhase(http)) ?? "")) throw new ActionError(409, "runesInGame");
      const page = await myPage(http, ctx, handle);
      if (page.isDeletable === false) throw new ActionError(409, "runePageNoDelete");
      if ((await call(http, "DELETE", `${RUNE_PAGES}/${page.id}`)) === 404) throw new ActionError(409, HANDLE_GONE.page);
    },
  },
  "invitations/accept": invitationAction("accept"),
  "invitations/decline": invitationAction("decline"),
  "lobby/invite": {
    keys: ["friend"],
    validate: (input) => void handleFrom(input, "friend"),
    async run(input, http, ctx) {
      const handle = handleFrom(input, "friend");
      const key = resolveHandle(ctx, "friend", handle);
      if ((await getPhase(http)) !== "Lobby") throw new ActionError(409, "openLobbyFirst");
      const lobby = await http.getOrNull<{ localMember?: { isLeader?: unknown; allowedInviteOthers?: unknown } }>(URI.lobby);
      const allowed = lobby?.localMember?.allowedInviteOthers ?? lobby?.localMember?.isLeader;
      if (allowed !== true) throw new ActionError(409, "leaderInvites");
      // Re-check against the live friends list: still a friend, still online in League, not already here.
      const friends = await readFriends(http, ctx.handles!);
      const friend = friends?.options.find((f) => f.handle === handle);
      const raw = friends?.raw.find((f) => friendKey(f) === key);
      if (!friend || !raw) throw new ActionError(409, "friendGoneOrOffline");
      if (!friend.canInvite) throw new ActionError(409, "friendCantInvite", { name: friend.name, status: friend.status });
      // LolLobbyLobbyInvitationDto takes toSummonerId and toPuuid; send whichever the friend has.
      const invite: Record<string, unknown> = {};
      if (Number.isInteger(raw.summonerId) && (raw.summonerId as number) > 0) invite.toSummonerId = raw.summonerId;
      if (typeof raw.puuid === "string" && raw.puuid) invite.toPuuid = raw.puuid;
      const ids = [raw.puuid, raw.summonerId];
      const before = await inviteState(http, ids);
      const status = await call(http, "POST", SENT_INVITES, [invite]);
      if (status === 404) throw new ActionError(502, "inviteUnsupported");
      // League answers 200 even when the invite can't go through, then marks it Error or Declined.
      const outcome = await inviteOutcome(http, ids, before);
      if (outcome === "Error") throw new ActionError(502, "inviteFailed", { name: friend.name });
      if (outcome === "Declined") throw new ActionError(409, "inviteDeclined", { name: friend.name });
    },
  },
  "lobby/leave": {
    keys: [],
    async run(_input, http) {
      await myLobby(http);
      if ((await call(http, "DELETE", URI.lobby)) !== 404) return;
      // 404: the lobby may have closed in the meantime, which is what was asked for.
      if (await http.getOrNull<RawLobby>(URI.lobby)) throw new ActionError(502, "leaveUnsupported");
    },
  },
  "lobby/kick": memberAction("kick"),
  "lobby/promote": memberAction("promote"),
  "lobby/mode": {
    keys: ["queueId"],
    validate: (input) => void positiveInt(input, "queueId"),
    async run(input, http) {
      const queueId = positiveInt(input, "queueId");
      const phase = await getPhase(http);
      if (phase === "Matchmaking") throw new ActionError(409, "leaveQueueFirst");
      if (phase !== "Lobby" && phase !== "None") throw new ActionError(409, "modeFromLobby");
      const lobby = phase === "Lobby" ? await http.getOrNull<RawLobby>(URI.lobby) : null;
      if (lobby && !canChangeMode(lobby)) throw new ActionError(409, "leaderMode");
      if (lobby?.gameConfig?.queueId === queueId) return;
      // Only modes the play menu offers (no custom games, tutorials or switched-off queues).
      const queues = await listQueues(http);
      const queue = queues?.find((q) => q.id === queueId);
      if (!queue) throw new ActionError(409, "modeUnavailable");
      if (!queue.canPick) throw new ActionError(409, "modeNotPickable", { name: queue.name, reason: queue.reason ?? "qUnavailable" });

      const before = memberCount(lobby);
      if ((await call(http, "POST", URI.lobby, { queueId })) === 404) throw new ActionError(502, "modeUnsupported");
      // Not yet checked on a live client: does the party stay together? Log it so the activity log tells.
      if (before > 1) {
        const after = memberCount(await http.getOrNull<RawLobby>(URI.lobby));
        if (after < before) log.warn(`Switching to ${queue.name} left the party behind (${before} players before, ${after} after)`);
        else log.info(`Switched the party (${before} players) to ${queue.name}`);
      }
    },
  },
  "lobby/roles": {
    keys: ["first", "second"],
    validate: (input) => void rolesFrom(input),
    async run(input, http) {
      const [firstPreference, secondPreference] = rolesFrom(input);
      if ((await getPhase(http)) !== "Lobby") throw new ActionError(409, "openLobbyFirst");
      const lobby = await http.getOrNull<RawLobby>(URI.lobby);
      if (!lobby?.gameConfig?.showPositionSelector) throw new ActionError(409, "noRoles");
      const status = await call(http, "PUT", ROLE_PATH, { firstPreference, secondPreference });
      if (status === 404) throw new ActionError(502, "rolesUnsupported");
    },
  },
  "lobby/slot": {
    keys: ["slot", "championId", "role", "spell1Id", "spell2Id"],
    validate: (input) => void slotFrom(input),
    async run(input, http, ctx) {
      const { slot, championId, role, spells } = slotFrom(input);
      if ((await getPhase(http)) !== "Lobby") throw new ActionError(409, "openLobbyFirst");
      const lobby = await http.getOrNull<RawLobby>(URI.lobby);
      if (!lobby?.gameConfig?.showQuickPlaySlotSelection) throw new ActionError(409, "noSlots");

      const [playable, available] = await Promise.all([readPlayableChampions(http), ctx.loadout?.slotSpells?.(lobby.gameConfig.gameMode)]);
      if (playable && !playable.ids.has(championId)) throw new ActionError(409, "slotChampionNotOwned");
      if (!available?.length) throw new ActionError(503, "spellsUnreadable");
      if (!spells.every((id) => available.some((s) => s.id === id))) throw new ActionError(400, "spellUnavailable");

      const slots = await http.getOrNull<RawSlot[]>(SLOTS_PATH);
      const before = Array.isArray(slots) ? slots[slot] : undefined;
      if (!Array.isArray(slots) || !before) throw new ActionError(502, "slotsUnsupported");
      const was = slotView(before);
      const same = was.championId === championId;
      // Runes set on the PC for this champion and role stay; otherwise League's own suggestion.
      const perks = same && was.role === role && hasRunes(before.perks) ? before.perks : await suggestedRunes(http, championId, role);
      if (!perks) throw new ActionError(502, "slotNoRunes");
      const next = {
        ...before,
        championId,
        positionPreference: role,
        spell1: spells[0],
        spell2: spells[1],
        perks,
        skinId: same && Number.isInteger(before.skinId) ? before.skinId : baseSkin(championId),
      };
      const status = await call(http, "PUT", SLOTS_PATH, slots.map((s, i) => (i === slot ? next : s)));
      if (status === 404) throw new ActionError(502, "slotsUnsupported");
      // League can answer "fine" and keep the old slot: look before saying it worked.
      const saved = await http.getOrNull<RawSlot[]>(SLOTS_PATH);
      const now = Array.isArray(saved) ? slotView(saved[slot]) : null;
      if (now && (now.championId !== championId || now.role !== role)) throw new ActionError(502, "slotNotTaken");
    },
  },
  "chat/send": {
    keys: ["text"],
    validate: (input) => void chatText(input),
    async run(input, http) {
      const text = chatText(input);
      // The room is looked up again here: the phone never names a conversation.
      const conversation = await currentConversation(http);
      if (!conversation) throw new ActionError(409, "noChat");
      const status = await call(http, "POST", conversationPath(conversation.id, "messages"), { body: text, type: "groupchat" });
      if (status === 404) throw new ActionError(409, "chatGone");
    },
  },
  "champ-select/swap/accept": swapAction("accept"),
  "champ-select/swap/decline": swapAction("decline"),
  "champ-select/swap/request": swapAction("request"),
  "champ-select/swap/cancel": swapAction("cancel"),
} satisfies Record<string, ActionDef>;

export type ActionName = keyof typeof ACTIONS;
export const ACTION_NAMES = Object.keys(ACTIONS) as ActionName[];

export function isActionName(name: string): name is ActionName {
  return Object.prototype.hasOwnProperty.call(ACTIONS, name);
}

export async function runAction(name: ActionName, body: unknown, ctx: ActionContext): Promise<void> {
  const def: ActionDef = ACTIONS[name];
  const input = parseInput(body, def.keys);
  def.validate?.(input);
  if (!ctx.http) throw new ActionError(503, "lcuNotConnected");
  try {
    await def.run(input, ctx.http, ctx);
  } catch (e) {
    if (e instanceof ActionError) throw e;
    throw new ActionError(502, "lcuUnreachable");
  }
}
