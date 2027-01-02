import { regression } from "@kumikijs/examples";
import { type AppShape, defineKumikiElement } from "@kumikijs/runtime";
import { describe, expect, it, vi } from "vitest";
import { press, shown } from "./helpers/dom.ts";
import { freshTag } from "./helpers/element.ts";
import { loadApp, loadFactory } from "./helpers/load.ts";

const FILE = regression("element-remounts-after-dispose-throw");

/** Runs `act` while taking the `online` listener off the window throws `thrown`. */
function whileOnlineStaysOn(thrown: Error, act: () => void): void {
  const off = window.removeEventListener.bind(window);
  const spy = vi.spyOn(window, "removeEventListener").mockImplementation((type, listener, opts) => {
    if (type === "online") throw thrown;
    off(type, listener, opts);
  });
  try {
    act();
  } finally {
    spy.mockRestore();
  }
}

describe("a custom element whose app threw as it was disposed on disconnect", () => {
  it.each<[string, string, () => Promise<AppShape | (() => AppShape)>, string]>([
    // One shared app keeps its state into the next mount.
    ["one shared app", "remount-shared-widget", () => loadApp(FILE), "clicks=2"],
    ["a createApp factory", "remount-factory-widget", () => loadFactory(FILE), "clicks=1"],
  ])("lets the throw out and mounts %s again when put back later", async (_, base, load, after) => {
    const tag = freshTag(base);
    defineKumikiElement(tag, await load());
    const el = document.createElement(tag);
    document.body.appendChild(el);
    try {
      await press(el, "+1");
      expect(shown(el, "clicks")).toBe("clicks=1");
      const stuck = new Error("listener stuck");
      vi.useFakeTimers();
      whileOnlineStaysOn(stuck, () => {
        el.remove();
        expect(() => vi.runAllTimers()).toThrow(stuck);
      });
      vi.useRealTimers();
      document.body.appendChild(el);
      expect(shown(el, "online")).toBe("online");
      window.dispatchEvent(new Event("offline"));
      expect(shown(el, "online")).toBe("offline");
      await press(el, "+1");
      expect(shown(el, "clicks")).toBe(after);
    } finally {
      vi.useRealTimers();
      el.remove();
    }
  });
});
