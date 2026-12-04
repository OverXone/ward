/** Small pure helpers that turn League's answers into what the phone sees. */

import { describe, expect, it } from "vitest";
import { benchAllowed, playableFromGrid, playableFromOwned } from "../src/ownership";
import { championIds, deriveQueue, deriveReadyCheck, penaltyOf, roleOf } from "../src/state/store";

describe("championIds", () => {
  it("keeps positive integer ids, also sent as strings", () => {
    expect(championIds([1, "103", 0, -1, 2.5, "x", "1234567", null])).toEqual([1, 103]);
    expect(championIds("1,2")).toBeNull();
  });
});

describe("roleOf", () => {
  it("passes League's roles through and turns anything else into UNSELECTED", () => {
    expect(roleOf("JUNGLE")).toBe("JUNGLE");
    expect(roleOf("jungle")).toBe("UNSELECTED");
    expect(roleOf("")).toBe("UNSELECTED");
    expect(roleOf(undefined)).toBe("UNSELECTED");
  });
});

describe("penaltyOf", () => {
  it("finds the longest wait and what kind it is", () => {
    expect(penaltyOf(null)).toBeNull();
    expect(penaltyOf({ errors: [] })).toBeNull();
    expect(
      penaltyOf({
        errors: [
          { errorType: "QUEUE_DODGER", penaltyTimeRemaining: 120 },
          { errorType: "SOMETHING_ELSE", penaltyTimeRemaining: 300 },
        ],
      }),
    ).toEqual({ seconds: 300, kind: "delay" });
    expect(penaltyOf({ errors: [{ errorType: "READY_CHECK_PENALTY", penaltyTimeRemaining: 60 }] })).toEqual({ seconds: 60, kind: "dodge" });
  });

  it("counts low-priority queue time when it's the longest", () => {
    expect(
      penaltyOf({ errors: [{ errorType: "QUEUE_DODGER", penaltyTimeRemaining: 30 }], lowPriorityData: { penaltyTimeRemaining: 300 } }),
    ).toEqual({ seconds: 300, kind: "lowPriority" });
  });

  it("ignores zero, negative and missing times", () => {
    expect(penaltyOf({ errors: [{ penaltyTimeRemaining: 0 }, { penaltyTimeRemaining: -5 }, {}], lowPriorityData: {} })).toBeNull();
  });
});

describe("deriveQueue", () => {
  it("cleans up the search answer for the phone", () => {
    expect(deriveQueue(null)).toBeNull();
    expect(
      deriveQueue({
        searchState: "Searching",
        timeInQueue: 12.5,
        estimatedQueueTime: -3,
        errors: [{ errorType: "QUEUE_DODGER", penaltyTimeRemaining: 9.2, message: "x".repeat(200) }, { errorType: "" }],
      }),
    ).toEqual({ searchState: "Searching", timeInQueue: 12.5, estimatedQueueTime: 0, penaltySeconds: 10, errors: ["x".repeat(120)] });
    expect(deriveQueue({})).toMatchObject({ searchState: "Invalid", timeInQueue: 0, penaltySeconds: 0, errors: [] });
  });
});

describe("deriveReadyCheck", () => {
  it("fills in defaults for missing fields", () => {
    expect(deriveReadyCheck(null)).toBeNull();
    expect(deriveReadyCheck({})).toEqual({ state: "Invalid", playerResponse: "None", timer: 0 });
    expect(deriveReadyCheck({ state: "InProgress", playerResponse: "Accepted", timer: 4 })).toEqual({
      state: "InProgress",
      playerResponse: "Accepted",
      timer: 4,
    });
  });
});

describe("ownership", () => {
  it("reads playable champions from the champion grid", () => {
    expect(
      playableFromGrid([
        { id: 1, owned: true },
        { id: 2, owned: false, rented: true },
        { id: 3, owned: false, freeToPlayForQueue: true },
        { id: 4, owned: false },
        { id: -1, owned: true },
      ]),
    ).toEqual([1, 2, 3]);
    // No ownership flags at all: this list says nothing about ownership.
    expect(playableFromGrid([{ id: 1 }, { id: 2 }])).toBeNull();
    expect(playableFromGrid(null)).toBeNull();
  });

  it("reads playable champions from the owned-champions list", () => {
    expect(
      playableFromOwned([
        { id: 1, ownership: { owned: true } },
        { id: 2, ownership: { rental: { rented: true } } },
        { id: 3, freeToPlay: true },
        { id: 4, ownership: { owned: false } },
        { id: 5 },
      ]),
    ).toEqual([1, 2, 3]);
    expect(playableFromOwned({})).toBeNull();
  });

  it("allows a bench champion if either League's pickable list or ownership says so", () => {
    expect(benchAllowed(null, null)).toBeNull();
    expect(benchAllowed([], new Set())).toBeNull();
    expect([...benchAllowed([], new Set([5]))!]).toEqual([5]);
    expect([...benchAllowed([1, 2], null)!]).toEqual([1, 2]);
    expect([...benchAllowed([1, 2], new Set([2, 3]))!].sort()).toEqual([1, 2, 3]);
  });
});
