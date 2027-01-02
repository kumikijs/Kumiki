import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { find, followLink, mountExample } from "./helpers/dom.ts";
import { SINK_DOWN, throwingLogger } from "./helpers/episodes.ts";
import { thrownBy } from "./helpers/thrown.ts";

describe("a route.enter reducer the host's logger threw on", () => {
  it("leaves the event's other reducers to run and shows the route entered, then hands the throw to the link's listener", async () => {
    const { root, errors } = await mountExample(regression("route-enter-throw-runs-the-rest"), {
      router: "memory",
      episodeLogger: throwingLogger("recordReducer", (name) => name === "seeFirst"),
    });
    // Vitest turns off happy-dom's error capture, so the listener's throw comes back out of the
    // click; a browser reports it to `window`'s `error` event instead.
    const thrown = thrownBy(() => followLink(root, "Next"));
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(SINK_DOWN);
    expect(find(root, "#seen").textContent).toBe("seen=-Home First Second ");
    expect(root.textContent).toContain("Next page");
    expect(errors).toEqual([]);
  });
});
