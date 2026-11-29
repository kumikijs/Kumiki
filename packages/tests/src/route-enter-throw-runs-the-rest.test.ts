import type { MountedApp } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { find, mountFeature } from "./helpers/dom.ts";
import { SINK_DOWN, throwingLogger } from "./helpers/episodes.ts";
import { thrownBy } from "./helpers/thrown.ts";

describe("a route.enter reducer the host's logger threw on", () => {
  it("leaves the event's other reducers to run and shows the route entered, then leaves the link", async () => {
    const { app, root } = await mountFeature("315-route-enter-throw-runs-the-rest", {
      router: "memory",
      episodeLogger: throwingLogger("recordReducer", (name) => name === "seeFirst"),
    });
    // Straight to the seam a link reaches, so the throw comes back here.
    const thrown = thrownBy(() => (app as MountedApp)._navigate("/next"));
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(SINK_DOWN);
    expect(find(root, "#seen").textContent).toBe("seen=-Home First Second ");
    expect(root.textContent).toContain("Next page");
  });
});
