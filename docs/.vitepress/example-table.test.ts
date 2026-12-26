import { describe, expect, it } from "vitest";
import { exampleTableProblems, repeatedNumbers } from "./example-table";
import { markedTable, renderer, site, specIndex } from "./test-helpers";

const row = (file: string) => `| \`${file}\` | slot, reducer | core | [§1.4](./language.md) |`;
const tableHead = ["| Example | Layers | Feature | Spec |", "|---|---|---|---|"];
const SLOT = "01-slot.kumiki";
const TYPE = "02-type.kumiki";
const onDisk = [SLOT, TYPE];

/** A spec index whose examples table, between its markers, holds these rows. */
const index = (...rows: string[]) => specIndex(markedTable("examples", tableHead, rows));

const md = renderer();

describe("the spec index's examples table", () => {
  it.each([
    { table: "a row for each example", rows: [row(SLOT), row(TYPE)], problems: [] },
    {
      table: "an example with no row",
      rows: [row(SLOT)],
      problems: ["spec/index.md: 02-type.kumiki is an example and has no row"],
    },
    {
      table: "a row for a file that is no example",
      rows: [row(SLOT), row(TYPE), row("03-gone.kumiki")],
      problems: ["spec/index.md: 03-gone.kumiki has a row and is no example"],
    },
    {
      table: "two rows for one example",
      rows: [row(SLOT), row(TYPE), row(TYPE)],
      problems: ["spec/index.md: 02-type.kumiki has 2 rows"],
    },
    {
      table: "a row that names its file outside a code span",
      rows: [row(SLOT), "| 02-type.kumiki | type | core | — |"],
      problems: [
        "spec/index.md: a row of the examples table names no example: 02-type.kumiki",
        "spec/index.md: 02-type.kumiki is an example and has no row",
      ],
    },
    {
      table: "a row that names two files",
      rows: [row(SLOT), "| `02-type.kumiki`, `03-gone.kumiki` | type | core | — |"],
      problems: [
        "spec/index.md: a row of the examples table names no example: `02-type.kumiki`, `03-gone.kumiki`",
        "spec/index.md: 02-type.kumiki is an example and has no row",
      ],
    },
    {
      table: "a row that names a file of another kind",
      rows: [row(SLOT), row(TYPE), row("02-type.scenario.json")],
      problems: [
        "spec/index.md: a row of the examples table names no example: `02-type.scenario.json`",
      ],
    },
  ])("against the examples on disk: $table", ({ rows, problems }) => {
    const read = site({ "spec/index.md": index(...rows) });
    expect(exampleTableProblems(md(), { root: {} }, read, onDisk)).toEqual(problems);
  });

  it.each([
    { page: "neither marker", lines: [...tableHead, row(SLOT), row(TYPE)] },
    {
      page: "the start marker only",
      lines: ["<!-- examples:start -->", ...tableHead, row(SLOT), row(TYPE)],
    },
    {
      page: "the end marker before the start marker",
      lines: ["<!-- examples:end -->", ...tableHead, row(SLOT), "<!-- examples:start -->"],
    },
  ])("asks for the table between its markers, on a page with $page", ({ lines }) => {
    const read = site({ "spec/index.md": lines.join("\n") });
    expect(exampleTableProblems(md(), { root: {} }, read, onDisk)).toEqual([
      "spec/index.md: no examples table between <!-- examples:start --> and <!-- examples:end -->",
    ]);
  });

  it("reads its own table on a page that holds the code table before it", () => {
    const codes = markedTable(
      "codes",
      ["| Code | Kind | Layer | Feature |", "|---|---|---|---|"],
      ["| [E0001](./errors.md#e0001-missing-app) | `missing-app` | all | core |"],
    );
    const read = site({
      "spec/index.md": specIndex(codes, markedTable("examples", tableHead, [row(SLOT), row(TYPE)])),
    });
    expect(exampleTableProblems(md(), { root: {} }, read, onDisk)).toEqual([]);
  });

  it("checks the root locale's table on a site that configures no locale", () => {
    const read = site({ "spec/index.md": index(row(SLOT)) });
    expect(exampleTableProblems(md(), {}, read, onDisk)).toEqual([
      "spec/index.md: 02-type.kumiki is an example and has no row",
    ]);
  });

  it("checks each locale's table against the same examples", () => {
    const read = site({
      "spec/index.md": index(row(SLOT), row(TYPE)),
      "ja/spec/index.md": index(row(TYPE)),
    });
    expect(exampleTableProblems(md(), { root: {}, ja: {} }, read, onDisk)).toEqual([
      "ja/spec/index.md: 01-slot.kumiki is an example and has no row",
    ]);
  });
});

describe("the numbers of the examples", () => {
  it.each([
    {
      examples: "each with its own",
      files: ["04-a.kumiki", "40-b.kumiki", "400-c.kumiki"],
      problems: [],
    },
    {
      examples: "two under one number",
      files: ["28-a.kumiki", "40-nested.kumiki", "40-tokens.kumiki"],
      problems: ["40 is the number of 40-nested.kumiki and 40-tokens.kumiki"],
    },
  ])("are checked against each other: $examples", ({ files, problems }) => {
    expect(repeatedNumbers(files)).toEqual(problems);
  });
});
