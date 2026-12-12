import { randomUUID } from "node:crypto";
import { feature } from "@kumikijs/examples";
import { type AppShape, defineKumikiElement } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { press, shown } from "./helpers/dom.ts";
import { loadApp, loadFactory } from "./helpers/load.ts";

const FILE = feature("373-set-slot-before-connect");

type SlotElement = HTMLElement & {
  setSlot(name: string, value: unknown): boolean;
  setSlots(values: Record<string, unknown>): boolean;
};

describe("a custom element a host writes to before putting it in the page", () => {
  it.each<[string, string, () => Promise<AppShape | (() => AppShape)>]>([
    ["one shared app", "early-shared-widget", () => loadApp(FILE)],
    ["a createApp factory", "early-factory-widget", () => loadFactory(FILE)],
  ])("shows the writes %s took once it mounts, over its attribute", async (_, base, load) => {
    // A tag can be defined once per window, so each run takes one no earlier run has.
    const tag = `${base}-${randomUUID()}`;
    defineKumikiElement(tag, await load(), {
      attributeSlots: { "data-volume": { slot: "volume", parse: Number } },
    });
    const el = document.createElement(tag) as SlotElement;
    expect(el.setSlot("volume", 12)).toBe(false);
    expect(el.setSlots({ volume: 7, label: "Kitchen" })).toBe(true);
    el.setAttribute("data-volume", "2");
    document.body.appendChild(el);
    try {
      expect(shown(el, "volume")).toBe("volume=7");
      expect(shown(el, "label")).toBe("Kitchen");
      await press(el, "louder");
      expect(shown(el, "volume")).toBe("volume=8");
    } finally {
      el.remove();
    }
  });
});
