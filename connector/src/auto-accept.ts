/**
 * Optional auto-accept for ready checks, switched on and off from the phone.
 *
 * It only accepts while at least one phone is connected, so a match is never accepted for
 * someone who walked away from both the PC and the phone. It waits a moment first, so the phone
 * still buzzes and Decline still works. The setting is saved in %APPDATA%\Ward\settings.json.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { log } from "./log";
import type { PhoneState } from "./shared/phone-api";
import type { Store } from "./state/store";

export const AUTO_ACCEPT_DELAY_MS = 2000;

export interface AutoAcceptOptions {
  /** null keeps the setting in memory only (tests). */
  file: string | null;
  store: Store;
  /** How many phones have the page open right now. */
  phonesOnline: () => number;
  /** Accepts the ready check (re-checks it with League first). */
  accept: () => Promise<void>;
  delayMs?: number;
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
  /** This ready check was already accepted (or tried). */
  private done = false;
  private skipLogged = false;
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
    this.save();
    log.info(on ? "Auto-accept is on (while a phone is connected)" : "Auto-accept is off");
    this.opts.store.setAutoAccept(on);
    this.check(this.opts.store.state);
  }

  close(): void {
    this.cancel();
    this.opts.store.off("change", this.onChange);
  }

  private save(): void {
    const file = this.opts.file;
    if (!file) return;
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify({ version: 1, autoAccept: this.on }), { mode: 0o600 });
      renameSync(tmp, file);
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

  private check(s: PhoneState): void {
    if (!AutoAccept.waiting(s)) {
      // Answered (on the phone or the PC) or over: ready for the next one.
      this.cancel();
      this.done = false;
      this.skipLogged = false;
      return;
    }
    if (!this.on) return this.cancel();
    if (this.timer || this.done) return;
    if (this.opts.phonesOnline() === 0) {
      // Checked again on the next state change, so a phone that reconnects in time still counts.
      if (!this.skipLogged) log.info("Match found, but no phone is connected, so it isn't auto-accepted");
      this.skipLogged = true;
      return;
    }
    this.timer = setTimeout(() => void this.fire(), this.opts.delayMs ?? AUTO_ACCEPT_DELAY_MS);
    this.timer.unref?.();
  }

  private async fire(): Promise<void> {
    this.timer = null;
    if (!this.on || !AutoAccept.waiting(this.opts.store.state) || this.opts.phonesOnline() === 0) return;
    this.done = true;
    try {
      await this.opts.accept();
      log.info("Match auto-accepted");
    } catch (e) {
      log.warn(`Couldn't auto-accept the match: ${(e as Error).message}`);
    }
  }
}
