import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SUFFIX = ".scenario.json";

/** The criteria in a directory, one `.scenario.json` file each, in the order of their names. */
export const readCriteria = (dir) =>
  readdirSync(dir)
    .filter((f) => f.endsWith(SUFFIX))
    .sort()
    .map((f) => ({
      name: f.slice(0, -SUFFIX.length),
      scenario: JSON.parse(readFileSync(join(dir, f), "utf8")),
    }));
