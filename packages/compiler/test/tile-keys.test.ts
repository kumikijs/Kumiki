import { _stdlib } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { compileOrFail, keyedLoopsIn, renderedRoot } from "./helpers/module.ts";
import { withApp } from "./helpers/programs.ts";

type Node = {
  key?: string;
  place?: string;
  props?: { _tile?: string | string[]; el?: { key?: unknown } };
  children?: Node[];
};

/** The tree `/` of the program `defs` completes renders. */
const rendered = (defs: string): Promise<Node> =>
  renderedRoot<Node>(withApp(defs), { prefix: "keys" });

/** The key of each node the tile `tile` renders in `tree`, in document order. */
function keysOf(tree: Node, tile: string): (string | undefined)[] {
  const keys: (string | undefined)[] = [];
  const walk = (n: Node): void => {
    if ([n.props?._tile ?? []].flat().includes(tile)) keys.push(n.key);
    for (const c of n.children ?? []) walk(c);
  };
  walk(tree);
  return keys;
}

/** The keys the runtime gives the elements of `xs` in the loop named `loop`. */
const loopKeys = (xs: readonly unknown[], loop: string): string[] => _stdlib.loopKeys(xs, loop);

describe("stable tile identity (key)", () => {
  it("lifts an explicit {key: expr} on a builtin tile call to a top-level `key` field", async () => {
    const tree = await rendered(`slot xs : List(Int) = [1, 2, 3]
tile Row = text("row")
tile App = column(for x in xs Row {key: x.show})`);
    expect(keysOf(tree, "Row")).toEqual(["1", "2", "3"]);
    for (const row of tree.children ?? []) expect(row.props?.el?.key).toBeUndefined();
  });

  it("synthesizes an implicit key from the loop variable when the tile-for body omits {key: ...}", async () => {
    const tree = await rendered(`slot xs : List(Int) = [1, 2, 3]
tile Row = text("row")
tile App = column(for x in xs Row)`);
    expect(keysOf(tree, "Row")).toEqual(loopKeys([1, 2, 3], "App_0"));
  });

  it("does not synthesize an implicit key outside of a for iteration", async () => {
    const tree = await rendered(`tile Row = text("row")
tile App = column(Row)`);
    expect(keysOf(tree, "Row")).toEqual([undefined]);
  });

  const [outerKey] = loopKeys([1], "App_0");
  it.each([
    ["under a row", "row(for i in inner Cell)", loopKeys([2, 3], "App_1")],
    // The outer loop keys the list the inner one renders, so each key holds both of them.
    [
      "directly",
      "for i in inner Cell",
      loopKeys([2, 3], "App_1").map((inner) => JSON.stringify([outerKey, inner])),
    ],
  ])("keys a for nested %s in a for by the inner loop's elements", async (_, nest, keys) => {
    const tree = await rendered(`slot outer : List(Int) = [1]
slot inner : List(Int) = [2, 3]
tile Cell = text("c")
tile App = column(for o in outer ${nest})`);
    expect(keysOf(tree, "Cell")).toEqual(keys);
  });

  it("propagates the implicit key through TileWhen (for x in xs when(cond, Row))", async () => {
    const tree = await rendered(`slot xs : List(Int) = [1, 2, 3]
tile Row = text("row")
tile App = column(for x in xs when(x > 0, Row))`);
    expect(keysOf(tree, "Row")).toEqual(loopKeys([1, 2, 3], "App_0"));
  });

  it("propagates the implicit key through TileMatch (for id in ids match kind with |A -> Row)", async () => {
    const tree = await rendered(`type Kind = A | B
slot kind : Kind = A
slot ids : List(Int) = [1, 2, 3]
tile Row = text("row")
tile App = column(for id in ids match kind with |A -> Row |B -> Row)`);
    expect(keysOf(tree, "Row")).toEqual(loopKeys([1, 2, 3], "App_0"));
  });

  it("resets the implicit key at user-tile boundaries (inner for uses its own loop var)", async () => {
    const tree = await rendered(`slot outer : List(Int) = [1]
slot inner : List(Int) = [2, 3]
tile Cell = text("c")
tile Inner = column(for i in inner Cell)
tile Outer = column(Inner)
tile App = column(for o in outer Outer)`);
    expect(keysOf(tree, "Outer")).toEqual(loopKeys([1], "App_0"));
    expect(keysOf(tree, "Cell")).toEqual(loopKeys([2, 3], "Inner_0"));
  });

  it("names a loop by its tile and its ordinal there, so an edit above it keeps every key", async () => {
    const tiles = `tile Row = text("row")
tile App = column(for x in xs Row, for y in xs when(y > 1, Row))`;
    const keys = async (above: string) =>
      keysOf(await rendered(`slot xs : List(Int) = [1, 2, 3]\n${above}${tiles}`), "Row");
    const before = await keys("");
    expect(before).toEqual([
      ...loopKeys([1, 2, 3], "App_0"),
      ...loopKeys([1, 2, 3], "App_1").slice(1),
    ]);
    expect(await keys('\n\n\ntile Other = text("other")\n')).toEqual(before);
  });

  const items = loopKeys([1, 2], "Items_0");
  const outer = loopKeys([7], "Outer_0");
  const under = (lead: string | number, keys: readonly string[]): string[] =>
    keys.map((key) => {
      const own: unknown = key.startsWith("[") ? JSON.parse(key) : key;
      return JSON.stringify([lead, own].flat());
    });
  const nested = outer.flatMap((key) => under(key, items));
  it.each<[string, string, (string | undefined)[]]>([
    ["leads each by its place", "Items, Items", [...under(0, items), ...under(1, items)]],
    [
      "counts the places over every child written",
      'Items, text("x"), Items',
      [...under(0, items), undefined, ...under(2, items)],
    ],
    [
      "leads the arm of an if by the place of the if",
      'text("x"), if up then Items else text("none"), Items',
      [undefined, ...under(1, items), ...under(2, items)],
    ],
    ["leads a nest of loops once", "Outer, Outer", [...under(0, nested), ...under(1, nested)]],
    ["leaves a loop no other child renders as it is", 'Items, text("x")', [...items, undefined]],
    [
      "leaves a loop another child holds in a container",
      "Items, row(Items)",
      [...items, undefined],
    ],
    ["leaves a loop another child renders inside its own", "Outer, Items", [...nested, ...items]],
    [
      "leaves a loop another child renders under a key",
      'Items {key: "k"}, Items',
      [...under("k", items), ...items],
    ],
  ])("%s: column(%s)", async (_, children, keys) => {
    const tree = await rendered(`slot xs : List(Int) = [1, 2]
slot os : List(Int) = [7]
slot up : Bool = true
tile Items = for x in xs text(x.show)
tile Outer = for o in os Items
tile App = column(${children})`);
    expect(tree.children?.map((child) => child.key)).toEqual(keys);
  });

  // Whether a loop computes keys nobody reads shows only in the module.
  it.each([
    ["its own key", "text(x.show) {key: x.show}"],
    // `__fk0` is what the module calls the first loop's key.
    ["its own key and a text that spells its key's name", 'text("__fk0") {key: x.show}'],
  ])("computes no implicit keys for a loop whose every tile call has %s", (_, body) => {
    const js = compileOrFail(
      withApp(`slot xs : List(Int) = [1, 2, 3]
tile App = column(for x in xs ${body}, for y in xs text(y.show))`),
    );
    // Only the second loop, whose `text` has no key, reads an implicit one.
    expect(keyedLoopsIn(js)).toEqual(["App_1"]);
  });
});

describe("the place of a child with no key", () => {
  const placesIn = async (children: string): Promise<(string | undefined)[]> => {
    const tree = await rendered(`slot xs : List(Int) = [1, 2]
slot up : Bool = true
tile Items = for x in xs Row
tile Hint = when(up, Row)
tile Named = text("named") {key: "n"}
tile Row = text("row")
tile App = column(${children})`);
    return (tree.children ?? []).map((child) => child.place ?? (child.key ? "keyed" : undefined));
  };

  it.each<[string, string, (string | undefined)[]]>([
    [
      "beside a for",
      'text("a"), for x in xs Row, text("b")',
      ["App.0.0", "keyed", "keyed", "App.0.2"],
    ],
    [
      "beside a call of a tile that renders a for",
      'text("a"), Items',
      ["App.0.0", "keyed", "keyed"],
    ],
    [
      "beside a for in a branch not taken",
      'text("a"), if up then text("b") else Items',
      ["App.0.0", "App.0.1"],
    ],
    ["beside a when", 'text("a"), when(up, Row), text("b")', ["App.0.0", "App.0.1", "App.0.2"]],
    ["beside a call of a tile that renders a when", 'Hint, text("a")', ["App.0.0", "App.0.1"]],
    [
      "beside a when in a branch",
      'if up then text("a") else Hint, text("b")',
      ["App.0.0", "App.0.1"],
    ],
    [
      "counting a when that renders nothing",
      "when(not up, Row), Items, Row",
      ["keyed", "keyed", "App.0.2"],
    ],
  ])("is written %s: column(%s)", async (_, children, places) => {
    expect(await placesIn(children)).toEqual(places);
  });

  it("is written beside a key an author wrote, on the call or in the tile it calls", async () => {
    expect((await placesIn('text("a"), Row {key: "k"}'))[0]).toBe("App.0.0");
    expect((await placesIn('text("a"), Named'))[0]).toBe("App.0.0");
  });

  it("tells the children of one container from those of another", async () => {
    const tree = await rendered(`slot xs : List(Int) = [1, 2]
tile Items = for x in xs text(x.show)
tile Page  = column(text("page"), Items)
tile App   = row(column(text("a"), Items), column(text("b"), Items), Page, Page)`);
    const firsts = (tree.children ?? []).map((column) => column.children?.[0]?.place);
    expect(firsts).toEqual(["App.1.0", "App.4.0", "Page.0.0", "Page.0.0"]);
  });

  it.each([
    ["every child is always one node", 'text("a"), row(Items), if up then Row else text("b")', 3],
    ["the one that comes and goes is alone", "when(up, Row)", 1],
  ])("is not written where %s", async (_, children, count) => {
    expect(await placesIn(children)).toEqual(new Array(count).fill(undefined));
  });
});
