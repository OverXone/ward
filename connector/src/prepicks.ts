/**
 * Pre-picks and pre-bans: champions I choose per role in the lobby, which Ward hovers for me in
 * champ select. Locking in stays my tap (or my click on the PC), unless I turn on auto-lock.
 *
 * - During planning, the first available pre-pick for my assigned role becomes my pick intent.
 * - When it's my turn to ban, the first available ban for the champion I intend to play is
 *   hovered (each pick has its own bans), then the role's own bans.
 * - When it's my turn to pick and nothing is hovered (or a champion Ward hovered got banned or
 *   taken meanwhile), the first available pre-pick is hovered.
 *
 * Anything I hover myself, on the phone or the PC, is left alone. Champions a teammate is
 * showing or has locked are skipped, so Ward never bans or takes their pick. With no assigned
 * role (blind pick), the ANY list is used; it's also tried after the role's own list.
 *
 * Auto-lock (picks and bans switched apart, off by default): when my turn has
 * AUTO_LOCK_BEFORE_MS left and what's hovered is still what Ward hovered, Ward locks it in. Until
 * then I can change it; a champion I hover myself is never locked for me. It can be turned off
 * for one champ select from the phone. Each action is tried once; if League refuses, it's my tap.
 *
 * Saved in %APPDATA%\Ward\prepicks.json.
 */

import type { MsgCode } from "./shared/messages";
import { readFileSync } from "node:fs";
import { writeJsonFile } from "./files";
import { log } from "./log";
import {
  AUTO_LOCK_BEFORE_MS,
  MAX_PREPICKS,
  PREPICK_ROLES,
  type AutoLockSetting,
  type PrepickList,
  type PrepickRole,
  type Prepicks,
} from "./shared/phone-api";
import {
  bannedChampions,
  findHoverTarget,
  findMyActiveAction,
  findMyFirstPendingPick,
  lockedChampions,
  timeLeftMs,
  type LcuAction,
  type LcuSession,
} from "./state/champ-select";
import type { Store } from "./state/store";

export const emptyPrepicks = (): Prepicks =>
  Object.fromEntries(PREPICK_ROLES.map((r) => [r, { picks: [], pickBans: [], bans: [] }])) as unknown as Prepicks;

const isChampionId = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0 && (n as number) < 100_000;

/** A role's list from the phone or the file: up to MAX_PREPICKS distinct ids each, or null if malformed. */
export function cleanList(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_PREPICKS || !raw.every(isChampionId)) return null;
  return new Set(raw).size === raw.length ? [...raw] : null;
}

/**
 * One role's lists from the phone: picks, each pick's bans and the role's bans. Returns why
 * not when malformed. A pick's bans can't include that pick; the role's bans can't include any.
 */
export function cleanPrepickList(raw: { picks?: unknown; pickBans?: unknown; bans?: unknown }): PrepickList | MsgCode | { text: string } {
  const picks = cleanList(raw.picks);
  const bans = cleanList(raw.bans);
  if (!picks || !bans || !Array.isArray(raw.pickBans)) return "prepickLimit";
  if (raw.pickBans.length !== picks.length) return { text: "Send one ban list per pick" };
  const pickBans: number[][] = [];
  for (const [i, list] of raw.pickBans.entries()) {
    const clean = cleanList(list);
    if (!clean) return "prepickLimit";
    if (clean.includes(picks[i]!)) return "prepickOwnBan";
    pickBans.push(clean);
  }
  if (picks.some((id) => bans.includes(id))) return "prepickBoth";
  return { picks, pickBans, bans };
}

export function isPrepickRole(v: unknown): v is PrepickRole {
  return typeof v === "string" && (PREPICK_ROLES as readonly string[]).includes(v);
}

function readFile(file: string | null): { lists: Prepicks; autoLock: AutoLockSetting } {
  const out = emptyPrepicks();
  const autoLock = { pick: false, ban: false };
  if (!file) return { lists: out, autoLock };
  try {
    const j = JSON.parse(readFileSync(file, "utf8")) as {
      roles?: Record<string, { picks?: unknown; pickBans?: unknown; bans?: unknown }>;
      autoLock?: { pick?: unknown; ban?: unknown };
    };
    autoLock.pick = j.autoLock?.pick === true;
    autoLock.ban = j.autoLock?.ban === true;
    for (const role of PREPICK_ROLES) {
      const r = j.roles?.[role];
      const picks = cleanList(r?.picks) ?? [];
      // Files from before per-pick bans have none: each pick starts with an empty list.
      const saved = Array.isArray(r?.pickBans) ? r.pickBans : [];
      const pickBans = picks.map((id, i) => (cleanList(saved[i]) ?? []).filter((b) => b !== id));
      out[role] = { picks, pickBans, bans: cleanList(r?.bans) ?? [] };
    }
  } catch {
    // no file yet, or unreadable: nothing set
  }
  return { lists: out, autoLock };
}

/** My assigned role in this champ select, as a pre-pick role (ANY when there's none). */
export function roleOf(session: LcuSession): PrepickRole {
  const me = session.myTeam?.find((m) => m.cellId === session.localPlayerCellId);
  const pos = typeof me?.assignedPosition === "string" ? me.assignedPosition.toUpperCase() : "";
  return isPrepickRole(pos) && pos !== "ANY" ? pos : "ANY";
}

/** The champion I'm showing or intend to play. */
function myChampions(session: LcuSession): number[] {
  const me = session.myTeam?.find((m) => m.cellId === session.localPlayerCellId);
  return [me?.championId, me?.championPickIntent].filter(isChampionId);
}

/** The champion I intend to play: my pick intent, or what my pick action shows (0 = none). */
export function myIntent(session: LcuSession): number {
  const me = session.myTeam?.find((m) => m.cellId === session.localPlayerCellId);
  const id = [me?.championPickIntent, me?.championId, findMyFirstPendingPick(session)?.championId].find(isChampionId);
  return id ?? 0;
}

/** The bans I set for a pick, from the role's list or (failing that) ANY's. */
function bansFor(prepicks: Prepicks, role: PrepickRole, championId: number): number[] {
  for (const r of role === "ANY" ? (["ANY"] as const) : [role, "ANY" as const]) {
    const i = prepicks[r].picks.indexOf(championId);
    if (i >= 0) return prepicks[r].pickBans[i] ?? [];
  }
  return [];
}

/** Champions teammates (not me) are showing or have locked: never ban or take these. */
function teammatesChampions(session: LcuSession): Set<number> {
  const ids = new Set<number>();
  for (const m of session.myTeam ?? []) {
    if (m.cellId === session.localPlayerCellId) continue;
    for (const id of [m.championId, m.championPickIntent]) if (isChampionId(id)) ids.add(id);
  }
  return ids;
}

/**
 * The champions to try for this action, best first: the role's list, then ANY's (for a ban,
 * first the bans set for the pick I intend to play). Leaves out what's banned, locked, a
 * teammate's, or (when League's lists are known) not allowed.
 */
export function candidates(
  prepicks: Prepicks,
  session: LcuSession,
  type: "pick" | "ban",
  lists: { pickable: readonly number[]; bannable: readonly number[] },
): number[] {
  const role = roleOf(session);
  const key = type === "pick" ? "picks" : "bans";
  const forPick = type === "ban" ? bansFor(prepicks, role, myIntent(session)) : [];
  const wanted = [...new Set([...forPick, ...prepicks[role][key], ...(role === "ANY" ? [] : prepicks.ANY[key])])];
  const out = new Set([...bannedChampions(session), ...teammatesChampions(session)]);
  if (type === "pick") for (const id of lockedChampions(session)) out.add(id);
  else for (const id of myChampions(session)) out.add(id); // never ban what I'm about to play
  const allowed = type === "pick" ? lists.pickable : lists.bannable;
  return wanted.filter((id) => !out.has(id) && (!allowed.length || allowed.includes(id)));
}

/** Skip modes where nothing is picked from the grid: ARAM-style bench and choose-from-a-few. */
const usesGrid = (s: LcuSession) => !s.isSpectating && !s.benchEnabled && !s.allowSubsetChampionPicks;

export interface PrepickerOptions {
  /** null keeps the lists in memory only (tests). */
  file: string | null;
  store: Store;
  /** Hovers a champion on my current pick or ban (the phone's hover action, with all its checks). */
  hover: (championId: number) => Promise<void>;
  /** Locks in my current pick or ban (the phone's lock action, with all its checks). */
  lock?: (championId: number) => Promise<void>;
  /** Defaults to AUTO_LOCK_BEFORE_MS (tests). */
  lockBeforeMs?: number;
}

const RETRY_MS = 1000;
const MAX_MISSES = 3;
/** The action failed because League didn't answer, not because it refused (see ActionError). */
const NO_ANSWER: ReadonlySet<string> = new Set<MsgCode>(["lcuUnreachable", "lcuNotConnected", "notInChampSelect"]);
const noAnswer = (e: unknown) => NO_ANSWER.has((e as { msg?: { code?: string } | null }).msg?.code ?? "");

export class Prepicker {
  private lists: Prepicks;
  /** Per action and stage: already handled (hovered, or left alone because something was hovered). */
  private handled = new Set<string>();
  /** What Ward itself hovered, per action, so it can replace it if that champion is taken. */
  private ours = new Map<number, number>();
  private busy = false;
  private again = false;
  private autoLock: AutoLockSetting;
  /** Auto-lock turned off for this champ select. */
  private skipped = false;
  private lockTimer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  /** Hovers League didn't answer, per action and stage. */
  private misses = new Map<string, number>();
  /** Actions Ward already tried to lock in (never twice: a refusal leaves it to me). */
  private lockTried = new Set<number>();
  private readonly onChange = () => void this.check();

  constructor(private readonly opts: PrepickerOptions) {
    const saved = readFile(opts.file);
    this.lists = saved.lists;
    this.autoLock = saved.autoLock;
    opts.store.setPrepicks(this.lists);
    this.publishAutoLock(false);
    opts.store.on("change", this.onChange);
  }

  get prepicks(): Prepicks {
    return this.lists;
  }

  get autoLockSetting(): AutoLockSetting {
    return { ...this.autoLock };
  }

  setAutoLock(setting: AutoLockSetting): void {
    this.autoLock = { pick: setting.pick, ban: setting.ban };
    this.save();
    log.info(`Auto-lock: picks ${setting.pick ? "on" : "off"}, bans ${setting.ban ? "on" : "off"}`);
    this.planLock();
  }

  /** Turns auto-lock off (or back on) for the champ select I'm in. Ignored outside one. */
  skipThisGame(skip: boolean): void {
    if (!this.opts.store.session) return;
    this.skipped = skip;
    log.info(skip ? "Auto-lock is off for this game" : "Auto-lock is back on for this game");
    this.planLock();
  }

  set(role: PrepickRole, list: PrepickList): void {
    this.lists = { ...this.lists, [role]: { picks: [...list.picks], pickBans: list.pickBans.map((b) => [...b]), bans: [...list.bans] } };
    this.save();
    this.opts.store.setPrepicks(this.lists);
  }

  close(): void {
    this.cancelLock();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.opts.store.off("change", this.onChange);
  }

  private save(): void {
    const file = this.opts.file;
    if (!file) return;
    try {
      writeJsonFile(file, { version: 1, roles: this.lists, autoLock: this.autoLock });
    } catch (e) {
      log.warn(`Couldn't save pre-picks: ${(e as Error).message}`);
    }
  }

  /** Runs one attempt at a time; a change during an attempt triggers one more check after it. */
  async check(): Promise<void> {
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    try {
      do {
        this.again = false;
        await this.step();
      } while (this.again);
    } finally {
      this.busy = false;
    }
    this.planLock();
  }

  private async step(): Promise<void> {
    const session = this.opts.store.session;
    if (!session) {
      this.handled.clear();
      this.ours.clear();
      this.lockTried.clear();
      this.misses.clear();
      this.skipped = false;
      return;
    }
    if (!usesGrid(session)) return;
    const target = findHoverTarget(session);
    if (!target || (target.type !== "pick" && target.type !== "ban")) return;
    const type = target.type;
    // Not my turn yet: the hover is my pick intent (teammates see it). My turn gets its own try.
    const intent = findMyActiveAction(session)?.id !== target.id;
    const stage = `${target.id}:${intent ? "intent" : "turn"}`;

    const replacing = target.championId > 0 && this.shouldReplace(session, target);
    if (target.championId > 0 && !replacing) {
      this.handled.add(stage); // something is hovered (by me, or Ward's choice still stands)
      return;
    }
    // Once per action and stage, so a hover I clear on purpose isn't put back.
    if (!replacing && this.handled.has(stage)) return;

    const tries = candidates(this.lists, session, type, this.opts.store.championLists());
    this.handled.add(stage);
    if (!tries.length) return;
    for (const id of tries) {
      if (id === target.championId) return;
      try {
        await this.opts.hover(id);
        this.ours.set(target.id, id);
        log.info(`Pre-${type}: hovered champion ${id} (${roleOf(session).toLowerCase()})${intent ? " as your pick intent" : ""}`);
        return;
      } catch (e) {
        log.info(`Pre-${type}: champion ${id} not hovered (${(e as Error).message})`);
        // League didn't answer, which says nothing about this champion: the same one again in a moment.
        if (noAnswer(e) && this.tryAgain(stage)) return;
      }
    }
  }

  /** Lets a stage be tried once more in a moment; false after MAX_MISSES. */
  private tryAgain(stage: string): boolean {
    const n = (this.misses.get(stage) ?? 0) + 1;
    this.misses.set(stage, n);
    if (n > MAX_MISSES) return false;
    this.handled.delete(stage);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => void this.check(), RETRY_MS);
    this.retryTimer.unref?.();
    return true;
  }

  /** Ward's own hover on this action is now banned or taken: try the next one. Mine are never replaced. */
  private shouldReplace(session: LcuSession, action: LcuAction): boolean {
    if (this.ours.get(action.id) !== action.championId) return false;
    const gone = new Set([...bannedChampions(session), ...teammatesChampions(session)]);
    if (action.type === "pick") for (const id of lockedChampions(session)) gone.add(id);
    return gone.has(action.championId);
  }

  /** My current turn, when Ward should lock in what's on it (it hovered that itself, and it's still free). */
  private lockable(): LcuAction | null {
    const session = this.opts.store.session;
    if (!session || !usesGrid(session) || this.skipped || session.timer?.isInfinite) return null;
    const action = findMyActiveAction(session);
    if (!action || (action.type !== "pick" && action.type !== "ban") || !this.autoLock[action.type]) return null;
    if (!(action.championId > 0) || this.ours.get(action.id) !== action.championId) return null;
    if (this.lockTried.has(action.id) || this.shouldReplace(session, action)) return null;
    return action;
  }

  /** (Re)sets the timer that locks in my turn near its end, and tells the phone whether it's set. */
  private planLock(): void {
    this.cancelLock();
    const action = this.lockable();
    if (action) {
      const left = timeLeftMs(this.opts.store.session?.timer);
      const wait = Math.max(0, left - (this.opts.lockBeforeMs ?? AUTO_LOCK_BEFORE_MS));
      this.lockTimer = setTimeout(() => void this.fireLock(action.id, action.championId), wait);
      this.lockTimer.unref?.();
    }
    // Last: telling the store can trigger another check, which plans again from scratch.
    this.publishAutoLock(!!action);
  }

  private cancelLock(): void {
    if (this.lockTimer) clearTimeout(this.lockTimer);
    this.lockTimer = null;
  }

  private async fireLock(actionId: number, championId: number): Promise<void> {
    this.lockTimer = null;
    const action = this.lockable();
    // Checked again: I may have hovered something else, or the turn moved on, since it was set.
    if (!action || action.id !== actionId || action.championId !== championId || !this.opts.lock) return;
    this.lockTried.add(actionId);
    this.publishAutoLock(false);
    try {
      await this.opts.lock(championId);
      log.info(`Auto-lock: ${action.type === "ban" ? "banned" : "locked in"} champion ${championId}`);
    } catch (e) {
      log.warn(`Auto-lock: champion ${championId} not locked (${(e as Error).message})`);
    }
  }

  private publishAutoLock(armed: boolean): void {
    this.opts.store.setAutoLock({ ...this.autoLock, skipped: this.skipped, armed });
  }
}
