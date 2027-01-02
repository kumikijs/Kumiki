import type { DeclaredVerb } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { markedTable, renderer, site } from "./test-helpers";
import { verbTableProblems } from "./verb-table";

const verbs: DeclaredVerb[] = [
  { name: "check", args: ["<file>"], options: ["--json", "--refs"] },
  { name: "patch apply", args: ["<file>", "<ops-file>"], options: [] },
];
const CHECK = "| `check` | `<file>` | `--json`, `--refs` | reports |";
const APPLY = "| `patch apply` | `<file> <ops-file>` | — | applies |";

const page = (...rows: string[]) =>
  markedTable("verbs", ["| Verb | Arguments | Options | What |", "|---|---|---|---|"], rows);

const md = renderer();

describe("the spec's table of CLI verbs", () => {
  it.each([
    { table: "a row for each verb", rows: [APPLY, CHECK], problems: [] },
    {
      table: "options in another order",
      rows: ["| `check` | `<file>` | `--refs`, `--json` | |", APPLY],
      problems: [],
    },
    {
      table: "a verb with no row",
      rows: [CHECK],
      problems: ["the CLI has patch apply, which has no row"],
    },
    {
      table: "a row for a verb the CLI does not have",
      rows: [CHECK, APPLY, "| `sync` | — | — | |"],
      problems: ["sync has a row and is no verb of the CLI"],
    },
    {
      table: "a verb listed twice",
      rows: [CHECK, APPLY, CHECK],
      problems: ["check has two rows"],
    },
    {
      table: "a row that names no verb",
      rows: [CHECK, APPLY, "| check | — | — | |"],
      problems: ["a row names no verb: check"],
    },
    {
      table: "arguments in another order",
      rows: [CHECK, "| `patch apply` | `<ops-file> <file>` | — | |"],
      problems: [
        "patch apply's row gives the arguments <ops-file> <file>, and the verb takes <file> <ops-file>",
      ],
    },
    {
      table: "an argument left out",
      rows: ["| `check` | — | `--json`, `--refs` | |", APPLY],
      problems: ["check's row gives the arguments none, and the verb takes <file>"],
    },
    {
      table: "an option the verb does not take in place of one it does",
      rows: ["| `check` | `<file>` | `--json`, `--a11y` | |", APPLY],
      problems: ["check's row gives the options --json --a11y, and the verb takes --json --refs"],
    },
  ])("$table", ({ rows, problems }) => {
    expect(
      verbTableProblems(md(), {}, site({ "spec/tools/cli.md": page(...rows) }), verbs),
    ).toEqual(problems.map((p) => `spec/tools/cli.md: ${p}`));
  });

  it("is checked in every locale, and has to be there", () => {
    const read = site({
      "spec/tools/cli.md": page(CHECK, APPLY),
      "ja/spec/tools/cli.md": "# None",
    });
    expect(verbTableProblems(md(), { root: {}, ja: {} }, read, verbs)).toEqual([
      "ja/spec/tools/cli.md: no verb table between <!-- verbs:start --> and <!-- verbs:end -->",
    ]);
  });
});
