/**
 * Keeps the phone's screen on while Ward is open, so the page (and its alerts) stay alive.
 *
 * The Screen Wake Lock API only exists on HTTPS pages, and Ward is served over plain HTTP on the
 * LAN, so phones normally use the trick NoSleep.js uses: a tiny silent video playing on a loop
 * keeps the screen on in mobile browsers. The video is a data: URL because Safari won't play an
 * mp4 from a server that doesn't answer Range requests. Browsers only let it start after a tap,
 * so every tap retries until it runs.
 */

import { AWAKE_MP4 } from "./wake-video";

let wanted = false;
let lock: WakeLockSentinel | null = null;
let video: HTMLVideoElement | null = null;

function makeVideo(): HTMLVideoElement {
  const v = document.createElement("video");
  v.muted = true;
  v.loop = true;
  v.playsInline = true;
  v.setAttribute("muted", "");
  v.setAttribute("playsinline", "");
  v.setAttribute("aria-hidden", "true");
  v.tabIndex = -1;
  // Full size but practically invisible: browsers only keep the screen on for a video on screen.
  Object.assign(v.style, {
    position: "fixed",
    inset: "0",
    width: "100%",
    height: "100%",
    opacity: "0.01",
    pointerEvents: "none",
    zIndex: "-1",
  });
  v.src = AWAKE_MP4;
  document.body.appendChild(v);
  return v;
}

async function acquire(): Promise<void> {
  if (!wanted || document.visibilityState !== "visible") return;
  if (window.isSecureContext && "wakeLock" in navigator) {
    if (lock && !lock.released) return;
    try {
      const got = await navigator.wakeLock.request("screen");
      if (wanted) lock = got;
      else void got.release();
      return;
    } catch {
      // refused (battery saver, no tap yet): fall back to the video
    }
  }
  video ??= makeVideo();
  if (!video.paused) return;
  try {
    await video.play();
    if (!wanted) video.pause();
  } catch {
    // needs a tap first; the next tap tries again
  }
}

function release(): void {
  void lock?.release().catch(() => undefined);
  lock = null;
  video?.pause();
}

/** Keep the screen on (true) or let it turn off as usual (false). */
export function keepAwake(on: boolean): void {
  if (on === wanted) return;
  wanted = on;
  if (on) void acquire();
  else release();
}

export function installWakeLock(): void {
  // Both a wake lock and the video stop when the page is hidden, so start again on return.
  document.addEventListener("visibilitychange", () => void acquire());
  document.addEventListener("pointerdown", () => void acquire(), { capture: true });
}
