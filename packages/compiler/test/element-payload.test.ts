import { describe, expect, it } from "vitest";
import { renderedRoot } from "./helpers/module.ts";
import { withRoot } from "./helpers/programs.ts";

type Node = { kind: string; children?: Node[]; props: Record<string, unknown> };

const SLOTS = "slot n : Int = 0\nslot flag : Bool = true\n";
const BUMP = "do= n := n + 1";

/** The node `call` renders as the root column's child, in a program that also holds `defs`. */
async function rendered(call: string, defs = ""): Promise<Node> {
  const column = await renderedRoot<Node>(withRoot(call, `${SLOTS}${defs}`), { prefix: "payload" });
  const node = column.children?.[0];
  if (!node) throw new Error(`${call} renders nothing`);
  return node;
}

describe("the payload a tile's props carry for `$el`", () => {
  it.each<[string, string, string]>([
    ["a built-in tile", `text("k") {tag: "a"}`, ""],
    ["a built-in tile's named argument", `link(to="/", text="k", tag="a")`, ""],
    ["a container", `row(text("k")) {tag: "a"}`, ""],
    ["a user tile's call", `Card {tag: "a"}`, `tile Card = text("c")`],
    [
      "a user tile's call, whose root holds the tile a reducer is on",
      `Card {tag: "a"}`,
      `reducer r on=ui.click(B) ${BUMP}\ntile B = button(text="x")\ntile Card = column(B)`,
    ],
  ])("is left off %s that no handler reads it from", async (_, call, defs) => {
    const { props } = await rendered(call, defs);
    expect(props).toMatchObject({ tag: "a" });
    expect(Object.hasOwn(props, "el")).toBe(false);
  });

  it.each<[string, string, string, Record<string, unknown>]>([
    [
      "a tile a reducer is on",
      "B",
      `reducer r on=ui.click(B) ${BUMP}\ntile B = button(text="x") {tag: "a"}`,
      { text: "x", tag: "a" },
    ],
    [
      "a tile inside the one a reducer is on",
      "Bar",
      `reducer r on=ui.click(Bar) ${BUMP}\ntile Bar = button(text="x") {tag: "a"}`,
      { text: "x", tag: "a" },
    ],
    [
      "a tile written with its handler",
      `button(text="x", onClick=r) {tag: "a"}`,
      `reducer r on=ui.click(Other) ${BUMP}\ntile Other = button(text="o")`,
      { text: "x", tag: "a" },
    ],
    [
      "a call of the tile a reducer is on",
      `B {tag: "a"}`,
      `reducer r on=ui.click(B) ${BUMP}\ntile B = button(text="x")`,
      { text: "x", tag: "a" },
    ],
    [
      "a call that names its handler",
      `B(onClick=r) {tag: "a"}`,
      `reducer r on=ui.click(Other) ${BUMP}\ntile Other = button(text="o")\ntile B = button(text="x")`,
      { text: "x", tag: "a" },
    ],
    [
      "a call of a tile whose whole body is the one a reducer is on",
      `Outer {tag: "a"}`,
      `reducer r on=ui.click(B) ${BUMP}\ntile B = button(text="x")\ntile Outer = B {size: "lg"}`,
      { text: "x", size: "lg", tag: "a" },
    ],
    [
      "a call of a tile a reducer is on in one branch of its body",
      `Either {tag: "a"}`,
      `reducer r on=ui.click(B) ${BUMP}\ntile B = button(text="x")\ntile Either = if flag then B else text("off")`,
      { text: "x", tag: "a" },
    ],
    [
      "a call whose root came to the fallback a reducer is on",
      `Outer {tag: "a"}`,
      `slot secret : Option(Text) = None
reducer r on=ui.click(Fb) ${BUMP}
tile Fb in=PanicInfo = button(text="Retry")
tile Risky error-boundary = Fb = text("s: " + secret.get)
tile Outer = Risky`,
      { text: "Retry", tag: "a" },
    ],
  ])("holds what is written on %s", async (_, call, defs, payload) => {
    const { props } = await rendered(call, defs);
    expect(props.el).toEqual(payload);
  });

  it("holds what each node of a list is written with, under a call that wires them all", async () => {
    const node = await renderedRoot<Node>(
      withRoot(
        `Rows {tag: "a"}`,
        `${SLOTS}slot names : List(Text) = ["p", "q"]
reducer r on=ui.click(Rows) ${BUMP}
tile Rows = for name in names button(text=name) {key: name}`,
      ),
      { prefix: "payload" },
    );
    expect(node.children?.map((c) => c.props.el)).toEqual([
      { text: "p", tag: "a" },
      { text: "q", tag: "a" },
    ]);
  });
});
