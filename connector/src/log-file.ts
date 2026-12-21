/**
 * Keeps the activity log in %APPDATA%\Ward\ward.log, so what happened before a problem can still be
 * read after Ward closed. What gets here already went through log.ts, which takes secrets out.
 * At MAX_BYTES the file becomes ward.old.log and a new one starts, so it never grows much.
 */

import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import path from "node:path";

const MAX_BYTES = 1024 * 1024;

export class LogFile {
  readonly file: string;
  private size = 0;
  private broken = false;

  constructor(
    dir: string,
    private readonly maxBytes = MAX_BYTES,
  ) {
    this.file = path.join(dir, "ward.log");
    try {
      mkdirSync(dir, { recursive: true });
      this.size = statSync(this.file).size;
    } catch {
      // no log yet
    }
  }

  write(text: string, now = new Date()): void {
    if (this.broken) return;
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (!lines.length) return;
    const body = lines.map((l) => `${day} ${l.trim()}\r\n`).join("");
    try {
      if (this.size + body.length > this.maxBytes) {
        renameSync(this.file, this.file.replace(/\.log$/, ".old.log"));
        this.size = 0;
      }
      appendFileSync(this.file, body, { mode: 0o600 });
      this.size += Buffer.byteLength(body);
    } catch {
      this.broken = true; // disk full or folder locked: the window still shows everything
    }
  }
}
