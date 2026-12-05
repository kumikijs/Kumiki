import { createMarkdownRenderer, type MarkdownRenderer } from "vitepress";
import { beforeAll, describe, expect, it } from "vitest";
import { codeTableProblems } from "./code-table";

const section = (code: string, kind: string) => `### ${code} \`${kind}\`\n\nWhat it reports.\n`;
const row = (code: string, anchor: string) =>
  `| [${code}](./errors.md#${anchor}) | \`kind\` | all | core |`;

const errors = [section("E0001", "missing-app"), section("W0002", "tile-cycle")].join("\n");
const E0001 = row("E0001", "e0001-missing-app");
const W0002 = row("W0002", "w0002-tile-cycle");

/** A spec index whose code table, between its markers, holds these rows. */
const index = (...rows: string[]) =>
  [
    "# Overview",
    "",
    "::: details Diagnostic codes",
    "<!-- codes:start -->",
    "| Code | Kind | Layer | Feature |",
    "|---|---|---|---|",
    ...rows,
    "<!-- codes:end -->",
    ":::",
    "",
  ].join("\n");

const site =
  (pages: Record<string, string>) =>
  (page: string): string => {
    const source = pages[page];
    if (source === undefined) throw new Error(`no page ${page}`);
    return source;
  };

let md: MarkdownRenderer;
beforeAll(async () => {
  md = await createMarkdownRenderer(import.meta.dirname);
});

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
      rows: [E0001, W0002, row("E0003", "e0003-fn-cycle")],
      problems: ["spec/index.md: E0003 has a row and no section in errors.md"],
    },
    {
      table: "a row linked past its section",
      rows: [E0001, row("W0002", "w0002-tile")],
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
    expect(codeTableProblems(md, ["root"], read)).toEqual(problems);
  });

  it("reports a code that heads two sections, though each has its row", () => {
    const read = site({
      "spec/index.md": index(E0001, W0002, row("W0002", "w0002-fn-cycle")),
      "spec/errors.md": `${errors}\n${section("W0002", "fn-cycle")}`,
    });
    expect(codeTableProblems(md, ["root"], read)).toEqual([
      "spec/index.md: W0002 is the code of 2 sections",
      "spec/index.md: W0002 has 2 rows",
    ]);
  });

  it("matches a link beyond ASCII to the anchor the site gives its heading", () => {
    // The site decomposes a heading's characters for its anchor, as NFKD does: で is て and a mark.
    const read = site({
      "spec/index.md": index(row("E0001", "e0001-missing-app-\u3066\u3099-opt-in")),
      "spec/errors.md": "### E0001 `missing-app` で opt-in\n",
    });
    expect(codeTableProblems(md, ["root"], read)).toEqual([]);
  });

  it("asks for the table between its markers", () => {
    const read = site({ "spec/index.md": "# Overview\n", "spec/errors.md": errors });
    expect(codeTableProblems(md, ["root"], read)).toEqual([
      "spec/index.md: no code table between <!-- codes:start --> and <!-- codes:end -->",
    ]);
  });

  it("checks each locale's table against that locale's errors page", () => {
    const read = site({
      "spec/index.md": index(E0001, W0002),
      "spec/errors.md": errors,
      "ja/spec/index.md": index(E0001),
      "ja/spec/errors.md": errors,
    });
    expect(codeTableProblems(md, ["root", "ja"], read)).toEqual([
      "ja/spec/index.md: W0002 has a section in errors.md and no row",
    ]);
  });
});
