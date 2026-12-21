import { describe, expect, it } from "vitest";
import type { LcuHttp } from "../src/lcu/http";
import { Store, URI } from "../src/state/store";
import { GRID_PATH, OWNED_PATH } from "../src/ownership";
import { advanceTo, aramSession, draftSession } from "./fixtures/sessions";

const BANNABLE = [51, 99, 103, 157];
const PICKABLE = [51, 103];
const tick = () => new Promise((r) => setTimeout(r, 0));

/** Fake LCU whose GET answers can be held back to simulate a slow snapshot. */
function fakeHttp(answers: Record<string, unknown>) {
  const gets: string[] = [];
  let hold: Promise<void> | null = null;
  /** Paths League doesn't answer (a timeout). */
  const silent = new Set<string>();
  const http = {
    async getOrNull(path: string) {
      gets.push(path);
      if (hold) await hold;
      return path in answers ? answers[path] : null;
    },
    async read(path: string) {
      if (silent.has(path)) return { answered: false, value: null };
      return { answered: true, value: await http.getOrNull(path) };
    },
  } as unknown as LcuHttp;
  return {
    http,
    gets,
    answers,
    silent,
    holdGets() {
      let release!: () => void;
      hold = new Promise((r) => (release = r));
      return () => {
        hold = null;
        release();
      };
    },
  };
}

const event = (uri: string, data: unknown) => ({ uri, eventType: "Update", data });

describe("store full reads", () => {
  it("keeps what it has when League doesn't answer, clears it when League says there's nothing", async () => {
    const lcu = fakeHttp({ [URI.phase]: "ChampSelect", [URI.session]: advanceTo(draftSession(), 0), [URI.pickable]: PICKABLE, [URI.bannable]: BANNABLE });
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(lcu.http);
    await tick();
    expect(store.state.champSelect).not.toBeNull();

    lcu.silent.add(URI.session).add(URI.phase);
    await store.refreshAll();
    expect(store.state).toMatchObject({ phase: "ChampSelect" });
    expect(store.state.champSelect).not.toBeNull();

    lcu.silent.clear();
    lcu.answers[URI.phase] = "Lobby";
    delete lcu.answers[URI.session];
    await store.refreshAll();
    expect(store.state.phase).toBe("Lobby");
    expect(store.state.champSelect).toBeNull();
    store.detach();
  });
});

describe("store champion lists", () => {
  it("doesn't let a slow snapshot overwrite a newer event (bans showed 'Can't ban' for everything)", async () => {
    const session = advanceTo(draftSession(), 0);
    const lcu = fakeHttp({ [URI.phase]: "ChampSelect", [URI.session]: session, [URI.pickable]: PICKABLE, [URI.bannable]: [] });
    const store = new Store();
    store.setLcuStatus("connected");
    const release = lcu.holdGets();
    store.attach(lcu.http); // snapshot in flight; the client will answer bannable = []
    await tick();
    store.handleEvent(event(URI.bannable, BANNABLE)); // newer data arrives meanwhile
    release();
    await tick();
    await tick();
    expect(store.state.champSelect?.bannableChampionIds).toEqual(BANNABLE);
  });

  it("keeps the pushed ban list when GET answers [] afterwards (live client, 2026-11-12)", async () => {
    const lcu = fakeHttp({ [URI.phase]: "ReadyCheck", [URI.pickable]: PICKABLE, [URI.bannable]: [] });
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(lcu.http);
    await tick();
    store.handleEvent(event(URI.bannable, BANNABLE)); // Create event with every id
    lcu.answers[URI.session] = advanceTo(draftSession(), 0);
    lcu.answers[URI.phase] = "ChampSelect";
    store.handleEvent(event(URI.phase, "ChampSelect")); // phase change -> full snapshot, GET bannable = []
    for (let i = 0; i < 4; i++) await tick();
    expect(store.state.champSelect?.bannableChampionIds).toEqual(BANNABLE);
    expect(store.championLists().bannable).toEqual(BANNABLE);
  });

  it("re-fetches a missing list during champ select", async () => {
    const lcu = fakeHttp({ [URI.phase]: "ChampSelect", [URI.pickable]: PICKABLE, [URI.bannable]: null });
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(lcu.http);
    await tick();
    expect(store.state.champSelect).toBeNull();

    lcu.answers[URI.bannable] = BANNABLE; // client now answers properly
    store.handleEvent(event(URI.session, advanceTo(draftSession(), 0)));
    await tick();
    await tick();
    expect(store.state.champSelect?.bannableChampionIds).toEqual(BANNABLE);
  });

  it("re-fetches the lists when champ select moves from planning to bans", async () => {
    const lcu = fakeHttp({ [URI.phase]: "ChampSelect", [URI.pickable]: PICKABLE, [URI.bannable]: BANNABLE });
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(lcu.http);
    await tick();
    store.handleEvent(event(URI.session, draftSession({ phase: "PLANNING" })));
    await tick();
    const before = lcu.gets.filter((g) => g === URI.bannable).length;
    store.handleEvent(event(URI.session, draftSession({ phase: "PLANNING" }))); // same phase: no refetch
    await tick();
    expect(lcu.gets.filter((g) => g === URI.bannable).length).toBe(before);
    store.handleEvent(event(URI.session, advanceTo(draftSession(), 0))); // BAN_PICK
    await tick();
    expect(lcu.gets.filter((g) => g === URI.bannable).length).toBe(before + 1);
  });

  // On the live client the pushed list was still wiped, so the HTTP answer was neither [] nor 404.
  it.each([
    ["an object", {}],
    ["a list of objects", [{ championId: 51 }]],
    ["a string", "nope"],
    ["nothing, before the session exists", null],
  ])("keeps the pushed ban list when GET answers %s", async (_label, answer) => {
    const lcu = fakeHttp({ [URI.phase]: "ReadyCheck", [URI.pickable]: null, [URI.bannable]: null });
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(lcu.http);
    await tick();
    // Real order (2026-11-12): the lists are created before the session, then the phase changes.
    store.handleEvent({ uri: URI.pickable, eventType: "Create", data: PICKABLE });
    store.handleEvent({ uri: URI.bannable, eventType: "Create", data: BANNABLE });
    lcu.answers[URI.bannable] = answer;
    void store.refreshAll(); // a snapshot answering before the session exists
    await tick();
    lcu.answers[URI.session] = advanceTo(draftSession(), 0);
    store.handleEvent({ uri: URI.session, eventType: "Create", data: lcu.answers[URI.session] });
    lcu.answers[URI.phase] = "ChampSelect";
    store.handleEvent(event(URI.phase, "ChampSelect"));
    for (let i = 0; i < 4; i++) await tick();
    expect(store.championLists().bannable).toEqual(BANNABLE);
    expect(store.state.champSelect?.bannableChampionIds).toEqual(BANNABLE);
  });

  it("a Delete event still clears the lists, and old lists are never used outside champ select", async () => {
    const lcu = fakeHttp({ [URI.phase]: "ChampSelect", [URI.session]: advanceTo(draftSession(), 0), [URI.pickable]: PICKABLE, [URI.bannable]: BANNABLE });
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(lcu.http);
    for (let i = 0; i < 3; i++) await tick();
    expect(store.championLists().bannable).toEqual(BANNABLE);
    store.handleEvent({ uri: URI.session, eventType: "Delete", data: null });
    expect(store.championLists().bannable).toEqual([]);
    store.handleEvent({ uri: URI.bannable, eventType: "Delete", data: [] });
    store.handleEvent({ uri: URI.session, eventType: "Create", data: advanceTo(draftSession(), 0) });
    expect(store.championLists().bannable).toEqual([]);
  });
});

describe("store bench ownership", () => {
  const grid = [
    { id: 22, owned: true },
    { id: 51, owned: false, freeToPlay: false },
    { id: 202, owned: false, freeToPlay: true },
  ];

  it("locks bench champions the grid says I can't play, and forgets it when champ select ends", async () => {
    const lcu = fakeHttp({ [URI.phase]: "ChampSelect", [GRID_PATH]: grid });
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(lcu.http);
    await tick();
    store.handleEvent(event(URI.session, aramSession()));
    for (let i = 0; i < 4; i++) await tick();
    expect(store.state.champSelect?.benchLocked).toEqual([51]);
    expect([...(store.playableChampions() ?? [])].sort()).toEqual([202, 22]);

    store.handleEvent({ uri: URI.session, eventType: "Delete", data: null });
    expect(store.playableChampions()).toBeNull();
  });

  it("unlocks an unowned bench champion once League's pickable list includes it", async () => {
    const lcu = fakeHttp({ [URI.phase]: "ChampSelect", [GRID_PATH]: grid });
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(lcu.http);
    await tick();
    store.handleEvent(event(URI.session, aramSession()));
    for (let i = 0; i < 4; i++) await tick();
    expect(store.state.champSelect?.benchLocked).toEqual([51]);
    store.handleEvent(event(URI.pickable, [22, 51, 202]));
    expect(store.state.champSelect?.benchLocked).toEqual([]);
  });

  it("falls back to the owned-champions list, and locks nothing when neither answers", async () => {
    const owned = [{ id: 22, ownership: { owned: true } }, { id: 51, ownership: { owned: false, rental: { rented: false } } }];
    const lcu = fakeHttp({ [URI.phase]: "ChampSelect", [OWNED_PATH]: owned });
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(lcu.http);
    await tick();
    store.handleEvent(event(URI.session, aramSession()));
    for (let i = 0; i < 4; i++) await tick();
    expect(store.state.champSelect?.benchLocked).toEqual([51]);

    const none = new Store();
    none.setLcuStatus("connected");
    none.attach(fakeHttp({ [URI.phase]: "ChampSelect" }).http);
    await tick();
    none.handleEvent(event(URI.session, aramSession()));
    for (let i = 0; i < 4; i++) await tick();
    expect(none.state.champSelect?.benchLocked).toEqual([]);
  });

  it("doesn't ask about ownership in modes without a bench", async () => {
    const lcu = fakeHttp({ [URI.phase]: "ChampSelect", [GRID_PATH]: grid });
    const store = new Store();
    store.setLcuStatus("connected");
    store.attach(lcu.http);
    await tick();
    store.handleEvent(event(URI.session, advanceTo(draftSession(), 0)));
    await tick();
    expect(lcu.gets).not.toContain(GRID_PATH);
  });
});

describe("store queue delay", () => {
  const dodging = (seconds: number) => ({
    searchState: "Searching",
    isCurrentlyInQueue: true,
    errors: [{ errorType: "QUEUE_DODGER", penaltyTimeRemaining: seconds }],
  });

  async function inLobby(now: { t: number }) {
    const store = new Store({ now: () => now.t });
    store.setLcuStatus("connected");
    store.attach(fakeHttp({ [URI.phase]: "Lobby" }).http);
    await tick();
    return store;
  }

  it("keeps a dodge timer seen while queued after the search is cancelled, and counts it down", async () => {
    const now = { t: 1_000_000 };
    const store = await inLobby(now);
    store.handleEvent(event(URI.phase, "Matchmaking"));
    store.handleEvent(event(URI.search, dodging(300)));
    expect(store.state.penalty).toEqual({ kind: "dodge", secondsLeft: 300 });
    now.t += 60_000;
    store.handleEvent({ uri: URI.search, eventType: "Delete", data: null });
    store.handleEvent(event(URI.phase, "Lobby"));
    expect(store.state.penalty).toEqual({ kind: "dodge", secondsLeft: 240 });
    now.t += 241_000;
    store.handleEvent(event(URI.lobby, { members: [] }));
    expect(store.state.penalty).toBeNull();
  });

  it("reads low priority from the lobby's search state, and ignores an answer that repeats the last one", async () => {
    const now = { t: 1_000_000 };
    const store = await inLobby(now);
    const stale = { searchState: "Invalid", errors: [], lowPriorityData: { penaltyTimeRemaining: 120 } };
    store.handleEvent(event(URI.searchState, stale));
    expect(store.state.penalty).toEqual({ kind: "lowPriority", secondsLeft: 120 });
    now.t += 30_000;
    store.handleEvent(event(URI.searchState, stale)); // same leftover answer: still counts from the first one
    expect(store.state.penalty?.secondsLeft).toBe(90);
  });

  it("ignores search answers outside the lobby and queue, and drops the delay once a match is found", async () => {
    const now = { t: 1_000_000 };
    const store = await inLobby(now);
    store.handleEvent(event(URI.phase, "Matchmaking"));
    store.handleEvent(event(URI.search, dodging(30)));
    store.handleEvent(event(URI.phase, "ReadyCheck"));
    expect(store.state.penalty).toBeNull();
    store.handleEvent(event(URI.phase, "EndOfGame"));
    store.handleEvent(event(URI.search, dodging(25)));
    expect(store.state.penalty).toBeNull();
  });

  it("clears the delay when a search runs with no error", async () => {
    const now = { t: 1_000_000 };
    const store = await inLobby(now);
    store.handleEvent(event(URI.phase, "Matchmaking"));
    store.handleEvent(event(URI.search, dodging(5)));
    expect(store.state.penalty).not.toBeNull();
    store.handleEvent(event(URI.search, { searchState: "Searching", isCurrentlyInQueue: true, errors: [] }));
    expect(store.state.penalty).toBeNull();
  });
});
