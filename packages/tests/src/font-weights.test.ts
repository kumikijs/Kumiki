import { feature } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { click, mountExample, mountSource, served, tick } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";

const fontOf = (root: ParentNode, id: string) => {
  const { fontWeight, fontStyle, fontSize } = (root.querySelector(`#${id}`) as HTMLElement).style;
  return [fontWeight, fontStyle, fontSize].filter((v) => v !== "").join(" ");
};

describe("weight, bold and italic", () => {
  it("read the active theme, fall back to the built-in weights, and follow a switch", async () => {
    const { root, errors } = await mountExample(feature("459-font-weights"));
    const fonts = () =>
      ["quiet", "medium", "heavy", "figures", "due", "fine"].map((id) => fontOf(root, id));
    expect(fonts()).toEqual(["400", "500", "900", "650", "italic", "11px"]);

    click(root, "Urgent");
    expect(fontOf(root, "due")).toBe("650 italic");

    click(root, "Other theme");
    await tick(0);
    expect(fonts()).toEqual(["400", "500", "800", "650", "700 italic", "12px"]);

    click(root, "Urgent");
    expect(fontOf(root, "due")).toBe("italic");
    expect(errors).toEqual([]);
  });

  it.each([
    ["a mount", async (src: string) => (await mountSource(src)).root],
    ["the page the server renders", async (src: string) => served(await loadSource(src))],
  ])("are the same in %s", async (_path, render) => {
    const root = await render(`
theme T = {typography: {weight: {heavy: 900}}}
tile App = column(
  text("a") {weight: "heavy", id: "token"},
  text("b") {weight: 650, id: "number"},
  text("c") {weight: "lighter", id: "css"},
  text("d") {bold: true, italic: true, id: "both"},
  text("e") {bold: true, weight: "medium", id: "weight-wins"},
  text("f") {bold: false, italic: false, id: "neither"},
  text("g") {style: {font-weight: @typography.weight.heavy}, id: "ref"},
  text("h") {style: {font-weight: @typography.weight.medium}, id: "ref-default"})
app A
    caps   = []
    theme  = T
    routes = {"/" -> App, "/404" -> App}
    init   = []
`);
    const fonts = [
      "token",
      "number",
      "css",
      "both",
      "weight-wins",
      "neither",
      "ref",
      "ref-default",
    ];
    expect(fonts.map((id) => fontOf(root, id))).toEqual([
      "900",
      "650",
      "lighter",
      "700 italic",
      "500",
      "",
      "900",
      "500",
    ]);
  });
});
