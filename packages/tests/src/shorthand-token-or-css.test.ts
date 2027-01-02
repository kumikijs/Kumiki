import { feature } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { click, mountExample, tick } from "./helpers/dom.ts";

describe("a shorthand prop's value", () => {
  it("is a token of the theme, a built-in one, or CSS as written", async () => {
    const { root, errors } = await mountExample(feature("444-a-shorthand-takes-a-token-or-css"));
    const color = (id: string): string =>
      (root.querySelector(`#${id}`) as HTMLElement).style.getPropertyValue("color");
    const colors = () => ["theme", "built-in", "named", "spelled", "branch"].map(color);
    expect(colors()).toEqual(["#6633cc", "#0070f3", "teal", "#0a7c2f", "gray"]);

    click(root, "flip");
    await tick(0);
    expect(color("branch")).toBe("#6633cc");
    expect(errors).toEqual([]);
  });
});
