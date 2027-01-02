import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { find, followLink, mountExample, recordIntoView, texts } from "./helpers/dom.ts";

describe("an in-page jump whose render's tile.mount reducer navigates on to another hash", () => {
  it("scrolls only the section the later jump names into view", async () => {
    const scrolledIntoView = recordIntoView();
    const { root, errors } = await mountExample(regression("overtaken-jump-does-not-scroll"), {
      router: "memory",
    });
    followLink(root, "Old");
    expect(texts(root)).toContain("at=new");
    expect(find(root, "#forwarded").textContent).toBe("forwarded=new ");
    expect(scrolledIntoView()).toEqual([find(root, "#new")]);
    expect(errors).toEqual([]);
  });
});
