/**
 * Ward entry point.
 *
 *   ward                 run the LAN server for the phone
 *   ward --events        test mode: print LCU events, no server
 *
 * Options: --host <lan-ip>  --port <n>  --league-dir <path>  --minimized  --no-update-check  --all  --dump  --help
 *
 * Ward.exe is a Windows app (no console): it runs the phone server and the League connection, and
 * the Ward tray helper (tray/WardTray.cs) draws the tray icon and the Ward window. Starting it again
 * shows the running Ward's window (instance.ts). Run from source, Ward is a plain console program.
 */

import path from "node:path";
import readline from "node:readline";
import * as sea from "node:sea";
import { parseArgs } from "node:util";
import QRCode from "qrcode";
import { runAction } from "./actions";
import { AutoAccept } from "./auto-accept";
import { Champions } from "./champions";
import { CHAT_CONVERSATIONS } from "./chat";
import { runEventsMode } from "./cli/events";
import { connectToInstance, ControlServer } from "./instance";
import { LcuManager } from "./lcu/manager";
import { Loadout } from "./loadout";
import { addSecret, log, setLogSink } from "./log";
import { LogFile } from "./log-file";
import { WATCHED_URIS, Store } from "./state/store";
import { HostKeeper } from "./server/address";
import { staticFiles } from "./server/assets";
import { CODE_TTL_MS, FailureLimiter, formatCode, Pairing } from "./server/auth";
import { defaultDataDir, Devices, type Phone } from "./server/devices";
import { createHttpServer, expectedHost } from "./server/http";
import { lanCandidates } from "./server/net";
import { attachPhoneSocket } from "./server/phone-ws";
import { Prepicker } from "./prepicks";
import { Tray } from "./tray";
import { cleanUpAfterUpdate, JUST_UPDATED_ENV, startInBackground } from "./update";
import { Updater, type Out } from "./updater";
import { VERSION } from "./version";

const DEFAULT_PORT = 47800;
/** After a phone pairs, the window waits this long (so the "paired" line can be read), then hides. */
const HIDE_AFTER_PAIRING_MS = 2500;
/** When a remembered phone connects while the window Ward opened at start is up, it hides after this. */
const HIDE_AFTER_CONNECT_MS = 1500;
/** The window's code is replaced a moment before it stops working. */
const RENEW_CODE_MS = CODE_TTL_MS - 5000;
/** After too many wrong codes the next one takes this long, so guessing on stays hopeless. */
const RENEW_BURNED_MS = 10_000;
/** Started with Windows: how long to wait for the usual network address before taking another. */
const BOOT_GRACE_MS = 30_000;

const HELP = `Ward ${VERSION}: control the League client from your phone (same Wi-Fi).

Usage: ward [options]

  --events            Test mode: print League client events, don't start the phone server
    --all             (with --events) also list every other LCU event URI
    --dump            (with --events) save events to lcu-events-*.jsonl (ids/names scrubbed)
  --host <ip>         LAN IPv4 to listen on (default: auto-detected Wi-Fi/Ethernet address)
  --port <n>          Port to listen on (default ${DEFAULT_PORT})
  --league-dir <dir>  Use only the lockfile in this folder (skip process detection)
  --minimized         Start in the tray, without the window (once a phone is paired; Ward.exe only)
  --no-update-check   Don't check GitHub for a newer Ward (Ward.exe only)
  -h, --help          Show this help
`;

class FatalError extends Error {}

/** Throw from synchronous startup code; caught in main(). */
function fatal(message: string): never {
  throw new FatalError(message);
}

/** Logs the error and exits. When run by double-click, keeps the window open until Enter. */
let onFatal = (message: string): void => {
  log.error(message);
  if (process.stdin.isTTY) {
    console.log("\nPress Enter to close.");
    process.stdin.resume();
    process.stdin.once("data", () => process.exit(1));
  } else {
    process.exit(1);
  }
};

function exitWithError(message: string): void {
  onFatal(message);
}

/** This console, or (in the background Ward) every open window. */
const everyone: Out = { plain: (text, raw) => log.plain(text, raw) };

function ago(t: number): string {
  const days = Math.floor((Date.now() - t) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

function printPhones(out: Out, phones: readonly Phone[]): void {
  if (!phones.length) {
    out.plain("  No phones remembered.");
    return;
  }
  out.plain("  Remembered phones (they connect by themselves):");
  phones.forEach((p, i) => out.plain(`    ${i + 1}. ${p.name}, last used ${ago(p.lastSeenAt)}`));
  out.plain('  Type "forget 1" (a number) or "forget all" to remove phones.');
}

async function printPairing(out: Out, base: string, ticket: string, code: string): Promise<void> {
  // The ticket goes after #, so the phone never sends it in a request line or Referer.
  const qr = await QRCode.toString(`${base}/#p=${ticket}`, { type: "terminal", small: true, errorCorrectionLevel: "L" });
  out.plain("  To add a phone, scan with its camera (same Wi-Fi as this PC):");
  out.plain(qr, true);
  out.plain(`  Or open  ${base}  on the phone and enter code:  ${formatCode(code)}`);
  out.plain("  (the QR code works once; the code works once, for 5 minutes. Press Enter for new ones)");
}

interface ServerOptions {
  host?: string;
  port: number;
  leagueDir?: string;
  updates: boolean;
  /** Started with Windows: no window (unless there's no phone yet), and the network may still be coming up. */
  minimized: boolean;
}

interface ServerHooks {
  /** The last line of the banner: how to keep Ward running and how to quit. */
  footer: string;
  onPaired(): void;
  /** A paired phone connected (its Ward page opened, or it reconnected by itself). */
  onPhoneOnline(): void;
  /** Wrong guesses used up the pairing code. */
  onCodeBurned(): void;
  /** "update" typed in the window. */
  update(out: Out): void;
  /** This PC doesn't have the address the server was started on (anymore). */
  onAddressLost(): void;
  quit(): void;
}

interface WardServer {
  /** Resolves once phones can connect. */
  listening: Promise<void>;
  /** Version, a fresh QR code and pairing code, phones, and how to quit. */
  banner(out: Out): Promise<void>;
  /** A line typed in the window. */
  command(line: string, out: Out): void;
  stop(): void;
  /** League's current phase, null while it isn't known. */
  phase(): string | null;
  /** For the Ward app window: a fresh QR link and pairing code (the old ones stop working). */
  newPairing(): { url: string; base: string; code: string };
  /** Only a fresh pairing code; the QR code on screen keeps working. */
  newCode(): string;
  phones(): readonly Phone[];
  /** Other LAN addresses, and a note if remembered phones must scan again (shown once). */
  notes(): string[];
  /** Starts looking for League (the banner does this in console windows). */
  startLeague(): void;
}

const phonesFile = () => path.join(defaultDataDir(), "phones.json");

/** The phone server (on this PC's address `lanHost`) and the League connection. Prints through `log` (console or windows). */
function startServer(opts: ServerOptions, lanHost: string, hooks: ServerHooks): WardServer {
  const devices = new Devices({ file: phonesFile() });
  const previousAddress = devices.previousAddress;
  const others = lanCandidates().map((c) => `${c.address} (${c.name})`).filter((s) => !s.startsWith(lanHost + " "));

  const pairing = new Pairing({
    onBurned: () => {
      log.warn("Too many wrong pairing codes, so the code stopped working.");
      hooks.onCodeBurned();
    },
  });
  const base = `http://${lanHost}:${opts.port}`;
  const newTicket = () => {
    const t = pairing.issueTicket();
    addSecret(t);
    return t;
  };
  const limiter = new FailureLimiter();
  const store = new Store();
  const champions = new Champions();
  const loadout = new Loadout();
  const manager = new LcuManager({ leagueDir: opts.leagueDir });

  manager.on("status", (s) => store.setLcuStatus(s));
  manager.on("connected", (http, creds) => {
    store.attach(http);
    champions.attach(http);
    loadout.attach(http);
    log.info(`League client connected (port ${creds.port}, found via ${creds.source}).`);
  });
  manager.on("disconnected", () => {
    store.detach();
    champions.detach();
    loadout.attach(null);
    log.info("League client closed. Waiting for it to start again...");
  });
  manager.on("discovery", (r) => {
    if (!r.credentials) log.info(`Waiting for the League client (${r.notes.join("; ")})`);
  });
  manager.on("event", (e) => {
    if (WATCHED_URIS.has(e.uri) || e.uri.startsWith(CHAT_CONVERSATIONS)) store.handleEvent(e);
  });
  store.on("phase", (p) => log.info(`Game phase: ${p ?? "unknown"}`));

  const server = createHttpServer({
    host: lanHost,
    port: opts.port,
    devices,
    pairing,
    onPaired: (_phone, via) => {
      log.plain(
        via === "qr"
          ? "\n  Phone paired. It will reconnect by itself from now on. The QR code is used up; press Enter for a new one.\n"
          : "\n  Phone paired. It will reconnect by itself from now on.\n",
      );
      hooks.onPaired();
    },
    limiter,
    champions,
    loadout,
    store,
    getLcu: () => manager.http,
    staticFiles: staticFiles(),
    setAutoAccept: (on) => autoAccept.set(on),
    setPrepicks: (role, list) => prepicker.set(role, list),
    setAutoLock: (setting) => prepicker.setAutoLock(setting),
    skipAutoLock: (skip) => prepicker.skipThisGame(skip),
  });
  const phoneSocket = attachPhoneSocket(server, { host: expectedHost({ host: lanHost, port: opts.port }), devices, limiter, store, onOnline: () => hooks.onPhoneOnline() });
  const autoAccept = new AutoAccept({
    file: path.join(defaultDataDir(), "settings.json"),
    store,
    phoneLastSeen: () => phoneSocket.lastSeen(),
    accept: () => runAction("ready-check/accept", undefined, { http: manager.http }),
  });
  // The same checks as a hover or lock from the phone.
  const actionContext = () => ({
    http: manager.http,
    lists: () => store.championLists(),
    playable: () => store.playableChampions(),
    knownChampions: () => champions.list(),
    loadout,
    handles: store.handles,
  });
  const prepicker = new Prepicker({
    file: path.join(defaultDataDir(), "prepicks.json"),
    store,
    hover: (championId) => runAction("champ-select/hover", { championId }, actionContext()),
    lock: (championId) => runAction("champ-select/lock", { championId }, actionContext()),
  });

  // Right after an update the previous Ward may still be letting go of the port.
  let portRetries = process.env[JUST_UPDATED_ENV] ? 10 : 0;
  let stopped = false;
  server.on("error", (e: NodeJS.ErrnoException) => {
    if (stopped) return;
    if (e.code === "EADDRINUSE" && portRetries-- > 0) {
      setTimeout(() => stopped || server.listen(opts.port, lanHost), 500);
      return;
    }
    if (e.code === "EADDRNOTAVAIL") {
      log.warn(`Can't listen on ${lanHost}: this PC's network changed.`);
      return hooks.onAddressLost();
    }
    manager.stop();
    if (e.code === "EADDRINUSE") exitWithError(`Port ${opts.port} is already in use. Is Ward already running? (or use --port)`);
    else exitWithError(`Server error: ${e.message}`);
  });

  const listening = new Promise<void>((resolve) =>
    server.listen(opts.port, lanHost, () => {
      devices.rememberAddress(`${lanHost}:${opts.port}`);
      resolve();
    }),
  );
  // The League connection starts after the first banner, so its log lines come below the QR code.
  let managerStarted = false;

  const banner = async (out: Out): Promise<void> => {
    const phones = devices.list();
    out.plain("");
    out.plain(`  Ward ${VERSION}`);
    await printPairing(out, base, newTicket(), pairing.issue());
    if (others.length) out.plain(`  Other LAN addresses found: ${others.join(", ")} (use --host to pick one)`);
    out.plain("");
    printPhones(out, phones);
    if (phones.length && previousAddress && `http://${previousAddress}` !== base)
      out.plain(
        `  This PC's address changed (it was ${previousAddress}), so these phones need to scan the QR code once more.`,
      );
    out.plain(`  ${hooks.footer}\n`);
    startLeague();
  };

  const startLeague = () => {
    if (managerStarted) return;
    managerStarted = true;
    manager.start();
  };

  const newPairing = () => ({ url: `${base}/#p=${newTicket()}`, base, code: formatCode(pairing.issue()) });

  const notes = (): string[] => {
    const out: string[] = [];
    if (others.length) out.push(`Other LAN addresses found: ${others.join(", ")} (start Ward with --host to pick one).`);
    if (devices.list().length && previousAddress && `http://${previousAddress}` !== base)
      out.push(`This PC's address changed (it was ${previousAddress}), so paired phones need to scan the QR code once more.`);
    return out;
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    autoAccept.close();
    prepicker.close();
    phoneSocket.close();
    manager.stop();
    server.close();
    server.closeAllConnections(); // phones keep theirs open, which would hold the port
  };

  const command = (line: string, out: Out): void => {
    const cmd = line.trim().toLowerCase();
    if (cmd === "update") return hooks.update(out);
    if (cmd === "quit" || cmd === "exit") return hooks.quit();
    if (cmd === "phones") {
      out.plain("");
      printPhones(out, devices.list());
      out.plain("");
      return;
    }
    const forget = /^forget\s+(all|\d+)$/.exec(cmd);
    if (forget) {
      const phones = devices.list();
      if (forget[1] === "all") {
        const n = devices.clear();
        out.plain(`\n  Forgot ${n} phone${n === 1 ? "" : "s"}. They need to pair again.\n`);
      } else {
        const p = phones[Number(forget[1]) - 1];
        if (p && devices.remove(p.id)) out.plain(`\n  Forgot ${p.name}. It needs to pair again.\n`);
        else out.plain(`\n  There's no phone ${forget[1]}. Type "phones" to see the list.\n`);
      }
      return;
    }
    if (cmd !== "") {
      out.plain(
        '\n  Commands: Enter = new QR code and pairing code, "phones", "forget <number>", "forget all", "update", "quit".\n',
      );
      return;
    }
    out.plain("");
    void printPairing(out, base, newTicket(), pairing.issue()).then(() => out.plain(""));
  };

  return {
    listening,
    banner,
    command,
    stop,
    phase: () => store.state.phase,
    newPairing,
    newCode: () => formatCode(pairing.issue()),
    phones: () => devices.list(),
    notes,
    startLeague,
  };
}

/** Runs `start` once this PC has a network address to listen on, and again whenever that changes. */
function keepServer(opts: ServerOptions, on: { start(host: string): void; stop(): void; onWaiting(problem: string): void }): HostKeeper {
  let last = new Devices({ file: phonesFile() }).previousAddress?.split(":")[0] ?? null;
  return new HostKeeper({
    wanted: opts.host,
    graceMs: opts.minimized ? BOOT_GRACE_MS : 0,
    last: () => last,
    start: (host) => {
      last = host;
      on.start(host);
    },
    stop: on.stop,
    onWaiting: on.onWaiting,
    onNever: exitWithError,
  });
}

/** One plain console program: Ward run from source (npm run dev). */
function runInConsole(opts: ServerOptions): void {
  let rl: readline.Interface | null = null;
  let server: WardServer | null = null;
  const shutdown = () => {
    log.info("Shutting down.");
    rl?.close();
    keeper.end();
    server?.stop();
    process.exit(0);
  };
  const hooks: ServerHooks = {
    footer: 'Keep this window open while you play. Type "phones" to list phones, Ctrl+C to quit.',
    onPaired: () => {},
    onPhoneOnline: () => {},
    onCodeBurned: () => log.plain("  Press Enter for a new code."),
    update: (out) => out.plain("\n  Updating only works in Ward.exe. From source, use git pull.\n"),
    onAddressLost: () => keeper.lost(),
    quit: shutdown,
  };
  const keeper = keepServer(opts, {
    onWaiting: (problem) => log.warn(`${problem} Waiting for it...`),
    start: (host) => {
      const s = (server = startServer(opts, host, hooks));
      void s.listening.then(() => s.banner(everyone));
    },
    stop: () => {
      server?.stop();
      server = null;
    },
  });
  if (process.stdin.isTTY) {
    rl = readline.createInterface({ input: process.stdin });
    rl.on("line", (line) => {
      if (server) server.command(line, everyone);
      else if (/^\s*(quit|exit)\s*$/i.test(line)) shutdown();
    });
  }
  keeper.begin();
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

/** The tray helper exe built into Ward.exe (scripts/build-exe.mjs), if there is one. */
function trayHelper(): Buffer | undefined {
  try {
    return sea.isSea() ? Buffer.from(sea.getAsset("ward-tray.exe")) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Ward.exe as a Windows app (local test build: the exe has no console). One process runs the phone
 * server and the League connection; the Ward tray helper draws the tray icon and the Ward window.
 * Starting Ward.exe again only shows the window of the Ward that's running.
 */
async function runApp(opts: ServerOptions): Promise<void> {
  const dataDir = defaultDataDir();
  const running = await connectToInstance(dataDir);
  if (running) {
    running.end(JSON.stringify({ t: "show" }) + "\n");
    setTimeout(() => process.exit(0), 300);
    return;
  }
  let control: ControlServer;
  try {
    control = await ControlServer.start(dataDir);
  } catch {
    process.exit(1);
  }

  // Others connect as soon as the pipe is open, before the window exists: hold their requests.
  let windowReady = false;
  const beforeReady: Array<() => void> = [];
  const whenWindowReady = (fn: () => void) => (windowReady ? fn() : beforeReady.push(fn));
  control.on("viewer", (v) => {
    // Ward.exe started again asks for the window right after connecting. Anything else is a console
    // window of Ward 0.4.x reconnecting after it updated to this version: close it (it exits when
    // told to hide) and show the Ward window instead.
    let asked = false;
    v.on("show", () => {
      asked = true;
      whenWindowReady(() => showWindow());
    });
    setTimeout(() => {
      if (asked) return;
      v.hide();
      whenWindowReady(() => showWindow());
    }, 1500);
  });

  const exe = process.execPath;
  cleanUpAfterUpdate(exe);
  const started = await Tray.start({ exe, dataDir, helper: trayHelper() });
  if (!started) process.exit(1); // nothing could show Ward; don't run invisibly
  const tray = started;
  tray.title(`Ward ${VERSION}`);
  const logFile = new LogFile(dataDir);
  setLogSink((text) => {
    tray.log(text.split("\n").map((l) => l.trim()).join("\n"));
    logFile.write(text);
  });
  tray.logFile(logFile.file);
  tray.exe(exe);
  log.info(`Ward ${VERSION} started.`);

  // Everything the tray and window can ask for is set up before anything that takes time or can
  // fail (the network, the update check), so Ward can always be opened and quit.
  let server: WardServer | null = null;
  let leaving = false;
  let dying = false;
  const shutdown = () => {
    if (leaving) return;
    leaving = true;
    updater.end();
    keeper.end();
    server?.stop();
    tray.dispose();
    control.close();
    setTimeout(() => process.exit(0), 300);
  };
  onFatal = (message) => {
    log.error(message);
    dying = true;
    tray.show();
    tray.notify("Ward stopped", message);
  };
  const restart = (version: string): boolean => {
    leaving = true;
    log.plain(`Updated to Ward ${version}. Restarting...`);
    tray.dispose();
    control.close();
    startInBackground(exe, process.argv.slice(2), { [JUST_UPDATED_ENV]: version });
    setTimeout(() => process.exit(0), 300);
    return true;
  };

  /** The window is up because Ward started (not because the user opened it), and nothing hid it yet. */
  let shownAtStart = !opts.minimized || !new Devices({ file: phonesFile() }).list().length;
  let connectHide: NodeJS.Timeout | null = null;
  let toldAboutTray = false;

  const updater = new Updater({
    current: VERSION,
    exe,
    phase: () => server?.phase() ?? null,
    onAvailable: (version) => {
      tray.setUpdate(version);
      tray.notify(`Ward ${version} is available`, "Open Ward and click Update, or right-click the Ward icon.");
    },
    stop: () => {
      keeper.end();
      server?.stop();
    },
    restart,
    onCantRestart: exitWithError,
  });

  // While the window is open its code always works: it's replaced before it runs out. The QR code has
  // no end, so it stays (someone may just be scanning it). With the window closed the code just
  // runs out, and opening the window makes a new one.
  let windowOpen = shownAtStart;
  let codeTimer: NodeJS.Timeout | null = null;
  const renewCodeIn = (ms: number) => {
    if (codeTimer) clearTimeout(codeTimer);
    codeTimer = setTimeout(() => {
      codeTimer = null;
      if (windowOpen) renewCode();
    }, ms);
  };
  const renewCode = () => {
    if (leaving || dying || !server) return;
    tray.code(server.newCode(), RENEW_CODE_MS / 1000);
    renewCodeIn(RENEW_CODE_MS);
  };
  const sendPairing = async () => {
    if (!server) {
      if (!tray.hasWindow && !dying) tray.notify("Ward isn't ready yet", "It's waiting for this PC's network. Phones can connect once it's up.");
      return;
    }
    const p = server.newPairing();
    if (!tray.hasWindow) {
      // No Ward window (the helper was blocked, e.g. by antivirus): give the code in a notification.
      log.warn(`Ward's window couldn't open. To pair a phone, open ${p.base} on it and enter the code from the notification.`);
      tray.notify(`Pairing code ${p.code}`, `Ward's window couldn't open. On your phone, open ${p.base} and enter the code. Click the Ward icon for a new code.`);
      return;
    }
    const png = await QRCode.toBuffer(p.url, { type: "png", margin: 2, scale: 1, errorCorrectionLevel: "L" });
    tray.pairing(png, p.base, p.code, RENEW_CODE_MS / 1000);
    renewCodeIn(RENEW_CODE_MS);
  };
  const sendPhones = () => {
    if (server) tray.phones(server.phones().map((p) => ({ name: p.name, lastUsed: ago(p.lastSeenAt) })));
  };
  const showWindow = () => {
    if (!tray.hasWindow) return void sendPairing();
    shownAtStart = false; // the user asked for it: a phone connecting doesn't hide it
    windowOpen = true;
    if (!codeTimer) renewCode();
    sendPhones();
    tray.show();
  };
  const hideToTray = (text: string) => {
    if (leaving || dying) return;
    windowOpen = false;
    tray.hide();
    toldAboutTray = true;
    tray.notify("Ward is running in the tray", text);
  };

  const hooks: ServerHooks = {
    footer: "",
    onPaired: () => {
      sendPhones();
      if (!tray.hasWindow) return;
      void sendPairing(); // the QR code on screen was used up
      shownAtStart = false; // hidden below; the phone's first connection right after doesn't hide it again
      setTimeout(() => {
        hideToTray("Your phone is paired. Click the Ward icon to open the window again.");
      }, HIDE_AFTER_PAIRING_MS);
    },
    onPhoneOnline: () => {
      // The window is only needed for the QR code: once a phone is connected, the window Ward
      // opened by itself goes to the tray. One the user opened stays.
      if (!tray.hasWindow || !shownAtStart || connectHide) return;
      connectHide = setTimeout(() => {
        connectHide = null;
        if (!shownAtStart) return; // opened, closed or hidden by a pairing meanwhile
        shownAtStart = false;
        hideToTray("Your phone is connected. Click the Ward icon to open the window again.");
      }, HIDE_AFTER_CONNECT_MS);
    },
    onCodeBurned: () => {
      if (!tray.hasWindow) return;
      tray.code("", RENEW_BURNED_MS / 1000);
      renewCodeIn(RENEW_BURNED_MS);
    },
    update: (out) => void updater.now(out),
    onAddressLost: () => keeper.lost(),
    quit: shutdown,
  };
  let listenedOn: string | null = null;
  const keeper = keepServer(opts, {
    onWaiting: (problem) => {
      log.warn(`${problem} Waiting for it...`);
      tray.notify("Ward is waiting for your network", "Phones can connect once this PC is on your home network.");
    },
    start: (host) => {
      const s = (server = startServer(opts, host, hooks));
      const moved = listenedOn !== null && listenedOn !== host;
      listenedOn = host;
      void s.listening.then(async () => {
        // Without a window that's a notification: not at every Windows start once phones are paired.
        if (tray.hasWindow || !opts.minimized || !s.phones().length) await sendPairing();
        sendPhones();
        for (const note of s.notes()) log.info(note);
        s.startLeague();
        if (moved && s.phones().length)
          tray.notify("This PC's address changed", "Open Ward and scan the QR code again with your phone.");
      });
    },
    stop: () => {
      server?.stop();
      server = null;
    },
  });

  tray.on("open", showWindow);
  tray.on("openNew", showWindow);
  tray.on("newQr", () => void sendPairing());
  tray.on("forget", (which) => {
    server?.command(which === "all" ? "forget all" : `forget ${which}`, everyone);
    sendPhones();
  });
  tray.on("update", () => void updater.now(everyone));
  tray.on("quit", shutdown);
  tray.on("gone", shutdown);
  tray.on("closed", () => {
    shownAtStart = false;
    windowOpen = false;
    if (dying) return shutdown();
    if (toldAboutTray) return;
    toldAboutTray = true;
    tray.notify("Ward is still running", "It keeps your phone connected. Click the Ward icon to open it, or right-click it to quit.");
  });
  process.on("SIGTERM", shutdown);
  if (shownAtStart) tray.show();
  windowReady = true;
  for (const fn of beforeReady.splice(0)) fn();

  keeper.begin();
  if (process.env[JUST_UPDATED_ENV]) log.info(`Ward updated to ${VERSION}.`);
  else if (opts.updates) void updater.atStart();
  if (opts.updates) updater.watch();
}

async function main(): Promise<void> {
  let values: Record<string, string | boolean | undefined>;
  try {
    ({ values } = parseArgs({
      options: {
        events: { type: "boolean" },
        all: { type: "boolean" },
        dump: { type: "boolean" },
        host: { type: "string" },
        port: { type: "string" },
        "league-dir": { type: "string" },
        "no-update-check": { type: "boolean" },
        minimized: { type: "boolean" },
        // Passed by Ward 0.4.x when it restarts after updating; ignored now (and accepted so
        // that restart works). --no-tray and --attach were 0.4.x options too.
        background: { type: "boolean" },
        attach: { type: "boolean" },
        "no-tray": { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
      strict: true,
    }));
  } catch (e) {
    console.log(HELP);
    return fatal((e as Error).message);
  }

  if (values.help) {
    console.log(HELP);
    return;
  }

  const leagueDir = typeof values["league-dir"] === "string" ? values["league-dir"] : undefined;

  if (values.events) {
    runEventsMode({ leagueDir, all: !!values.all, dump: !!values.dump });
    return;
  }

  const port = values.port === undefined ? DEFAULT_PORT : Number(values.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) fatal("--port must be a number between 1024 and 65535");

  // Only the packaged exe updates itself and has a tray icon; from source, git pull updates.
  const opts: ServerOptions = {
    host: typeof values.host === "string" ? values.host : undefined,
    port,
    leagueDir,
    updates: sea.isSea() && !values["no-update-check"],
    minimized: sea.isSea() && !!values.minimized,
  };

  // Ward.exe is a Windows app with its own window; run from source, Ward is a console program.
  if (sea.isSea()) return runApp(opts);
  runInConsole(opts);
}

process.on("uncaughtException", (e) => exitWithError(`Unexpected error: ${e.message}`));
main().catch((e) => exitWithError(e instanceof FatalError ? e.message : `Unexpected error: ${(e as Error).message}`));
