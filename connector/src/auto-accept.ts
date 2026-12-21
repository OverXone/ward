/**
 * Optional auto-accept for ready checks, switched on and off from the phone.
 *
 * It only accepts if a phone had Ward open at some point during this queue, and in the last
 * PHONE_SEEN_MS, so a match is never accepted for someone who walked away from both the PC and
 * the phone. The phone doesn't have to be connected right now: phones close the page's connection
 * as soon as the browser goes to the background (another app, screen off), which is exactly when
 * someone waiting for a match is doing something else on their phone.
 *
 * It waits a moment first, so the phone still buzzes and Decline still works. The setting is
 * saved in %APPDATA%\Ward\settings.json.
 */

import { readFileSync } from "node:fs";
import { writeJsonFile } from "./files";
import { log } from "./log";
import type { PhoneState } from "./shared/phone-api";
import type { Store } from "./state/store";

export const AUTO_ACCEPT_DELAY_MS = 2000;
/** After a try that failed (League slow to answer, say), how long until the next one. */
export const RETRY_MS = 1000;
/** A ready check lasts about 12 s. */
const MAX_TRIES = 10;
/** How long ago a phone may have last been connected and still count. */
export const PHONE_SEEN_MS = 15 * 60_000;
/** After a dodge, how long a stop in the lobby may last and the next search still be the same queue. */
export const DODGE_GRACE_MS = 30_000;

export interface AutoAcceptOptions {
  /** null keeps the setting in memory only (tests). */
  file: string | null;
  store: Store;
  /** When a phone last had the page open: now while one does, null if never. */
  phoneLastSeen: () => number | null;
  /** Accepts the ready check (re-checks it with League first). */
  accept: () => Promise<void>;
  delayMs?: number;
  now?: () => number;
}

function readSetting(file: string | null): boolean {
  if (!file) return false;
  try {
    const j = JSON.parse(readFileSync(file, "utf8")) as { autoAccept?: unknown };
    return j.autoAccept === true;
  } catch {
    return false; // no file yet, or unreadable: off
  }
}

export class AutoAccept {
  private on: boolean;
  private timer: NodeJS.Timeout | null = null;
  /** This ready check was already accepted (or is being tried). */
  private done = false;
  /** Goes up when a ready check is over, so tries for an old one stop. */
  private round = 0;
  private skipLogged = false;
  /** When this queue started (first seen queueing or with a match found), null outside a queue. */
  private queueStart: number | null = null;
  /** The last queueing phase seen was champ select. */
  private inChampSelect = false;
  /** When champ select ended without a game (a dodge), null otherwise. */
  private dodgedAt: number | null = null;
  private readonly onChange = (s: PhoneState) => this.check(s);

  constructor(private readonly opts: AutoAcceptOptions) {
    this.on = readSetting(opts.file);
    opts.store.setAutoAccept(this.on);
    opts.store.on("change", this.onChange);
  }

  get enabled(): boolean {
    return this.on;
  }

  set(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.done = false;
    this.round++;
    this.save();
    log.info(on ? "Auto-accept is on (when a phone had Ward open during the queue)" : "Auto-accept is off");
    this.opts.store.setAutoAccept(on);
    this.check(this.opts.store.state);
  }

  close(): void {
    this.round++;
    this.cancel();
    this.opts.store.off("change", this.onChange);
  }

  private save(): void {
    const file = this.opts.file;
    if (!file) return;
    try {
      writeJsonFile(file, { version: 1, autoAccept: this.on });
    } catch (e) {
      log.warn(`Couldn't save the auto-accept setting: ${(e as Error).message}`);
    }
  }

  private cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private static waiting(s: PhoneState): boolean {
    return s.readyCheck?.state === "InProgress" && s.readyCheck.playerResponse === "None";
  }

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  /**
   * A match that pops again after someone else declined is still the same queue, and so is one
   * after someone dodged champ select: League sends everyone else back to the queue, sometimes
   * through the lobby for a moment.
   */
  private trackQueue(s: PhoneState): void {
    const now = this.now();
    const inChampSelect = s.phase === "ChampSelect";
    const queueing = s.phase === "Matchmaking" || s.phase === "ReadyCheck" || inChampSelect || AutoAccept.waiting(s);
    if (queueing) {
      if (this.dodgedAt !== null && now - this.dodgedAt > DODGE_GRACE_MS) this.queueStart = null;
      this.dodgedAt = null;
      this.queueStart ??= now;
      this.inChampSelect = inChampSelect;
      return;
    }
    if (this.inChampSelect && (s.phase === "Lobby" || s.phase === "None")) {
      this.dodgedAt ??= now; // champ select ended without a game: the queue may carry on
      return;
    }
    this.queueStart = null;
    this.dodgedAt = null;
    this.inChampSelect = false;
  }

  /** A phone had Ward open during this queue, recently enough. */
  private phoneAround(): boolean {
    const seen = this.opts.phoneLastSeen();
    if (seen === null || this.queueStart === null) return false;
    return seen >= this.queueStart && this.now() - seen <= PHONE_SEEN_MS;
  }

  private check(s: PhoneState): void {
    this.trackQueue(s);
    if (!AutoAccept.waiting(s)) {
      // Answered (on the phone or the PC) or over: ready for the next one.
      this.cancel();
      if (this.done) this.round++;
      this.done = false;
      this.skipLogged = false;
      return;
    }
    if (!this.on) return this.cancel();
    if (this.timer || this.done) return;
    if (!this.phoneAround()) {
      // Checked again on the next state change, so a phone that reconnects in time still counts.
      if (!this.skipLogged) log.info("Match found, but no phone had Ward open during this queue, so it isn't auto-accepted");
      this.skipLogged = true;
      return;
    }
    this.timer = setTimeout(() => void this.fire(), this.opts.delayMs ?? AUTO_ACCEPT_DELAY_MS);
    this.timer.unref?.();
  }

  private async fire(): Promise<void> {
    this.timer = null;
    if (!this.on || !AutoAccept.waiting(this.opts.store.state) || !this.phoneAround()) return;
    this.done = true;
    const round = this.round;
    for (let tries = 1; ; tries++) {
      try {
        await this.opts.accept();
        log.info("Match auto-accepted");
        return;
      } catch (e) {
        if (round !== this.round) return; // answered or over meanwhile
        log.warn(`Couldn't auto-accept the match: ${(e as Error).message}${tries < MAX_TRIES ? " Trying again." : ""}`);
      }
      if (tries >= MAX_TRIES) return;
      await new Promise((r) => setTimeout(r, RETRY_MS));
      if (round !== this.round) return;
    }
  }
}
