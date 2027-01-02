import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { failures as kumikiFailures } from "../learning-cost/score-program.mjs";
import { appNames, readApp } from "./app.mjs";
import { bundleReact, reactFailures } from "./react-scenario.mjs";

const nodeModules = join(dirname(fileURLToPath(import.meta.url)), "..", "node_modules");

// A session is scored on what it changed, so both languages have to start from the same place.
it.each(
  appNames(),
)("%s does the same in both languages, and not yet what any request asks for", async (name) => {
  const app = readApp(name);
  const everything = app.criteriaAfter(app.requests.length);
  const react = Object.keys(
    await reactFailures(await bundleReact(app.react, nodeModules), everything),
  );
  const kumiki = Object.keys(await kumikiFailures(readFileSync(app.kumiki, "utf8"), everything));
  expect(react).toEqual(kumiki);

  const before = app.criteriaAfter(0).map((c) => c.name);
  expect(react.filter((c) => before.includes(c))).toEqual([]);
  for (const [i] of app.requests.entries()) {
    const earlier = app.criteriaAfter(i);
    const asked = app.criteriaAfter(i + 1).filter((c) => !earlier.includes(c));
    expect(asked.some((c) => react.includes(c.name))).toBe(true);
  }
}, 120_000);
