import { afterEach, describe, expect, it, vi } from "vitest";
import { inviteOutcome, runAction, type ActionContext, type ActionName } from "../src/actions";
import { deriveFriends, type RawFriend } from "../src/friends";
import { Handles } from "../src/handles";
import type { LcuHttp } from "../src/lcu/http";
import { Loadout, type RuneRecommendation } from "../src/loadout";
import { deriveInvitations, deriveRunes, Store, URI } from "../src/state/store";
import { expectError, fakeLcu, ok, type Route } from "./fake-lcu";
import { draftSession } from "./fixtures/sessions";

const tick = () => new Promise((r) => setTimeout(r, 0));

const PAGES = [
  { id: 1, name: "Precision", isEditable: false, current: false, primaryStyleId: 8000, subStyleId: 8400 },
  { id: 101, name: "Mid mage", isEditable: true, current: false, primaryStyleId: 8200, subStyleId: 8300 },
  { id: 102, name: "Jungle", isEditable: true, current: true, primaryStyleId: 8100, subStyleId: 8000 },
  { id: 900, name: "Temp", isEditable: true, isTemporary: true },
];

describe("handles", () => {
  it("gives the same opaque handle for the same object and maps it back only for its kind", () => {
    const h = new Handles();
    const a = h.handle("page", 101);
    expect(a).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(h.handle("page", 101)).toBe(a);
    expect(h.handle("page", 102)).not.toBe(a);
    expect(h.handle("invite", "101")).not.toBe(a);
    expect(h.resolve("page", a)).toBe(101);
    expect(h.resolve("friend", a)).toBeNull();
    for (const bad of [101, "101", "", "x".repeat(12), null, { a }]) expect(h.resolve("page", bad)).toBeNull();
    h.clear();
    expect(h.resolve("page", a)).toBeNull();
  });
});

describe("rune pages view", () => {
  it("lists custom pages first, skips temporary ones and never shows page ids", () => {
    const h = new Handles();
    const view = deriveRunes(PAGES, null, h)!;
    expect(view.pages.map((p) => p.name)).toEqual(["Mid mage", "Jungle", "Precision"]);
    expect(view.pages.map((p) => p.isCurrent)).toEqual([false, true, false]);
    expect(view.pages[2]!.isEditable).toBe(false);
    expect(h.resolve("page", view.pages[0]!.handle)).toBe(101);
    expect(JSON.stringify(view)).not.toMatch(/"id"|101|102/);
  });

  it("follows the pages' live `current` flag (League sends no /currentpage event)", () => {
    const view = deriveRunes(PAGES, { id: 101 }, new Handles())!;
    expect(view.pages.find((p) => p.isCurrent)?.name).toBe("Jungle");
  });

  it("uses /currentpage only when no page is flagged", () => {
    const unflagged = PAGES.map((p) => ({ ...p, current: false }));
    expect(deriveRunes(unflagged, { id: 101 }, new Handles())!.pages.find((p) => p.isCurrent)?.name).toBe("Mid mage");
  });

  it("is null when the client gave no list", () => {
    expect(deriveRunes(null, null, new Handles())).toBeNull();
  });
});

describe("invitations view", () => {
  const raw = [
    { invitationId: "a1", state: "Pending", fromSummonerId: 7, fromSummonerName: "", gameConfig: { queueId: 440 }, canAcceptInvitation: true },
    { invitationId: "a2", state: "Declined", fromSummonerId: 8 },
    { invitationId: "a3", state: "Pending", fromSummonerId: 9, fromSummonerName: "OldName", canAcceptInvitation: false },
    { invitationId: "a4", state: "Pending" },
  ];
  it("shows pending ones with the inviter's name, queue and whether I can join", () => {
    const h = new Handles();
    const list = deriveInvitations(raw, new Map([[7, "DuoPartner"]]), new Map([[440, "Ranked Flex"]]), h);
    expect(list.map(({ from, queueName, canAccept }) => ({ from, queueName, canAccept }))).toEqual([
      { from: "DuoPartner", queueName: "Ranked Flex", canAccept: true },
      { from: "OldName", queueName: null, canAccept: false },
      { from: "A friend", queueName: null, canAccept: true },
    ]);
    expect(h.resolve("invite", list[0]!.handle)).toBe("a1");
    // Quoted: a random handle can contain a1 by chance.
    expect(JSON.stringify(list)).not.toMatch(/"a1"|fromSummonerId|"7"|:7\b/);
  });
});

const FRIENDS: RawFriend[] = [
  { summonerId: 2002, gameName: "MidOrFeed", availability: "away", product: "league_of_legends", lol: { gameStatus: "outOfGame" } },
  { summonerId: 2001, gameName: "DuoPartner", availability: "chat", product: "league_of_legends", lol: { gameStatus: "outOfGame" } },
  { summonerId: 2003, gameName: "Grinder", availability: "dnd", product: "league_of_legends", lol: { gameStatus: "inGame" } },
  { summonerId: 2004, gameName: "Valo", availability: "chat", product: "valorant" },
  { summonerId: 2005, gameName: "Sleepy", availability: "offline", product: "league_of_legends" },
  { summonerId: 2006, gameName: "Bus", availability: "mobile", product: "league_of_legends" },
  { summonerId: 2007, gameName: "AlreadyHere", availability: "chat", product: "league_of_legends", lol: { gameStatus: "hosting_NORMAL" } },
  { summonerId: 2008, gameName: "Asked", availability: "chat", product: "league_of_legends" },
];

describe("friends to invite", () => {
  it("lists online League friends, free ones first, and marks who's already here or invited", () => {
    const h = new Handles();
    const list = deriveFriends(FRIENDS, { members: [{ summonerId: 1002 }, { summonerId: 2007 }] }, [{ toSummonerId: 2008, state: "Pending" }], h);
    expect(list.map((f) => [f.name, f.status, f.canInvite])).toEqual([
      ["DuoPartner", "online", true],
      ["MidOrFeed", "away", true],
      ["Asked", "invited", false],
      ["AlreadyHere", "inLobby", false],
      ["Grinder", "inGame", false],
      ["Bus", "mobile", false],
    ]);
    expect(h.resolve("friend", list[0]!.handle)).toBe(2001);
    expect(JSON.stringify(list)).not.toMatch(/2001|summonerId|puuid/);
  });

  it("greys out friends League won't take an invite for, like the PC, with the reason as status", () => {
    const friend = (summonerId: number, gameName: string, extra: Partial<RawFriend>): RawFriend => ({
      summonerId,
      gameName,
      availability: "chat",
      product: "league_of_legends",
      platformId: "EUW1",
      ...extra,
    });
    const list = deriveFriends(
      [
        friend(1, "Queued", { availability: "dnd", lol: { gameStatus: "inQueue" } }),
        friend(2, "Picking", { availability: "dnd", lol: { gameStatus: "championSelect" } }),
        friend(3, "Watching", { lol: { gameStatus: "spectating" } }),
        // Live client, 2026-12-17: listed as online with only the Riot Client open, and on mobile; both send `lol: {}`.
        friend(4, "ClientOnly", { lol: {} }),
        friend(5, "Phone", { availability: "mobile", lol: {} }),
        friend(6, "Abroad", { platformId: "NA1", lol: { gameStatus: "outOfGame" } }),
        friend(7, "Host", { lol: { gameStatus: "hosting_NORMAL" } }),
        friend(8, "Free", { lol: { gameStatus: "outOfGame" } }),
        friend(9, "NullLol", { lol: null }),
      ],
      null,
      null,
      new Handles(),
      { platformId: "EUW1" },
    );
    expect(list.map((f) => [f.name, f.status, f.canInvite])).toEqual([
      ["Free", "online", true],
      ["Host", "hosting", true],
      ["Queued", "inQueue", false],
      ["Picking", "inChampSelect", false],
      ["Watching", "spectating", false],
      ["Abroad", "otherRegion", false],
      ["ClientOnly", "notInLeague", false],
      ["NullLol", "notInLeague", false],
      ["Phone", "mobile", false],
    ]);
  });

  it("follows what League did with the invitations I sent", () => {
    const free = (summonerId: number, gameName: string, gameStatus = "outOfGame"): RawFriend => ({
      summonerId,
      gameName,
      availability: "chat",
      product: "league_of_legends",
      lol: { gameStatus },
    });
    const list = deriveFriends(
      [free(1, "Held"), free(2, "Refused"), free(3, "Broken"), free(4, "RefusedNowPlaying", "inGame"), free(5, "LeftAgain"), free(6, "AskedAgain")],
      { members: [] },
      [
        // Live client, 2026-12-17: an invite League couldn't deliver yet sat at OnHold, then turned Pending.
        { toSummonerId: 1, state: "OnHold" },
        { toSummonerId: 2, state: "Declined" },
        { toSummonerId: 3, state: "Error" },
        { toSummonerId: 4, state: "Declined" },
        { toSummonerId: 5, state: "Accepted" },
        { toSummonerId: 6, state: "Declined" },
        { toSummonerId: 6, state: "Pending" },
      ],
      new Handles(),
    );
    expect(list.map((f) => [f.name, f.status, f.canInvite])).toEqual([
      ["LeftAgain", "online", true],
      ["Refused", "declined", true],
      ["Broken", "inviteFailed", true],
      ["AskedAgain", "invited", false],
      ["Held", "inviteHeld", false],
      ["RefusedNowPlaying", "inGame", false],
    ]);
  });
});

// ---------- actions ----------

const ctxFor = (http: LcuHttp, handles: Handles, extra: Partial<ActionContext> = {}): ActionContext => ({ http, handles, ...extra });
const act = (name: ActionName, body: unknown, ctx: ActionContext) => runAction(name, body, ctx);

describe("runes/select", () => {
  const setup = (phase = "ChampSelect", pages: unknown = PAGES) => {
    const handles = new Handles();
    const lcu = fakeLcu({ "GET /lol-gameflow/v1/gameflow-phase": ok(phase), "GET /lol-perks/v1/pages": ok(pages), "PUT /lol-perks/v1/currentpage": ok() });
    const view = deriveRunes(PAGES, null, handles)!;
    const handleOf = (name: string) => view.pages.find((p) => p.name === name)!.handle;
    return { lcu, ctx: ctxFor(lcu.http, handles), handleOf };
  };

  it("makes the page current, sending League its own page id", async () => {
    const s = setup();
    await act("runes/select", { page: s.handleOf("Mid mage") }, s.ctx);
    expect(s.lcu.writes()).toEqual([{ method: "PUT", path: "/lol-perks/v1/currentpage", body: 101 }]);
  });

  it("refuses malformed or unknown handles and raw ids", async () => {
    const s = setup();
    await expectError(act("runes/select", { page: 101 }, s.ctx), 400, /handle/);
    await expectError(act("runes/select", { page: "../../x" }, s.ctx), 400);
    await expectError(act("runes/select", { page: "AAAAAAAAAAAA" }, s.ctx), 409, /isn't there/);
    await expectError(act("runes/select", { page: s.handleOf("Jungle"), id: 5 }, s.ctx), 400, /unexpected/);
    expect(s.lcu.writes()).toHaveLength(0);
  });

  it("re-checks the page against the client's current list, and not during a game", async () => {
    const gone = setup("Lobby", PAGES.filter((p) => p.id !== 101));
    await expectError(act("runes/select", { page: gone.handleOf("Mid mage") }, gone.ctx), 409, /isn't there/);
    const inGame = setup("InProgress");
    await expectError(act("runes/select", { page: inGame.handleOf("Mid mage") }, inGame.ctx), 409, /during a game/);
    expect([...gone.lcu.writes(), ...inGame.lcu.writes()]).toHaveLength(0);
  });
});

describe("runes/recommended", () => {
  const REC: RuneRecommendation = { primaryStyleId: 8200, subStyleId: 8300, perkIds: [8214, 8226, 8210, 8237, 8304, 8345, 5008, 5002, 5001], keystoneId: 8214, keystoneName: "Summon Aery", position: "middle" };
  const champs = async () => [{ id: 103, name: "Ahri" }];
  const setup = (pages: unknown[], extra: Record<string, Route> = {}, championId = 103) => {
    const lcu = fakeLcu({
      "GET /lol-champ-select/v1/session": ok(draftSession()),
      "GET /lol-perks/v1/pages": ok(pages),
      "GET /lol-perks/v1/inventory": ok({ ownedPageCount: 3 }),
      "POST /lol-perks/v1/pages": () => ({ status: 200, json: { id: 555 } }),
      "PUT /lol-perks/v1/currentpage": ok(),
      ...extra,
    });
    const loadout = { availableSpells: async () => null, selectableSkinIds: async () => null, recommendations: async () => ({ championId, list: [REC] }) };
    return { lcu, ctx: ctxFor(lcu.http, new Handles(), { loadout, knownChampions: champs }) };
  };
  const body = { championId: 103, index: 0 };

  it("creates a new page named for the champion when there's a free slot", async () => {
    const s = setup(PAGES);
    await act("runes/recommended", body, s.ctx);
    expect(s.lcu.writes()).toEqual([
      { method: "POST", path: "/lol-perks/v1/pages", body: { name: "Phone: Ahri", primaryStyleId: 8200, subStyleId: 8300, selectedPerkIds: REC.perkIds, current: true } },
      { method: "PUT", path: "/lol-perks/v1/currentpage", body: 555 },
    ]);
  });

  it("reuses the connector's own page instead of touching yours", async () => {
    const own = { id: 103, name: "Phone: Lux", isEditable: true, primaryStyleId: 8000, subStyleId: 8100, order: 2 };
    const s = setup([...PAGES, own], { "PUT /lol-perks/v1/pages/103": ok({}) });
    await act("runes/recommended", body, s.ctx);
    expect(s.lcu.writes()).toEqual([
      { method: "PUT", path: "/lol-perks/v1/pages/103", body: { ...own, name: "Phone: Ahri", primaryStyleId: 8200, subStyleId: 8300, selectedPerkIds: REC.perkIds, current: true } },
      { method: "PUT", path: "/lol-perks/v1/currentpage", body: 103 },
    ]);
  });

  it("never overwrites a page when every slot is yours", async () => {
    const full = [...PAGES, { id: 103, name: "Top", isEditable: true }];
    const s = setup(full);
    await expectError(act("runes/recommended", body, s.ctx), 409, /rename one to start with "Phone"/);
    // League's own answer wins over counting (live client: canAddCustomPage).
    const said = setup(PAGES, { "GET /lol-perks/v1/inventory": ok({ canAddCustomPage: false, ownedPageCount: 3 }) });
    await expectError(act("runes/recommended", body, said.ctx), 409, /in use/);
    expect([...s.lcu.writes(), ...said.lcu.writes()]).toHaveLength(0);
  });

  it("refuses a stale champion or index and bad input", async () => {
    const s = setup(PAGES, {}, 99);
    await expectError(act("runes/recommended", body, s.ctx), 409, /champion changed/);
    const t = setup(PAGES);
    await expectError(act("runes/recommended", { championId: 103, index: 1 }, t.ctx), 409, /anymore/);
    await expectError(act("runes/recommended", { championId: 103, index: 9 }, t.ctx), 400, /index/);
    await expectError(act("runes/recommended", { championId: 103, index: 0, perks: [1] }, t.ctx), 400, /unexpected/);
    expect([...s.lcu.writes(), ...t.lcu.writes()]).toHaveLength(0);
  });
});

describe("invitations", () => {
  const RAW = [{ invitationId: "inv-1", state: "Pending", canAcceptInvitation: true, fromSummonerId: 7 }];
  const setup = (phase = "None", list: unknown = RAW) => {
    const handles = new Handles();
    const lcu = fakeLcu({
      "GET /lol-gameflow/v1/gameflow-phase": ok(phase),
      "GET /lol-lobby/v2/received-invitations": ok(list),
      "POST /lol-lobby/v2/received-invitations/inv-1/accept": ok(),
      "POST /lol-lobby/v2/received-invitations/inv-1/decline": ok(),
    });
    const handle = deriveInvitations(RAW, new Map(), new Map(), handles)[0]!.handle;
    return { lcu, ctx: ctxFor(lcu.http, handles), handle };
  };

  it("accepts and declines the invitation the handle stands for", async () => {
    const s = setup();
    await act("invitations/accept", { invitation: s.handle }, s.ctx);
    await act("invitations/decline", { invitation: s.handle }, s.ctx);
    expect(s.lcu.writes().map((w) => w.path)).toEqual([
      "/lol-lobby/v2/received-invitations/inv-1/accept",
      "/lol-lobby/v2/received-invitations/inv-1/decline",
    ]);
  });

  it("refuses invitations that aren't pending anymore", async () => {
    const s = setup("None", [{ ...RAW[0], state: "Accepted" }]);
    await expectError(act("invitations/accept", { invitation: s.handle }, s.ctx), 409, /isn't open/);
    const gone = setup("None", []);
    await expectError(act("invitations/decline", { invitation: gone.handle }, gone.ctx), 409, /isn't open/);
  });

  it("won't accept during champ select or a game, but can still decline", async () => {
    for (const phase of ["ChampSelect", "InProgress"]) {
      const s = setup(phase);
      await expectError(act("invitations/accept", { invitation: s.handle }, s.ctx), 409, /Finish/);
      await act("invitations/decline", { invitation: s.handle }, s.ctx);
      expect(s.lcu.writes().map((w) => w.path)).toEqual(["/lol-lobby/v2/received-invitations/inv-1/decline"]);
    }
  });
});

describe("lobby/invite", () => {
  /** `settle` is the state League gives an invitation once sent (it answers the POST with 200 either way). */
  const setup = (phase = "Lobby", localMember: object = { isLeader: true, allowedInviteOthers: true }, settle = "Pending") => {
    const handles = new Handles();
    const sent: { toSummonerId?: unknown; toPuuid?: unknown; state: string }[] = [];
    const lcu = fakeLcu({
      "GET /lol-gameflow/v1/gameflow-phase": ok(phase),
      "GET /lol-lobby/v2/lobby": ok({ localMember, members: [{ summonerId: 1002 }, { summonerId: 2007 }] }),
      "GET /lol-lobby/v2/lobby/invitations": () => ({ status: 200, json: sent }),
      "GET /lol-chat/v1/friends": ok(FRIENDS),
      "POST /lol-lobby/v2/lobby/invitations": (body) => {
        for (const i of body as { toSummonerId?: unknown; toPuuid?: unknown }[]) {
          const old = sent.find((x) => (i.toSummonerId && x.toSummonerId === i.toSummonerId) || (i.toPuuid && x.toPuuid === i.toPuuid));
          if (old) old.state = settle;
          else sent.push({ ...i, state: settle });
        }
        return { status: 200, json: sent };
      },
    });
    const handleOf = (id: number) => handles.handle("friend", id);
    return { lcu, ctx: ctxFor(lcu.http, handles), handleOf, sent };
  };

  it("invites an online friend by their summoner id", async () => {
    const s = setup();
    await act("lobby/invite", { friend: s.handleOf(2001) }, s.ctx);
    expect(s.lcu.writes()).toEqual([{ method: "POST", path: "/lol-lobby/v2/lobby/invitations", body: [{ toSummonerId: 2001 }] }]);
  });

  it("keys friends by puuid and sends it, also for friends without a summoner id", async () => {
    const puuid = "p".repeat(36);
    const s = setup();
    FRIENDS.push({ puuid, gameName: "NoSummonerId", availability: "chat", product: "league_of_legends" });
    try {
      const h = new Handles();
      const listed = deriveFriends(FRIENDS, null, null, h).find((f) => f.name === "NoSummonerId")!;
      expect(h.resolve("friend", listed.handle)).toBe(puuid);
      expect(JSON.stringify(listed)).not.toContain(puuid);
      await act("lobby/invite", { friend: s.ctx.handles!.handle("friend", puuid) }, s.ctx);
      expect(s.lcu.writes()[0]!.body).toEqual([{ toPuuid: puuid }]);
    } finally {
      FRIENDS.pop();
    }
  });

  it("refuses offline friends, people already in the lobby and unknown handles", async () => {
    const s = setup();
    await expectError(act("lobby/invite", { friend: s.handleOf(2005) }, s.ctx), 409, /offline/);
    await expectError(act("lobby/invite", { friend: s.handleOf(2007) }, s.ctx), 409, /in your lobby/);
    await expectError(act("lobby/invite", { friend: "AAAAAAAAAAAA" }, s.ctx), 409);
    await expectError(act("lobby/invite", { friend: 2001 }, s.ctx), 400);
    expect(s.lcu.writes()).toHaveLength(0);
  });

  it("refuses friends League won't take an invite for, saying why", async () => {
    const s = setup();
    await expectError(act("lobby/invite", { friend: s.handleOf(2003) }, s.ctx), 409, /Grinder: in game/);
    await expectError(act("lobby/invite", { friend: s.handleOf(2006) }, s.ctx), 409, /Bus: on mobile/);
    expect(s.lcu.writes()).toHaveLength(0);
  });

  it("reports an invite League accepted and then marked failed or declined, instead of quietly dropping it", async () => {
    const failed = setup("Lobby", undefined, "Error");
    const err = await act("lobby/invite", { friend: failed.handleOf(2001) }, failed.ctx).catch((e) => e);
    await expectError(Promise.reject(err), 502, /League couldn't send the invite to DuoPartner/);
    expect(err.msg).toEqual({ code: "inviteFailed", params: { name: "DuoPartner" } });
    const declined = setup("Lobby", undefined, "Declined");
    await expectError(act("lobby/invite", { friend: declined.handleOf(2001) }, declined.ctx), 409, /DuoPartner declined the invite/);
    // OnHold is League holding it until they can take it: not an error, and the list shows "Invite on hold".
    const held = setup("Lobby", undefined, "OnHold");
    await act("lobby/invite", { friend: held.handleOf(2001) }, held.ctx);
    expect(deriveFriends(FRIENDS, null, held.sent, new Handles()).find((f) => f.name === "DuoPartner")).toMatchObject({ status: "inviteHeld", canInvite: false });
  });

  it("can invite again after a refusal, without taking the old refusal for a new one", async () => {
    const s = setup();
    s.sent.push({ toSummonerId: 2001, state: "Declined" });
    await act("lobby/invite", { friend: s.handleOf(2001) }, s.ctx);
    expect(s.sent).toEqual([{ toSummonerId: 2001, state: "Pending" }]);
    // League still showing the old refusal right after the POST: wait for the new state, don't report it.
    const states = ["Declined", "Declined", "Pending"];
    const slow = fakeLcu({ "GET /lol-lobby/v2/lobby/invitations": () => ({ status: 200, json: [{ toSummonerId: 2001, state: states.shift() ?? "Pending" }] }) });
    expect(await inviteOutcome(slow.http, [2001], "Declined", 5, 0)).toBe("Pending");
    const stuck = fakeLcu({ "GET /lol-lobby/v2/lobby/invitations": ok([{ toSummonerId: 2001, state: "Declined" }]) });
    expect(await inviteOutcome(stuck.http, [2001], "Declined", 3, 0)).toBeNull();
    const requested = fakeLcu({ "GET /lol-lobby/v2/lobby/invitations": ok([{ toSummonerId: 2001, state: "Requested" }]) });
    expect(await inviteOutcome(requested.http, [2001], null, 3, 0)).toBeNull();
  });

  it("needs a lobby where I'm allowed to invite", async () => {
    const noLobby = setup("None");
    await expectError(act("lobby/invite", { friend: noLobby.handleOf(2001) }, noLobby.ctx), 409, /lobby first/);
    const notLeader = setup("Lobby", { isLeader: false, allowedInviteOthers: false });
    await expectError(act("lobby/invite", { friend: notLeader.handleOf(2001) }, notLeader.ctx), 409, /leader/);
    const oldClient = setup("Lobby", { isLeader: true });
    await act("lobby/invite", { friend: oldClient.handleOf(2001) }, oldClient.ctx);
    expect(oldClient.lcu.writes()).toHaveLength(1);
  });
});

describe("rune recommendations", () => {
  it("asks League with the position in capitals, and NONE without one (live client, 2026-11-13)", async () => {
    const gets: string[] = [];
    const session = draftSession();
    const fake = (position: string) =>
      ({
        async getOrNull(p: string) {
          gets.push(p);
          if (p === "/lol-champ-select/v1/session") {
            return { ...session, myTeam: session.myTeam.map((m) => (m.cellId === session.localPlayerCellId ? { ...m, championId: 103, assignedPosition: position } : m)) };
          }
          if (p === "/lol-gameflow/v1/session") return { gameData: { queue: { mapId: 12 } } };
          return p.startsWith("/lol-perks/v1/recommended-pages/") ? [] : null;
        },
      }) as unknown as LcuHttp;
    for (const [position, expected] of [["middle", "MIDDLE"], ["", "NONE"]] as const) {
      const loadout = new Loadout();
      loadout.attach(fake(position));
      expect(await loadout.recommendations()).toEqual({ championId: 103, list: [] });
      expect(gets.at(-1)).toBe(`/lol-perks/v1/recommended-pages/champion/103/position/${expected}/map/12`);
    }
  });
});

describe("store: runes and invitations", () => {
  afterEach(() => vi.useRealTimers());

  it("re-reads invitations every 5 s in case League sends no event for them", async () => {
    vi.useFakeTimers();
    const answers: Record<string, unknown> = { [URI.phase]: "None", [URI.invitations]: [] };
    const http = { getOrNull: async (p: string) => answers[p] ?? null } as unknown as LcuHttp;
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(http);
    await vi.advanceTimersByTimeAsync(10);
    expect(store.state.invitations).toEqual([]);
    answers[URI.invitations] = [{ invitationId: "x", state: "Pending" }];
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.state.invitations).toHaveLength(1);
    store.detach();
  });

  it("pushes rune pages and invitations, and looks up who invited me", async () => {
    const answers: Record<string, unknown> = {
      [URI.phase]: "Lobby",
      [URI.runePages]: PAGES,
      [URI.currentRunePage]: PAGES[2],
      "/lol-summoner/v1/summoners/7": { gameName: "DuoPartner" },
      "/lol-game-queues/v1/queues/440": { description: "Ranked Flex" },
    };
    const http = { getOrNull: async (p: string) => answers[p] ?? null } as unknown as LcuHttp;
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(http);
    for (let i = 0; i < 4; i++) await tick();
    expect(store.state.runes?.pages.find((p) => p.isCurrent)?.name).toBe("Jungle");
    expect(store.state.invitations).toEqual([]);

    store.handleEvent({ uri: URI.invitations, eventType: "Update", data: [{ invitationId: "x", state: "Pending", fromSummonerId: 7, gameConfig: { queueId: 440 } }] });
    expect(store.state.invitations[0]?.from).toBe("A friend");
    for (let i = 0; i < 4; i++) await tick();
    expect(store.state.invitations[0]).toMatchObject({ from: "DuoPartner", queueName: "Ranked Flex", canAccept: true });

    store.handleEvent({ uri: URI.runePages, eventType: "Update", data: PAGES.map((p) => ({ ...p, current: p.id === 101 })) });
    expect(store.state.runes?.pages.find((p) => p.isCurrent)?.name).toBe("Mid mage");
    store.handleEvent({ uri: URI.invitations, eventType: "Delete", data: null });
    expect(store.state.invitations).toEqual([]);
  });

  it("follows /currentpage events, which the live client sends without a /pages event", async () => {
    const answers: Record<string, unknown> = { [URI.phase]: "ChampSelect", [URI.runePages]: PAGES, [URI.currentRunePage]: PAGES[2] };
    const http = { getOrNull: async (p: string) => answers[p] ?? null } as unknown as LcuHttp;
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(http);
    for (let i = 0; i < 4; i++) await tick();
    const current = () => store.state.runes?.pages.find((p) => p.isCurrent)?.name;
    expect(current()).toBe("Jungle");

    // Switching to an existing page: shown at once, before the list is read again.
    store.handleEvent({ uri: URI.currentRunePage, eventType: "Update", data: { ...PAGES[1], current: true } });
    expect(current()).toBe("Mid mage");

    // A page Ward just created: only the re-read list has it.
    const created = { id: 103, name: "Phone: Evelynn", isEditable: true, current: true, primaryStyleId: 8100, subStyleId: 8300 };
    answers[URI.runePages] = [...PAGES.map((p) => ({ ...p, current: false })), created];
    store.handleEvent({ uri: URI.currentRunePage, eventType: "Update", data: created });
    for (let i = 0; i < 4; i++) await tick();
    expect(current()).toBe("Phone: Evelynn");
    store.detach();
  });
});
