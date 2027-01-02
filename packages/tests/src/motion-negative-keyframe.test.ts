import { regression } from "@kumikijs/examples";
import { beforeAll, describe, expect, it } from "vitest";
import { mountApp } from "./helpers/dom.ts";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = regression("motion-negative-keyframe");

// A scenario cannot read a stylesheet, so the keyframes the example builds are read here.
async function motionCss(): Promise<string> {
  const { root, handle } = mountApp(await loadApp(EXAMPLE));
  const css = document.head.textContent ?? "";
  handle.dispose();
  root.remove();
  return css;
}

describe("a negative keyframe value", () => {
  let css = "";
  beforeAll(async () => {
    css = await motionCss();
  });

  it.each([
    ["starts the slide left of the resting place", "translateX(-24px)"],
    ["starts the turn a quarter counter-clockwise of upright", "rotate(-90deg)"],
  ])("%s", (_what, transform) => {
    expect(css).toContain(transform);
  });
});
