import type { RuntimeDiagnostic } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { click, mountApp } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";

/** An app whose one page is a column of `children`, and whose `edit` button runs `edit`. */
const program = (children: string, edit: string, defs = "") => `
slot xs   : List(Int) = [1, 2, 3]
slot open : Bool      = false
${defs}
reducer change on=ui.click(Edit) do= ${edit}
tile Edit = button(text="edit") {id: "edit"}
tile App  = column(Edit, column(${children}) {id: "held"})
app Beside
  caps   = []
  routes = {"/" -> App, "/404" -> App}
  init   = []`;

/**
 * Runs `edit` once. `from` is, for each child then in the column, the index of the child whose
 * element it is, or -1 for a new element.
 */
async function edited(source: string) {
  const diagnostics: RuntimeDiagnostic[] = [];
  const { root, handle } = mountApp(await loadSource(source), {
    onDiagnostic: (d) => diagnostics.push(d),
  });
  onTestFinished(() => {
    handle.dispose();
    root.remove();
  });
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => errors.mockRestore());
  const held = root.querySelector("#held") as HTMLElement;
  const before = [...held.children];
  click(root, "edit");
  const after = [...(root.querySelector("#held") as HTMLElement).children];
  return {
    from: after.map((el) => before.indexOf(el)),
    texts: after.map((el) => el.textContent),
    sameColumn: root.querySelector("#held") === held,
    diagnostics,
    errors: errors.mock.calls.map(([line]) => String(line).split("\n")[0]),
  };
}

const LOOP = `for x in xs text("item " + x.show)`;

describe("a for beside a child with no key", () => {
  it.each<[string, string, string, number[]]>([
    ["a reorder", `heading("items"), ${LOOP}`, "xs := xs.reverse", [0, 3, 2, 1]],
    ["an insert", `heading("items"), ${LOOP}`, "xs := xs.prepend(0)", [0, -1, 1, 2, 3]],
    ["a remove", `heading("items"), ${LOOP}, text("end")`, "xs := xs.tail", [0, 2, 3, 4]],
    ["a row edited where it stands", `heading("items"), ${LOOP}`, "xs[0] := 9", [0, 1, 2, 3]],
    [
      "a row edited to the value of the next",
      `heading("items"), ${LOOP}`,
      "xs[0] := xs[0] + 1",
      [0, 1, 2, 3],
    ],
    ["the last row leaving", `heading("items"), ${LOOP}`, "xs := []", [0]],
    [
      "a conditional sibling coming in",
      `heading("items"), when(open, text("open")), ${LOOP}`,
      "open := true",
      [0, -1, 1, 2, 3],
    ],
    [
      "a conditional sibling taking the place of another kind",
      `if open then text("open") else heading("items"), ${LOOP}`,
      "open := true",
      [-1, 1, 2, 3],
    ],
  ])("%s keeps every other child's element, and reports nothing", async (_, children, edit, from) => {
    const result = await edited(program(children, edit));
    expect(result).toMatchObject({ from, sameColumn: true, diagnostics: [], errors: [] });
  });

  it("places the first row of a list that was empty beside the heading", async () => {
    const source = program(`heading("items"), ${LOOP}`, "xs := [9]").replace("[1, 2, 3]", "[]");
    expect(await edited(source)).toMatchObject({
      from: [0, -1],
      texts: ["items", "item 9"],
      sameColumn: true,
      diagnostics: [],
      errors: [],
    });
  });

  it("tells two siblings of one kind apart when the first one leaves", async () => {
    const children = `when(not open, text("first")), text("second"), ${LOOP}`;
    expect(await edited(program(children, "open := true"))).toMatchObject({
      from: [1, 2, 3, 4],
      texts: ["second", "item 1", "item 2", "item 3"],
    });
  });

  it.each<[string, string, string]>([
    ["a call of a tile that renders the loop", "Items", `tile Items = ${LOOP}`],
    ["a call of a tile that calls one", "Outer", `tile Items = ${LOOP}\ntile Outer = Items`],
  ])("reaches the loop through %s", async (_, call, defs) => {
    const source = program(`heading("items"), ${call}`, "xs := xs.reverse", defs);
    expect(await edited(source)).toMatchObject({ from: [0, 3, 2, 1], diagnostics: [], errors: [] });
  });
});

describe("what is typed beside a for", () => {
  const typed = async (source: string) => {
    const { root, handle } = mountApp(await loadSource(source));
    onTestFinished(() => {
      handle.dispose();
      root.remove();
    });
    const notes = () => [...root.querySelectorAll<HTMLInputElement>("#held input")];
    for (const [i, input] of notes().entries()) input.value = `note ${i}`;
    click(root, "edit");
    return notes().map((input) => input.value);
  };

  it("stays in a row whose value of a Map entry is edited", async () => {
    const lists = `slot cart : Map(Text, Int) = {"tea": 1, "milk": 2}`;
    const loop = `for e in cart.entries row(text(e.show), input(placeholder="note"))`;
    const source = program(`heading("cart"), ${loop}`, `cart["tea"] := 5`, lists);
    expect(await typed(source)).toEqual(["note 0", "note 1"]);
  });

  it("stays in each row that shows only its tag when one before it changes its tag", async () => {
    const lists = `type Task = Todo(Text) | Done(Text)
slot tasks : List(Task) = [Todo("a"), Done("b"), Todo("c")]`;
    const loop = `for t in tasks row(text(t.show), input(placeholder="note"))`;
    const source = program(`heading("tasks"), ${loop}`, `tasks[0] := Done("a")`, lists);
    expect(await typed(source)).toEqual(["note 0", "note 1", "note 2"]);
  });

  it("does not carry over to another container that takes this one's place", async () => {
    const page = (name: string, list: string) =>
      `tile ${name} = column(heading("${name}"), input(placeholder="note"), for x in ${list} text(x.show)) {id: "held"}`;
    const source = `
slot xs   : List(Int) = [1, 2]
slot ys   : List(Int) = [3, 4, 5]
slot open : Bool      = false
reducer change on=ui.click(Edit) do= open := true
tile Edit = button(text="edit") {id: "edit"}
${page("Users", "xs")}
${page("Posts", "ys")}
tile App  = column(Edit, if open then Posts else Users)
app Pages
  caps   = []
  routes = {"/" -> App, "/404" -> App}
  init   = []`;
    expect(await typed(source)).toEqual([""]);
  });
});

describe("a child with a key beside one without", () => {
  const swap = `heading("items"), if open then row(text("b")) {key: "b"} else row(text("a")) {key: "a"}, if open then row(text("a")) {key: "a"} else row(text("b")) {key: "b"}`;

  it.each<[string, string, string]>([
    ["on the child", swap, ""],
    [
      "on the root of the tile it calls",
      `heading("items"), if open then B else A, if open then A else B`,
      `tile A = row(text("a")) {key: "a"}\ntile B = row(text("b")) {key: "b"}`,
    ],
  ])("follows a key written %s", async (_, children, defs) => {
    expect(await edited(program(children, "open := true", defs))).toMatchObject({
      from: [0, 2, 1],
      texts: ["items", "b", "a"],
      diagnostics: [],
      errors: [],
    });
  });

  it("still refuses one key on two of them", async () => {
    const source = program(
      `heading("items"), text("a") {key: "k"}, when(open, text("b") {key: "k"})`,
      "open := true",
    );
    expect(await edited(source)).toMatchObject({
      sameColumn: false,
      errors: [expect.stringContaining('duplicate TileNode.key "k" among sibling tiles')],
    });
  });
});

describe("a column no child of which has a key", () => {
  it("rebuilds when its length changes, and reports it", async () => {
    const source = program(`heading("items"), when(open, text("open"))`, "open := true");
    expect(await edited(source)).toMatchObject({
      sameColumn: false,
      diagnostics: [{ reason: "child-count-change", oldCount: 1, newCount: 2 }],
    });
  });
});
