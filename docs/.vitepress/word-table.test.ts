import type { WordProp } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { markedTable, renderer, site } from "./test-helpers";
import { wordTableProblems } from "./word-table";

const props: WordProp[] = [
  { prop: "align", words: ["start", "end"] },
  { prop: "side", tiles: ["drawer"], words: ["left", "right"] },
];
const ALIGN = "| `align` | every tile | `start`, `end` |";
const SIDE = "| `side` | `drawer` | `left`, `right` |";

const page = (...rows: string[]) =>
  markedTable("words", ["| prop | Elements | Words |", "|---|---|---|"], rows);

const md = renderer();

describe("the spec's table of the words a prop takes", () => {
  it.each([
    { table: "a row for each prop", rows: [SIDE, ALIGN], problems: [] },
    {
      table: "words in another order",
      rows: [ALIGN, "| `side` | `drawer` | `right`, `left` |"],
      problems: [],
    },
    {
      table: "a prop with no row",
      rows: [ALIGN],
      problems: ["the checker holds side of drawer to its words, and it has no row"],
    },
    {
      table: "a row of another tile",
      rows: [ALIGN, SIDE, "| `side` | `modal` | `left` |"],
      problems: ["side of modal has a row, and the checker holds it to no words"],
    },
    { table: "a prop listed twice", rows: [ALIGN, SIDE, ALIGN], problems: ["align has two rows"] },
    {
      table: "a word the checker does not take",
      rows: [ALIGN, "| `side` | `drawer` | `left`, `top` |"],
      problems: ["side of drawer has the words left top, and the checker takes left right"],
    },
  ])("$table", ({ rows, problems }) => {
    expect(
      wordTableProblems(md(), {}, site({ "spec/stdlib/props.md": page(...rows) }), props),
    ).toEqual(problems.map((p) => `spec/stdlib/props.md: ${p}`));
  });

  it("is checked in every locale, and has to be there", () => {
    const read = site({
      "spec/stdlib/props.md": page(ALIGN, SIDE),
      "ja/spec/stdlib/props.md": "# None",
    });
    expect(wordTableProblems(md(), { root: {}, ja: {} }, read, props)).toEqual([
      "ja/spec/stdlib/props.md: no table of words between <!-- words:start --> and <!-- words:end -->",
    ]);
  });
});
