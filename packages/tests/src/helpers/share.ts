import { readdirSync } from "node:fs";
import { basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The share of `items` the test file at `fileUrl` runs. A suite too long for one worker is split
 * into files named `<suite>-<n>.test.ts`, numbered from 1, and file n of N runs every Nth item
 * from the nth: each file gets items of every size, and adding a file rebalances the rest.
 */
export function shareOf<T>(fileUrl: string, items: readonly T[]): T[] {
  const path = fileURLToPath(fileUrl);
  const name = basename(path);
  const parsed = /^(?<suite>.+)-(?<n>\d+)\.test\.ts$/.exec(name)?.groups;
  if (!parsed?.suite || !parsed.n) throw new Error(`${name} is not named <suite>-<n>.test.ts`);
  const { suite, n } = parsed;
  const siblings = readdirSync(dirname(path)).filter((f) => {
    const m = /^(.+)-\d+\.test\.ts$/.exec(f);
    return m?.[1] === suite;
  });
  const part = Number(n);
  if (part < 1 || part > siblings.length) {
    throw new Error(
      `${name} is part ${part} of ${siblings.length}: number the parts of ${suite} from 1, with no gap`,
    );
  }
  return items.filter((_, i) => i % siblings.length === part - 1);
}
