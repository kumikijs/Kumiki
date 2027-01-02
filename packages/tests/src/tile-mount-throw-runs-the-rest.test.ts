import { regression } from "@kumikijs/examples";
import type { MountedApp } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { find, mountExample } from "./helpers/dom.ts";
import { SINK_DOWN, throwingLogger } from "./helpers/episodes.ts";
import { thrownBy } from "./helpers/thrown.ts";

describe("a tile.mount reducer the host's logger threw on", () => {
  it("leaves every other tile.mount and tile.unmount reducer of the render to run, then leaves the click", async () => {
    const { app, root } = await mountExample(regression("tile-mount-throw-runs-the-rest"), {
      episodeLogger: throwingLogger("recordReducer", (name) => name === "seeFirst"),
    });
    // Straight to the seam a click reaches, so the throw comes back here.
    const open = (): void => {
      (app as MountedApp)._dispatch("doOpen", {});
    };
    const thrown = thrownBy(open);
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(SINK_DOWN);
    expect(find(root, "#seen").textContent).toBe("seen=First Second -Closed ");
    expect(root.textContent).toContain("firstsecond");
    // They ran in that render, so the next one owes none of them.
    expect(thrownBy(open)).toBeUndefined();
    expect(find(root, "#seen").textContent).toBe("seen=First Second -Closed ");
  });
});
