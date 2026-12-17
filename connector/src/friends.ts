/**
 * Friends I can invite to my lobby, read from the League client on demand (GET /api/friends).
 *
 * Endpoints:
 * - /lol-chat/v1/friends              my friends list with presence (availability, product, lol.gameStatus)
 * - /lol-lobby/v2/lobby               who's already in my lobby (members[].summonerId)
 * - /lol-lobby/v2/lobby/invitations   invitations I already sent (toSummonerId, toPuuid, state)
 * - /lol-chat/v1/me                   my own platformId, to spot friends in another region
 *
 * The phone gets each friend's name, a status word and an opaque handle; summoner ids and puuids
 * never leave the connector.
 */

import { PLACEHOLDER_NAMES, type FriendStatus } from "./shared/messages";
import type { Handles } from "./handles";
import type { LcuHttp } from "./lcu/http";
import type { FriendOption } from "./shared/phone-api";

export interface RawFriend {
  summonerId?: unknown;
  puuid?: unknown;
  gameName?: unknown;
  name?: unknown;
  availability?: unknown;
  product?: unknown;
  platformId?: unknown;
  lol?: { gameStatus?: unknown } | null;
}

interface RawLobbyForInvites {
  members?: { summonerId?: unknown; puuid?: unknown }[];
}

export interface RawSentInvite {
  toSummonerId?: unknown;
  toPuuid?: unknown;
  state?: unknown;
}

export const SENT_INVITES = "/lol-lobby/v2/lobby/invitations";

const isId = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;
const PUUID = /^[A-Za-z0-9_-]{20,100}$/;
const puuidOf = (v: unknown) => (typeof v === "string" && PUUID.test(v) ? v : null);

/**
 * How a friend is keyed: puuid, since on a live client (2026-11-13) only 40 of 65 friends had a
 * summonerId, and League's invitation type takes `toPuuid`. Summoner id only if there's no puuid.
 */
export const friendKey = (f: RawFriend): string | number | null => puuidOf(f.puuid) ?? (isId(f.summonerId) ? f.summonerId : null);

/** Where League says the friend is; these four can't take an invite (the PC greys them out too). */
const GAME_STATUS: Record<string, FriendStatus> = {
  inQueue: "inQueue",
  championSelect: "inChampSelect",
  inGame: "inGame",
  spectating: "spectating",
};

/**
 * Invitation states, from League's LolLobbyLobbyInvitationState. On a live client (2026-12-17) an
 * invite to a friend who couldn't take it was answered 200 and then sat at OnHold (it turned
 * Pending later), and another came back Declined: the phone showed neither.
 */
const ACTIVE_INVITE = new Set(["Requested", "Pending", "OnHold"]);
const FAILED_INVITE = new Set(["Declined", "Error"]);

/** Is this friend listed under League at all (not offline, not in another Riot game)? */
function listed(f: RawFriend): boolean {
  const availability = typeof f.availability === "string" ? f.availability : "offline";
  if (availability === "offline") return false;
  // Friends in another Riot game have product "valorant" etc.; older clients don't send product.
  return f.product === undefined || f.product === "league_of_legends";
}

/**
 * The friend's League status, from presence alone. Live (2026-12-17): friends in League send
 * lol.gameStatus ("outOfGame", "hosting_NORMAL", "inGame"...); friends on mobile, or with only
 * the Riot Client open, send `lol: {}`. Old clients and recordings without a `lol` field at all
 * are taken as online.
 */
function presence(f: RawFriend, myPlatform: string | null): { status: FriendStatus; canInvite: boolean } {
  if (f.availability === "mobile") return { status: "mobile", canInvite: false };
  const gameStatus = f.lol && typeof f.lol === "object" ? f.lol.gameStatus : undefined;
  if (f.lol !== undefined && typeof gameStatus !== "string") return { status: "notInLeague", canInvite: false };
  const game = typeof gameStatus === "string" ? GAME_STATUS[gameStatus] : undefined;
  if (game) return { status: game, canInvite: false };
  const platform = typeof f.platformId === "string" && f.platformId ? f.platformId : null;
  if (myPlatform && platform && platform !== myPlatform) return { status: "otherRegion", canInvite: false };
  if (typeof gameStatus === "string" && gameStatus.startsWith("hosting_")) return { status: "hosting", canInvite: true };
  return { status: f.availability === "away" ? "away" : "online", canInvite: true };
}

/** Phone order within each group: free first, then the ones I already asked, then busy, then not in League. */
const ORDER: FriendStatus[] = [
  "online",
  "hosting",
  "away",
  "declined",
  "inviteFailed",
  "invited",
  "inviteHeld",
  "inLobby",
  "inQueue",
  "inChampSelect",
  "inGame",
  "spectating",
  "otherRegion",
  "notInLeague",
  "mobile",
];

/**
 * League friends who are online (in League, on mobile or with only the Riot Client open), the
 * ones I can invite first. Pure, so it can be tested with recorded answers.
 */
export function deriveFriends(
  friends: RawFriend[] | null,
  lobby: RawLobbyForInvites | null,
  sent: RawSentInvite[] | null,
  handles: Handles,
  me: { platformId?: unknown } | null = null,
): FriendOption[] {
  if (!Array.isArray(friends)) return [];
  // Both ids, so a friend matches whichever one League filled in.
  const ids = (x: { summonerId?: unknown; puuid?: unknown }) => [x.summonerId, x.puuid].filter((v) => isId(v) || puuidOf(v));
  const members = new Set((lobby?.members ?? []).flatMap((m) => (m ? ids(m) : [])));
  const invites = sentInviteStates(sent);
  const inviteOf = (f: RawFriend) => ids(f).map((v) => invites.get(v)).find((s) => s !== undefined);
  const myPlatform = typeof me?.platformId === "string" && me.platformId ? me.platformId : null;
  const out = friends
    .filter((f) => f && friendKey(f) !== null && listed(f))
    .map((f) => {
      const key = friendKey(f)!;
      const name = [f.gameName, f.name].find((n): n is string => typeof n === "string" && n.trim() !== "")?.trim().slice(0, 32) ?? PLACEHOLDER_NAMES.friend;
      let { status, canInvite } = presence(f, myPlatform);
      const invite = inviteOf(f);
      if (ids(f).some((v) => members.has(v))) [status, canInvite] = ["inLobby", false];
      else if (invite === "OnHold") [status, canInvite] = ["inviteHeld", false];
      else if (invite && ACTIVE_INVITE.has(invite)) [status, canInvite] = ["invited", false];
      // A refused invite matters only while they could take a new one; otherwise "In game" says more.
      else if (canInvite && invite === "Declined") status = "declined";
      else if (canInvite && invite === "Error") status = "inviteFailed";
      return { handle: handles.handle("friend", key), name, status, canInvite };
    })
    .sort((a, b) => Number(b.canInvite) - Number(a.canInvite) || ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.name.localeCompare(b.name));
  return out;
}

/**
 * Each invitee's invitation state. League keeps one entry per invitee and updates it when I
 * invite again (live: Declined turned Accepted); if there are several, an open one wins, then a
 * refused one.
 */
export function sentInviteStates(sent: RawSentInvite[] | null): Map<unknown, string> {
  const rank = (s: string) => (ACTIVE_INVITE.has(s) ? 2 : FAILED_INVITE.has(s) ? 1 : 0);
  const out = new Map<unknown, string>();
  for (const i of Array.isArray(sent) ? sent : []) {
    if (!i || typeof i.state !== "string") continue;
    for (const id of [i.toSummonerId, i.toPuuid].filter((v) => isId(v) || puuidOf(v))) {
      const old = out.get(id);
      if (old === undefined || rank(i.state) >= rank(old)) out.set(id, i.state);
    }
  }
  return out;
}

export async function listFriends(http: LcuHttp, handles: Handles): Promise<FriendOption[] | null> {
  return (await readFriends(http, handles))?.options ?? null;
}

/** The phone's view plus the raw list it came from (actions need the ids behind a handle). */
export async function readFriends(http: LcuHttp, handles: Handles): Promise<{ options: FriendOption[]; raw: RawFriend[] } | null> {
  const [friends, lobby, sent, me] = await Promise.all([
    http.getOrNull<RawFriend[]>("/lol-chat/v1/friends"),
    http.getOrNull<RawLobbyForInvites>("/lol-lobby/v2/lobby"),
    http.getOrNull<RawSentInvite[]>(SENT_INVITES),
    http.getOrNull<{ platformId?: unknown }>("/lol-chat/v1/me"),
  ]);
  if (!Array.isArray(friends)) return null;
  return { options: deriveFriends(friends, lobby, sent, handles, me), raw: friends };
}
