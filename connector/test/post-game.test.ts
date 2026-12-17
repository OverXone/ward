import { describe, expect, it } from "vitest";
import { runAction } from "../src/actions";
import { chatRoomFor } from "../src/chat";
import { Handles } from "../src/handles";
import type { LcuHttp } from "../src/lcu/http";
import { derivePostGame, honorsLeft, postGameChatMembers, type RawBallot, type RawEog } from "../src/post-game";
import { Store, URI } from "../src/state/store";
import { expectError, fakeLcu, ok, type Route } from "./fake-lcu";

const GAME = 8079582799;

/** One player as a live client's eog-stats-block has it (2026-12-17), with made-up names and ids. */
function player(i: number, extra: Record<string, unknown> = {}) {
  return {
    puuid: `puuid-${i}`,
    summonerId: 5000 + i,
    riotIdGameName: `Player${i}`,
    riotIdTagLine: "EUW",
    summonerName: "",
    botPlayer: false,
    championId: [53, 28, 800, 267, 22, 86, 64, 103, 51, 89][i],
    championName: "",
    // The summoner level, not the champion's.
    level: 617,
    items: [3087, 3006, 6675, 2523, 1018, 1037, 3364],
    spell1Id: 14,
    spell2Id: 4,
    selectedPosition: "",
    detectedTeamPosition: ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"][i % 5],
    leaver: false,
    wasAfk: false,
    isLocalPlayer: i === 1,
    teamId: i < 5 ? 100 : 200,
    stats: {
      CHAMPIONS_KILLED: 4,
      NUM_DEATHS: 10,
      ASSISTS: 4,
      MINIONS_KILLED: 213,
      NEUTRAL_MINIONS_KILLED: 7,
      GOLD_EARNED: 12126,
      TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: 15494,
      VISION_SCORE: 27,
      LEVEL: 18,
      champLevel: 18,
      WIN: 0,
    },
    ...extra,
  };
}

function eog(extra: Partial<RawEog> = {}): RawEog {
  const team = (from: number, isPlayerTeam: boolean, isWinningTeam: boolean) => ({
    teamId: from ? 200 : 100,
    isPlayerTeam,
    isWinningTeam,
    stats: {},
    players: [0, 1, 2, 3, 4].map((j) => player(from + j)),
  });
  return {
    gameId: GAME,
    gameLength: 2090,
    // The enemy team listed first, to check mine is put first.
    teams: [team(5, false, true), team(0, true, false)],
    localPlayer: player(1),
    gameEndedInEarlySurrender: false,
    multiUserChatId: `${GAME}-e`,
    ...extra,
  };
}

const eligible = (i: number) => ({ puuid: `puuid-${i}`, summonerId: 5000 + i, summonerName: `Player${i}`, championId: 1, botPlayer: false });

function ballot(extra: Partial<RawBallot> = {}): RawBallot {
  return {
    gameId: GAME,
    eligibleAllies: [0, 2, 3, 4].map(eligible),
    eligibleOpponents: [5, 6, 7, 8, 9].map(eligible),
    honoredPlayers: [],
    votePool: { votes: 4 },
    ...extra,
  };
}

const MASTERY = {
  gameId: GAME,
  championId: 28,
  grade: "A",
  pointsGained: 772,
  level: 8,
  hasLeveledUp: false,
  memberGrades: [
    { puuid: "puuid-0", championId: 53, grade: "S+" },
    { puuid: "puuid-1", championId: 28, grade: "A" },
  ],
};

const open = { queueName: "Ranked Flex", honorOpen: true };

describe("end-of-game view", () => {
  it("reads League's scoreboard: my team first, my stats, champion level (not summoner level)", () => {
    const view = derivePostGame(eog(), null, null, new Handles(), open)!;
    expect(view.result).toBe("defeat");
    expect(view.queueName).toBe("Ranked Flex");
    expect(view.gameLength).toBe(2090);
    expect(view.teams.map((t) => [t.isMine, t.won])).toEqual([
      [true, false],
      [false, true],
    ]);
    const me = view.teams[0]!.players.find((p) => p.isMe)!;
    expect(me).toMatchObject({ name: "Player1", championId: 28, level: 18, kills: 4, deaths: 10, assists: 4, cs: 220, gold: 12126, damage: 15494, visionScore: 27, position: "jungle", spells: [14, 4] });
    expect(me.items).toEqual([3087, 3006, 6675, 2523, 1018, 1037, 3364]);
    expect(view.teams[0]!.kills).toBe(20);
    expect(view.teams.flatMap((t) => t.players).filter((p) => p.isMe)).toHaveLength(1);
  });

  it("never sends a puuid or summoner id to the phone", () => {
    const json = JSON.stringify(derivePostGame(eog(), ballot(), MASTERY, new Handles(), open));
    expect(json).not.toMatch(/puuid|500\d/);
  });

  it("calls a game League ended early a remake, and pads short item lists", () => {
    const view = derivePostGame(eog({ gameEndedInEarlySurrender: true, teams: [{ isPlayerTeam: true, players: [player(1, { items: [1001] })] }] }), null, null, new Handles(), open)!;
    expect(view.result).toBe("remake");
    expect(view.teams[0]!.players[0]!.items).toEqual([1001, 0, 0, 0, 0, 0, 0]);
  });

  it("names unnamed players Ally N / Enemy N, the same way the end-of-game chat does", () => {
    const nameless = eog();
    for (const t of nameless.teams!) for (const p of t.players!) p.riotIdGameName = "";
    const view = derivePostGame(nameless, null, null, new Handles(), open)!;
    expect(view.teams[0]!.players.map((p) => p.name)).toEqual(["Ally 1", "Ally 2", "Ally 3", "Ally 4", "Ally 5"]);
    expect(view.teams[1]!.players[0]!.name).toBe("Enemy 1");
    const members = postGameChatMembers(nameless);
    expect(members.find((m) => m.isMe)).toMatchObject({ name: "Ally 2", championId: 28, ids: ["puuid-1", 5001] });
    expect(members.find((m) => m.name === "Enemy 1")!.ids).toEqual(["puuid-5", 5005]);
  });

  it("offers honor for allies and opponents while the vote is open, and marks who I honored", () => {
    const handles = new Handles();
    const view = derivePostGame(eog(), ballot({ honoredPlayers: [{ recipientPuuid: "puuid-6", honorType: "HEART" }] }), null, handles, open)!;
    const all = view.teams.flatMap((t) => t.players);
    expect(view.honorsLeft).toBe(3);
    expect(all.find((p) => p.isMe)!.honor).toBeNull();
    const ally = all.find((p) => p.name === "Player0")!;
    expect(handles.resolve("player", ally.honor)).toBe("puuid-0");
    expect(all.find((p) => p.name === "Player6")).toMatchObject({ honor: null, honored: true });
    expect(all.filter((p) => p.honor)).toHaveLength(8);
  });

  it("offers no honor once the vote is over, or for another game's ballot", () => {
    const closed = derivePostGame(eog(), ballot(), null, new Handles(), { ...open, honorOpen: false })!;
    expect(closed.honorsLeft).toBe(0);
    expect(closed.teams.flatMap((t) => t.players).some((p) => p.honor)).toBe(false);
    const other = derivePostGame(eog(), ballot({ gameId: 123 }), null, new Handles(), open)!;
    expect(other.honorsLeft).toBe(0);
  });

  it("counts honors left whether or not League counts its votes down", () => {
    const one = [{ recipientPuuid: "puuid-0" }];
    expect(honorsLeft(ballot({ honoredPlayers: one, votePool: { votes: 4 } }), 4)).toBe(3); // votes stay
    expect(honorsLeft(ballot({ honoredPlayers: one, votePool: { votes: 3 } }), 4)).toBe(3); // votes count down
    expect(honorsLeft(ballot({ votePool: { votes: 0 } }))).toBe(0);
  });

  it("shows my mastery and everyone's grade", () => {
    const view = derivePostGame(eog(), null, MASTERY, new Handles(), open)!;
    expect(view.mastery).toEqual({ championId: 28, grade: "A", points: 772, level: 8, leveledUp: false });
    const all = view.teams.flatMap((t) => t.players);
    expect(all.find((p) => p.name === "Player0")!.grade).toBe("S+");
    expect(all.find((p) => p.name === "Player5")!.grade).toBeNull();
    expect(derivePostGame(eog(), null, { ...MASTERY, gameId: 1 }, new Handles(), open)!.mastery).toBeNull();
  });

  it("has nothing to show without League's stats", () => {
    expect(derivePostGame(null, ballot(), MASTERY, new Handles(), open)).toBeNull();
    expect(derivePostGame({ teams: [] }, null, null, new Handles(), open)).toBeNull();
  });

  it("has a chat on the end-of-game screens", () => {
    expect(chatRoomFor("PreEndOfGame", null, null, eog())).toEqual({ kind: "postGame", mucId: `${GAME}-e` });
    expect(chatRoomFor("EndOfGame", null, null, null)).toBeNull();
    expect(chatRoomFor("InProgress", null, null, eog())).toBeNull();
  });
});

describe("honor action", () => {
  const BALLOT = "/lol-honor-v2/v1/ballot";
  function honorLcu(phase: string, routes: Record<string, Route>, start = ballot()) {
    let current = start;
    const lcu = fakeLcu({
      "GET /lol-gameflow/v1/gameflow-phase": ok(phase),
      [`GET ${BALLOT}`]: () => ({ status: 200, json: current }),
      ...routes,
    });
    const record = (puuid: unknown) => (current = { ...current, honoredPlayers: [...(current.honoredPlayers ?? []), { recipientPuuid: puuid, honorType: "HEART" }] });
    return { ...lcu, record };
  }
  const run = (body: unknown, http: LcuHttp, handles: Handles) => runAction("honor/player", body, { http, handles });

  it("honors a player through League's /lol-honor/v1/honor", async () => {
    const handles = new Handles();
    const target = handles.handle("player", "puuid-6");
    const lcu = honorLcu("PreEndOfGame", {
      "POST /lol-honor/v1/honor": (body) => (lcu.record((body as { recipientPuuid: string }).recipientPuuid), { status: 204 }),
    });
    await run({ player: target }, lcu.http, handles);
    expect(lcu.writes()).toEqual([{ method: "POST", path: "/lol-honor/v1/honor", body: { recipientPuuid: "puuid-6", honorType: "HEART" } }]);
  });

  it("says so when League doesn't take it, and never calls honor-player (it closes the vote)", async () => {
    const handles = new Handles();
    const lcu = honorLcu("PreEndOfGame", { "POST /lol-honor/v1/honor": ok("OK"), "POST /lol-honor-v2/v1/honor-player": ok("OK") });
    await expectError(run({ player: handles.handle("player", "puuid-0") }, lcu.http, handles), 502, /didn't take the honor/);
    expect(lcu.writes().map((w) => w.path)).toEqual(["/lol-honor/v1/honor"]);
  });

  it("refuses outside the vote, without votes, for someone honored already, and for unknown handles", async () => {
    const handles = new Handles();
    const target = handles.handle("player", "puuid-0");
    const closed = honorLcu("EndOfGame", {});
    await expectError(run({ player: target }, closed.http, handles), 409, /over/);
    const noVotes = honorLcu("PreEndOfGame", {}, ballot({ votePool: { votes: 0 } }));
    await expectError(run({ player: target }, noVotes.http, handles), 409, /all your honors/);
    // League keeps showing votes: 4 while I vote (live 2026-12-17), so four given means none left.
    const four = [1, 2, 3, 4].map((n) => ({ recipientPuuid: `puuid-${n}`, honorType: "HEART" }));
    const usedUp = honorLcu("PreEndOfGame", {}, ballot({ honoredPlayers: four, votePool: { votes: 4 } }));
    await expectError(run({ player: target }, usedUp.http, handles), 409, /all your honors/);
    const already = honorLcu("PreEndOfGame", {}, ballot({ honoredPlayers: [{ recipientPuuid: "puuid-0" }] }));
    await expectError(run({ player: target }, already.http, handles), 409, /doesn't let you honor/);
    await expectError(run({ player: "AAAAAAAAAAAA" }, already.http, handles), 409, /end-of-game screen anymore/);
    await expectError(run({ player: target, honorType: "COOL" }, already.http, handles), 400, /unexpected field/);
    for (const l of [closed, noVotes, usedUp, already]) expect(l.writes()).toHaveLength(0);
  });
});

describe("store end-of-game state", () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it("shows the end-of-game screen with honor during the vote, and keeps the honor count across votes", async () => {
    const answers: Record<string, unknown> = { [URI.phase]: "PreEndOfGame", [URI.eog]: eog(), [URI.ballot]: ballot(), [URI.mastery]: MASTERY };
    const http = { getOrNull: async (path: string) => answers[path] ?? null } as unknown as LcuHttp;
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(http);
    await tick();
    expect(store.state.postGame?.honorsLeft).toBe(4);
    expect(store.state.postGame?.mastery?.points).toBe(772);

    // League counts the vote down and lists the honor: 3 left, not 2.
    store.handleEvent({ uri: URI.ballot, eventType: "Update", data: ballot({ votePool: { votes: 3 }, honoredPlayers: [{ recipientPuuid: "puuid-0" }] }) });
    expect(store.state.postGame?.honorsLeft).toBe(3);

    store.handleEvent({ uri: URI.phase, eventType: "Update", data: "EndOfGame" });
    expect(store.state.postGame?.honorsLeft).toBe(0);
    expect(store.state.postGame?.teams).toHaveLength(2);

    store.handleEvent({ uri: URI.phase, eventType: "Update", data: "Lobby" });
    expect(store.state.postGame).toBeNull();
    store.detach();
  });

  it("never shows the last game's stats when the next game ends (League keeps serving them)", async () => {
    const answers: Record<string, unknown> = { [URI.phase]: "Lobby", [URI.eog]: eog() };
    const http = { getOrNull: async (path: string) => answers[path] ?? null } as unknown as LcuHttp;
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(http);
    await tick();
    store.handleEvent({ uri: URI.phase, eventType: "Update", data: "InProgress" });
    // The next game ends before its stats arrive: the old ones are still there, but not shown.
    store.handleEvent({ uri: URI.phase, eventType: "Update", data: "PreEndOfGame" });
    expect(store.state.postGame).toBeNull();
    expect(store.state.chat).toBeNull();
    store.handleEvent({ uri: URI.eog, eventType: "Update", data: eog({ gameId: GAME + 1 }) });
    expect(store.state.postGame?.teams).toHaveLength(2);
    store.detach();
  });
});
