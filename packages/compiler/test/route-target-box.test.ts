import { describe, expect, it } from "vitest";
import { renderedRoot } from "./helpers/module.ts";
import { withApp } from "./helpers/programs.ts";

type Node = { kind: string; children?: Node[] };

/** Slots, and tiles whose bodies come to a list, to nothing, and to one node, for `App` to place. */
const DEFS = `type Mode = Many | One
slot xs   : List(Text) = ["a", "b"]
slot yes  : Bool = true
slot no   : Bool = false
slot mode : Mode = Many
fn first(ys: List(Text)) -> Text = ys.get(0).get
tile Items = for x in xs text(x)
tile Maybe = when(no, text("shown"))
tile Page = column(Items)
tile Oops = text("oops")
tile Rows in=List(Text) = for x in $1 text(x)
tile Row in=Text = text($1)
tile Broken error-boundary=Items = text(first([]))
tile Chained error-boundary=Broken = text(first([]))
tile Guarded error-boundary=Oops = text(first([]))`;

/** The node the first route of a program whose route target is `tile App<app>` renders. */
const target = (app: string): Promise<Node> =>
  renderedRoot<Node>(withApp(`${DEFS}\ntile App${app}`), { prefix: "route-target" });

describe("the node a route target is placed as", () => {
  it.each([
    ["a for", " = for x in xs text(x)", ["text", "text"]],
    ["a when", ` = when(yes, text("shown"))`, ["text"]],
    ["a call of a for-bodied tile", " = Items", ["text", "text"]],
    ["a call of a when-bodied tile", " = Maybe", []],
    ["a call of a for-bodied tile that takes an input", " = Rows(xs)", ["text", "text"]],
    [
      "an arm that is not the one taken",
      ` = if yes then text("y") else match mode with | Many -> Items | One -> text("x")`,
      ["text"],
    ],
    [
      "a match under an if",
      ` = if yes then match mode with | Many -> Items | One -> text("x") else text("y")`,
      ["text", "text"],
    ],
    [
      "its own fallback, for a body that is one node",
      ` error-boundary=Items = text("one")`,
      ["text"],
    ],
    ["the fallback of a tile it calls", " = Broken", ["text", "text"]],
    ["the fallback of that tile's fallback", " = Chained", ["text", "text"]],
  ])("is a box when a list, or nothing, may come from %s", async (_what, app, children) => {
    const node = await target(app);
    expect(node.kind).toBe("box");
    expect(node.children?.map((c) => c.kind)).toEqual(children);
  });

  it.each([
    ["a builtin that holds a list", " = column(Items)", "column"],
    ["a call of a one-node tile", " = Page", "column"],
    ["a call of a one-node tile that takes an input", ` = Row("a")`, "text"],
    [
      "an if and a match of one-node arms",
      ` = if yes then Page else match mode with | Many -> Page | One -> text("x")`,
      "column",
    ],
    ["a one-node fallback of its own", ` error-boundary=Oops = text("one")`, "text"],
    ["a one-node fallback of a tile it calls", " = Guarded", "text"],
  ])("is the target's own node for %s", async (_what, app, kind) => {
    expect((await target(app)).kind).toBe(kind);
  });
});
