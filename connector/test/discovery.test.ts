import { describe, expect, it } from "vitest";
import { type DiscoveryResult, FULL_SEARCH_MS, parseCommandLine, parseLockfile, pollingDiscover } from "../src/lcu/discovery";
import { powershellPath, system32 } from "../src/windows";

describe("system32", () => {
  it("gives full paths, so a program lying next to Ward.exe never runs instead", () => {
    expect(system32("tasklist.exe")).toMatch(/^[A-Z]:\\.*\\System32\\tasklist\.exe$/i);
    expect(powershellPath()).toMatch(/^[A-Z]:\\.*\\powershell\.exe$/i);
  });
});

describe("pollingDiscover", () => {
  function setup(dirs = ["C:\\League"]) {
    const s = { now: 1_000_000, lockfile: false, searches: 0, result: { credentials: null, notes: [], closed: true } as DiscoveryResult };
    const poll = pollingDiscover({}, { now: () => s.now, dirs: async () => dirs, hasLockfile: async () => s.lockfile, full: async () => (s.searches++, s.result) });
    return { s, poll };
  }

  it("while League is closed, only looks for its lockfile between full searches", async () => {
    const { s, poll } = setup();
    for (let i = 0; i < 5; i++, s.now += 2000) expect(await poll()).toMatchObject({ credentials: null, closed: true });
    expect(s.searches).toBe(1);
    s.now += FULL_SEARCH_MS;
    await poll();
    expect(s.searches).toBe(2);
  });

  it("searches at once when the lockfile appears, and every time while League is starting", async () => {
    const { s, poll } = setup();
    await poll();
    s.lockfile = true;
    s.result = { credentials: null, notes: ["starting"] };
    s.now += 2000;
    await poll();
    s.lockfile = false;
    s.now += 2000;
    await poll();
    expect(s.searches).toBe(3);
  });

  it("always searches when it doesn't know League's folder", async () => {
    const { s, poll } = setup([]);
    await poll();
    await poll();
    expect(s.searches).toBe(2);
  });
});

describe("parseCommandLine", () => {
  it("reads port and token from LeagueClientUx.exe's quoted arguments", () => {
    const cmd = String.raw`"C:/Riot Games/League of Legends/LeagueClientUx.exe" "--riotclient-auth-token=abc" "--riotclient-app-port=50001" "--remoting-auth-token=Xy_Z-123abc" "--app-port=61234" "--install-directory=C:\Riot Games\League of Legends"`;
    expect(parseCommandLine(cmd)).toEqual({ port: 61234, password: "Xy_Z-123abc" });
  });

  it("does not confuse --riotclient-app-port with --app-port", () => {
    const cmd = `"--riotclient-app-port=50001" "--remoting-auth-token=tok" "--app-port=61234"`;
    expect(parseCommandLine(cmd)?.port).toBe(61234);
  });

  it("returns null when arguments are missing", () => {
    expect(parseCommandLine(`"LeagueClientUx.exe" "--app-port=61234"`)).toBeNull();
    expect(parseCommandLine("")).toBeNull();
  });
});

describe("parseLockfile", () => {
  it("parses name:pid:port:password:protocol", () => {
    expect(parseLockfile("LeagueClient:1234:61234:p4ss_w-rd:https\n")).toEqual({ pid: 1234, port: 61234, password: "p4ss_w-rd" });
  });

  it("rejects malformed content", () => {
    expect(parseLockfile("LeagueClient:1234:61234")).toBeNull();
    expect(parseLockfile("LeagueClient:x:61234:pw:https")).toBeNull();
    expect(parseLockfile("LeagueClient:1:99999:pw:https")).toBeNull();
    expect(parseLockfile("LeagueClient:1:61234:pw:http")).toBeNull();
  });
});
