/**
 * The phone's language. "auto" follows the League client's language (so Ward's words match the
 * champion and mode names League sends), then the phone's, then English. The choice is kept on
 * this phone. Ward marks its page as not-to-translate, so browsers don't machine-translate it.
 */

import { fill, MESSAGES, PLACEHOLDER_NAMES, type FriendStatus, type Msg, type MsgCode, type Template } from "@shared/messages";
import type { ChatRoomKind, QueueOption, Role } from "@shared/phone-api";
import { reactive } from "vue";
import { en, type Dict } from "./en";
import { es, esServer } from "./es";

export const LANGUAGES = { en: "English", es: "Español" } as const;
export type Lang = keyof typeof LANGUAGES;
export type LangChoice = Lang | "auto";

const DICTS: Record<Lang, Dict> = { en, es };
const SERVER: Record<Lang, Record<MsgCode, Template>> = { en: MESSAGES, es: esServer };
const KEY = "ward.lang";

function loadChoice(): LangChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "auto" || (v !== null && v in LANGUAGES)) return v as LangChoice;
  } catch {
    // storage blocked
  }
  return "auto";
}

export const i18n = reactive({
  choice: loadChoice(),
  /** The League client's language ("es_ES"), from the PC. */
  clientLocale: null as string | null,
});

const supported = (tag: string | null | undefined): Lang | null => {
  const l = tag?.slice(0, 2).toLowerCase();
  return l && l in LANGUAGES ? (l as Lang) : null;
};

/** The language the phone shows right now. */
export function lang(): Lang {
  if (i18n.choice !== "auto") return i18n.choice;
  const fromClient = supported(i18n.clientLocale);
  if (fromClient) return fromClient;
  for (const tag of navigator.languages ?? [navigator.language]) {
    const l = supported(tag);
    if (l) return l;
  }
  return "en";
}

export function setLanguage(choice: LangChoice): void {
  i18n.choice = choice;
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // storage blocked: lasts until the page reloads
  }
}

type Params<T> = T extends (p: infer P) => string ? [P] : [];

/** A piece of text in the current language. Reactive: templates re-render when the language changes. */
export function t<K extends keyof Dict>(key: K, ...params: Params<Dict[K]>): string {
  return fill(DICTS[lang()][key] as Template, params[0] as Record<string, string | number> | undefined);
}

/** A message from the PC app, in the current language. */
export function tMsg(msg: Msg): string {
  const template = SERVER[lang()][msg.code] ?? MESSAGES[msg.code];
  return template === undefined ? msg.code : fill(template, msg.params);
}

const ROLE_KEYS: Record<Role, keyof Dict> = {
  TOP: "roleTop",
  JUNGLE: "roleJungle",
  MIDDLE: "roleMid",
  BOTTOM: "roleBot",
  UTILITY: "roleSupport",
  FILL: "roleFill",
  UNSELECTED: "roleChoose",
};
/** A lobby role ("JUNGLE") or champ-select position ("jungle"); "" when there's none. */
export function roleName(role: string): string {
  const key = ROLE_KEYS[role.toUpperCase() as Role];
  return key ? t(key as "roleTop") : "";
}

const GROUP_KEYS: Record<QueueOption["group"], keyof Dict> = { PvP: "groupPvP", "Co-op vs AI": "groupCoop", "Teamfight Tactics": "groupTft" };
export const groupName = (g: QueueOption["group"]) => (GROUP_KEYS[g] ? t(GROUP_KEYS[g] as "groupPvP") : g);

const STATUS_KEYS: Record<FriendStatus, keyof Dict> = {
  online: "statusOnline",
  away: "statusAway",
  hosting: "statusHosting",
  inQueue: "statusInQueue",
  inChampSelect: "statusInChampSelect",
  inGame: "statusInGame",
  spectating: "statusSpectating",
  mobile: "statusMobile",
  notInLeague: "statusNotInLeague",
  otherRegion: "statusOtherRegion",
  inLobby: "statusInLobby",
  invited: "statusInvited",
  inviteHeld: "statusInviteHeld",
  declined: "statusDeclined",
  inviteFailed: "statusInviteFailed",
};
export const friendStatus = (s: FriendStatus) => (STATUS_KEYS[s] ? t(STATUS_KEYS[s] as "statusOnline") : s);

const NAME_KEYS: Record<string, keyof Dict> = {
  [PLACEHOLDER_NAMES.you]: "nameYou",
  [PLACEHOLDER_NAMES.teammate]: "nameTeammate",
  [PLACEHOLDER_NAMES.someone]: "nameSomeone",
  [PLACEHOLDER_NAMES.aFriend]: "nameAFriend",
  [PLACEHOLDER_NAMES.friend]: "nameFriend",
  [PLACEHOLDER_NAMES.bot]: "nameBot",
};
const NUMBERED = new RegExp(`^(${PLACEHOLDER_NAMES.ally}|${PLACEHOLDER_NAMES.enemy}) (\\d{1,2})$`);
/** A player's name, with the PC's stand-ins ("You", "Ally 2") translated. */
/** A chat room's name, as the chat button and sheet show it. */
export function chatTitle(kind: ChatRoomKind): string {
  return kind === "champSelect" ? t("teamChat") : kind === "postGame" ? t("gameChat") : t("lobbyChat");
}

export function displayName(name: string): string {
  const key = NAME_KEYS[name];
  if (key) return t(key as "nameYou");
  const m = NUMBERED.exec(name);
  if (m) return t(m[1] === PLACEHOLDER_NAMES.ally ? "nameAlly" : "nameEnemy", { n: m[2]! });
  return name;
}
