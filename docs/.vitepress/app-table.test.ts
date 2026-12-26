import { describe, expect, it } from "vitest";
import { appTableProblems } from "./app-table";
import { markedTable, renderer } from "./test-helpers";

const md = renderer();
const onDisk = ["01-counter", "02-todomvc"];
const row = (app: string) => `| [${app}](./apps/${app}/) | 25 lines | slot |`;
const readme = (...rows: string[]) =>
  markedTable("apps", ["| App | Lines | Main takeaways |", "|---|---|---|"], rows);

const problemsOf = (source: string) => appTableProblems(md(), "README.md", source, onDisk);

describe("the examples README's apps table", () => {
  it.each([
    { table: "a row for each app", rows: onDisk.map(row), problems: [] },
    {
      table: "an app with no row",
      rows: [row("01-counter")],
      problems: ["README.md: 02-todomvc is an app and has no row"],
    },
    {
      table: "a row for a directory that is gone",
      rows: [...onDisk.map(row), row("03-blog")],
      problems: ["README.md: 03-blog has a row and is no app"],
    },
    {
      table: "two rows for one app",
      rows: [...onDisk, "01-counter"].map(row),
      problems: ["README.md: 01-counter has 2 rows"],
    },
    {
      table: "a row whose link leads to another app than it names",
      rows: [row("01-counter"), "| [02-todomvc](./apps/01-counter/) | 168 lines | Map |"],
      problems: [
        "README.md: a row of the apps table links to no app: [02-todomvc](./apps/01-counter/)",
        "README.md: 02-todomvc is an app and has no row",
      ],
    },
    {
      table: "a row that links to nothing",
      rows: [row("01-counter"), "| 02-todomvc | 168 lines | Map |"],
      problems: [
        "README.md: a row of the apps table links to no app: 02-todomvc",
        "README.md: 02-todomvc is an app and has no row",
      ],
    },
  ])("against the apps on disk: $table", ({ rows, problems }) => {
    expect(problemsOf(readme(...rows))).toEqual(problems);
  });

  it("is reported missing when the README marks none", () => {
    expect(problemsOf("# Kumiki Examples\n")).toEqual([
      "README.md: no apps table between <!-- apps:start --> and <!-- apps:end -->",
    ]);
  });
});
