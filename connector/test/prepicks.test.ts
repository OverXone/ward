import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ActionError } from "../src/actions";
import { candidates, cleanList, cleanPrepickList, emptyPrepicks, myIntent, Prepicker, roleOf } from "../src/prepicks";
import type { Prepicks } from "../src/shared/phone-api";
import type { LcuSession } from "../src/state/champ-select";
import { Store, URI } from "../src/state/store";
import { fakeReads } from "./fake-lcu";
import { advanceTo, aramSession, draftSession } from "./fixtures/sessions";

const tick = () => new Promise((r) => setImmediate(r));
const flush = async () => {
  for (let i = 0; i < 6; i++) await tick();
};
const event = (uri: string, data: unknown) => ({ uri, eventType: "Update", data });
const noLists = { pickable: [], bannable: [] };

type Lists = { picks?: number[]; pickBans?: number[][]; bans?: number[] };
const list = (l: Lists) => ({ picks: l.picks ?? [], pickBans: l.pickBans ?? (l.picks ?? []).map(() => []), bans: l.bans ?? [] });
/** Local player is cell 2, MIDDLE. */
function prepicks(mid: Lists, any: Lists = {}): Prepicks {
  const p = emptyPrepicks();
  p.MIDDLE = list(mid);
  p.ANY = list(any);
  return p;
}

async function setup(lists: Prepicks, opts: { refuse?: number[]; file?: string | null; refuseLock?: boolean; noAnswers?: number } = {}) {
  const store = new Store();
  store.setLcuStatus("connected");
  store.attach(fakeReads((p) => (p === URI.phase ? "ChampSelect" : null)));
  await flush();
  const hovered: number[] = [];
  /** The champion on my active action each time Ward locked in. */
  const locked: number[] = [];
  let noAnswers = opts.noAnswers ?? 0;
  /** What Ward asked to lock in. */
  const asked: number[] = [];
  const picker = new Prepicker({
    file: opts.file ?? null,
    store,
    hover: async (id) => {
      if (noAnswers-- > 0) throw new ActionError(502, "lcuUnreachable");
      if (opts.refuse?.includes(id)) throw new Error("That champion isn't pickable");
      hovered.push(id);
    },
    lock: async (championId) => {
      asked.push(championId);
      const s = store.session!;
      const mine = s.actions.flat().find((a) => a.actorCellId === 2 && a.isInProgress && !a.completed);
      locked.push(mine?.championId ?? -1);
      if (opts.refuseLock) throw new Error("League refused");
    },
  });
  for (const role of Object.keys(lists) as (keyof Prepicks)[]) if (lists[role].picks.length || lists[role].bans.length) picker.set(role, lists[role]);
  const show = async (s: LcuSession) => {
    store.handleEvent(event(URI.session, structuredClone(s)));
    await flush();
  };
  return { store, picker, hovered, locked, asked, show };
}

/** My (cell 2) pick action in the draft fixture. */
const myPick = (s: LcuSession) => s.actions.flat().find((a) => a.actorCellId === 2 && a.type === "pick")!;
const myBan = (s: LcuSession) => s.actions.flat().find((a) => a.actorCellId === 2 && a.type === "ban")!;

describe("pre-pick lists", () => {
  it("accepts up to 3 different champion ids", () => {
    expect(cleanList([1, 2, 3])).toEqual([1, 2, 3]);
    expect(cleanList([1, 2, 3, 4])).toBeNull();
    expect(cleanList([1, 1])).toBeNull();
    expect(cleanList([0])).toBeNull();
    expect(cleanList(["1"])).toBeNull();
    expect(cleanList("1")).toBeNull();
  });

  it("uses my assigned role, or ANY without one", () => {
    const s = draftSession();
    expect(roleOf(s)).toBe("MIDDLE");
    s.myTeam[2]!.assignedPosition = "";
    expect(roleOf(s)).toBe("ANY");
  });

  it("tries the role's champions, then ANY's, skipping banned, taken and teammates' ones", () => {
    const s = advanceTo(draftSession(), 2); // bans done (100+cell), cell 0 picks next
    s.bans = { myTeamBans: [101], theirTeamBans: [] };
    s.myTeam[3]!.championPickIntent = 55; // a teammate wants 55
    const lists = prepicks({ picks: [101, 55, 7] }, { picks: [8, 7] });
    expect(candidates(lists, s, "pick", noLists)).toEqual([7, 8]);
    // League's pickable list, when known, is respected too.
    expect(candidates(lists, s, "pick", { pickable: [8], bannable: [] })).toEqual([8]);
  });

  it("checks a role's lists from the phone", () => {
    expect(cleanPrepickList({ picks: [1, 2], pickBans: [[3], []], bans: [4] })).toEqual({ picks: [1, 2], pickBans: [[3], []], bans: [4] });
    expect(cleanPrepickList({ picks: [1, 2], pickBans: [[3]], bans: [] })).toEqual({ text: "Send one ban list per pick" });
    expect(cleanPrepickList({ picks: [1], pickBans: [[1]], bans: [] })).toBe("prepickOwnBan");
    expect(cleanPrepickList({ picks: [1], pickBans: [[2, 3, 4, 5]], bans: [] })).toBe("prepickLimit");
    expect(cleanPrepickList({ picks: [1], pickBans: [[]], bans: [1] })).toBe("prepickBoth");
    expect(cleanPrepickList({ picks: [1], bans: [] })).toBe("prepickLimit");
  });

  it("bans for the pick I intend first, then the role's bans", () => {
    const s = draftSession();
    const lists = prepicks({ picks: [61, 62], pickBans: [[11, 12], [13]], bans: [20] }, { bans: [21] });
    expect(candidates(lists, s, "ban", noLists)).toEqual([20, 21]); // no intent yet
    s.myTeam[2]!.championPickIntent = 62;
    expect(myIntent(s)).toBe(62);
    expect(candidates(lists, s, "ban", noLists)).toEqual([13, 20, 21]);
    s.myTeam[2]!.championPickIntent = 99; // a champion I chose myself, not a pre-pick
    expect(candidates(lists, s, "ban", noLists)).toEqual([20, 21]);
  });

  it("finds a pick's bans in the ANY list too", () => {
    const s = draftSession();
    s.myTeam[2]!.championPickIntent = 70;
    expect(candidates(prepicks({}, { picks: [70], pickBans: [[14]] }), s, "ban", noLists)).toEqual([14]);
  });

  it("never pre-bans the champion I'm about to play", () => {
    const s = draftSession();
    s.myTeam[2]!.championPickIntent = 9;
    expect(candidates(prepicks({ bans: [9, 10] }), s, "ban", noLists)).toEqual([10]);
  });
});

describe("Prepicker", () => {
  it("sets my pick intent during planning, then that pick's ban on my ban turn", async () => {
    const { hovered, show } = await setup(prepicks({ picks: [61, 62], pickBans: [[40], [41]], bans: [30, 31] }));
    const planning = draftSession({ phase: "PLANNING" });
    await show(planning);
    expect(hovered).toEqual([61]);

    const bans = advanceTo(draftSession(), 0);
    myPick(bans).championId = 61; // the intent stuck
    bans.myTeam[2]!.championPickIntent = 61;
    await show(bans);
    expect(hovered).toEqual([61, 40]);
  });

  it("tries the same champion again when League didn't answer", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { hovered, show } = await setup(prepicks({ picks: [61, 62] }), { noAnswers: 1 });
      await show(draftSession({ phase: "PLANNING" }));
      expect(hovered).toEqual([]); // not 62: 61 may be fine
      await vi.advanceTimersByTimeAsync(1000);
      await flush();
      expect(hovered).toEqual([61]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("settles after one League event, however slow the PC", async () => {
    const { store, picker, show } = await setup(prepicks({ picks: [61] }));
    picker.setAutoLock({ pick: true, ban: true });
    // Every state built takes over a millisecond, so the turn timer always reads differently.
    const slow = store as unknown as { derive(): unknown };
    const derive = slow.derive.bind(store);
    slow.derive = () => {
      const until = performance.now() + 1.2;
      while (performance.now() < until);
      return derive();
    };
    let changes = 0;
    store.on("change", () => {
      if (++changes > 200) throw new Error("the store and the pre-picker keep each other going");
    });
    const session = advanceTo(draftSession(), 0);
    session.timer = { ...session.timer!, adjustedTimeLeftInPhase: 25_000, internalNowInEpochMs: Date.now() };
    await show(session);
    expect(changes).toBeGreaterThan(0);
    expect(changes).toBeLessThan(6);
  });

  it("skips a ban a teammate wants and tries the next one", async () => {
    const { hovered, show } = await setup(prepicks({ bans: [30, 31] }));
    const s = advanceTo(draftSession(), 0);
    s.myTeam[0]!.championPickIntent = 30;
    await show(s);
    expect(hovered).toEqual([31]);
  });

  it("leaves my own hover alone", async () => {
    const { hovered, show } = await setup(prepicks({ bans: [30] }));
    const s = advanceTo(draftSession(), 0);
    myBan(s).championId = 77; // I hovered 77 on the PC
    await show(s);
    expect(hovered).toEqual([]);
  });

  it("hovers once per action: a champion I clear on purpose isn't put back", async () => {
    const { hovered, show } = await setup(prepicks({ bans: [30] }));
    const s = advanceTo(draftSession(), 0);
    await show(s);
    myBan(s).championId = 30;
    await show(s);
    myBan(s).championId = 0;
    await show(s);
    expect(hovered).toEqual([30]);
  });

  it("replaces its own pick when that champion gets banned or taken", async () => {
    const { hovered, show } = await setup(prepicks({ picks: [61, 62] }));
    const s = advanceTo(draftSession(), 4); // cells 1 and 2 pick now
    await show(s);
    expect(hovered).toEqual([61]);
    myPick(s).championId = 61;
    s.myTeam[1]!.championId = 61; // the teammate picking alongside me took it
    await show(s);
    expect(hovered).toEqual([61, 62]);
  });

  it("tries the next champion when League refuses one", async () => {
    const { hovered, show } = await setup(prepicks({ picks: [61, 62] }), { refuse: [61] });
    await show(advanceTo(draftSession(), 4));
    expect(hovered).toEqual([62]);
  });

  it("does nothing in ARAM, or with nothing set", async () => {
    const a = await setup(prepicks({ picks: [61] }));
    await a.show(aramSession());
    expect(a.hovered).toEqual([]);
    const b = await setup(emptyPrepicks());
    await b.show(advanceTo(draftSession(), 0));
    expect(b.hovered).toEqual([]);
  });

  it("shows the lists on the phone and saves them", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "ward-prepicks-"));
    try {
      const file = path.join(dir, "prepicks.json");
      const saved = { picks: [61], pickBans: [[40]], bans: [30] };
      const first = await setup(prepicks(saved), { file });
      expect(first.store.state.prepicks.MIDDLE).toEqual(saved);
      first.picker.close();
      expect(JSON.parse(readFileSync(file, "utf8")).roles.MIDDLE).toEqual(saved);
      const second = await setup(emptyPrepicks(), { file });
      expect(second.picker.prepicks.MIDDLE).toEqual(saved);
      expect(second.store.state.prepicks.TOP).toEqual({ picks: [], pickBans: [], bans: [] });
      second.picker.close();
      // A file from before per-pick bans: each pick gets an empty ban list.
      writeFileSync(file, JSON.stringify({ version: 1, roles: { TOP: { picks: [86, 24], bans: [157] } } }));
      const third = await setup(emptyPrepicks(), { file });
      expect(third.picker.prepicks.TOP).toEqual({ picks: [86, 24], pickBans: [[], []], bans: [157] });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("auto-lock", () => {
  /** Real timers: the lock fires after (time left - margin), so short turns lock right away. */
  const settle = async () => {
    await new Promise((r) => setTimeout(r, 20));
    await flush();
  };
  /** My pick turn with `left` ms to go, Ward's hover (61) already showing on it. */
  async function pickTurn(show: (s: LcuSession) => Promise<void>, left: number, hovered = 61) {
    const s = advanceTo(draftSession(), 4); // cells 1 and 2 pick now
    s.timer!.adjustedTimeLeftInPhase = left;
    await show(s); // Ward hovers 61
    myPick(s).championId = hovered;
    await show(s);
    return s;
  }

  it("is off until I turn it on", async () => {
    const { locked, show, store } = await setup(prepicks({ picks: [61] }));
    await pickTurn(show, 2000);
    await settle();
    expect(locked).toEqual([]);
    expect(store.state.autoLock).toEqual({ pick: false, ban: false, skipped: false, armed: false });
  });

  it("locks in Ward's pick when my turn is almost over", async () => {
    const { picker, locked, show, store } = await setup(prepicks({ picks: [61] }));
    picker.setAutoLock({ pick: true, ban: false });
    const s = await pickTurn(show, 20_000);
    await settle();
    expect(locked).toEqual([]); // plenty of time left: I can still change it
    expect(store.state.autoLock.armed).toBe(true);
    s.timer!.adjustedTimeLeftInPhase = 2500;
    await show(s);
    await settle();
    expect(locked).toEqual([61]);
    picker.close();
  });

  it("switches picks and bans apart", async () => {
    const { picker, locked, show } = await setup(prepicks({ picks: [61], bans: [30] }));
    picker.setAutoLock({ pick: false, ban: true });
    await pickTurn(show, 2000);
    await settle();
    expect(locked).toEqual([]);

    const b = advanceTo(draftSession(), 0);
    b.timer!.adjustedTimeLeftInPhase = 2000;
    await show(b); // Ward hovers 30
    myBan(b).championId = 30;
    await show(b);
    await settle();
    expect(locked).toEqual([30]);
  });

  it("never locks a champion I hovered myself", async () => {
    const { picker, locked, show, store } = await setup(prepicks({ picks: [61] }));
    picker.setAutoLock({ pick: true, ban: true });
    await pickTurn(show, 2000, 77);
    await settle();
    expect(locked).toEqual([]);
    expect(store.state.autoLock.armed).toBe(false);
  });

  it("can be turned off for one champ select, and is back in the next", async () => {
    const { picker, locked, show, store } = await setup(prepicks({ picks: [61] }));
    picker.setAutoLock({ pick: true, ban: false });
    const s = await pickTurn(show, 20_000);
    picker.skipThisGame(true);
    expect(store.state.autoLock).toMatchObject({ skipped: true, armed: false });
    s.timer!.adjustedTimeLeftInPhase = 2000;
    await show(s);
    await settle();
    expect(locked).toEqual([]);

    store.handleEvent({ uri: URI.session, eventType: "Delete", data: null });
    await flush();
    expect(store.state.autoLock.skipped).toBe(false);
    expect(picker.autoLockSetting).toEqual({ pick: true, ban: false });
  });

  it("tries each action once: if League refuses, it's my tap", async () => {
    const { picker, locked, show } = await setup(prepicks({ picks: [61] }), { refuseLock: true });
    picker.setAutoLock({ pick: true, ban: false });
    const s = await pickTurn(show, 2000);
    await settle();
    await show(s);
    await settle();
    expect(locked).toEqual([61]);
  });

  it("is saved with the lists", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "ward-autolock-"));
    try {
      const file = path.join(dir, "prepicks.json");
      const first = await setup(prepicks({ picks: [61] }), { file });
      first.picker.setAutoLock({ pick: true, ban: false });
      first.picker.close();
      expect(JSON.parse(readFileSync(file, "utf8")).autoLock).toEqual({ pick: true, ban: false });
      const second = await setup(emptyPrepicks(), { file });
      expect(second.picker.autoLockSetting).toEqual({ pick: true, ban: false });
      expect(second.store.state.autoLock.pick).toBe(true);
      second.picker.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
