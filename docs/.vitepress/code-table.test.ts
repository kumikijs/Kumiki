import { describe, expect, it } from "vitest";
import { codeTableProblems } from "./code-table";
import { markedTable, renderer, site } from "./test-helpers";

const section = (code: string, kinds: string, body = "What it reports.") =>
  `## ${code} ${kinds} {#${code.toLowerCase()}}\n\n${body}\n`;
const row = (code: string, target: string, kinds: string) => `| [${code}](${target}) | ${kinds} |`;

const E0001 = row("E0001", "./program.md#e0001", "`missing-app`");
const W0002 = row("W0002", "./tiles.md#w0002", "`tile-cycle` `fn-cycle`");
const table = (...rows: string[]) =>
  `# Diagnostics\n\n${markedTable("codes", ["| Code | Kind |", "|---|---|"], rows)}\n`;

const chapter = (rows: string[], dir = "spec") => ({
  [`${dir}/errors/diagnostics.md`]: table(...rows),
  [`${dir}/errors/program.md`]: section("E0001", "`missing-app`"),
  [`${dir}/errors/tiles.md`]: section("W0002", "`tile-cycle` `fn-cycle`"),
});

const md = renderer();
const problemsOf = (
  pages: Record<string, string>,
  locales: Record<string, object> = { root: {} },
) => codeTableProblems(md(), locales, Object.keys(pages), site(pages));

const AT = "spec/errors/diagnostics.md";

describe("the table of codes", () => {
  it.each([
    { has: "a row for each code, linked to its section", rows: [E0001, W0002], problems: [] },
    {
      has: "no row for a code",
      rows: [E0001],
      problems: ["W0002 is explained at ./tiles.md#w0002 and has no row"],
    },
    {
      has: "a row for a code that no page explains",
      rows: [E0001, W0002, row("E0003", "./tiles.md#e0003", "`x`")],
      problems: ["E0003 has a row, and no page explains it"],
    },
    {
      has: "a row linked to another page",
      rows: [E0001, row("W0002", "./program.md#w0002", "`tile-cycle` `fn-cycle`")],
      problems: ["W0002's row links to ./program.md#w0002, not to ./tiles.md#w0002"],
    },
    {
      has: "a row linked nowhere",
      rows: ["| E0001 | `missing-app` |", W0002],
      problems: ["E0001's row links to nothing, not to ./program.md#e0001"],
    },
    {
      has: "a row with one of two kinds",
      rows: [E0001, row("W0002", "./tiles.md#w0002", "`tile-cycle`")],
      problems: ["W0002's row has `tile-cycle`, and its section `tile-cycle` `fn-cycle`"],
    },
    {
      has: "a row without a kind",
      rows: [row("E0001", "./program.md#e0001", "—"), W0002],
      problems: ["E0001's row has no kind, and its section `missing-app`"],
    },
    {
      has: "two rows for a code",
      rows: [E0001, E0001, W0002],
      problems: ["E0001 has more than one row"],
    },
  ])("with $has", ({ rows, problems }) => {
    expect(problemsOf(chapter(rows))).toEqual(problems.map((p) => `${AT}: ${p}`));
  });

  it("is asked for where there is none", () => {
    expect(problemsOf({ ...chapter([]), [AT]: "# Diagnostics\n" })).toEqual([
      `${AT}: no code table between <!-- codes:start --> and <!-- codes:end -->`,
    ]);
  });

  it("is each locale's own", () => {
    const pages = { ...chapter([E0001, W0002]), ...chapter([E0001], "ja/spec") };
    expect(problemsOf(pages, { root: {}, ja: {} })).toEqual([
      "ja/spec/errors/diagnostics.md: W0002 is explained at ./tiles.md#w0002 and has no row",
    ]);
  });
});

describe("the explanation of a code", () => {
  it("is in one place", () => {
    const pages = {
      ...chapter([E0001, W0002]),
      "spec/errors/forms.md": section("E0001", "`missing-app`"),
    };
    expect(problemsOf(pages)).toEqual([`${AT}: E0001 is explained more than once`]);
  });

  it("is short enough to print whole, with the sections below it", () => {
    const long = section(
      "E0001",
      "`missing-app`",
      `${"x".repeat(1000)}\n\n### More\n\n${"x".repeat(1100)}`,
    );
    const pages = { ...chapter([E0001, W0002]), "spec/errors/program.md": long };
    expect(problemsOf(pages)).toEqual([
      `${AT}: E0001 is explained in 2146 bytes, over the 2048 it has`,
    ]);
    const short = section(
      "E0001",
      "`missing-app`",
      `${"x".repeat(1000)}\n\n## Next\n\n${"x".repeat(1100)}`,
    );
    expect(problemsOf({ ...pages, "spec/errors/program.md": short })).toEqual([]);
  });
});
