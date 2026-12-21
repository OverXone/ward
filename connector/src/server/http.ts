/**
 * LAN HTTP server: the phone UI shell (public, contains no secrets) plus the
 * /api routes, which need the key a phone got when it paired. No CORS headers, no cookies, no generic proxying.
 */

import http from "node:http";
import { ActionError, isActionName, runAction } from "../actions";
import type { Champions } from "../champions";
import { listFriends } from "../friends";
import { listQueues } from "../queues";
import type { ImageKind, Loadout } from "../loadout";
import type { LcuHttp } from "../lcu/http";
import { readPlayableChampions } from "../ownership";
import { URI, type RawLobby, type Store } from "../state/store";
import type { StaticFiles } from "./assets";
import { addSecret, log } from "../log";
import { bearerToken, type FailureLimiter, type Pairing } from "./auth";
import { phoneName, type Devices, type Phone } from "./devices";
import { isPrivateIPv4, normalizeRemote } from "./net";
import { cleanPrepickList, isPrepickRole } from "../prepicks";
import { english, MESSAGES, type Msg, type MsgCode } from "../shared/messages";
import type { ApiError, AutoLockSetting, PrepickList, PrepickRole } from "../shared/phone-api";

export interface ServerDeps {
  host: string;
  port: number;
  devices: Devices;
  pairing: Pairing;
  /** Called after a phone pairs (to tell the user in the Ward window). */
  onPaired?: (phone: Phone, via: "qr" | "code") => void;
  limiter: FailureLimiter;
  champions: Champions;
  loadout: Loadout;
  store: Store;
  getLcu: () => LcuHttp | null;
  staticFiles: StaticFiles;
  /** Turns auto-accept on or off (see auto-accept.ts). */
  setAutoAccept?: (on: boolean) => void;
  /** Saves one role's pre-picks and pre-bans (see prepicks.ts). */
  setPrepicks?: (role: PrepickRole, list: PrepickList) => void;
  /** Saves the auto-lock switches (see prepicks.ts). */
  setAutoLock?: (setting: AutoLockSetting) => void;
  /** Turns auto-lock off (or back on) for this champ select only. */
  skipAutoLock?: (skip: boolean) => void;
}

const MAX_BODY = 1024;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function expectedHost(deps: Pick<ServerDeps, "host" | "port">): string {
  return `${deps.host}:${deps.port}`;
}

function securityHeaders(res: http.ServerResponse, host: string): void {
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' blob: data:",
      "media-src 'self' blob: data:",
      `connect-src 'self' ws://${host}`,
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": data.length,
    "Cache-Control": "no-store",
  });
  res.end(data);
}

/** An error for the phone: English text, or a message code it translates (the English goes along as a fallback). */
function sendError(res: http.ServerResponse, status: number, what: string | MsgCode | Msg | null, fallback?: string): void {
  const msg = what === null || (typeof what === "string" && !Object.hasOwn(MESSAGES, what)) ? null : typeof what === "string" ? { code: what as MsgCode } : what;
  const body: ApiError = msg ? { error: english(msg), ...msg } : { error: fallback ?? (what as string) };
  sendJson(res, status, body);
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const type = String(req.headers["content-type"] ?? "");
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (c: Buffer) => {
      if (tooLarge) return; // drain and discard; the response closes the connection
      size += c.length;
      if (size > MAX_BODY) {
        tooLarge = true;
        chunks.length = 0;
        reject(new HttpError(413, "body too large"));
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (tooLarge) return;
      if (size === 0) return resolve(undefined);
      if (!type.toLowerCase().startsWith("application/json")) return reject(new HttpError(415, "expected application/json"));
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new HttpError(400, "invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

export function createRequestHandler(deps: ServerDeps) {
  const host = expectedHost(deps);
  deps.devices.on("confirmed", (phone, via) => {
    log.info(`Phone paired (${phone.name})`);
    deps.onPaired?.(phone, via);
  });

  async function api(req: http.IncomingMessage, res: http.ServerResponse, path: string, ip: string): Promise<void> {
    if (deps.limiter.isLocked(ip)) return sendError(res, 429, "tooManyAttempts");

    // Pairing: the only unauthenticated API route. A QR ticket or a typed code buys a key for this phone.
    if (path === "/api/pair") {
      if (req.method !== "POST") return sendError(res, 405, "method not allowed");
      const body = (await readJsonBody(req)) as { code?: unknown; ticket?: unknown; previous?: unknown } | undefined;
      const viaQr = !!body && typeof body === "object" && body.ticket !== undefined;
      const ok = !!body && typeof body === "object" && (viaQr ? deps.pairing.redeemTicket(body.ticket) : deps.pairing.redeem(body.code));
      if (ok) {
        deps.limiter.succeed(ip);
        const name = phoneName(req.headers["user-agent"]);
        // The phone only counts as paired once it uses the key (the "confirmed" event), so a reply
        // that never reaches it doesn't leave a phone listed that can't connect.
        const { key } = deps.devices.addPending(name, viaQr ? "qr" : "code", body.previous);
        addSecret(key);
        log.info(`Pairing accepted (${viaQr ? "QR code" : "code"}) from ${ip} (${name}); waiting for the phone to connect`);
        return sendJson(res, 200, { token: key });
      }
      deps.limiter.fail(ip);
      return sendError(
        res,
        401,
        viaQr ? "qrUsed" : "codeWrong",
      );
    }

    const phone = deps.devices.verify(bearerToken(req.headers.authorization));
    if (!phone) {
      deps.limiter.fail(ip);
      return sendError(res, 401, "unauthorized");
    }
    deps.limiter.succeed(ip);

    // The phone's "Unpair" button: forget this phone's key.
    if (path === "/api/forget") {
      if (req.method !== "POST") return sendError(res, 405, "method not allowed");
      deps.devices.remove(phone.id);
      log.info(`Phone unpaired itself: ${phone.name}`);
      res.writeHead(204, { "Cache-Control": "no-store" });
      res.end();
      return;
    }

    if (req.method === "GET") {
      if (path === "/api/state") return sendJson(res, 200, deps.store.state);
      if (path === "/api/champions") {
        const list = await deps.champions.list();
        return list ? sendJson(res, 200, list) : sendError(res, 503, "lcuNotConnected");
      }
      if (path === "/api/spells") {
        const list = await deps.loadout.availableSpells();
        return list ? sendJson(res, 200, list) : sendError(res, 503, "lcuNotConnected");
      }
      if (path === "/api/slots/options") {
        const http = deps.getLcu();
        const lobby = http ? await http.getOrNull<RawLobby>(URI.lobby) : null;
        const [playable, spells] = http ? await Promise.all([readPlayableChampions(http), deps.loadout.slotSpells(lobby?.gameConfig?.gameMode)]) : [null, null];
        return spells ? sendJson(res, 200, { champions: playable ? [...playable.ids] : null, spells }) : sendError(res, 503, "spellsUnreadable");
      }
      if (path === "/api/skins") {
        const list = await deps.loadout.availableSkins();
        return list ? sendJson(res, 200, list) : sendError(res, 503, "lcuNotConnected");
      }
      if (path === "/api/runes/styles") {
        const list = await deps.loadout.runeStyles();
        return list ? sendJson(res, 200, list) : sendError(res, 503, "runeStylesUnreadable");
      }
      if (path === "/api/runes/tree") {
        const tree = await deps.loadout.runeTree();
        return tree ? sendJson(res, 200, tree) : sendError(res, 503, "runeTreeUnreadable");
      }
      if (path === "/api/runes/inventory") {
        // Whether League has room for a new page (null = it didn't say; the save then tells).
        const http = deps.getLcu();
        const inv = http ? await http.getOrNull<{ canAddCustomPage?: unknown }>("/lol-perks/v1/inventory") : null;
        return sendJson(res, 200, { canAddPage: typeof inv?.canAddCustomPage === "boolean" ? inv.canAddCustomPage : null });
      }
      if (path === "/api/runes/recommended") {
        // [] when not in champ select or League has nothing to suggest: that's not an error for the phone.
        return sendJson(res, 200, (await deps.loadout.recommendedRunes()) ?? []);
      }
      if (path === "/api/friends") {
        const http = deps.getLcu();
        const list = http ? await listFriends(http, deps.store.handles) : null;
        return list ? sendJson(res, 200, list) : sendError(res, 503, "friendsUnreadable");
      }
      if (path === "/api/queues") {
        const http = deps.getLcu();
        const list = http ? await listQueues(http) : null;
        return list ? sendJson(res, 200, list) : sendError(res, 503, "modesUnreadable");
      }
      const image = /^\/api\/(spell|skin|style|perk|item|profile)s\/(\d{1,9})\/image$/.exec(path);
      if (image) {
        const img = await deps.loadout.image(image[1] as ImageKind, Number(image[2]));
        if (!img) return sendError(res, 404, "no image");
        res.writeHead(200, { "Content-Type": img.type, "Content-Length": img.body.length, "Cache-Control": "private, max-age=3600" });
        res.end(img.body);
        return;
      }
      const icon = /^\/api\/champions\/(\d{1,7})\/icon$/.exec(path);
      if (icon) {
        const png = await deps.champions.icon(Number(icon[1]));
        if (!png) return sendError(res, 404, "no icon");
        res.writeHead(200, { "Content-Type": "image/png", "Content-Length": png.length, "Cache-Control": "private, max-age=3600" });
        res.end(png);
        return;
      }
      return sendError(res, 404, "not found");
    }

    if (req.method === "POST" && path === "/api/settings/auto-accept") {
      const body = (await readJsonBody(req)) as { on?: unknown } | undefined;
      const keys = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body) : [];
      if (keys.length !== 1 || keys[0] !== "on" || typeof body?.on !== "boolean") return sendError(res, 400, "on must be true or false");
      if (!deps.setAutoAccept) return sendError(res, 404, "not found");
      deps.setAutoAccept(body.on);
      res.writeHead(204, { "Cache-Control": "no-store" });
      res.end();
      return;
    }

    if (req.method === "POST" && path === "/api/settings/auto-lock") {
      const body = (await readJsonBody(req)) as Record<string, unknown> | undefined;
      const keys = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body).sort().join(",") : "";
      if (keys !== "ban,pick" || typeof body?.pick !== "boolean" || typeof body.ban !== "boolean") return sendError(res, 400, null, "pick and ban must be true or false");
      if (!deps.setAutoLock) return sendError(res, 404, "not found");
      deps.setAutoLock({ pick: body.pick, ban: body.ban });
      res.writeHead(204, { "Cache-Control": "no-store" });
      res.end();
      return;
    }

    if (req.method === "POST" && path === "/api/settings/auto-lock/skip") {
      const body = (await readJsonBody(req)) as { skip?: unknown } | undefined;
      const keys = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body) : [];
      if (keys.length !== 1 || keys[0] !== "skip" || typeof body?.skip !== "boolean") return sendError(res, 400, null, "skip must be true or false");
      if (!deps.skipAutoLock) return sendError(res, 404, "not found");
      deps.skipAutoLock(body.skip);
      res.writeHead(204, { "Cache-Control": "no-store" });
      res.end();
      return;
    }

    if (req.method === "POST" && path === "/api/settings/prepicks") {
      const body = (await readJsonBody(req)) as Record<string, unknown> | undefined;
      const keys = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body).sort().join(",") : "";
      if (keys !== "bans,pickBans,picks,role" || !isPrepickRole(body?.role)) return sendError(res, 400, "Send role, picks, pickBans and bans");
      const list = cleanPrepickList(body);
      if (typeof list === "string") return sendError(res, 400, list);
      if ("text" in list) return sendError(res, 400, null, list.text);
      if (!deps.setPrepicks) return sendError(res, 404, "not found");
      deps.setPrepicks(body.role, list);
      res.writeHead(204, { "Cache-Control": "no-store" });
      res.end();
      return;
    }

    if (req.method === "POST") {
      const name = path.slice("/api/".length);
      if (!isActionName(name)) return sendError(res, 404, "not found");
      const body = await readJsonBody(req);
      try {
        await runAction(name, body, {
          http: deps.getLcu(),
          lists: () => deps.store.championLists(),
          playable: () => deps.store.playableChampions(),
          knownChampions: () => deps.champions.list(),
          loadout: deps.loadout,
          handles: deps.store.handles,
        });
      } catch (e) {
        if (e instanceof ActionError) {
          log.info(`Action ${name} rejected: ${e.message}`);
          return sendError(res, e.status, e.msg, e.message);
        }
        throw e;
      }
      log.info(`Action ${name} ok`);
      if (name === "chat/send") deps.store.chat.refreshSoon(); // show the sent message right away
      // League may announce only the new current page, not the edit or the deletion (see store.ts).
      if (name === "runes/save" || name === "runes/delete" || name === "runes/recommended") deps.store.refreshRunePages();
      res.writeHead(204, { "Cache-Control": "no-store" });
      res.end();
      return;
    }

    return sendError(res, 405, "method not allowed");
  }

  // Rejections are logged (once a minute per reason+source) so connection problems can be diagnosed.
  const lastRejectLog = new Map<string, number>();
  const logReject = (key: string, message: string) => {
    const now = Date.now();
    if ((lastRejectLog.get(key) ?? 0) > now - 60_000) return;
    if (lastRejectLog.size > 200) lastRejectLog.clear();
    lastRejectLog.set(key, now);
    log.warn(message);
  };
  const seenIps = new Set<string>();

  return async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const ip = normalizeRemote(req.socket.remoteAddress);
    if (!isPrivateIPv4(ip)) {
      logReject(`ip:${ip}`, `Refused request from ${ip || "unknown"}: not a private LAN address`);
      res.writeHead(403).end();
      return;
    }
    // DNS-rebinding guard: only answer requests addressed to our exact LAN ip:port.
    // 403, not 421: browsers automatically retry 421 and end in ERR_TOO_MANY_RETRIES.
    if (req.headers.host !== host) {
      const shown = String(req.headers.host ?? "(none)").slice(0, 80).replace(/[^\x20-\x7e]/g, "?");
      logReject(`host:${ip}:${shown}`, `Refused request from ${ip}: it was addressed to "${shown}", expected "${host}"`);
      res.writeHead(403, { "Content-Type": "text/plain" }).end(`Open http://${host}/ instead.`);
      return;
    }
    if (!seenIps.has(ip) && seenIps.size < 100) {
      seenIps.add(ip);
      log.info(`Phone/browser connected from ${ip}`);
    }
    securityHeaders(res, host);

    let pathname: string;
    try {
      pathname = new URL(req.url ?? "/", `http://${host}`).pathname;
    } catch {
      return sendError(res, 400, "bad url");
    }

    try {
      if (pathname.startsWith("/api/")) return await api(req, res, pathname, ip);

      if (req.method !== "GET" && req.method !== "HEAD") return sendError(res, 405, "method not allowed");
      const file = deps.staticFiles.get(pathname === "/" ? "/index.html" : pathname);
      if (!file) {
        res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
        return;
      }
      res.writeHead(200, {
        "Content-Type": file.contentType,
        "Content-Length": file.body.length,
        "Cache-Control": file.immutable ? "public, max-age=31536000, immutable" : "no-cache",
      });
      res.end(req.method === "HEAD" ? undefined : file.body);
    } catch (e) {
      if (e instanceof HttpError) {
        if (e.status === 413) res.setHeader("Connection", "close");
        return sendError(res, e.status, e.message);
      }
      log.error(`request failed: ${(e as Error).message}`);
      if (!res.headersSent) sendError(res, 500, "internal error");
    }
  };
}

export function createHttpServer(deps: ServerDeps): http.Server {
  const handler = createRequestHandler(deps);
  const server = http.createServer((req, res) => void handler(req, res));
  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;
  server.maxHeadersCount = 40;

  // Diagnostics: log the first raw connection per address, and explain malformed
  // requests (most often a browser trying https:// on this plain-http server).
  const seen = new Set<string>();
  server.on("connection", (socket) => {
    const ip = normalizeRemote(socket.remoteAddress);
    if (seen.has(ip) || seen.size > 100) return;
    seen.add(ip);
    log.info(`Incoming connection from ${ip}`);
  });
  server.on("clientError", (err: NodeJS.ErrnoException, socket) => {
    const ip = normalizeRemote((socket as import("node:net").Socket).remoteAddress);
    const raw = (err as { rawPacket?: Buffer }).rawPacket;
    const tls = raw?.[0] === 0x16;
    log.warn(
      tls
        ? `${ip} tried to connect with https://. Use http://${deps.host}:${deps.port} (plain http) on the phone.`
        : `Malformed request from ${ip}: ${err.code ?? err.message}`,
    );
    // A timeout is a 408, not a 400 (the phone would show "Request failed (400)" for it).
    const status = err.code === "ERR_HTTP_REQUEST_TIMEOUT" ? "408 Request Timeout" : "400 Bad Request";
    if (socket.writable) socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    else socket.destroy();
  });
  return server;
}
