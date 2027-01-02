import { describe, expect, it } from "vitest";
import { markedTable, renderer, site } from "./test-helpers";
import { type RegisteredTool, toolListProblems, toolTableProblems } from "./tool-table";

const tools: RegisteredTool[] = [
  { name: "kumiki_view", args: ["path", "name", "withDeps?"] },
  { name: "kumiki_spec_list", args: [] },
];
const VIEW = "| `kumiki_view` | `path: string, name: string, withDeps?: bool` | text |";
const SPEC_LIST = "| `kumiki_spec_list` | — | the documents |";

const page = (...rows: string[]) =>
  markedTable("tools", ["| Tool | Arguments | Returns |", "|---|---|---|"], rows);

const md = renderer();

describe("the spec's MCP tool table", () => {
  it.each([
    { table: "a row for each tool, with its arguments", rows: [SPEC_LIST, VIEW], problems: [] },
    {
      table: "arguments in another order",
      rows: ["| `kumiki_view` | `withDeps?: bool, name: string, path: string` | text |", SPEC_LIST],
      problems: [],
    },
    {
      table: "a tool with no row",
      rows: [VIEW],
      problems: ["kumiki_spec_list is registered and has no row"],
    },
    {
      table: "a row for a tool that is not registered",
      rows: [VIEW, SPEC_LIST, "| `kumiki_gone` | — | nothing |"],
      problems: ["kumiki_gone has a row and is not registered"],
    },
    {
      table: "a tool listed twice",
      rows: [VIEW, SPEC_LIST, VIEW],
      problems: ["kumiki_view has two rows"],
    },
    {
      table: "a row that names no tool",
      rows: [VIEW, SPEC_LIST, "| view | — | text |"],
      problems: ["a row names no tool: view"],
    },
    {
      table: "an argument under another name",
      rows: ["| `kumiki_view` | `path: string, selector: string, withDeps?: bool` | |", SPEC_LIST],
      problems: [
        "kumiki_view's row gives (path, selector, withDeps?), and the tool takes (path, name, withDeps?)",
      ],
    },
    {
      table: "an argument left out",
      rows: ["| `kumiki_view` | `name: string, withDeps?: bool` | |", SPEC_LIST],
      problems: [
        "kumiki_view's row gives (name, withDeps?), and the tool takes (path, name, withDeps?)",
      ],
    },
    {
      table: "one argument given twice in place of another",
      rows: ["| `kumiki_view` | `path: string, path: string, withDeps?: bool` | |", SPEC_LIST],
      problems: [
        "kumiki_view's row gives (path, path, withDeps?), and the tool takes (path, name, withDeps?)",
      ],
    },
    {
      table: "an optional argument given as required",
      rows: ["| `kumiki_view` | `path: string, name: string, withDeps: bool` | |", SPEC_LIST],
      problems: [
        "kumiki_view's row gives (path, name, withDeps), and the tool takes (path, name, withDeps?)",
      ],
    },
    {
      table: "arguments for a tool that takes none",
      rows: [VIEW, "| `kumiki_spec_list` | `query: string` | |"],
      problems: ["kumiki_spec_list's row gives (query), and the tool takes no arguments"],
    },
  ])("$table", ({ rows, problems }) => {
    expect(
      toolTableProblems(md(), {}, site({ "spec/tools/mcp.md": page(...rows) }), tools),
    ).toEqual(problems.map((p) => `spec/tools/mcp.md: ${p}`));
  });

  it("is checked in every locale, and has to be there", () => {
    const read = site({
      "spec/tools/mcp.md": page(VIEW, SPEC_LIST),
      "ja/spec/tools/mcp.md": "# None",
    });
    expect(toolTableProblems(md(), { root: {}, ja: {} }, read, tools)).toEqual([
      "ja/spec/tools/mcp.md: no tool table between <!-- tools:start --> and <!-- tools:end -->",
    ]);
  });
});

describe("the MCP package README's tool table", () => {
  it.each([
    {
      table: "both tools in one row",
      rows: ["| `kumiki_view` / `kumiki_spec_list` | |"],
      problems: [],
    },
    {
      table: "one tool missing and one that is not registered",
      rows: ["| `kumiki_view` / `kumiki_gone` | |"],
      problems: [
        "kumiki_spec_list is registered and has no row",
        "kumiki_gone has a row and is not registered",
      ],
    },
  ])("$table", ({ rows, problems }) => {
    const readme = markedTable("tools", ["| Tool | Purpose |", "|---|---|"], rows);
    expect(toolListProblems(md(), readme, tools)).toEqual(problems);
  });
});
