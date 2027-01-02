import { describe, expect, it } from "vitest";
import { capabilityTableProblems } from "./capability-table";
import { markedTable, renderer, site } from "./test-helpers";

const PAGE = "spec/stdlib/capabilities.md";
const HEAD = ["| Capability | What it does |", "|---|---|"];
const GET = "| `http.get` | reads |";
const POST = "| `http.post` | sends |";

const md = renderer();

const problemsOf = (...rows: string[]) =>
  capabilityTableProblems(
    md(),
    {},
    site({ [PAGE]: markedTable("capabilities", HEAD, rows) }),
    new Set(["http.get", "http.post"]),
  );

describe("the spec's table of capabilities", () => {
  it.each([
    { table: "a row for each", rows: [GET, POST], problems: [] },
    {
      table: "one row for two",
      rows: ["| `http.get`, `http.post` | sends |"],
      problems: [],
    },
    { table: "one without a row", rows: [GET], problems: ["http.post has no row"] },
    {
      table: "one the compiler does not accept",
      rows: [GET, POST, "| `http.head` | asks |"],
      problems: ["http.head is no capability"],
    },
    { table: "one listed twice", rows: [GET, POST, GET], problems: ["http.get is listed twice"] },
  ])("$table", ({ rows, problems }) => {
    expect(problemsOf(...rows)).toEqual(problems.map((p) => `${PAGE}: ${p}`));
  });

  it("is checked in every locale, and has to be there", () => {
    const read = site({
      [PAGE]: markedTable("capabilities", HEAD, [GET]),
      [`ja/${PAGE}`]: "# None",
    });
    expect(
      capabilityTableProblems(md(), { root: {}, ja: {} }, read, new Set(["http.get"])),
    ).toEqual([
      `ja/${PAGE}: no table between <!-- capabilities:start --> and <!-- capabilities:end -->`,
    ]);
  });
});
