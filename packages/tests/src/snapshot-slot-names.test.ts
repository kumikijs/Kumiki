import { regression } from "@kumikijs/examples";
import { hydrate, renderToString } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished } from "vitest";
import { click, freshRoot, tick } from "./helpers/dom.ts";
import { loadApp } from "./helpers/load.ts";

const EXAMPLE = regression("snapshot-ignores-prototype-names");

/**
 * The page's snapshot text, with entries the app declares no slot for written ahead of its own,
 * and one for its volatile `draft`, as a server running a version that does not declare it
 * `volatile` writes.
 */
const SERVED = `{"toString": 5, "constructor": 9, "__proto__": {"injected": 1}, "retired": 2,
  "count": 4, "note": "served", "draft": "served"}`;

describe("a snapshot entry the app declares no slot for, or a volatile slot", () => {
  it("is skipped by hydration, which takes the app's other slots from the snapshot", async () => {
    const rendered = await renderToString(await loadApp(EXAMPLE));
    const app = await loadApp(EXAMPLE);
    const root = freshRoot();
    root.innerHTML = rendered.html;
    const slots = JSON.parse(SERVED) as Record<string, unknown>;
    const handle = hydrate(app, root, { ...rendered, snapshot: { ...rendered.snapshot, slots } });
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });
    await tick(0);

    expect(Object.keys(app.live ?? {}).sort()).toEqual(["count", "draft", "note", "route"]);
    expect(Object.getPrototypeOf(app.live)).toBe(Object.prototype);
    expect(root.textContent).toContain("count: 4");
    expect(root.textContent).toContain("note: served");
    expect(root.textContent).toContain("draft: blank");

    click(root, "bump");
    await tick(0);
    expect(root.textContent).toContain("count: 5");
  });
});
