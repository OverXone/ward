/**
 * Which of this PC's addresses the phone server listens on, and keeping it right: Ward may start
 * before the Wi-Fi is up (with Windows, say), and the PC may get another address while Ward runs.
 */

import os from "node:os";
import { isPrivateIPv4, lanCandidates } from "./net";

type Interfaces = NodeJS.Dict<os.NetworkInterfaceInfo[]>;

/** An address to listen on, or why there's none (yet). `never`: waiting won't help. */
export type HostChoice = { host: string } | { problem: string; never: boolean };

export function chooseHost(opts: { wanted?: string; last?: string | null; ifaces?: Interfaces }): HostChoice {
  const ifaces = opts.ifaces ?? os.networkInterfaces();
  const { wanted } = opts;
  if (wanted) {
    if (!isPrivateIPv4(wanted)) {
      return { never: true, problem: `--host ${wanted} is not a private LAN address (10.x, 172.16-31.x, 192.168.x).` };
    }
    if (!hasAddress(wanted, ifaces)) return { never: false, problem: `--host ${wanted} is not an address of this PC right now.` };
    return { host: wanted };
  }
  // Prefer last run's address when this PC still has it, so remembered phones keep working
  // even if Windows lists the network adapters in a different order.
  const candidates = lanCandidates(ifaces);
  const host = candidates.find((c) => c.address === opts.last)?.address ?? candidates[0]?.address;
  return host ? { host } : { never: false, problem: "No private LAN (Wi-Fi/Ethernet) address found. Is this PC connected to your home network?" };
}

function hasAddress(address: string, ifaces: Interfaces): boolean {
  return Object.values(ifaces).flat().some((i) => i?.address === address);
}

export interface HostKeeperOptions {
  /** --host: only ever this address. */
  wanted?: string;
  /** The address Ward last listened on ("192.168.1.20"), read again each time one is chosen. */
  last: () => string | null;
  start: (host: string) => void;
  stop: () => void;
  /** There's no address to listen on yet (called once per wait). */
  onWaiting: (problem: string) => void;
  /** No address will do (a --host that isn't a LAN address). */
  onNever: (problem: string) => void;
  /**
   * Started together with Windows, adapters come up one by one: for this long, only the address Ward
   * had last time will do, so it doesn't settle on another adapter just before the Wi-Fi is there.
   */
  graceMs?: number;
  ifaces?: () => Interfaces;
  pollMs?: number;
  now?: () => number;
}

export const HOST_POLL_MS = 5000;
/** Checks in a row an address must be missing: Wi-Fi that reconnects drops it for a moment. */
const MISSING_CHECKS = 3;

/** Starts the server once there's an address, and again when this PC moves to another one. */
export class HostKeeper {
  private host: string | null = null;
  private missing = 0;
  private told = false;
  private timer: NodeJS.Timeout | null = null;
  private graceUntil = 0;

  constructor(private readonly opts: HostKeeperOptions) {}

  begin(): void {
    if (this.timer) return;
    this.graceUntil = this.now() + (this.opts.graceMs ?? 0);
    this.timer = setInterval(() => this.check(), this.opts.pollMs ?? HOST_POLL_MS);
    this.check();
  }

  end(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** The server couldn't listen: this PC just lost the address. */
  lost(): void {
    if (this.host === null) return;
    this.host = null;
    this.opts.stop();
  }

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  private check(): void {
    const ifaces = (this.opts.ifaces ?? os.networkInterfaces)();
    if (this.host !== null) {
      if (hasAddress(this.host, ifaces)) {
        this.missing = 0;
        return;
      }
      if (++this.missing < MISSING_CHECKS) return;
    }
    const choice = chooseHost({ wanted: this.opts.wanted, last: this.opts.last(), ifaces });
    const early = this.host === null && this.now() < this.graceUntil;
    if (early && ("host" in choice ? this.opts.last() !== null && choice.host !== this.opts.last() && !this.opts.wanted : !choice.never)) return;
    if ("host" in choice) {
      if (this.host !== null) this.opts.stop();
      this.host = choice.host;
      this.missing = 0;
      this.told = false;
      this.opts.start(choice.host);
      return;
    }
    // Offline while running: the server stays as it is, in case the same address comes back.
    if (this.host !== null) return;
    if (choice.never) {
      this.end();
      this.opts.onNever(choice.problem);
    } else if (!this.told) {
      this.told = true;
      this.opts.onWaiting(choice.problem);
    }
  }
}
