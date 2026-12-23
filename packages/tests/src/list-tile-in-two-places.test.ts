import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { click, find, mountApp, mountFeature, texts } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

/** The elements `#id` holds, in order. */
const childrenOf = (root: ParentNode, id: string): Element[] => [...find(root, `#${id}`).children];

describe("a for-bodied tile in two places under one parent", () => {
  it("keeps every element of both lists across an unrelated render", async () => {
    const { root, errors } = await mountFeature("151-list-tile-in-two-places");
    const before = childrenOf(root, "twice");
    expect(before.map((e) => e.textContent)).toEqual([
      "tag a",
      "tag b",
      "tag c",
      "tag a",
      "tag b",
      "tag c",
    ]);
    click(root, "tick");
    expect(texts(root)).toContain("n=1");
    const after = childrenOf(root, "twice");
    expect(after).toHaveLength(before.length);
    for (const [i, e] of after.entries()) expect(e).toBe(before[i]);
    expect(errors).toEqual([]);
  });

  it("moves each list's own elements when the list is reordered", async () => {
    const { root, errors } = await mountFeature("151-list-tile-in-two-places");
    const [a1, b1, c1, a2, b2, c2] = childrenOf(root, "twice");
    click(root, "flip");
    const after = childrenOf(root, "twice");
    for (const [i, e] of [c1, b1, a1, c2, b2, a2].entries()) expect(after[i]).toBe(e);
    expect(errors).toEqual([]);
  });

  it("keeps the elements two arms of one if have in common", async () => {
    const { root, errors } = await mountFeature("151-list-tile-in-two-places");
    const [a, , c, z] = childrenOf(root, "arms");
    click(root, "trim");
    const after = childrenOf(root, "arms");
    expect(after.map((e) => e.textContent)).toEqual(["row a", "row c", "row z"]);
    for (const [i, e] of [a, c, z].entries()) expect(after[i]).toBe(e);
    expect(errors).toEqual([]);
  });
});

describe("one loop reaches a parent's children from two places", () => {
  const program = (tiles: string, children: string): string => `
slot xs : List(Int) = [1, 2]
slot up : Bool      = true
slot n  : Int       = 0
reducer tick on=ui.click(Tick) do= n := n + 1
                                   xs := xs.reverse
tile Tick  = button(text="tick")
tile Items = for x in xs text("item " + x.show)
${tiles}
tile App = column(Tick, text("n=" + n.show), column(${children}) {id: "list"})
app A
  caps   = []
  routes = {"/" -> App, "/404" -> App}
  init   = []`;
  const TWICE = ["item 1", "item 2", "item 1", "item 2"];

  it.each<[string, string, string, string[]]>([
    ["two bare names", "", "Items, Items", TWICE],
    ["a call with a block", "", `Items {tone: "muted"}, Items`, TWICE],
    ["another tile that renders it", "tile Also = Items", "Items, Also", TWICE],
    ["a when", "", "Items, when(up, Items)", TWICE],
    ["an arm of an if", "", `Items, if up then Items else text("none")`, TWICE],
    [
      "an arm of a match",
      "",
      "Items, match Some(1) with | Some(_) -> Items | None -> Items",
      TWICE,
    ],
    [
      "nodes with explicit keys",
      "tile Keyed = for x in xs text(x.show) {key: x.show}",
      "Keyed, Keyed",
      ["1", "2", "1", "2"],
    ],
    [
      "a call whose key spells the other's place",
      "",
      `Items {key: "1"}, Items, Items`,
      [...TWICE, "item 1", "item 2"],
    ],
    [
      "a fallback that renders it",
      "tile Boom error-boundary=Items = text(xs[9].show)",
      "Boom, Items",
      TWICE,
    ],
  ])("through %s", async (_what, tiles, children, want) => {
    const app = await loadSource(program(tiles, children));
    const { root, handle } = mountApp(app);
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });
    const seen = vi.spyOn(console, "error").mockImplementation(() => {});
    const before = childrenOf(root, "list");
    expect(before.map((e) => e.textContent)).toEqual(want);
    seen.mockClear();
    click(root, "tick");
    const after = childrenOf(root, "list");
    expect(after).toHaveLength(before.length);
    const swapped = before.map((_, i) => before[i % 2 === 0 ? i + 1 : i - 1]);
    for (const [i, e] of after.entries()) expect(e).toBe(swapped[i]);
    const reconcile = seen.mock.calls.filter(([line]) => String(line).includes("reconcile"));
    expect(reconcile).toEqual([]);
  });
});
