/**
 * Full paths of the Windows programs Ward runs. Started by bare name, Windows looks in the current
 * folder first, so a "tasklist.exe" lying next to Ward.exe (in Downloads, say) would run instead.
 */

import path from "node:path";

export function system32(...parts: string[]): string {
  return path.win32.join(process.env.SystemRoot || "C:\\Windows", "System32", ...parts);
}

export const powershellPath = (): string => system32("WindowsPowerShell", "v1.0", "powershell.exe");
