import { describe, expect, it } from "vitest";
import { runAction, type ActionName } from "../src/actions";
import { Handles } from "../src/handles";
import type { LcuHttp } from "../src/lcu/http";
import { deriveLobby, type RawLobby } from "../src/state/store";
import { expectError, fakeLcu, ok, type Route } from "./fake-lcu";

const ME = { summonerId: 11, puuid: "puuid-me" };
const DUO = { summonerId: 22, puuid: "puuid-duo" };
const MID = { summonerId: 33, puuid: "puuid-mid" };

const lobby = (leader: boolean, extra: Partial<RawLobby> = {}): RawLobby => ({
  localMember: { ...ME, isLeader: leader },
  gameConfig: { queueId: 420 },
  members: [
    { ...ME, isLeader: leader },
    { ...DUO, isLeader: !leader },
    { ...MID, isLeader: false },
  ],
  ...extra,
});

function lobbyLcu(phase: string, lobbyJson: RawLobby | null, extra: Record<string, Route> = {}) {
  return fakeLcu({
    "GET /lol-gameflow/v1/gameflow-phase": ok(phase),
    "GET /lol-lobby/v2/lobby": lobbyJson ? ok(lobbyJson) : () => ({ status: 404 }),
    "DELETE /lol-lobby/v2/lobby": ok(),
    [`POST /lol-lobby/v2/lobby/members/${DUO.summonerId}/kick`]: ok(),
    [`POST /lol-lobby/v2/lobby/members/${DUO.summonerId}/promote`]: ok(),
    [`POST /lol-lobby/v2/lobby/members/${MID.summonerId}/kick`]: ok(),
    [`POST /lol-lobby/v2/lobby/members/${MID.summonerId}/promote`]: ok(),
    ...extra,
  });
}

function setup() {
  const handles = new Handles();
  const h = (who: { summonerId: number }) => handles.handle("member", who.summonerId);
  const run = (name: ActionName, body: unknown, http: LcuHttp) => runAction(name, body, { http, handles });
  return { handles, h, run };
}

describe("deriveLobby members", () => {
  it("lists everyone with a handle, a name and who leads, never their ids", () => {
    const handles = new Handles();
    const names = new Map([[DUO.summonerId, "DuoPartner"]]);
    const raw = lobby(false, {
      members: [
        { ...ME, isLeader: false },
        { ...DUO, isLeader: true },
        { ...MID, isLeader: false, gameName: "MidOrFeed" },
        { summonerId: 0, isBot: true, botId: "Annie" },
      ],
    });
    const view = deriveLobby(raw, "Ranked", handles, names)!;
    expect(view.members.map(({ name, isMe, isLeader }) => ({ name, isMe, isLeader }))).toEqual([
      { name: "You", isMe: true, isLeader: false },
      { name: "DuoPartner", isMe: false, isLeader: true },
      { name: "MidOrFeed", isMe: false, isLeader: false },
      { name: "Bot", isMe: false, isLeader: false },
    ]);
    expect(view.members[1]!.handle).toBe(handles.handle("member", DUO.summonerId));
    expect(view.members[3]!.handle).toBe("");
    const json = JSON.stringify(view);
    expect(json).not.toMatch(/puuid|"22"|:22|:33/);
    expect(view.canKick).toBe(false);
  });

  it("gives every member their roles; mine come from localMember", () => {
    const view = deriveLobby(
      {
        localMember: { ...ME, firstPositionPreference: "MIDDLE", secondPositionPreference: "JUNGLE" },
        members: [
          { ...ME, firstPositionPreference: "TOP", secondPositionPreference: "TOP" },
          { ...DUO, firstPositionPreference: "BOTTOM", secondPositionPreference: "UTILITY" },
          { ...MID, firstPositionPreference: "FILL", secondPositionPreference: "" },
          { summonerId: 44 },
        ],
      },
      null,
      new Handles(),
    )!;
    expect(view.members.map((m) => m.roles)).toEqual([
      ["MIDDLE", "JUNGLE"],
      ["BOTTOM", "UTILITY"],
      ["FILL", "UNSELECTED"],
      ["UNSELECTED", "UNSELECTED"],
    ]);
  });

  it("names a member Teammate until their name is known, and matches me by puuid too", () => {
    const view = deriveLobby({ localMember: { puuid: "puuid-me" }, members: [{ puuid: "puuid-me" }, { summonerId: 22 }] }, null, new Handles())!;
    expect(view.members.map((m) => m.name)).toEqual(["You", "Teammate"]);
  });

  it("uses allowedKickOthers when League sends it, else leadership", () => {
    expect(deriveLobby(lobby(true), null)!.canKick).toBe(true);
    expect(deriveLobby(lobby(true, { localMember: { ...ME, isLeader: true, allowedKickOthers: false } }), null)!.canKick).toBe(false);
    expect(deriveLobby(lobby(false, { localMember: { ...ME, isLeader: false, allowedKickOthers: true } }), null)!.canKick).toBe(true);
  });
});

describe("lobby/leave", () => {
  const { run } = setup();

  it("leaves the lobby", async () => {
    const lcu = lobbyLcu("Lobby", lobby(false));
    await run("lobby/leave", {}, lcu.http);
    expect(lcu.writes()).toEqual([{ method: "DELETE", path: "/lol-lobby/v2/lobby", body: undefined }]);
  });

  it("refuses with no lobby, while queued, in champ select or in game", async () => {
    await expectError(run("lobby/leave", {}, lobbyLcu("None", null).http), 409, /Not in a lobby/);
    await expectError(run("lobby/leave", {}, lobbyLcu("Matchmaking", lobby(true)).http), 409, /queue first/);
    await expectError(run("lobby/leave", {}, lobbyLcu("ChampSelect", lobby(true)).http), 409, /champion select/);
    await expectError(run("lobby/leave", {}, lobbyLcu("InProgress", null).http), 409, /game first/);
    await expectError(run("lobby/leave", { x: 1 }, lobbyLcu("Lobby", lobby(true)).http), 400);
  });

  it("is fine when the lobby closed before League answered, and says so when League can't", async () => {
    let gone = false;
    const lcu = lobbyLcu("Lobby", null, {
      "GET /lol-lobby/v2/lobby": () => (gone ? { status: 404 } : { status: 200, json: lobby(true) }),
      "DELETE /lol-lobby/v2/lobby": () => ((gone = true), { status: 404 }),
    });
    await run("lobby/leave", {}, lcu.http);
    const stuck = lobbyLcu("Lobby", lobby(true), { "DELETE /lol-lobby/v2/lobby": () => ({ status: 404 }) });
    await expectError(run("lobby/leave", {}, stuck.http), 502, /Use your PC/);
  });
});

describe("lobby/kick and lobby/promote", () => {
  it("kicks and promotes a member when I lead", async () => {
    const { h, run } = setup();
    const lcu = lobbyLcu("Lobby", lobby(true));
    await run("lobby/kick", { member: h(MID) }, lcu.http);
    await run("lobby/promote", { member: h(DUO) }, lcu.http);
    expect(lcu.writes().map((c) => `${c.method} ${c.path}`)).toEqual([
      "POST /lol-lobby/v2/lobby/members/33/kick",
      "POST /lol-lobby/v2/lobby/members/22/promote",
    ]);
  });

  it("refuses when I don't lead", async () => {
    const { h, run } = setup();
    const lcu = lobbyLcu("Lobby", lobby(false));
    await expectError(run("lobby/kick", { member: h(MID) }, lcu.http), 409, /Only the party leader can remove/);
    await expectError(run("lobby/promote", { member: h(MID) }, lcu.http), 409, /Only the party leader can hand over/);
    expect(lcu.writes()).toHaveLength(0);
  });

  it("follows allowedKickOthers for kicks", async () => {
    const { h, run } = setup();
    const raw = lobby(true, { localMember: { ...ME, isLeader: true, allowedKickOthers: false } });
    await expectError(run("lobby/kick", { member: h(MID) }, lobbyLcu("Lobby", raw).http), 409, /leader/);
  });

  it("refuses myself, someone who left, and unknown or malformed handles", async () => {
    const { h, run } = setup();
    const lcu = lobbyLcu("Lobby", lobby(true));
    await expectError(run("lobby/kick", { member: h(ME) }, lcu.http), 400, /yourself/);
    await expectError(run("lobby/promote", { member: h(ME) }, lcu.http), 400, /yourself/);
    await expectError(run("lobby/kick", { member: h({ summonerId: 99 }) }, lcu.http), 409, /isn't in your lobby/);
    await expectError(run("lobby/kick", { member: "AAAAAAAAAAAA" }, lcu.http), 409, /isn't in your lobby/);
    await expectError(run("lobby/kick", { member: 22 }, lcu.http), 400);
    await expectError(run("lobby/kick", {}, lcu.http), 400);
    expect(lcu.writes()).toHaveLength(0);
  });

  it("refuses outside a lobby and while queued", async () => {
    const { h, run } = setup();
    await expectError(run("lobby/kick", { member: h(DUO) }, lobbyLcu("None", null).http), 409, /Not in a lobby/);
    await expectError(run("lobby/promote", { member: h(DUO) }, lobbyLcu("Matchmaking", lobby(true)).http), 409, /queue first/);
    await expectError(run("lobby/kick", { member: h(DUO) }, lobbyLcu("ChampSelect", lobby(true)).http), 409);
  });

  it("does nothing when promoting the leader again", async () => {
    const { h, run } = setup();
    const lcu = lobbyLcu("Lobby", lobby(true, { members: [{ ...ME, isLeader: true }, { ...DUO, isLeader: true }] }));
    await run("lobby/promote", { member: h(DUO) }, lcu.http);
    expect(lcu.writes()).toHaveLength(0);
  });

  it("shows League's refusal", async () => {
    const { h, run } = setup();
    const lcu = lobbyLcu("Lobby", lobby(true), {
      [`POST /lol-lobby/v2/lobby/members/${DUO.summonerId}/kick`]: () => ({ status: 400, json: { message: "Error response for POST /lol-lobby/v2/lobby/members/22/kick: NOT_ALLOWED" } }),
    });
    await expectError(run("lobby/kick", { member: h(DUO) }, lcu.http), 502, /League refused: not allowed/i);
  });
});
