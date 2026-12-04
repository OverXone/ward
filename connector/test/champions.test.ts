import { describe, expect, it } from "vitest";
import { Champions } from "../src/champions";
import type { LcuHttp, LcuResponse } from "../src/lcu/http";

const SUMMARY = "/lol-game-data/assets/v1/champion-summary.json";
const LIST = [
  { id: 103, name: "Ahri", alias: "Ahri" },
  { id: 1, name: "Annie", alias: "Annie" },
  { id: -1, name: "None", alias: "None" },
];

/** A client whose summary answer waits until `release()` is called; counts summary requests. */
function slowLcu() {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  const counts = { summary: 0, icons: 0 };
  const http = {
    async getOrNull(path: string) {
      if (path !== SUMMARY) return null;
      counts.summary++;
      await gate;
      return LIST;
    },
    async request(_m: string, path: string): Promise<LcuResponse> {
      counts.icons++;
      return { status: 200, contentType: "image/png", body: Buffer.from(path) };
    },
  } as unknown as LcuHttp;
  return { http, counts, release };
}

describe("Champions", () => {
  it("lists real champions sorted by name, loading the summary once", async () => {
    const lcu = slowLcu();
    const c = new Champions();
    c.attach(lcu.http);
    const both = Promise.all([c.list(), c.list()]);
    lcu.release();
    const [a, b] = await both;
    expect(a?.map((x) => x.name)).toEqual(["Ahri", "Annie"]);
    expect(b).toBe(a);
    expect(await c.list()).toBe(a);
    expect(lcu.counts.summary).toBe(1);
  });

  it("serves icons only for real champions, and caches them", async () => {
    const lcu = slowLcu();
    lcu.release();
    const c = new Champions();
    c.attach(lcu.http);
    expect(await c.icon(999)).toBeNull();
    expect(await c.icon(103)).not.toBeNull();
    expect(await c.icon(103)).not.toBeNull();
    expect(lcu.counts.icons).toBe(1);
  });

  it("doesn't let a load from before a reconnect cancel the new one", async () => {
    const old = slowLcu();
    const next = slowLcu();
    const c = new Champions();
    c.attach(old.http);
    const stale = c.list();
    c.attach(next.http);
    const fresh = c.list();
    old.release();
    expect(await stale).toBeNull(); // the old client's answer is thrown away
    // Asking again while the new client's load is still running reuses it.
    const again = c.list();
    next.release();
    expect((await fresh)?.length).toBe(2);
    expect(await again).toBe(await fresh);
    expect(next.counts.summary).toBe(1);
  });
});
