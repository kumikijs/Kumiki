import { readFileSync } from "node:fs";
import { regression } from "@kumikijs/examples";
import { expect, it } from "vitest";
import { renamed, seedCopy } from "./helpers/files.ts";

const EXAMPLE = regression("confirm-in-app-init");

it("a rename follows a reducer into the confirm of an emit, of app.init and of expect.effects", () => {
  const source = readFileSync(EXAMPLE, "utf8");
  const calls = source.split("onYes: resume").length - 1;
  expect(calls).toBe(4);

  expect(renamed(seedCopy(EXAMPLE), "reducer.resume", "carryOn")).toBe(
    source
      .replaceAll("onYes: resume", "onYes: carryOn")
      .replace("reducer resume ", "reducer carryOn "),
  );
});
