// The apps the edits are made to: what each `apps/<name>/app.json` says, with its paths resolved.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readCriteria } from "../learning-cost/criteria.mjs";

const apps = join(dirname(fileURLToPath(import.meta.url)), "apps");

export const appNames = () => readdirSync(apps).sort();

export function readApp(name) {
  const dir = join(apps, name);
  const { title, kumiki, acceptance, requests } = JSON.parse(
    readFileSync(join(dir, "app.json"), "utf8"),
  );
  const criteria = readCriteria(resolve(dir, acceptance));
  const asked = requests.map((r) => r.criteria);
  const belongsTo = (c, prefixes) => prefixes.some((p) => c.name.startsWith(p));
  return {
    name,
    title,
    kumiki: resolve(dir, kumiki),
    react: join(dir, "react", "src"),
    requests: requests.map((r) => ({
      name: r.file.slice(0, -".md".length),
      text: readFileSync(join(dir, "requests", r.file), "utf8").trim(),
    })),
    /**
     * What holds once the first `done` requests are made: what the app did before, and what
     * each of them asks for.
     */
    criteriaAfter: (done) =>
      criteria.filter(
        (c) => !belongsTo(c, asked.flat()) || belongsTo(c, asked.slice(0, done).flat()),
      ),
  };
}
