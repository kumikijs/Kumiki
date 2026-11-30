import type { MountedApp } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { find, mountFeature } from "./helpers/dom.ts";
import { SINK_DOWN, throwingLogger } from "./helpers/episodes.ts";
import { thrownBy } from "./helpers/thrown.ts";

describe("an in-page jump whose render's tile.mount reducer the host's logger threw on", () => {
  it("shows the section the hash names and scrolls it into view, then leaves the link", async () => {
    const intoView = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(() => undefined);
    onTestFinished(() => intoView.mockRestore());
    const { app, root } = await mountFeature("317-in-page-jump-throw-still-scrolls", {
      router: "memory",
      episodeLogger: throwingLogger("recordReducer", (name) => name === "seeDetails"),
    });
    // Straight to the seam a link reaches, so the throw comes back here.
    const thrown = thrownBy(() => (app as MountedApp)._navigate("#details"));
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(SINK_DOWN);
    expect(find(root, "#seen").textContent).toBe("seen=Details ");
    expect(intoView.mock.contexts).toEqual([find(root, "#details")]);
  });
});
