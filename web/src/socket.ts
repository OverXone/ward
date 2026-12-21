/**
 * The state websocket: receives what League is doing, and reconnects by itself.
 *
 * A connection can die without closing (the PC went to sleep, the Wi-Fi dropped): the browser then
 * still calls it open and the screen would silently stay as it was. So Ward sends something every
 * PING_EVERY_MS, and a connection that has been quiet for QUIET_MS is dropped and opened again.
 */

import { PING_EVERY_MS, type PhoneState, type ServerMessage } from "@shared/phone-api";

export type SocketStatus = "connecting" | "open" | "closed";

export interface SocketHandlers {
  onState(state: PhoneState): void;
  onStatus(status: SocketStatus): void;
  onUnauthorized(): void;
}

/** Longer than two pings, so one late message doesn't count. */
export const QUIET_MS = PING_EVERY_MS * 2 + 5000;
/** Connecting and signing in take less than this on a home network. */
export const CONNECT_MS = 10_000;
const CHECK_EVERY_MS = 2000;

export function connectSocket(token: () => string | null, h: SocketHandlers): { reconnectNow(): void; close(): void } {
  let ws: WebSocket | null = null;
  let retry: number | undefined;
  let delay = 500;
  let stopped = false;
  /** Signed in: the first state arrived. */
  let live = false;
  let heardAt = 0;

  /** Forgets the current socket without waiting for its close (which can take minutes on a dead one). */
  const drop = () => {
    const old = ws;
    ws = null;
    live = false;
    old?.close();
  };

  const open = () => {
    const key = token();
    if (stopped || !key) return;
    clearTimeout(retry);
    drop();
    h.onStatus("connecting");
    const socket = new WebSocket(`ws://${location.host}/ws`);
    ws = socket;
    heardAt = Date.now();
    socket.onopen = () => socket.send(JSON.stringify({ type: "auth", token: key }));
    socket.onmessage = (ev) => {
      if (ws !== socket) return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      heardAt = Date.now();
      if (msg.type === "state") {
        live = true;
        delay = 500;
        h.onStatus("open");
        h.onState(msg.state);
      }
    };
    socket.onclose = (ev) => {
      if (ws !== socket) return;
      ws = null;
      live = false;
      h.onStatus("closed");
      if (ev.code === 4003) {
        h.onUnauthorized();
        return;
      }
      if (stopped) return;
      retry = window.setTimeout(open, delay);
      delay = Math.min(delay * 2, 5000);
    };
  };

  const dead = () => ws !== null && Date.now() - heardAt > (live ? QUIET_MS : CONNECT_MS);

  const reconnectNow = () => {
    if (stopped) return;
    delay = 500;
    h.onStatus("closed");
    open();
  };

  const watch = window.setInterval(() => {
    if (dead()) reconnectNow();
  }, CHECK_EVERY_MS);

  // Phones suspend background tabs, timers included; reconnect right away when we come back.
  const onVisible = () => {
    if (document.visibilityState === "visible" && (!ws || ws.readyState > WebSocket.OPEN || dead())) reconnectNow();
  };
  document.addEventListener("visibilitychange", onVisible);

  open();
  return {
    reconnectNow,
    close() {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(watch);
      clearTimeout(retry);
      drop();
    },
  };
}
