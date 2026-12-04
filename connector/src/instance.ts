/**
 * One Ward at a time. The running Ward listens on a named pipe; starting Ward.exe again connects to
 * it, asks it to show its window ({"t":"show"}) and exits (see runApp in main.ts).
 *
 * Ward 0.4.x ran its output in separate console windows that used this same pipe. One of those
 * reconnecting after an update to this version is told to hide, and the Ward window shows instead.
 *
 * One JSON object per line. The pipe's name and a 32-byte secret are in instance.json in the data
 * folder (%APPDATA%\Ward), which only this Windows user can read. Other users on the PC can see
 * that the pipe exists, but Ward sends nothing and acts on nothing until the secret arrives.
 *
 *   other -> Ward:  {"t":"hello","token":"...","pid":123}  {"t":"show"}  {"t":"line","line":"phones"}  {"t":"quit"}
 *   Ward -> other:  {"t":"out","text":"..."}  {"t":"hide"}
 */

import { randomBytes, timingSafeEqual } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";

export interface InstanceInfo {
  pid: number;
  pipe: string;
  token: string;
}

const AUTH_TIMEOUT_MS = 3000;
const MAX_LINE = 4096;

export const instanceFile = (dataDir: string) => path.join(dataDir, "instance.json");

export function readInstance(dataDir: string): InstanceInfo | null {
  try {
    const j = JSON.parse(readFileSync(instanceFile(dataDir), "utf8")) as Partial<InstanceInfo>;
    if (typeof j.pid !== "number" || typeof j.pipe !== "string" || typeof j.token !== "string") return null;
    if (!j.pipe.startsWith("\\\\.\\pipe\\ward-")) return null;
    return j as InstanceInfo;
  } catch {
    return null;
  }
}

function sameToken(a: unknown, b: string): boolean {
  if (typeof a !== "string" || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** Reads JSON lines from a socket, dropping anything malformed or too long. */
function jsonLines(socket: net.Socket, onMessage: (msg: Record<string, unknown>) => void): void {
  let buf = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk: string) => {
    buf += chunk;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      try {
        const msg = JSON.parse(line) as unknown;
        if (msg && typeof msg === "object") onMessage(msg as Record<string, unknown>);
      } catch {
        // ignore
      }
    }
    if (buf.length > MAX_LINE * 16) socket.destroy();
  });
}

function write(socket: net.Socket, msg: object): void {
  if (!socket.destroyed && socket.writable) socket.write(JSON.stringify(msg) + "\n");
}

// ---- the background Ward's side ----

export interface ViewerEvents {
  line: [line: string];
  quit: [];
  /** Ward.exe was started again: show the Ward app window. */
  show: [];
  close: [];
}

/** One open Ward window, as seen from the background Ward. */
export class Viewer extends EventEmitter<ViewerEvents> {
  constructor(
    private readonly socket: net.Socket,
    /** The window's process id (so the tray can bring it to the front). */
    readonly pid: number,
  ) {
    super();
  }

  print(text: string): void {
    write(this.socket, { t: "out", text });
  }

  /** Closes the window (Ward keeps running in the tray). */
  hide(): void {
    write(this.socket, { t: "hide" });
  }
}

export interface ControlEvents {
  viewer: [viewer: Viewer];
}

export class ControlServer extends EventEmitter<ControlEvents> {
  readonly viewers = new Set<Viewer>();

  private constructor(
    private readonly server: net.Server,
    private readonly dataDir: string,
  ) {
    super();
  }

  /** Opens the pipe and writes instance.json. */
  static start(dataDir: string): Promise<ControlServer> {
    const info: InstanceInfo = {
      pid: process.pid,
      pipe: `\\\\.\\pipe\\ward-${randomBytes(16).toString("hex")}`,
      token: randomBytes(32).toString("hex"),
    };
    return new Promise((resolve, reject) => {
      const server = net.createServer();
      const control = new ControlServer(server, dataDir);
      server.on("connection", (socket) => control.accept(socket, info.token));
      server.once("error", reject);
      server.listen(info.pipe, () => {
        server.off("error", reject);
        try {
          mkdirSync(dataDir, { recursive: true });
          writeFileSync(instanceFile(dataDir), JSON.stringify(info), { mode: 0o600 });
        } catch (e) {
          server.close();
          return reject(e);
        }
        resolve(control);
      });
    });
  }

  private accept(socket: net.Socket, token: string): void {
    let viewer: Viewer | null = null;
    socket.on("error", () => socket.destroy());
    const timer = setTimeout(() => socket.destroy(), AUTH_TIMEOUT_MS);
    jsonLines(socket, (msg) => {
      if (!viewer) {
        clearTimeout(timer);
        if (msg.t !== "hello" || !sameToken(msg.token, token)) return void socket.destroy();
        viewer = new Viewer(socket, Number.isInteger(msg.pid) ? (msg.pid as number) : 0);
        this.viewers.add(viewer);
        this.emit("viewer", viewer);
        return;
      }
      if (msg.t === "line" && typeof msg.line === "string") viewer.emit("line", msg.line.slice(0, MAX_LINE));
      else if (msg.t === "quit") viewer.emit("quit");
      else if (msg.t === "show") viewer.emit("show");
    });
    socket.on("close", () => {
      clearTimeout(timer);
      if (!viewer) return;
      this.viewers.delete(viewer);
      viewer.emit("close");
    });
  }

  broadcast(text: string): void {
    for (const v of this.viewers) v.print(text);
  }

  close(): void {
    this.server.close();
    // Only remove the file if it's still ours (a newer Ward may have replaced it).
    if (readInstance(this.dataDir)?.pid === process.pid) rmSync(instanceFile(this.dataDir), { force: true });
  }
}

// ---- the window's side ----

/** Connects to the running background Ward. Null if none is running (or it doesn't answer). */
export function connectToInstance(dataDir: string, timeoutMs = 2000): Promise<net.Socket | null> {
  const info = readInstance(dataDir);
  if (!info) return Promise.resolve(null);
  return new Promise((resolve) => {
    const socket = net.connect(info.pipe);
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(null);
    }, timeoutMs);
    socket.once("error", () => {
      clearTimeout(timer);
      resolve(null);
    });
    socket.once("connect", () => {
      clearTimeout(timer);
      // Keep a handler: an "error" event with no listener (the other Ward exiting mid-write) would crash this one.
      socket.removeAllListeners("error");
      socket.on("error", () => socket.destroy());
      write(socket, { t: "hello", token: info.token, pid: process.pid });
      resolve(socket);
    });
  });
}
