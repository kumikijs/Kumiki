import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { resolveProvidersFile } from "../src/node.ts";

/** What is found for `app/src/app.kumiki` among `files`, as its path from the directory of `app/`. */
function foundAmong(files: readonly string[]): string | undefined {
  const root = mkdtempSync(join(tmpdir(), "kumiki-providers-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  for (const file of ["app/src/app.kumiki", ...files]) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), "{}");
  }
  const found = resolveProvidersFile(join(root, "app/src/app.kumiki"));
  return files.find((file) => found === join(root, file));
}

describe("the file of providers of a program", () => {
  it.each([
    ["beside it", ["app/src/kumiki.providers.ts"]],
    ["in JavaScript", ["app/src/kumiki.providers.js"]],
    [
      "in TypeScript ahead of JavaScript",
      ["app/src/kumiki.providers.ts", "app/src/kumiki.providers.js"],
    ],
    ["beside it ahead of above it", ["app/src/kumiki.providers.js", "app/kumiki.providers.ts"]],
    ["above it in its project", ["app/kumiki.providers.ts", "app/package.json"]],
  ])("is the one %s", (_, files) => {
    expect(foundAmong(files)).toBe(files[0]);
  });

  it.each([
    ["above its project", ["kumiki.providers.ts", "app/package.json"]],
    ["above it in no project", ["app/kumiki.providers.ts"]],
  ])("is none %s", (_, files) => {
    expect(foundAmong(files)).toBeUndefined();
  });
});
