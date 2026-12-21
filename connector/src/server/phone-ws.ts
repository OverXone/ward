/**
 * Phone websocket: pushes PhoneState. Read-only (actions go over HTTP POST).
 *
 * Handshake checks: private source IP, exact Host, exact Origin, path /ws.
 * Then the first frame must be {"type":"auth","token":"..."} within 3 s.
 * Only a few sockets may wait for that at a time, so a device that never signs in can't pile them up.
 * Signed-in phones get a small "ping" message regularly: a browser can't see websocket pings, and
 * without any message it can't tell a quiet connection from a dead one.
 * Close code 4003 = bad or removed key (UI should re-pair), 4001 = auth timeout.
 */

import type http from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { PING_EVERY_MS, type PhoneState, type ServerMessage } from "../shared/phone-api";
import type { Store } from "../state/store";
import type { FailureLimiter } from "./auth";
import type { Devices } from "./devices";
import { isPrivateIPv4, normalizeRemote } from "./net";

const AUTH_TIMEOUT_MS = 3000;
const MAX_CLIENTS = 8;
/** Sockets that haven't signed in yet: per address, and in all. */
const MAX_WAITING_PER_IP = 4;
const MAX_WAITING = 32;

export interface PhoneSocketDeps {
  host: string; // "ip:port"
  devices: Devices;
  limiter: FailureLimiter;
  store: Store;
  /** A paired phone signed in on the socket (its page opened or reconnected). */
  onOnline?: (phone: { id: string; name: string }) => void;
  /** Tests only. */
  heartbeatMs?: number;
}

function reject(socket: Duplex, status: string): void {
  socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}

export interface PhoneSocket {
  close(): void;
  /** Phones signed in on the socket right now (pages open, screen on). */
  count(): number;
  /** When a phone was last connected: now while one is, null if none has been since Ward started. */
  lastSeen(): number | null;
}

export function attachPhoneSocket(server: http.Server, deps: PhoneSocketDeps): PhoneSocket {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false });
  const clients = new Set<WebSocket>();
  let lastLeft: number | null = null;
  const alive = new WeakMap<WebSocket, boolean>();
  const phoneOf = new WeakMap<WebSocket, string>();
  /** Address of every socket that hasn't signed in yet. */
  const waiting = new Map<WebSocket, string>();
  const waitingFrom = (ip: string) => [...waiting.values()].filter((w) => w === ip).length;

  // A phone removed in the Ward window (or that unpaired itself) loses its live connection too.
  const onRemoved = (ids: string[]) => {
    for (const ws of clients) if (ids.includes(phoneOf.get(ws) ?? "")) ws.close(4003, "unpaired");
  };
  deps.devices.on("removed", onRemoved);

  server.on("upgrade", (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    const ip = normalizeRemote(req.socket.remoteAddress);
    if (!isPrivateIPv4(ip)) return reject(socket, "403 Forbidden");
    if (req.headers.host !== deps.host || req.headers.origin !== `http://${deps.host}`) return reject(socket, "403 Forbidden");
    if (req.url !== "/ws") return reject(socket, "404 Not Found");
    if (deps.limiter.isLocked(ip)) return reject(socket, "429 Too Many Requests");
    if (waiting.size >= MAX_WAITING || waitingFrom(ip) >= MAX_WAITING_PER_IP) return reject(socket, "429 Too Many Requests");
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, ip));
  });

  function send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }

  function onConnection(ws: WebSocket, ip: string): void {
    let authed = false;
    waiting.set(ws, ip);
    const timer = setTimeout(() => ws.close(4001, "auth timeout"), AUTH_TIMEOUT_MS);
    alive.set(ws, true);
    ws.on("pong", () => alive.set(ws, true));

    ws.on("message", (raw) => {
      if (authed) return; // nothing else is accepted from the phone over the socket
      let msg: { type?: unknown; token?: unknown } | null = null;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        // fall through
      }
      const phone = msg?.type === "auth" ? deps.devices.verify(msg.token) : null;
      if (phone) {
        clearTimeout(timer);
        phoneOf.set(ws, phone.id);
        if (clients.size >= MAX_CLIENTS) return ws.close(4029, "too many clients");
        authed = true;
        waiting.delete(ws);
        deps.limiter.succeed(ip);
        clients.add(ws);
        send(ws, { type: "state", state: deps.store.state });
        deps.onOnline?.(phone);
      } else {
        clearTimeout(timer);
        deps.limiter.fail(ip);
        ws.close(4003, "unauthorized");
      }
    });

    ws.on("close", () => {
      clearTimeout(timer);
      waiting.delete(ws);
      if (clients.delete(ws)) lastLeft = Date.now();
    });
    ws.on("error", () => ws.terminate());
  }

  // Coalesce bursts of LCU events (champ select fires many) into one push per tick.
  let pending: PhoneState | null = null;
  const onChange = (state: PhoneState) => {
    const first = pending === null;
    pending = state;
    if (!first) return;
    setTimeout(() => {
      const latest = pending ?? deps.store.state;
      pending = null;
      const msg = JSON.stringify({ type: "state", state: latest } satisfies ServerMessage);
      for (const ws of clients) if (ws.readyState === WebSocket.OPEN) ws.send(msg);
    }, 30);
  };
  deps.store.on("change", onChange);

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.get(ws)) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
      if (clients.has(ws)) send(ws, { type: "ping" });
    }
  }, deps.heartbeatMs ?? PING_EVERY_MS);

  return {
    count: () => clients.size,
    lastSeen: () => (clients.size > 0 ? Date.now() : lastLeft),
    close() {
      clearInterval(heartbeat);
      deps.store.off("change", onChange);
      deps.devices.off("removed", onRemoved);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}
