/**
 * Saving Ward's small JSON files in the data folder (phones, settings, pre-picks).
 */

import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Writes `data` as JSON to `file`, readable only by this user. It goes to `file.tmp` first and is
 * then renamed over `file`, so a crash mid-write never leaves a half-written file. Throws on failure.
 */
export function writeJsonFile(file: string, data: unknown, indent?: number): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, indent), { mode: 0o600 });
  renameSync(tmp, file);
}
