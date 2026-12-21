import { describe, expect, it } from "vitest";
import type { CheckResult, UpdateManifest } from "../src/update";
import { Updater } from "../src/updater";

const manifest: UpdateManifest = { version: "9.9.9", sha256: "0".repeat(64), size: 1, signature: "" };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function setup(opts: { phase?: string | null; result?: CheckResult; downloadFails?: boolean; exe?: string | null } = {}) {
  const log: string[] = [];
  const game = { phase: opts.phase ?? null };
  const updater = new Updater({
    current: "0.1.0",
    exe: opts.exe === undefined ? "C:\\nowhere\\Ward.exe" : opts.exe,
    phase: () => game.phase,
    onAvailable: (v) => log.push(`available ${v}`),
    stop: () => log.push("stop"),
    restart: (v) => (log.push(`restart ${v}`), true),
    onCantRestart: () => log.push("cant"),
    check: async () => opts.result ?? { kind: "update", manifest },
    download: async () => {
      if (opts.downloadFails) throw new Error("the download stalled");
      log.push("download");
    },
    swap: () => log.push("swap"),
    idlePollMs: 5,
  });
  const said: string[] = [];
  return { log, game, updater, said, out: { plain: (t: string) => void said.push(t) } };
}

describe("Updater", () => {
  it("installs at the start when nothing is going on", async () => {
    const { log, updater } = setup();
    await updater.atStart();
    expect(log).toEqual(["download", "swap", "stop", "restart 9.9.9"]);
  });

  it("waits for the end of a game before it restarts", async () => {
    const { log, game, updater } = setup({ phase: "ChampSelect" });
    const done = updater.atStart();
    await wait(30);
    expect(log).toEqual(["download", "available 9.9.9"]);
    game.phase = "Lobby";
    await done;
    expect(log.slice(2)).toEqual(["swap", "stop", "restart 9.9.9"]);
  });

  it("doesn't wait when I click Update", async () => {
    const { log, updater, out } = setup({ phase: "InProgress" });
    const done = updater.atStart();
    await wait(20);
    await updater.now(out);
    await done;
    expect(log.at(-1)).toBe("restart 9.9.9");
  });

  it("does nothing more once Ward is quitting", async () => {
    const { log, updater } = setup({ phase: "InProgress" });
    const done = updater.atStart();
    await wait(20);
    updater.end();
    await done;
    expect(log).toEqual(["download", "available 9.9.9"]);
  });

  it("carries on after a failed download and lets me try again", async () => {
    const { log, updater } = setup({ downloadFails: true });
    await updater.atStart();
    expect(log).toEqual(["available 9.9.9"]);
  });

  it("says so when there's nothing to update, or when run from source", async () => {
    const current = setup({ result: { kind: "current" } });
    await current.updater.now(current.out);
    expect(current.said.join()).toMatch(/latest version/);
    const source = setup({ exe: null });
    await source.updater.now(source.out);
    expect(source.said.join()).toMatch(/git pull/);
    expect(source.log).toEqual([]);
  });
});
