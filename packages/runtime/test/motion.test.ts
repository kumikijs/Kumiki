import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import { ownSheet } from "./helpers/sheets.ts";

const motionApp = bareApp({
  motions: {
    Spin: {
      keyframes: { from: { rotate: 0 }, to: { rotate: 360 } },
      duration: "slow",
      easing: "linear",
      iteration: "infinite",
    },
    Fade: {
      keyframes: {
        from: { opacity: 0, "translate-y": 16 },
        to: { opacity: 1, "translate-y": 0 },
      },
    },
  },
  root: () => ({
    kind: "column",
    props: {},
    children: [
      { kind: "box", props: { motion: "Spin" }, children: [{ kind: "text", text: "spin" }] },
      { kind: "card", props: { motion: "Fade" }, children: [{ kind: "text", text: "fade" }] },
    ],
  }),
});

describe("motion layer", () => {
  let root: HTMLElement;
  beforeEach(() => {
    root = freshRoot();
  });
  afterEach(() => {
    root.remove();
  });

  it("injects scoped @keyframes + classes from App.motions and tags the tiles", () => {
    mount(motionApp, root);
    const css = ownSheet(root, "motions");
    const frames = (name: string): string => `kumiki-motion-${name}-${root.dataset.kumikiRoot}`;
    for (const rule of [
      `@keyframes ${frames("Spin")}`,
      "rotate(360deg)",
      `${frames("Spin")} 600ms linear infinite`,
      `@keyframes ${frames("Fade")}`,
      "opacity: 0",
      "translateY(16px)",
    ]) {
      expect(css).toContain(rule);
    }
    expect(document.getElementById("kumiki-animations")?.textContent).toContain(
      "prefers-reduced-motion: reduce",
    );
    expect(root.querySelector(".kumiki-motion-Spin")?.classList.contains("kumiki-motion")).toBe(
      true,
    );
    expect(root.querySelector(".kumiki-motion-Fade")).toBeTruthy();
  });
});
