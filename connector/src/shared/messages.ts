/**
 * Messages the connector sends to the phone, by code. The connector puts the English text in
 * `error` (and its logs); the phone looks the code up in its own language and falls back to that text.
 *
 * Shared with the phone, which checks at compile time that every language has every code.
 */

/** League's lobby roles in English; `role` params carry League's code ("JUNGLE"). */
const ROLE_WORDS: Record<string, string> = { TOP: "Top", JUNGLE: "Jungle", MIDDLE: "Mid", BOTTOM: "Bot", UTILITY: "Support" };
const roleWord = (code: string) => ROLE_WORDS[code] ?? code;

/** Where a friend is, as the phone shows it. */
export type FriendStatus =
  | "online"
  | "away"
  | "hosting"
  | "inQueue"
  | "inChampSelect"
  | "inGame"
  | "spectating"
  | "mobile"
  | "notInLeague"
  | "otherRegion"
  | "inLobby"
  | "invited"
  | "inviteHeld"
  | "declined"
  | "inviteFailed";
export const FRIEND_STATUS_EN: Record<FriendStatus, string> = {
  online: "Online",
  away: "Away",
  hosting: "In a lobby",
  inQueue: "In queue",
  inChampSelect: "In champ select",
  inGame: "In game",
  spectating: "Spectating",
  mobile: "On mobile",
  notInLeague: "League not open",
  otherRegion: "Other region",
  inLobby: "In your lobby",
  invited: "Invited",
  inviteHeld: "Invite on hold",
  declined: "Declined your invite",
  inviteFailed: "Invite failed",
};

export type MsgParams = Record<string, string | number>;
export type Template = string | ((p: never) => string);

export const MESSAGES = {
  // pairing
  tooManyAttempts: "Too many failed attempts, wait a minute",
  qrUsed: "This QR code was already used. Press Enter in the Ward window for a new one.",
  codeWrong: "Wrong or expired code. Press Enter in the Ward window for a new one.",

  // reading from League
  lcuNotConnected: "League client not connected",
  lcuUnreachable: "Couldn't reach the League client",
  lcuStatus: (p: { status: number }) => `League client refused (${p.status})`,
  lcuRefused: (p: { words: string }) => `League refused: ${p.words}.`,
  friendsUnreadable: "Couldn't read your friends list from League",
  modesUnreadable: "Couldn't read the game modes from League",
  spellsUnreadable: "Couldn't read your summoner spells from League",

  // League error codes in words
  banTeammateHovering: "A teammate wants to play that champion, so League won't let you ban it. Choose another.",
  gatekeeperRestricted: "League won't start the queue for this party. Check the lobby on your PC.",

  // champion select
  notInChampSelect: "Not in champion select",
  spectating: "You're spectating this champion select",
  championBanned: "That champion is banned",
  championTaken: "Someone already picked that champion",
  cantBan: "That champion can't be banned",
  notPickable: "That champion isn't pickable",
  nothingToDo: "Nothing to pick or ban right now",
  actionGone: "That action no longer exists",
  notYourTurn: "It's not your turn",
  selectFirst: "Select a champion first",
  hoverChanged: "Your champion changed just before you locked in. Check it and lock in again.",
  lockFailed: "League didn't accept the lock-in. Lock in on your PC.",
  spellsSame: "Pick two different spells",
  smiteRequired: "Junglers have to take Smite",
  spellUnavailable: "That spell isn't available in this game",
  skinUnavailable: "You can't use that skin right now",
  noBench: "This mode has no bench",
  notOnBench: "That champion isn't on the bench anymore",
  benchNotOwned: "You don't own that champion, so you can't swap for it",
  benchUnsupported: "This League client can't swap from the bench from here. Use your PC.",
  noRerolls: "This mode doesn't allow rerolls",
  rerollsUsed: "You have no rerolls left",
  rerollUnsupported: "This League client can't reroll from here. Use your PC.",
  swapNotOpen: "That swap request isn't open anymore",
  swapUnavailable: "That swap isn't available right now",
  noSwapToCancel: "There's no swap request to cancel",
  pickOrderPicked: "One of you has already picked, so there's no pick order to swap",
  swapUnsupported: "This League client doesn't support that swap from here. Use your PC.",

  // runes
  runesUnreadable: "Couldn't read your rune pages from League",
  runeStylesUnreadable: "Couldn't read rune paths from League",
  runesInGame: "Runes can't change during a game",
  pageGone: "That rune page isn't there anymore",
  runesUnsupported: "This League client can't switch rune pages from here. Use your PC.",
  runesNoChampion: "Pick or hover a champion first",
  runesChampionChanged: "Your champion changed. Open the runes again.",
  runesRecGone: "League doesn't recommend that page anymore",
  runePagesFull: 'All your rune pages are in use. On your PC, delete one or rename one to start with "Phone" and Ward will use that one.',
  runePagesFullNew: "All your rune pages are in use. Delete or edit one instead.",
  runeTreeUnreadable: "Couldn't read the runes from League",
  runePageInvalid: "League wouldn't take that rune page. Open the runes again.",
  runePageReadOnly: "League's preset pages can't be changed",
  runePageNoDelete: "League doesn't let you delete that page",
  runePageNameEmpty: "Give the page a name",
  runePageNameTooLong: (p: { max: number }) => `Page names can be at most ${p.max} characters`,

  // lobby, invitations, queue
  inviteGone: "That invitation isn't open anymore",
  friendGone: "That friend isn't on your list anymore",
  friendGoneOrOffline: "That friend isn't on your list anymore, or they went offline",
  friendCantInvite: (p: { name: string; status: string }) => `${p.name}: ${(FRIEND_STATUS_EN[p.status as FriendStatus] ?? p.status).toLowerCase()}`,
  finishGameFirst: "Finish your champion select or game first",
  openLobbyFirst: "Open a lobby first",
  notInLobby: "Not in a lobby",
  gameNotOver: "The game isn't over yet",
  honorClosed: "Honoring is over for this game",
  noHonorsLeft: "You've given all your honors for this game",
  cantHonorPlayer: "League doesn't let you honor that player",
  honorNotTaken: "League didn't take the honor. Try it on your PC",
  playerGone: "That player isn't on the end-of-game screen anymore",
  playAgainUnsupported: "This League client can't do Play again from Ward",
  notInQueue: "Not in queue",
  leaveQueueFirst: "Leave the queue first",
  noReadyCheck: "No ready check in progress",
  modeFromLobby: "You can change the mode from the lobby",
  modeNotPickable: (p: { name: string; reason: string }): string => `${p.name}: ${reasonText(p.reason).toLowerCase()}`,
  cantJoinLobby: "League won't let you join that lobby right now",
  leaderInvites: "Only the party leader can invite to this lobby",
  inviteFailed: (p: { name: string }) => `League couldn't send the invite to ${p.name}`,
  inviteDeclined: (p: { name: string }) => `${p.name} declined the invite`,
  inviteUnsupported: "This League client can't send invitations from here. Use your PC.",
  leaderMode: "Only the party leader can change the mode",
  modeUnavailable: "That mode isn't available right now",
  modeUnsupported: "This League client can't change the mode from here. Use your PC.",
  noRoles: "This mode doesn't use roles",
  rolesSame: "Pick two different roles",
  rolesUnsupported: "This League client can't set roles from here. Use your PC.",
  noSlots: "This mode doesn't need champions chosen in the lobby",
  slotsUnsupported: "This League client can't set your champions from here. Use your PC.",
  slotChampionNotOwned: "You can't play that champion right now",
  slotNoRunes: "League has no runes for that champion yet. Set this one up on your PC.",
  slotNotTaken: "League didn't take that champion. Set it on your PC.",
  noMatchmaking: "League client has no matchmaking endpoint (404)",
  partySameRoleMine: (p: { role: string }) => `You and a teammate both have ${roleWord(p.role)} as first role. One of you needs to change it.`,
  partySameRoleOthers: (p: { role: string }) => `Two teammates both have ${roleWord(p.role)} as first role. One of them needs to change it.`,
  partyRolesDontFit: "Your party's roles don't fit together. Check the lobby on your PC.",
  memberGone: "That player isn't in your lobby anymore",
  leaderKicks: "Only the party leader can remove players",
  leaderPromotes: "Only the party leader can hand over the lead",
  notYourself: "You can't do that to yourself",
  leaveUnsupported: "This League client can't leave the lobby from here. Use your PC.",
  kickUnsupported: "This League client can't remove players from here. Use your PC.",
  promoteUnsupported: "This League client can't change the party leader from here. Use your PC.",

  // chat
  chatEmpty: "Write something first",
  chatTooLong: (p: { max: number }) => `Messages can be up to ${p.max} characters`,
  noChat: "There's no chat to send to right now",
  chatGone: "That chat isn't open anymore",

  // pre-picks
  prepickLimit: "Up to 3 different champions each for picks and bans",
  prepickOwnBan: "A pick can't be one of its own bans",
  prepickBoth: "A champion can't be both a pick and a ban",

  // why a game mode can't be chosen
  qTurnedOff: "Turned off right now",
  qPartyTooBig: "Party too big for this mode",
  qNeedsBiggerParty: "Needs a bigger party",
  qRanksApart: "Party ranks too far apart",
  qLevelLow: "Level too low",
  qLevelHigh: "Level too high",
  qNeedsChampions: "Needs more champions",
  qPlayMore: "Play more games to unlock",
  qPenalty: "Locked by a penalty",
  qSomeoneInGame: "Someone is in a game",
  qAccount: "Not available on this account",
  qUnavailable: "Not available right now",
  qRequirements: "Requirements not met",
} satisfies Record<string, Template>;

export type MsgCode = keyof typeof MESSAGES;

function reasonText(code: string): string {
  const t = (MESSAGES as Record<string, Template>)[code];
  return t === undefined ? code : fill(t, undefined);
}

/** A message for the phone: a code plus the values it fills in. */
export interface Msg {
  code: MsgCode;
  params?: MsgParams;
}

/** Fills in a template. */
export function fill(template: Template, params: MsgParams | undefined): string {
  return typeof template === "string" ? template : (template as (p: MsgParams) => string)(params ?? {});
}

/** The English text of a message (for the connector's logs and as the phone's fallback). */
export function english(msg: Msg): string {
  return fill(MESSAGES[msg.code], msg.params);
}

/**
 * Names the connector shows when League doesn't give one. The phone translates these exact
 * strings (champ select adds a number: "Ally 2", "Enemy 4").
 */
export const PLACEHOLDER_NAMES = {
  you: "You",
  teammate: "Teammate",
  someone: "Someone",
  aFriend: "A friend",
  friend: "Friend",
  bot: "Bot",
  ally: "Ally",
  enemy: "Enemy",
} as const;
