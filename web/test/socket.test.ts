import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONNECT_MS, connectSocket, QUIET_MS } from "../src/socket";
import { phoneState } from "./helpers";

/** Stands in for the browser's WebSocket; the test plays the PC. */
class FakeSocket {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  static get last() {
    return FakeSocket.all.at(-1)!;
  }
  readyState = 0;
  sent: string[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number }) => void;
  constructor() {
    FakeSocket.all.push(this);
  }
  send(d: string) {
    this.sent.push(d);
  }
  /** Like a dead connection: closing it is never answered. */
  close() {
    this.readyState = 2;
  }
  accept() {
    this.readyState = 1;
    this.onopen?.();
    this.message({ type: "state", state: phoneState() });
  }
  message(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  closed(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

describe("state socket", () => {
  let statuses: string[] = [];
  let unauthorized = 0;
  let conn: ReturnType<typeof connectSocket>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeSocket);
    FakeSocket.all = [];
    statuses = [];
    unauthorized = 0;
    conn = connectSocket(() => "key", { onState: () => {}, onStatus: (s) => statuses.push(s), onUnauthorized: () => unauthorized++ });
  });
  afterEach(() => {
    conn.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("signs in and reports the connection", () => {
    FakeSocket.last.accept();
    expect(JSON.parse(FakeSocket.last.sent[0]!)).toEqual({ type: "auth", token: "key" });
    expect(statuses).toEqual(["connecting", "open"]);
  });

  it("stays connected while pings arrive, and reconnects when it goes quiet", () => {
    const first = FakeSocket.last;
    first.accept();
    for (let i = 0; i < 6; i++) {
      vi.advanceTimersByTime(20_000);
      first.message({ type: "ping" });
    }
    expect(FakeSocket.all).toHaveLength(1);
    vi.advanceTimersByTime(QUIET_MS + 3000);
    expect(FakeSocket.all).toHaveLength(2);
    expect(statuses).toContain("closed"); // the "Reconnecting" banner
    FakeSocket.last.accept();
    expect(statuses.at(-1)).toBe("open");
    first.closed(4003); // the old one's late close changes nothing
    expect(unauthorized).toBe(0);
    expect(statuses.at(-1)).toBe("open");
  });

  it("checks at once when the page comes back after a long time", () => {
    FakeSocket.last.accept();
    vi.setSystemTime(Date.now() + 10 * 60_000); // timers don't run in a suspended tab
    document.dispatchEvent(new Event("visibilitychange"));
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("gives up on a connection that never opens", () => {
    vi.advanceTimersByTime(CONNECT_MS + 3000);
    expect(FakeSocket.all.length).toBeGreaterThan(1);
  });

  it("asks to pair again on 4003, and stops when closed", () => {
    FakeSocket.last.closed(4003);
    expect(unauthorized).toBe(1);
    conn.close();
    vi.advanceTimersByTime(120_000);
    expect(FakeSocket.all).toHaveLength(1);
  });
});
