/**
 * When Ward.exe updates itself (update.ts is how): at the start, in the background while phones
 * already connect, and when I click Update. The restart waits until no queue or game would notice.
 */

import { rmSync } from "node:fs";
import path from "node:path";
import { log } from "./log";
import { checkForUpdate, downloadUpdate, swapInPlace, type UpdateManifest } from "./update";

export const RELEASES_URL = "https://github.com/OverXone/ward/releases/latest";
const UPDATE_CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const IDLE_POLL_MS = 5000;

/** Phases in which Ward doesn't restart by itself: from the queue to the end-of-game screen. */
const BUSY_PHASES: ReadonlySet<string> = new Set([
  "Matchmaking",
  "CheckedIntoTournament",
  "ReadyCheck",
  "ChampSelect",
  "GameStart",
  "InProgress",
  "Reconnect",
  "WaitingForStats",
  "PreEndOfGame",
  "EndOfGame",
]);

/** Somewhere to print: a console, or the Ward window. */
export interface Out {
  plain(text: string, raw?: boolean): void;
}

export interface UpdaterOptions {
  current: string;
  /** The running Ward.exe, or null when run from source (which never updates itself). */
  exe: string | null;
  /** League's current phase, null when it isn't known. */
  phase: () => string | null;
  onAvailable: (version: string) => void;
  /** Just before the restart. */
  stop: () => void;
  /** Starts the new Ward and exits this one. False if it can't. */
  restart: (version: string) => boolean;
  /** Updated, but it has to be started by hand. */
  onCantRestart: (message: string) => void;
  // Tests:
  check?: typeof checkForUpdate;
  download?: typeof downloadUpdate;
  swap?: typeof swapInPlace;
  idlePollMs?: number;
}

const mb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

export class Updater {
  private available: UpdateManifest | null = null;
  private updating = false;
  /** I asked for the update myself: don't wait for the end of the game. */
  private hurry = false;
  private ended = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly opts: UpdaterOptions) {}

  /** Ward is quitting: a download still running is dropped. */
  end(): void {
    this.ended = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Looks for a new release now and then, and says so once. */
  watch(): void {
    this.timer ??= setInterval(() => void this.checkNow(), UPDATE_CHECK_EVERY_MS);
    this.timer.unref();
  }

  private async checkNow(): Promise<void> {
    if (this.updating) return;
    const result = await this.check();
    if (result.kind !== "update" || this.updating || result.manifest.version === this.available?.version) return;
    this.available = result.manifest;
    log.plain(
      `\n  Ward ${this.available.version} is available. Type "update" to install it and restart (phones reconnect by themselves).\n`,
    );
    this.opts.onAvailable(this.available.version);
  }

  private check() {
    return (this.opts.check ?? checkForUpdate)({ current: this.opts.current });
  }

  /** The check when Ward starts: a newer version installs by itself, without holding anything up. */
  async atStart(): Promise<void> {
    if (this.updating || !this.opts.exe) return;
    this.updating = true;
    try {
      log.info("Checking for updates...");
      const result = await this.check();
      if (result.kind === "error") log.info(`Couldn't check for updates (${result.message}).`);
      if (result.kind !== "update" || this.ended) return;
      this.available = result.manifest;
      await this.install(result.manifest);
    } finally {
      this.updating = false;
      this.hurry = false;
    }
  }

  /** "update" typed, or Update clicked. */
  async now(out: Out): Promise<void> {
    if (!this.opts.exe) return out.plain("\n  Updating only works in Ward.exe. From source, use git pull.\n");
    this.hurry = true; // also hurries an update that's already on its way
    if (this.updating) return;
    this.updating = true;
    try {
      if (!this.available) {
        out.plain("");
        const result = await this.check();
        if (result.kind === "error") return out.plain(`  Couldn't check for updates (${result.message}).\n`);
        if (result.kind === "current") return out.plain(`  Ward ${this.opts.current} is the latest version.\n`);
        this.available = result.manifest;
      }
      log.plain("");
      await this.install(this.available);
      log.plain("");
    } finally {
      this.updating = false;
      this.hurry = false;
    }
  }

  /**
   * Downloads the release's exe, puts it in place of this one and restarts. If anything before the
   * swap fails, Ward.exe is untouched and Ward carries on.
   */
  private async install(manifest: UpdateManifest): Promise<void> {
    const { current } = this.opts;
    const exe = this.opts.exe!;
    const next = `${exe}.new`;
    log.plain(`  Downloading Ward ${manifest.version} (${mb(manifest.size)})...`);
    try {
      await (this.opts.download ?? downloadUpdate)({ manifest, dest: next, current });
    } catch (e) {
      log.plain(`  The update didn't download (${(e as Error).message}). Carrying on with ${current}.`);
      if (!this.ended) this.opts.onAvailable(manifest.version); // so it can be tried again
      return;
    }
    await this.untilIdle(manifest.version);
    if (this.ended) return;
    try {
      (this.opts.swap ?? swapInPlace)(exe, next);
    } catch (e) {
      rmSync(next, { force: true });
      log.plain(`  Couldn't replace ${path.basename(exe)} (${(e as Error).message}).`);
      log.plain(`  Carrying on with ${current}. To update, download Ward ${manifest.version} from ${RELEASES_URL}`);
      return;
    }
    this.end();
    this.opts.stop();
    if (this.opts.restart(manifest.version)) return;
    // Only when an argument can't be passed on safely.
    this.opts.onCantRestart(`Updated to Ward ${manifest.version}. Start ${path.basename(exe)} again (with the same options).`);
  }

  private async untilIdle(version: string): Promise<void> {
    const wait = () => !this.ended && !this.hurry && BUSY_PHASES.has(this.opts.phase() ?? "");
    if (!wait()) return;
    log.info(`Ward ${version} is ready. It installs after your game, or when you click Update.`);
    this.opts.onAvailable(version);
    while (wait()) await new Promise((r) => setTimeout(r, this.opts.idlePollMs ?? IDLE_POLL_MS));
  }
}
