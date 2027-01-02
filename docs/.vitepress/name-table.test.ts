import type { OtherNames } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { nameTableProblems } from "./name-table";
import { markedTable, renderer, site } from "./test-helpers";

const names: OtherNames[] = [
  { written: ["String", "Str"], here: ["Text"] },
  { written: [".take"], here: [".slice(0, n)"] },
];
const STRING = "| `String` `Str` | `Text` |";
const TAKE = "| `.take` | `.slice(0, n)` |";

const page = (...rows: string[]) =>
  markedTable("names", ["| Written | In Kumiki |", "|---|---|"], rows);

const md = renderer();

describe("the spec's table of the names of other languages", () => {
  it.each([
    { table: "a row for each", rows: [TAKE, STRING], problems: [] },
    {
      table: "a name with no row",
      rows: [STRING],
      problems: ["the checker answers .take → .slice(0, n), and it has no row"],
    },
    {
      table: "a row with another answer",
      rows: [TAKE, "| `String` `Str` | `Word` |"],
      problems: [
        "the checker answers String Str → Text, and it has no row",
        "String Str → Word has a row, and the checker does not answer it",
      ],
    },
    {
      table: "a row written twice",
      rows: [STRING, TAKE, STRING],
      problems: ["String Str → Text has two rows"],
    },
  ])("$table", ({ rows, problems }) => {
    expect(
      nameTableProblems(md(), {}, site({ "spec/tools/fix.md": page(...rows) }), names),
    ).toEqual(problems.map((p) => `spec/tools/fix.md: ${p}`));
  });

  it("is checked in every locale, and has to be there", () => {
    const read = site({
      "spec/tools/fix.md": page(STRING, TAKE),
      "ja/spec/tools/fix.md": "# None",
    });
    expect(nameTableProblems(md(), { root: {}, ja: {} }, read, names)).toEqual([
      "ja/spec/tools/fix.md: no table of names between <!-- names:start --> and <!-- names:end -->",
    ]);
  });
});
