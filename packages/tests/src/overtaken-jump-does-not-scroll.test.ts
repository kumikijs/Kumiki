import { describe, expect, it, onTestFinished, vi } from "vitest";
import { find, followLink, mountFeature, texts } from "./helpers/dom.ts";

describe("an in-page jump whose render's tile.mount reducer navigates on to another hash", () => {
  it("scrolls only the section the later jump names into view", async () => {
    const intoView = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(() => undefined);
    onTestFinished(() => intoView.mockRestore());
    const { root, errors } = await mountFeature("320-overtaken-jump-does-not-scroll", {
      router: "memory",
    });
    followLink(root, "Old");
    expect(texts(root)).toContain("at=new");
    expect(find(root, "#forwarded").textContent).toBe("forwarded=new ");
    expect(intoView.mock.contexts).toEqual([find(root, "#new")]);
    expect(errors).toEqual([]);
  });
});
