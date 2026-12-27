import { expect, it } from "vitest";
import { bump } from "./counter.ts";

it("leaves a timer pending, a node in the document and a module's state behind", () => {
  setTimeout(() => {
    Object.assign(globalThis, { firedAfterItsFile: true });
  }, 50);
  document.body.append(document.createElement("aside"));
  expect(bump()).toBe(1);
});
