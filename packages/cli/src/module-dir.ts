import { rmSync } from "node:fs";

/**
 * Removes `dir`, whose module is loaded and not read again. The retries absorb a lock that another
 * process holds for a moment; one held longer leaves the directory behind, since what was loaded
 * does not depend on the cleanup.
 */
export function removeModuleDir(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    // The load has its result, or its own error.
  }
}
