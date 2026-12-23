import { describe, expect, it } from "vitest";
import { codeTableProblems } from "./code-table";
import { markedTable, renderer, site, specIndex } from "./test-helpers";

const section = (code: string, kinds: string) => `### ${code} ${kinds}\n\nWhat it reports.\n`;
const row = (code: string, anchor: string, kinds: string) =>
  `| [${code}](./errors.md#${anchor}) | ${kinds} | all | core |`;

const errors = [section("E0001", "`missing-app`"), section("W0002", "`tile-cycle`")].join("\n");
const E0001 = row("E0001", "e0001-missing-app", "`missing-app`");
const W0002 = row("W0002", "w0002-tile-cycle", "`tile-cycle`");
const tableHead = ["| Code | Kind | Layer | Feature |", "|---|---|---|---|"];

/** A spec index whose code table, between its markers, holds these rows. */
const index = (...rows: string[]) => specIndex(markedTable("codes", tableHead, rows));

const md = renderer();

describe("the spec index's code table", () => {
  it.each([
    { table: "a row for each section, linked to it", rows: [E0001, W0002], problems: [] },
    {
      table: "a section with no row",
      rows: [E0001],
      problems: ["spec/index.md: W0002 has a section in errors.md and no row"],
    },
    {
      table: "a row with no section",
      rows: [E0001, W0002, row("E0003", "e0003-fn-cycle", "`fn-cycle`")],
      problems: ["spec/index.md: E0003 has a row and no section in errors.md"],
    },
    {
      table: "a row linked past its section",
      rows: [E0001, row("W0002", "w0002-tile", "`tile-cycle`")],
      problems: [
        "spec/index.md: W0002's row links to ./errors.md#w0002-tile, not to ./errors.md#w0002-tile-cycle",
      ],
    },
    {
      table: "a row linked nowhere",
      rows: [E0001, "| W0002 | `tile-cycle` | tile | core |"],
      problems: [
        "spec/index.md: W0002's row links to nothing, not to ./errors.md#w0002-tile-cycle",
      ],
    },
    {
      table: "a row whose kind is not its section's",
      rows: [E0001, row("W0002", "w0002-tile-cycle", "`wrong-kind`")],
      problems: [
        "spec/index.md: W0002's row names `wrong-kind`, and its section's heading starts with `tile-cycle`",
      ],
    },
    {
      table: "a row that names no kind",
      rows: [E0001, row("W0002", "w0002-tile-cycle", "—")],
      problems: [
        "spec/index.md: W0002's row names no kind, and its section's heading starts with `tile-cycle`",
      ],
    },
    {
      table: "two rows for one code",
      rows: [E0001, W0002, W0002],
      problems: ["spec/index.md: W0002 has 2 rows"],
    },
    {
      table: "a row that names no code",
      rows: [E0001, W0002, "| [E02xx](./errors.md#e02xx-types) | — | type | core |"],
      problems: [
        "spec/index.md: a row of the code table names no code: [E02xx](./errors.md#e02xx-types)",
      ],
    },
  ])("against errors.md: $table", ({ rows, problems }) => {
    const read = site({ "spec/index.md": index(...rows), "spec/errors.md": errors });
    expect(codeTableProblems(md(), { root: {} }, read)).toEqual(problems);
  });

  it("reports a code that heads two sections, though each has its row", () => {
    const read = site({
      "spec/index.md": index(E0001, W0002, row("W0002", "w0002-fn-cycle", "`fn-cycle`")),
      "spec/errors.md": `${errors}\n${section("W0002", "`fn-cycle`")}`,
    });
    expect(codeTableProblems(md(), { root: {} }, read)).toEqual([
      "spec/index.md: W0002 is the code of 2 sections",
      "spec/index.md: W0002 has 2 rows",
    ]);
  });

  it("matches a link beyond ASCII to the anchor the site gives its heading", () => {
    // The site decomposes a heading's characters for its anchor, as NFKD does: で is て and a mark.
    const read = site({
      "spec/index.md": index(
        row("E0001", "e0001-missing-app-\u3066\u3099-opt-in", "`missing-app`"),
      ),
      "spec/errors.md": "### E0001 `missing-app` で opt-in\n",
    });
    expect(codeTableProblems(md(), { root: {} }, read)).toEqual([]);
  });

  it.each([
    { page: "neither marker", lines: [...tableHead, E0001, W0002] },
    { page: "the start marker only", lines: ["<!-- codes:start -->", ...tableHead, E0001, W0002] },
    { page: "the end marker only", lines: [...tableHead, E0001, W0002, "<!-- codes:end -->"] },
    {
      page: "the end marker before the start marker",
      lines: ["<!-- codes:end -->", ...tableHead, E0001, W0002, "<!-- codes:start -->"],
    },
  ])("asks for the table between its markers, on a page with $page", ({ lines }) => {
    const read = site({ "spec/index.md": lines.join("\n"), "spec/errors.md": errors });
    expect(codeTableProblems(md(), { root: {} }, read)).toEqual([
      "spec/index.md: no code table between <!-- codes:start --> and <!-- codes:end -->",
    ]);
  });

  it.each([
    {
      table: "a row naming each of its section's kinds",
      kinds: "`missing-404` / `404-is-redirect` / `404-in-sub-routes`",
      problems: [],
    },
    {
      table: "a row naming its section's first kinds",
      kinds: "`missing-404` / `404-is-redirect`",
      problems: [],
    },
    {
      table: "a row whose second kind is not its section's",
      kinds: "`missing-404` / `wrong-kind`",
      problems: [
        "spec/index.md: E0001's row names `missing-404` / `wrong-kind`, and its section's heading starts with `missing-404` / `404-is-redirect` / `404-in-sub-routes`",
      ],
    },
    {
      table: "a row naming more kinds than its section",
      kinds: "`missing-404` / `404-is-redirect` / `404-in-sub-routes` / `wrong-kind`",
      problems: [
        "spec/index.md: E0001's row names `missing-404` / `404-is-redirect` / `404-in-sub-routes` / `wrong-kind`, and its section's heading starts with `missing-404` / `404-is-redirect` / `404-in-sub-routes`",
      ],
    },
  ])("against headings of several kinds and of a kind and a flag: $table", ({
    kinds,
    problems,
  }) => {
    const read = site({
      "spec/index.md": index(
        row("E0001", "e0001-missing-404-404-is-redirect-404-in-sub-routes", kinds),
        row(
          "E0212",
          "e0212-selector-id-mismatch-opt-in-via-strict-selector-id",
          "`selector-id-mismatch`",
        ),
      ),
      "spec/errors.md": [
        section("E0001", "`missing-404` / `404-is-redirect` / `404-in-sub-routes`"),
        section("E0212", "`selector-id-mismatch` (opt-in via `--strict-selector-id`)"),
      ].join("\n"),
    });
    expect(codeTableProblems(md(), { root: {} }, read)).toEqual(problems);
  });

  it("reads its own table on a page that holds the examples table after it", () => {
    const examples = markedTable(
      "examples",
      ["| Example | Layers | Feature | Spec |", "|---|---|---|---|"],
      ["| `01-slot.kumiki` | slot | core | [§1.4](./language.md) |"],
    );
    const read = site({
      "spec/index.md": specIndex(markedTable("codes", tableHead, [E0001, W0002]), examples),
      "spec/errors.md": errors,
    });
    expect(codeTableProblems(md(), { root: {} }, read)).toEqual([]);
  });

  it("checks the root locale's table on a site that configures no locale", () => {
    const read = site({ "spec/index.md": index(E0001), "spec/errors.md": errors });
    expect(codeTableProblems(md(), {}, read)).toEqual([
      "spec/index.md: W0002 has a section in errors.md and no row",
    ]);
  });

  it("checks each locale's table against that locale's errors page", () => {
    const read = site({
      "spec/index.md": index(E0001, W0002),
      "spec/errors.md": errors,
      "ja/spec/index.md": index(E0001),
      "ja/spec/errors.md": errors,
    });
    expect(codeTableProblems(md(), { root: {}, ja: {} }, read)).toEqual([
      "ja/spec/index.md: W0002 has a section in errors.md and no row",
    ]);
  });
});
