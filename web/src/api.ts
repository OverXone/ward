/**
 * Talks to the connector: token storage, pairing, the state websocket,
 * whitelisted actions and champion icons.
 */

import type {
  ApiError,
  ChampionSummary,
  FriendOption,
  PhoneState,
  QueueOption,
  RecommendedRunes,
  RuneStyleOption,
  ServerMessage,
  SkinOption,
  SpellOption,
} from "@shared/phone-api";
import type { RuneTree } from "@shared/runes";
import { t, tMsg } from "./i18n";

// The key this phone got when it paired. The PC remembers it, so it keeps working after Ward restarts.
const TOKEN_KEY = "ward.key";
const OLD_TOKEN_KEY = "lolc.token"; // per-launch session token from before phones were remembered

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // private mode etc.: token then lives only in memory for this page
  }
}

let token: string | null = null;

/**
 * Loads the saved key and returns the QR ticket if this page was opened from the Ward QR code
 * (`/#p=<ticket>`). The ticket is removed from the address bar right away.
 */
export function initToken(): { token: string | null; ticket: string | null } {
  safeSet(OLD_TOKEN_KEY, null);
  token = safeGet(TOKEN_KEY);
  const m = /^#p=([A-Za-z0-9_-]{43})$/.exec(location.hash);
  if (location.hash || location.search) history.replaceState(null, "", location.pathname);
  return { token, ticket: m?.[1] ?? null };
}

export function hasToken(): boolean {
  return !!token;
}

export function forgetToken(): void {
  token = null;
  safeSet(TOKEN_KEY, null);
}

export class UnauthorizedError extends Error {}

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as ApiError;
    if (body?.code) return tMsg({ code: body.code, params: body.params });
    if (body?.error) return body.error;
  } catch {
    // ignore
  }
  return t("requestFailed", { status: res.status });
}

/** Trades a typed code or the QR ticket for this phone's own key. Sends the old key along so the PC replaces it. */
export async function pair(secret: { code: string } | { ticket: string }): Promise<void> {
  const res = await fetch("/api/pair", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...secret, previous: token ?? undefined }),
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  const body = (await res.json()) as { token?: string };
  if (!body.token) throw new Error(t("pairingFailed"));
  token = body.token;
  safeSet(TOKEN_KEY, body.token);
}

/** Asks the PC to forget this phone, then drops the key here (even if the PC can't be reached). */
export async function unpair(): Promise<void> {
  try {
    await authed("/api/forget", { method: "POST" });
  } catch {
    // offline or already forgotten: forgetting locally is what matters
  }
  forgetToken();
}

async function authed(path: string, init: RequestInit = {}): Promise<Response> {
  if (!token) throw new UnauthorizedError();
  const res = await fetch(path, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (res.status === 401) throw new UnauthorizedError();
  return res;
}

export type ActionName =
  | "ready-check/accept"
  | "ready-check/decline"
  | "queue/start"
  | "queue/cancel"
  | "champ-select/hover"
  | "champ-select/lock"
  | "champ-select/spells"
  | "champ-select/skin"
  | "champ-select/bench"
  | "champ-select/reroll"
  | "champ-select/swap/accept"
  | "champ-select/swap/decline"
  | "champ-select/swap/request"
  | "champ-select/swap/cancel"
  | "runes/select"
  | "runes/recommended"
  | "runes/save"
  | "runes/delete"
  | "invitations/accept"
  | "invitations/decline"
  | "lobby/invite"
  | "lobby/leave"
  | "lobby/kick"
  | "lobby/promote"
  | "lobby/mode"
  | "lobby/roles"
  | "lobby/play-again"
  | "honor/player"
  | "chat/send"
  | "settings/auto-accept"
  | "settings/auto-lock"
  | "settings/auto-lock/skip"
  | "settings/prepicks";

export async function action(name: ActionName, body?: Record<string, unknown>): Promise<void> {
  const res = await authed(`/api/${name}`, {
    method: "POST",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(await errorMessage(res));
}

async function getJson<T>(path: string): Promise<T> {
  const res = await authed(path);
  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as T;
}

export const fetchChampions = () => getJson<ChampionSummary[]>("/api/champions");
export const fetchSpells = () => getJson<SpellOption[]>("/api/spells");
export const fetchSkins = () => getJson<SkinOption[]>("/api/skins");

let styles: Promise<RuneStyleOption[]> | null = null;
/** Rune paths rarely change: fetched once per page load (retried after a failure). */
export function fetchRuneStyles(): Promise<RuneStyleOption[]> {
  styles ??= getJson<RuneStyleOption[]>("/api/runes/styles").catch((e) => {
    styles = null;
    throw e;
  });
  return styles;
}

let runeTree: Promise<RuneTree> | null = null;
/** Every path, row and rune for the rune editor: fetched once per page load (retried after a failure). */
export function fetchRuneTree(): Promise<RuneTree> {
  runeTree ??= getJson<RuneTree>("/api/runes/tree").catch((e) => {
    runeTree = null;
    throw e;
  });
  return runeTree;
}

/** Whether League has room for one more rune page (null = it didn't say). */
export const fetchRuneInventory = () => getJson<{ canAddPage: boolean | null }>("/api/runes/inventory");
export const fetchRecommendedRunes = () => getJson<RecommendedRunes[]>("/api/runes/recommended");
export const fetchFriends = () => getJson<FriendOption[]>("/api/friends");
export const fetchQueues = () => getJson<QueueOption[]>("/api/queues");

// ---------- images: fetched with the auth header, kept as blob: URLs ----------

const iconUrls = new Map<string, Promise<string | null>>();
const queue: (() => void)[] = [];
let inFlight = 0;
const MAX_PARALLEL = 6;

function runQueued<T>(job: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = () => {
      inFlight++;
      job()
        .then(resolve, reject)
        .finally(() => {
          inFlight--;
          queue.shift()?.();
        });
    };
    if (inFlight < MAX_PARALLEL) start();
    else queue.push(start);
  });
}

export type ImageKind = "champion" | "spell" | "skin" | "style" | "perk" | "item" | "profile";
const IMAGE_PATHS: Record<ImageKind, (id: number) => string> = {
  champion: (id) => `/api/champions/${id}/icon`,
  spell: (id) => `/api/spells/${id}/image`,
  skin: (id) => `/api/skins/${id}/image`,
  style: (id) => `/api/styles/${id}/image`,
  perk: (id) => `/api/perks/${id}/image`,
  item: (id) => `/api/items/${id}/image`,
  profile: (id) => `/api/profiles/${id}/image`,
};

export function iconUrl(id: number, kind: ImageKind = "champion"): Promise<string | null> {
  if (!(id > 0)) return Promise.resolve(null);
  const key = `${kind}:${id}`;
  let p = iconUrls.get(key);
  if (!p) {
    p = runQueued(async () => {
      try {
        const res = await authed(IMAGE_PATHS[kind](id));
        if (!res.ok) return null;
        return URL.createObjectURL(await res.blob());
      } catch {
        return null;
      }
    });
    p.then((url) => {
      if (!url) iconUrls.delete(key); // retry later (e.g. client was reconnecting)
    });
    iconUrls.set(key, p);
  }
  return p;
}

// ---------- state websocket ----------

export type SocketStatus = "connecting" | "open" | "closed";

export interface SocketHandlers {
  onState(state: PhoneState): void;
  onStatus(status: SocketStatus): void;
  onUnauthorized(): void;
}

export function connectSocket(h: SocketHandlers): { reconnectNow(): void; close(): void } {
  let ws: WebSocket | null = null;
  let retry: number | undefined;
  let delay = 500;
  let stopped = false;

  const open = () => {
    if (stopped || !token) return;
    clearTimeout(retry);
    h.onStatus("connecting");
    const socket = new WebSocket(`ws://${location.host}/ws`);
    ws = socket;
    socket.onopen = () => socket.send(JSON.stringify({ type: "auth", token }));
    socket.onmessage = (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      if (msg.type === "state") {
        delay = 500;
        h.onStatus("open");
        h.onState(msg.state);
      }
    };
    socket.onclose = (ev) => {
      if (ws !== socket) return;
      ws = null;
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

  // Phones suspend background tabs; reconnect right away when we come back.
  const onVisible = () => {
    if (document.visibilityState === "visible" && (!ws || ws.readyState > WebSocket.OPEN)) {
      delay = 500;
      open();
    }
  };
  document.addEventListener("visibilitychange", onVisible);

  open();
  return {
    reconnectNow() {
      delay = 500;
      ws?.close();
      if (!ws) open();
    },
    close() {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      clearTimeout(retry);
      ws?.close();
    },
  };
}
