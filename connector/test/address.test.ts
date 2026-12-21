import type os from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseHost, HostKeeper } from "../src/server/address";

const nic = (address: string) => [{ address, family: "IPv4", internal: false, netmask: "255.255.255.0" }] as os.NetworkInterfaceInfo[];
const HOME = { "Wi-Fi": nic("192.168.1.20") };
const OTHER = { "Wi-Fi": nic("192.168.7.5") };

describe("chooseHost", () => {
  it("prefers the last address, then the best adapter", () => {
    const both = { "Wi-Fi": nic("192.168.1.20"), Ethernet: nic("10.0.0.9") };
    expect(chooseHost({ ifaces: both })).toEqual({ host: "192.168.1.20" });
    expect(chooseHost({ ifaces: both, last: "10.0.0.9" })).toEqual({ host: "10.0.0.9" });
    expect(chooseHost({ ifaces: {} })).toMatchObject({ never: false });
  });

  it("takes --host only if it's a LAN address, and waits for one this PC doesn't have yet", () => {
    expect(chooseHost({ wanted: "8.8.8.8", ifaces: HOME })).toMatchObject({ never: true });
    expect(chooseHost({ wanted: "192.168.1.99", ifaces: HOME })).toMatchObject({ never: false });
    expect(chooseHost({ wanted: "192.168.1.20", ifaces: HOME })).toEqual({ host: "192.168.1.20" });
  });
});

describe("HostKeeper", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setup(ifaces: NodeJS.Dict<os.NetworkInterfaceInfo[]>, wanted?: string) {
    const net = { ifaces };
    const log: string[] = [];
    const keeper = new HostKeeper({
      wanted,
      last: () => null,
      ifaces: () => net.ifaces,
      start: (h) => log.push(`start ${h}`),
      stop: () => log.push("stop"),
      onWaiting: () => log.push("waiting"),
      onNever: () => log.push("never"),
      pollMs: 1000,
    });
    keeper.begin();
    return { net, log, keeper };
  }

  it("at Windows start, waits a while for the usual address before taking another", () => {
    const run = (after: NodeJS.Dict<os.NetworkInterfaceInfo[]>) => {
      const net = { ifaces: {} as NodeJS.Dict<os.NetworkInterfaceInfo[]> };
      const log: string[] = [];
      const keeper = new HostKeeper({
        last: () => "192.168.1.20",
        graceMs: 30_000,
        ifaces: () => net.ifaces,
        start: (h) => log.push(`start ${h}`),
        stop: () => log.push("stop"),
        onWaiting: () => log.push("waiting"),
        onNever: () => log.push("never"),
        pollMs: 1000,
      });
      keeper.begin();
      vi.advanceTimersByTime(3000);
      net.ifaces = OTHER;
      vi.advanceTimersByTime(3000);
      expect(log).toEqual([]);
      net.ifaces = after;
      vi.advanceTimersByTime(1000);
      const soon = [...log];
      vi.advanceTimersByTime(30_000);
      keeper.end();
      return { soon, log };
    };
    expect(run(HOME)).toEqual({ soon: ["start 192.168.1.20"], log: ["start 192.168.1.20"] });
    expect(run(OTHER)).toEqual({ soon: [], log: ["start 192.168.7.5"] });
  });

  it("waits for the network instead of giving up, and says so once", () => {
    const { net, log, keeper } = setup({});
    vi.advanceTimersByTime(3000);
    expect(log).toEqual(["waiting"]);
    net.ifaces = HOME;
    vi.advanceTimersByTime(1000);
    expect(log).toEqual(["waiting", "start 192.168.1.20"]);
    keeper.end();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("moves to a new address, but not for a short drop or while offline", () => {
    const { net, log } = setup(HOME);
    net.ifaces = {};
    vi.advanceTimersByTime(20_000);
    net.ifaces = HOME;
    vi.advanceTimersByTime(1000);
    net.ifaces = OTHER;
    vi.advanceTimersByTime(2000);
    net.ifaces = HOME;
    vi.advanceTimersByTime(1000);
    expect(log).toEqual(["start 192.168.1.20"]);
    net.ifaces = OTHER;
    vi.advanceTimersByTime(3000);
    expect(log).toEqual(["start 192.168.1.20", "stop", "start 192.168.7.5"]);
  });

  it("starts again after the server couldn't listen, and gives up on an impossible --host", () => {
    const { log, keeper } = setup(HOME);
    keeper.lost();
    vi.advanceTimersByTime(1000);
    expect(log).toEqual(["start 192.168.1.20", "stop", "start 192.168.1.20"]);
    const never = setup(HOME, "8.8.8.8");
    vi.advanceTimersByTime(5000);
    expect(never.log).toEqual(["never"]);
  });
});
