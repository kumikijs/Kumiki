import { expect, it } from "vitest";
import { bump } from "./counter.ts";

it("finds none of what the file before it left", async () => {
  expect(bump()).toBe(1);
  expect(document.querySelector("aside")).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(globalThis).not.toHaveProperty("firedAfterItsFile");
});
