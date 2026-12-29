import { describe, expect, it } from "vitest";
import { renderedRoot } from "./helpers/module.ts";
import { withApp } from "./helpers/programs.ts";

type Node = { written?: number; children?: Node[] };

const DEFS = `slot first : Text = "a"
slot last : Text = "b"

slot size : Text = "s"
slot names : List(Text) = ["a", "b"]
slot rows : List({ name: Text }) = [{name: "a"}, {name: "b"}]
slot at : Int = 0
slot some : Option(Text) = Some("a")
tile Field in=Text = input(value=$1)
tile Named in=Text = column(text($1), input(bind=first))
tile Called in=Text = input(value=first, id=$1)
tile Search in=Text = input(placeholder=$1)
tile Save = button(text="Save")
tile Act in=Text = button(text=$1)
tile Go = button(text="Go")
tile Row in={ name: Text } = input(value=$1.name)`;

/** The number of each control the tile `App` with these children renders, in document order. */
async function numbersOf(children: string): Promise<(number | undefined)[]> {
  const program = withApp(`${DEFS}\ntile App = column(${children})`);
  const numbers: (number | undefined)[] = [];
  const walk = (node: Node): void => {
    if (node.children) node.children.forEach(walk);
    else numbers.push(node.written);
  };
  walk(await renderedRoot<Node>(program, { prefix: "written" }));
  return numbers;
}

describe("the number that says which control the program writes", () => {
  it.each([
    ["bound to one slot", "input(bind=first), textarea(bind=first, rows=3)"],
    ["of one tile, given another text to show beside it", `Named("a"), Named("b")`],
    ["that show one value", `input(value=first), input(value=first, type="password")`],
    ["of one tile, given the same", "Field(first), row(Field(first))"],
    ["of a tile and of its call, that show one value", "Field(first), input(value=first)"],
    ["that a `for` renders for each element", "for r in rows Row(r)"],
    [
      "of a `for` and of another over the same list",
      "for n in names Field(n), for m in names box(input(value=m))",
    ],
    ["with nothing of the program's state, written once", `Search("a"), Search("a")`],
    ["that are one button", "Save, row(Save)"],
    [
      "that are one button, whatever its text is by now",
      "row(button(text=first)), card(button(text=first))",
    ],
  ])("is one for controls %s", async (_, children) => {
    const numbers = (await numbersOf(children)).filter((n) => n !== undefined);
    expect(numbers.length).toBeGreaterThan(1);
    expect(new Set(numbers).size).toBe(1);
  });

  it.each([
    ["bound to two slots", "input(bind=first), input(bind=last)"],
    ["bound to two entries", "input(bind=rows[0].name), input(bind=rows[at].name)"],
    ["that show two values", "input(value=first), input(value=last)"],
    ["of one tile, given two values", "Field(first), Field(last)"],
    ["of one tile, given two ids", `Called("a"), Called("b")`],
    ["of two lists", "for n in names Field(n), for r in rows Row(r)"],
    [
      "of a `match` and of what it matches",
      `Field(first), match some with | Some(v) -> Field(v) | None -> Field(last)`,
    ],
    ["of two choices", `radio(bind=size, value="s"), radio(bind=size, value="m")`],
    ["that start with nothing, written twice", `input(value="", type="password"), input(value="")`],
    ["with nothing of the program's state, given two texts", `Search("a"), Search("b")`],
    ["that are two buttons", `Act("Next"), Act("Delete")`],
    ["that are one button given two tasks", "Go {task: first}, Go {task: last}"],
    ["that are two links", `link(to="/a", text="go"), link(to="/b", text="go")`],
  ])("differs for controls %s", async (_, children) => {
    const numbers = await numbersOf(children);
    expect(new Set(numbers).size).toBeGreaterThan(1);
  });
});
