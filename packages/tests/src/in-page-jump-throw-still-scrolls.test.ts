import { describe, expect, it, onTestFinished, vi } from "vitest";
import { find, followLink, mountFeature } from "./helpers/dom.ts";
import { SINK_DOWN, throwingLogger } from "./helpers/episodes.ts";
import { thrownBy } from "./helpers/thrown.ts";

describe("an in-page jump whose render's tile.mount reducer the host's logger threw on", () => {
  it("shows the section the hash names and scrolls it into view, then hands the throw to the link's listener", async () => {
    const intoView = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(() => undefined);
    onTestFinished(() => intoView.mockRestore());
    const { root, errors } = await mountFeature("317-in-page-jump-throw-still-scrolls", {
      router: "memory",
      episodeLogger: throwingLogger("recordReducer", (name) => name === "seeDetails"),
    });
    // Vitest turns off happy-dom's error capture, so the listener's throw comes back out of the
    // click; a browser reports it to `window`'s `error` event instead.
    const thrown = thrownBy(() => followLink(root, "Details"));
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(SINK_DOWN);
    expect(find(root, "#seen").textContent).toBe("seen=Details ");
    expect(intoView.mock.contexts).toEqual([find(root, "#details")]);
    expect(errors).toEqual([]);
  });
});
