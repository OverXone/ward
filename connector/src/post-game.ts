/**
 * League's end-of-game screen for the phone: result, scoreboard, honor and mastery.
 *
 * Endpoints (client API list, 2026-12-17):
 * - /lol-end-of-game/v1/eog-stats-block            LolEndOfGameEndOfGameStats: teams, players, stats, items
 * - /lol-end-of-game/v1/champion-mastery-updates   my champion's mastery from this game, and my team's grades
 * - /lol-honor-v2/v1/ballot                        who I can honor (eligibleAllies, eligibleOpponents),
 *                                                  my votes (votePool) and who I honored (honoredPlayers)
 *
 * The phone never gets a puuid or summoner id: players it can honor get an opaque handle (handles.ts).
 */

import type { Handles } from "./handles";
import { PLACEHOLDER_NAMES } from "./shared/messages";
import type { ChatMember } from "./chat";
import type { PostGamePlayer, PostGameTeam, PostGameView } from "./shared/phone-api";

export interface RawEogPlayer {
  stats?: Record<string, unknown>;
  items?: unknown;
  puuid?: unknown;
  summonerId?: unknown;
  riotIdGameName?: unknown;
  summonerName?: unknown;
  botPlayer?: unknown;
  championId?: unknown;
  leaver?: unknown;
  wasAfk?: unknown;
  spell1Id?: unknown;
  spell2Id?: unknown;
  selectedPosition?: unknown;
  detectedTeamPosition?: unknown;
  isLocalPlayer?: unknown;
}

export interface RawEogTeam {
  players?: RawEogPlayer[];
  teamId?: unknown;
  isPlayerTeam?: unknown;
  isWinningTeam?: unknown;
}

export interface RawEog {
  gameId?: unknown;
  gameLength?: unknown;
  queueId?: unknown;
  teams?: RawEogTeam[];
  localPlayer?: RawEogPlayer;
  gameEndedInEarlySurrender?: unknown;
  multiUserChatId?: unknown;
}

export interface RawBallotPlayer {
  puuid?: unknown;
  summonerId?: unknown;
  botPlayer?: unknown;
}

export interface RawBallot {
  gameId?: unknown;
  eligibleAllies?: RawBallotPlayer[];
  eligibleOpponents?: RawBallotPlayer[];
  honoredPlayers?: { recipientPuuid?: unknown; honorType?: unknown }[];
  votePool?: { votes?: unknown };
}

export interface RawMastery {
  gameId?: unknown;
  championId?: unknown;
  grade?: unknown;
  pointsGained?: unknown;
  level?: unknown;
  hasLeveledUp?: unknown;
  memberGrades?: { puuid?: unknown; championId?: unknown; grade?: unknown }[];
}

const POSITIONS = new Set(["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"]);

const isId = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
/** A grade as League writes it ("S+", "A-", "B"), or null. */
const gradeOf = (v: unknown): string | null => (typeof v === "string" && /^[SABCD][+-]?$/.test(v.trim()) ? v.trim() : null);

/** The first of these stats League filled in (its keys are SCREAMING_CASE; camelCase just in case). */
function stat(stats: Record<string, unknown> | undefined, ...keys: string[]): number {
  if (!stats || typeof stats !== "object") return 0;
  for (const k of keys) if (typeof stats[k] === "number") return count(stats[k]);
  return 0;
}

function positionOf(p: RawEogPlayer): string {
  for (const v of [p.selectedPosition, p.detectedTeamPosition]) {
    const s = str(v).toUpperCase();
    if (POSITIONS.has(s)) return s.toLowerCase();
  }
  return "";
}

/** Same puuid? League sends them in one case everywhere seen so far; compare without case anyway. */
export const samePuuid = (a: unknown, b: unknown) => typeof a === "string" && typeof b === "string" && a !== "" && a.toLowerCase() === b.toLowerCase();

/** The game's id when it's a usable one (League's "no game" is 0). */
export function gameIdOf(raw: { gameId?: unknown } | null | undefined): number | null {
  const id = raw?.gameId;
  return typeof id === "number" && Number.isFinite(id) && id > 0 ? id : null;
}

/** Ballot players I can honor right now (not a bot, not honored yet), allies and opponents. */
export function honorablePlayers(ballot: RawBallot | null): RawBallotPlayer[] {
  if (!ballot) return [];
  const honored = (ballot.honoredPlayers ?? []).map((h) => h?.recipientPuuid);
  return [...(ballot.eligibleAllies ?? []), ...(ballot.eligibleOpponents ?? [])].filter(
    (p) => p && typeof p.puuid === "string" && p.puuid && p.botPlayer !== true && !honored.some((h) => samePuuid(h, p.puuid)),
  );
}

/**
 * Honors I have left. On the live client (2026-12-17) `votes` stayed at 4 while I gave three honors,
 * so it is the game's total and the honors given are counted from `honoredPlayers`. `startVotes`, the
 * count League showed before I gave any this game, guards against a client that does count down.
 */
export function honorsLeft(ballot: RawBallot | null, startVotes: number | null = null): number {
  if (!ballot) return 0;
  const votes = count(ballot.votePool?.votes);
  const given = Array.isArray(ballot.honoredPlayers) ? ballot.honoredPlayers.length : 0;
  return Math.max(0, Math.min(votes, (startVotes ?? votes) - given));
}

/** A scoreboard player with what every view of them agrees on (which team, me or not, the name shown). */
interface Seen {
  p: RawEogPlayer;
  team: RawEogTeam;
  isMine: boolean;
  isMe: boolean;
  name: string;
}

/** Every player in League's order, named the same way for the scoreboard and the chat. */
function seenPlayers(eog: RawEog): Seen[] {
  const localPuuid = eog.localPlayer?.puuid;
  let allies = 0;
  let enemies = 0;
  return (eog.teams ?? []).flatMap((team) => {
    if (!team || !Array.isArray(team.players)) return [];
    const isMine = team.isPlayerTeam === true || team.players.some((p) => p?.isLocalPlayer === true || samePuuid(p?.puuid, localPuuid));
    return team.players
      .filter((p) => p && typeof p === "object")
      .map((p) => {
        const n = isMine ? ++allies : ++enemies;
        const name = str(p.riotIdGameName) || str(p.summonerName) || `${isMine ? PLACEHOLDER_NAMES.ally : PLACEHOLDER_NAMES.enemy} ${n}`;
        return { p, team, isMine, isMe: p.isLocalPlayer === true || samePuuid(p.puuid, localPuuid), name: name.slice(0, 32) };
      });
  });
}

/** Who can write in the end-of-game chat, for chat.ts (ids stay in the connector). */
export function postGameChatMembers(eog: RawEog | null): ChatMember[] {
  if (!eog || !Array.isArray(eog.teams)) return [];
  return seenPlayers(eog).map(({ p, isMe, name }) => ({ ids: [p.puuid, p.summonerId], name, championId: isId(p.championId) ? p.championId : 0, isMe }));
}

/**
 * The phone's end-of-game view. Pure, so it can be tested with recorded answers. The ballot and
 * mastery are only used when they're about this game (their gameId matches, or they have none).
 * Honor is offered only while League's honor vote is open (PreEndOfGame): the ballot stays filled
 * in afterwards (live client, 2026-12-17), when the vote is over.
 */
export function derivePostGame(
  eog: RawEog | null,
  ballot: RawBallot | null,
  mastery: RawMastery | null,
  handles: Handles,
  opts: { queueName: string | null; honorOpen: boolean; startVotes?: number | null },
): PostGameView | null {
  const { queueName } = opts;
  if (!eog || !Array.isArray(eog.teams) || !eog.teams.length) return null;
  const gameId = gameIdOf(eog);
  const sameGame = (o: { gameId?: unknown } | null) => !!o && (gameIdOf(o) === null || gameIdOf(o) === gameId);
  const thisBallot = sameGame(ballot) ? ballot : null;
  const thisMastery = sameGame(mastery) ? mastery : null;
  const left = opts.honorOpen ? honorsLeft(thisBallot, opts.startVotes ?? null) : 0;
  const canHonor = left > 0 ? honorablePlayers(thisBallot) : [];
  const honored = (thisBallot?.honoredPlayers ?? []).map((h) => h?.recipientPuuid);
  const grades = thisMastery?.memberGrades ?? [];
  const seen = seenPlayers(eog);

  const teams: PostGameTeam[] = eog.teams
    .filter((t) => t && Array.isArray(t.players))
    .map((t) => {
      const onTeam = seen.filter((s) => s.team === t);
      const isMine = onTeam.some((s) => s.isMine);
      const players = onTeam.map(({ p, isMe, name }): PostGamePlayer => {
        const isBot = p.botPlayer === true;
        const items = Array.isArray(p.items) ? p.items.slice(0, 7).map((i) => (isId(i) ? i : 0)) : [];
        while (items.length < 7) items.push(0);
        const s = p.stats;
        const target = !isMe && !isBot ? canHonor.find((b) => samePuuid(b.puuid, p.puuid)) : undefined;
        const grade = grades.find((g) => samePuuid(g?.puuid, p.puuid));
        return {
          name,
          championId: isId(p.championId) ? p.championId : 0,
          isMe,
          isBot,
          left: p.leaver === true || p.wasAfk === true,
          // Not p.level: that's the summoner level (617 on a live client).
          level: stat(s, "LEVEL", "champLevel"),
          kills: stat(s, "CHAMPIONS_KILLED", "kills"),
          deaths: stat(s, "NUM_DEATHS", "deaths"),
          assists: stat(s, "ASSISTS", "assists"),
          cs: stat(s, "MINIONS_KILLED", "minionsKilled") + stat(s, "NEUTRAL_MINIONS_KILLED", "neutralMinionsKilled"),
          gold: stat(s, "GOLD_EARNED", "goldEarned"),
          damage: stat(s, "TOTAL_DAMAGE_DEALT_TO_CHAMPIONS", "totalDamageDealtToChampions"),
          visionScore: stat(s, "VISION_SCORE", "visionScore"),
          items,
          spells: [isId(p.spell1Id) ? p.spell1Id : 0, isId(p.spell2Id) ? p.spell2Id : 0],
          position: positionOf(p),
          grade: gradeOf(grade?.grade) ?? (isMe ? gradeOf(thisMastery?.grade) : null),
          honor: target ? handles.handle("player", target.puuid as string) : null,
          honored: !isMe && honored.some((h) => samePuuid(h, p.puuid)),
        };
      });
      return {
        isMine,
        won: t.isWinningTeam === true,
        kills: players.reduce((a, p) => a + p.kills, 0),
        gold: players.reduce((a, p) => a + p.gold, 0),
        players,
      };
    })
    .filter((t) => t.players.length > 0);
  if (!teams.length) return null;
  teams.sort((a, b) => Number(b.isMine) - Number(a.isMine));

  const mine = teams.find((t) => t.isMine);
  const result: PostGameView["result"] = eog.gameEndedInEarlySurrender === true ? "remake" : mine?.won ? "victory" : "defeat";
  return {
    result,
    queueName,
    gameLength: count(eog.gameLength),
    teams,
    honorsLeft: canHonor.length ? left : 0,
    mastery:
      thisMastery && isId(thisMastery.championId)
        ? {
            championId: thisMastery.championId,
            grade: gradeOf(thisMastery.grade),
            points: count(thisMastery.pointsGained),
            level: count(thisMastery.level),
            leveledUp: thisMastery.hasLeveledUp === true,
          }
        : null,
  };
}
