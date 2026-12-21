import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutoAccept, PHONE_SEEN_MS } from "../src/auto-accept";
import { Store, URI } from "../src/state/store";
import { fakeReads } from "./fake-lcu";

const tick = () => new Promise((r) => setImmediate(r));
const event = (uri: string, data: unknown) => ({ uri, eventType: "Update", data });
const readyCheck = (playerResponse = "None", timer = 0) => event(URI.readyCheck, { state: "InProgress", playerResponse, timer });

async function setup(opts: { online?: boolean; file?: string | null } = {}) {
  const store = new Store();
  store.setLcuStatus("connected");
  // Answers a phase, so the store doesn't keep re-reading everything (which would clear the ready check).
  const lcu = { phase: "Lobby" };
  store.attach(fakeReads((p) => (p === URI.phase ? lcu.phase : null)));
  await tick();
  const clock = { t: 1_000_000 };
  /** online: a phone has the page open now; leftAt: when the last one closed it. */
  const phones = { online: opts.online ?? true, leftAt: null as number | null };
  const accept = vi.fn(async () => undefined);
  const auto = new AutoAccept({
    file: opts.file ?? null,
    store,
    phoneLastSeen: () => (phones.online ? clock.t : phones.leftAt),
    accept,
    delayMs: 2000,
    now: () => clock.t,
  });
  // A phase change makes the store re-read everything; let that finish before the ready check.
  const setPhase = async (phase: string) => {
    lcu.phase = phase;
    store.handleEvent(event(URI.phase, phase));
    for (let i = 0; i < 5; i++) await tick();
  };
  const leave = () => {
    phones.online = false;
    phones.leftAt = clock.t;
  };
  return { store, phones, accept, auto, clock, setPhase, leave };
}

describe("auto-accept", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => void vi.useRealTimers());

  it("is off by default and accepts nothing", async () => {
    const { store, accept } = await setup();
    store.handleEvent(readyCheck());
    await vi.advanceTimersByTimeAsync(5000);
    expect(accept).not.toHaveBeenCalled();
    expect(store.state.autoAccept).toBe(false);
  });

  it("accepts after the delay once per ready check, and shows the setting on the phone", async () => {
    const { store, accept, auto } = await setup();
    auto.set(true);
    expect(store.state.autoAccept).toBe(true);
    store.handleEvent(readyCheck());
    await vi.advanceTimersByTimeAsync(1500);
    expect(accept).not.toHaveBeenCalled();
    store.handleEvent(readyCheck("None", 1)); // timer ticks don't restart or repeat it
    await vi.advanceTimersByTimeAsync(600);
    expect(accept).toHaveBeenCalledTimes(1);
    store.handleEvent(readyCheck("None", 3));
    await vi.advanceTimersByTimeAsync(3000);
    expect(accept).toHaveBeenCalledTimes(1);
    // Next match: accepted again.
    store.handleEvent({ uri: URI.readyCheck, eventType: "Delete", data: null });
    store.handleEvent(readyCheck());
    await vi.advanceTimersByTimeAsync(2000);
    expect(accept).toHaveBeenCalledTimes(2);
  });

  it("tries again when League doesn't answer, until it's accepted or over", async () => {
    const { store, accept, auto } = await setup();
    auto.set(true);
    accept.mockRejectedValueOnce(new Error("Couldn't reach the League client"));
    store.handleEvent(readyCheck());
    await vi.advanceTimersByTimeAsync(2000);
    expect(accept).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(accept).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(accept).toHaveBeenCalledTimes(2); // accepted: no more tries

    // I decline while Ward is still trying: it stops.
    store.handleEvent({ uri: URI.readyCheck, eventType: "Delete", data: null });
    accept.mockRejectedValue(new Error("Couldn't reach the League client"));
    store.handleEvent(readyCheck());
    await vi.advanceTimersByTimeAsync(2000);
    expect(accept).toHaveBeenCalledTimes(3);
    store.handleEvent(readyCheck("Declined", 3));
    await vi.advanceTimersByTimeAsync(5000);
    expect(accept).toHaveBeenCalledTimes(3);
  });

  it("doesn't accept when no phone ever had Ward open, but does if one connects in time", async () => {
    const { store, accept, auto, phones } = await setup({ online: false });
    auto.set(true);
    store.handleEvent(readyCheck());
    await vi.advanceTimersByTimeAsync(3000);
    expect(accept).not.toHaveBeenCalled();
    phones.online = true;
    store.handleEvent(readyCheck("None", 4));
    await vi.advanceTimersByTimeAsync(2000);
    expect(accept).toHaveBeenCalledTimes(1);
  });

  it("accepts when the phone was there during the queue but its browser is in the background now", async () => {
    const { store, accept, auto, clock, setPhase, leave } = await setup();
    auto.set(true);
    await setPhase("Matchmaking");
    clock.t += 30_000;
    leave(); // switched to another app: the page's connection closes
    clock.t += 5 * 60_000;
    await setPhase("ReadyCheck");
    store.handleEvent(readyCheck());
    await vi.advanceTimersByTimeAsync(2000);
    expect(accept).toHaveBeenCalledTimes(1);
  });

  it("still counts the phone when the match pops again after someone else declined", async () => {
    const { store, accept, auto, clock, setPhase, leave } = await setup();
    auto.set(true);
    await setPhase("Matchmaking");
    clock.t += 1000;
    leave();
    await setPhase("ReadyCheck");
    store.handleEvent(readyCheck());
    store.handleEvent(readyCheck("Declined")); // I declined this one myself on the PC
    await vi.advanceTimersByTimeAsync(3000);
    store.handleEvent({ uri: URI.readyCheck, eventType: "Delete", data: null });
    await setPhase("Matchmaking");
    clock.t += 60_000;
    await setPhase("ReadyCheck");
    store.handleEvent(readyCheck());
    await vi.advanceTimersByTimeAsync(2000);
    expect(accept).toHaveBeenCalledTimes(1);
  });

  it("still counts the phone when someone dodges champ select and the queue carries on", async () => {
    for (const viaLobby of [false, true]) {
      const { store, accept, auto, clock, setPhase, leave } = await setup();
      auto.set(true);
      await setPhase("Matchmaking");
      clock.t += 60_000;
      await setPhase("ChampSelect");
      clock.t += 60_000;
      leave(); // screen off while picking
      clock.t += 30_000;
      if (viaLobby) {
        await setPhase("Lobby");
        clock.t += 2000;
      }
      await setPhase("Matchmaking");
      clock.t += 60_000;
      await setPhase("ReadyCheck");
      store.handleEvent(readyCheck());
      await vi.advanceTimersByTimeAsync(2000);
      expect(accept).toHaveBeenCalledTimes(1);
      auto.close();
    }
  });

  it("starts a new queue after a game, or after staying in the lobby after champ select", async () => {
    for (const between of ["InProgress", "Lobby"]) {
      const { store, accept, auto, clock, setPhase, leave } = await setup();
      auto.set(true);
      await setPhase("Matchmaking");
      await setPhase("ChampSelect");
      clock.t += 1000;
      leave();
      await setPhase(between);
      clock.t += 5 * 60_000;
      await setPhase("Lobby");
      await setPhase("Matchmaking"); // queued again from the PC
      clock.t += 60_000;
      await setPhase("ReadyCheck");
      store.handleEvent(readyCheck());
      await vi.advanceTimersByTimeAsync(3000);
      expect(accept).not.toHaveBeenCalled();
      auto.close();
    }
  });

  it("doesn't count a phone that left before the queue started", async () => {
    const { store, accept, auto, clock, setPhase, leave } = await setup();
    auto.set(true);
    leave();
    clock.t += 1000;
    await setPhase("Matchmaking"); // queued from the PC
    clock.t += 60_000;
    await setPhase("ReadyCheck");
    store.handleEvent(readyCheck());
    await vi.advanceTimersByTimeAsync(3000);
    expect(accept).not.toHaveBeenCalled();
  });

  it("doesn't count a phone last seen too long ago, even during this queue", async () => {
    const { store, accept, auto, clock, setPhase, leave } = await setup();
    auto.set(true);
    await setPhase("Matchmaking");
    clock.t += 1000;
    leave();
    clock.t += PHONE_SEEN_MS + 1000;
    await setPhase("ReadyCheck");
    store.handleEvent(readyCheck());
    await vi.advanceTimersByTimeAsync(3000);
    expect(accept).not.toHaveBeenCalled();
  });

  it("leaves it alone when I answer during the delay, or switch it off", async () => {
    const { store, accept, auto } = await setup();
    auto.set(true);
    store.handleEvent(readyCheck());
    store.handleEvent(readyCheck("Declined"));
    await vi.advanceTimersByTimeAsync(3000);
    store.handleEvent({ uri: URI.readyCheck, eventType: "Delete", data: null });
    store.handleEvent(readyCheck());
    auto.set(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(accept).not.toHaveBeenCalled();
  });

  it("remembers the setting in its file", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "ward-auto-"));
    try {
      const file = path.join(dir, "settings.json");
      const first = await setup({ file });
      first.auto.set(true);
      first.auto.close();
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ version: 1, autoAccept: true });
      const second = await setup({ file });
      expect(second.auto.enabled).toBe(true);
      expect(second.store.state.autoAccept).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
