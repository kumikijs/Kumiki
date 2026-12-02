import { feature } from "@kumikijs/examples";
import { mount } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { hotSwap, type Running } from "../../cli/src/dev/hot-swap.ts";
import { click, freshRoot, texts } from "./helpers/dom.ts";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = feature("321-hot-update-keeps-slots");

describe("a hot update in kumiki dev", () => {
  it("keeps the count, and the page follows the clicks after it", async () => {
    const root = freshRoot();
    const running: Running = { app: await loadApp(EXAMPLE), handle: null };
    running.handle = mount(running.app, root);
    click(root, "More");
    click(root, "More");
    const shown: string[] = [];

    hotSwap(running, await loadApp(EXAMPLE), {
      mount: (app) => mount(app, root),
      onRemount: () => {},
      showError: (message) => shown.push(message),
    });
    expect(texts(root)).toContain("count=2");

    click(root, "More");
    expect(texts(root)).toContain("count=3");
    expect(shown).toEqual([]);
  });
});
