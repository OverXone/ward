import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LogFile } from "../src/log-file";

describe("LogFile", () => {
  let dir: string;
  beforeEach(() => void (dir = mkdtempSync(path.join(os.tmpdir(), "ward-log-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("adds the date to every line and keeps what an earlier run wrote", () => {
    const day = new Date(2026, 11, 5);
    new LogFile(dir).write("[10:00:00] one", day);
    new LogFile(dir).write("\n  two\nthree\n", day);
    expect(readFileSync(path.join(dir, "ward.log"), "utf8")).toBe("2026-12-05 [10:00:00] one\r\n2026-12-05 two\r\n2026-12-05 three\r\n");
  });

  it("starts a new file when it's full and keeps one old one", () => {
    const log = new LogFile(dir, 200);
    for (let i = 0; i < 30; i++) log.write(`line ${i}`);
    const now = readFileSync(path.join(dir, "ward.log"), "utf8");
    const old = readFileSync(path.join(dir, "ward.old.log"), "utf8");
    expect(now.length).toBeLessThanOrEqual(200);
    expect(old.length).toBeLessThanOrEqual(200);
    expect(now).toContain("line 29");
  });

  it("never throws when the folder can't be written", () => {
    const file = path.join(dir, "not-a-folder");
    writeFileSync(file, "");
    expect(() => new LogFile(file).write("hello")).not.toThrow();
  });
});
