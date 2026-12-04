import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeJsonFile } from "../src/files";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "ward-files-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("writeJsonFile", () => {
  it("creates missing folders and writes the JSON", () => {
    const file = path.join(dir, "a", "b", "settings.json");
    writeJsonFile(file, { version: 1, autoAccept: true });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ version: 1, autoAccept: true });
  });

  it("replaces the old file and leaves no temporary file behind", () => {
    const file = path.join(dir, "phones.json");
    writeJsonFile(file, { n: 1 });
    writeJsonFile(file, { n: 2 }, 2);
    expect(readFileSync(file, "utf8")).toBe('{\n  "n": 2\n}');
    expect(readdirSync(dir)).toEqual(["phones.json"]);
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });

  it("throws when it can't write, so callers can warn", () => {
    const file = path.join(dir, "x.json");
    writeJsonFile(file, {});
    // A folder can't be created where a file is.
    expect(() => writeJsonFile(path.join(file, "inner.json"), {})).toThrow();
  });
});
