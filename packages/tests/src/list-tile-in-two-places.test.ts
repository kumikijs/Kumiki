import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { click, find, mountExample, mountSourceWithErrors, texts } from "./helpers/dom.ts";

/** The elements `#id` holds, in order. */
const childrenOf = (root: ParentNode, id: string): Element[] => [...find(root, `#${id}`).children];

describe("a for-bodied tile in two places under one parent", () => {
  it("keeps every element of both lists across an unrelated render", async () => {
    const { root, errors } = await mountExample(regression("list-tile-in-two-places"));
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
    const { root, errors } = await mountExample(regression("list-tile-in-two-places"));
    const [a1, b1, c1, a2, b2, c2] = childrenOf(root, "twice");
    click(root, "flip");
    const after = childrenOf(root, "twice");
    for (const [i, e] of [c1, b1, a1, c2, b2, a2].entries()) expect(after[i]).toBe(e);
    expect(errors).toEqual([]);
  });

  it("keeps the elements two arms of one if have in common", async () => {
    const { root, errors } = await mountExample(regression("list-tile-in-two-places"));
    const [a, , c, z] = childrenOf(root, "arms");
    click(root, "trim");
    const after = childrenOf(root, "arms");
    expect(after.map((e) => e.textContent)).toEqual(["row a", "row c", "row z"]);
    for (const [i, e] of [a, c, z].entries()) expect(after[i]).toBe(e);
    expect(errors).toEqual([]);
  });
});

describe("one loop reaches a parent's children from two or more places", () => {
  const program = (tiles: string, children: string): string => `
slot xs : List(Int) = [1, 2]
slot os : List(Int) = [1, 2]
slot up : Bool      = true
slot n  : Int       = 0
reducer tick on=ui.click(Tick) do= n := n + 1
                                   xs := xs.reverse
reducer flip on=ui.click(Flip) do= up := !up
reducer move on=ui.click(Move) do= xs := [1]
                                   os := [1, 2, 3]
tile Tick  = button(text="tick") {id: "tick"}
tile Flip  = button(text="flip") {id: "flip"}
tile Move  = button(text="move") {id: "move"}
tile Items = for x in xs text("item " + x.show)
tile Rows in=List(Int) = for x in $1 text("row " + x.show)
${tiles}
tile App = column(Tick, Flip, Move, text("n=" + n.show), column(${children}) {id: "list"})
app A
  caps   = []
  routes = {"/" -> App, "/404" -> App}
  init   = []`;
  const ITEMS = ["item 1", "item 2"];
  const reconcileErrors = (errors: readonly string[]): string[] =>
    errors.filter((line) => line.includes("reconcile"));

  // Each row lists the texts of every place's nodes, whose order `tick` reverses place by place.
  it.each<[string, string, string, string[][]]>([
    ["two bare names", "", "Items, Items", [ITEMS, ITEMS]],
    ["three", "", "Items, Items, Items", [ITEMS, ITEMS, ITEMS]],
    ["two around another", "", 'Items, text("x") {key: "x"}, Items', [ITEMS, ["x"], ITEMS]],
    ["a call with a block", "", `Items {tone: "muted"}, Items`, [ITEMS, ITEMS]],
    ["another tile that renders it", "tile Also = Items", "Items, Also", [ITEMS, ITEMS]],
    [
      "a loop around it",
      "tile Outer = for o in os Items",
      "Outer, Outer",
      [ITEMS, ITEMS, ITEMS, ITEMS],
    ],
    ["a when", "", "Items, when(up, Items)", [ITEMS, ITEMS]],
    ["an arm of an if", "", `Items, if up then Items else text("none")`, [ITEMS, ITEMS]],
    [
      "an arm of a match",
      "",
      "Items, match Some(1) with | Some(_) -> Items | None -> Items",
      [ITEMS, ITEMS],
    ],
    [
      "nodes with explicit keys",
      "tile Keyed = for x in xs text(x.show) {key: x.show}",
      "Keyed, Keyed",
      [
        ["1", "2"],
        ["1", "2"],
      ],
    ],
    [
      "a call whose key spells the other's place",
      "",
      `Items {key: "1"}, Items, Items`,
      [ITEMS, ITEMS, ITEMS],
    ],
    [
      "a fallback that renders it",
      "tile Boom error-boundary=Items = text(xs[9].show)",
      "Boom, Items",
      [ITEMS, ITEMS],
    ],
  ])("through %s", async (_what, tiles, children, places) => {
    const { root, errors } = await mountSourceWithErrors(program(tiles, children));
    const before = childrenOf(root, "list");
    expect(before.map((e) => e.textContent)).toEqual(places.flat());
    click(root, "tick");
    const after = childrenOf(root, "list");
    const rest = [...before];
    const moved = places.flatMap((texts) => rest.splice(0, texts.length).reverse());
    expect(after).toHaveLength(moved.length);
    for (const [i, e] of after.entries()) expect(e).toBe(moved[i]);
    expect(reconcileErrors(errors)).toEqual([]);
  });

  it("through a when that goes off and comes back, which leaves the other place alone", async () => {
    const { root, errors } = await mountSourceWithErrors(program("", "when(up, Items), Items"));
    const kept = childrenOf(root, "list").slice(2);
    const shown = (): (string | null)[] => childrenOf(root, "list").map((e) => e.textContent);
    click(root, "flip");
    expect(shown()).toEqual(ITEMS);
    for (const [i, e] of childrenOf(root, "list").entries()) expect(e).toBe(kept[i]);
    click(root, "flip");
    expect(shown()).toEqual([...ITEMS, ...ITEMS]);
    for (const [i, e] of childrenOf(root, "list").slice(2).entries()) expect(e).toBe(kept[i]);
    expect(reconcileErrors(errors)).toEqual([]);
  });

  it("makes an element that moves to another place a new one", async () => {
    const { root, errors } = await mountSourceWithErrors(
      program("", "Rows(xs), Rows(os.filter(!xs.contains($1)))"),
    );
    // `move` takes 2 out of the first list, so the second takes it in.
    const [one, two] = childrenOf(root, "list");
    click(root, "move");
    const after = childrenOf(root, "list");
    expect(after.map((e) => e.textContent)).toEqual(["row 1", "row 2", "row 3"]);
    expect(after[0]).toBe(one);
    expect(after[1]).not.toBe(two);
    expect(reconcileErrors(errors)).toEqual([]);
  });
});
