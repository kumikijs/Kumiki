import { feature } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { button, find, mountExample, mountSource, served, tick } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

/** Each cell of the table in `root` by what it is and what it says, a row a line. */
const cells = (root: ParentNode): string[] =>
  Array.from(root.querySelectorAll("tr"), (row) =>
    Array.from(row.children, (cell) => {
      const scope = cell.getAttribute("scope");
      return `${cell.localName}${scope ? `/${scope}` : ""} ${cell.textContent}`;
    }).join(", "),
  );

const captionOf = (root: ParentNode): string | undefined => {
  const first = root.querySelector("table")?.firstElementChild;
  return first?.localName === "caption" ? (first.textContent ?? "") : undefined;
};

describe("the headers of a table", () => {
  it.each<[string, string, string]>([
    ["a cell of the head", 'table-head(table-row(table-cell(text("x"))))', "th/col x"],
    [
      "a cell of the head that a tile of the program draws",
      "table-head(Titles)",
      "th/col one, th/col two",
    ],
    [
      "a cell of the head that is none",
      'table-head(table-row(table-cell(header=false), table-cell(text("x"))))',
      "td , th/col x",
    ],
    [
      "a cell of the head that says it is one",
      'table-head(table-row(table-cell(text("x"), header=true)))',
      "th/col x",
    ],
    [
      "the first cell of a row that says it is one",
      'table-body(table-row(table-cell(text("x"), header=true), table-cell(text("y"))))',
      "th/row x, td y",
    ],
    [
      "a cell that says it as a prop",
      'table-body(table-row(table-cell(text("x")) {header: true}))',
      "th/row x",
    ],
  ])("are %s", async (_, rows, want) => {
    const src = withApp(`tile Titles = table-row(for t in ["one", "two"] table-cell(text(t)))
tile App = page(table(${rows}))`);
    const { root } = await mountSource(src);
    expect(cells(root)).toEqual([want]);
    expect(cells(await served(await loadSource(src)))).toEqual([want]);
  });

  it("follow a slot", async () => {
    const { root } = await mountSource(
      withApp(`slot named : Bool = false
reducer flip on=ui.click(Flip) do= named := not named
tile Flip = button(text="flip")
tile App = page(Flip, table(
  table-head(table-row(table-cell(text("a"), header=named))),
  table-body(table-row(table-cell(text("b"), header=named)))))`),
    );
    expect(cells(root)).toEqual(["td a", "td b"]);
    button(root, "flip").click();
    await tick(0);
    expect(cells(root)).toEqual(["th/col a", "th/row b"]);
    button(root, "flip").click();
    await tick(0);
    expect(cells(root)).toEqual(["td a", "td b"]);
  });
});

describe("the caption of a table", () => {
  it("is ahead of the rows as they come and go, and there as long as it says something", async () => {
    const { root } = await mountSource(
      withApp(`slot n : Int = 0
reducer step on=ui.click(Step) do= n := n + 1
tile Step = button(text="step")
tile App = page(Step, table(for x in [1, 2, 3].filter($1 <= n)
  table-row(table-cell(text(x))) {key: x})
  {caption: if n == 2 then "" else n})`),
    );
    const table = find(root, "table");
    const seen = [[captionOf(root), ...cells(root)]];
    for (let i = 0; i < 3; i++) {
      button(root, "step").click();
      await tick(0);
      seen.push([captionOf(root), ...cells(root)]);
    }
    expect(seen).toEqual([
      ["0"],
      ["1", "td 1"],
      [undefined, "td 1", "td 2"],
      ["3", "td 1", "td 2", "td 3"],
    ]);
    expect(find(root, "table")).toBe(table);
  });

  it("names the table of the example, as its rows and columns are named", async () => {
    const { root } = await mountExample(feature("115-a-table-with-headers"));
    expect(captionOf(root)).toBe("Trains from Kyoto");
    expect(cells(root)).toEqual([
      "th/col Train, th/col To, th/col Leaves",
      "th/row Nozomi 1, td Tokyo, td 09:02",
      "th/row Sakura 545, td Kagoshima, td 09:21",
    ]);
  });
});
