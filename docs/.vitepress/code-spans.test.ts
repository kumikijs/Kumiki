import { describe, expect, it } from "vitest";
import { escapedBacktickProblems } from "./code-spans";
import { renderer, site } from "./test-helpers";

const md = renderer();

const closes = (line: number, content: string) =>
  `spec/errors.md:${line}: a code span closes at the backtick after "${content}"`;
const keeps = (line: number, content: string) =>
  `spec/errors.md:${line}: a code span keeps the backslash before a backtick in "${content}"`;

describe("a code span that escapes a backtick", () => {
  it.each([
    {
      where: "a quoted message whose backticks are escaped",
      source:
        '# Errors\n\n> `Test wildcard "<any-id>" is only valid inside a reducer-test \\`expect\\``\n',
      problems: [closes(3, 'Test wildcard "<any-id>" is only valid inside a reducer-test \\')],
    },
    {
      where: "several escaped backticks in one span",
      source: "> `Mock for x must be \\`from-log\\`, \\`ignore\\`, or \\`ok(...)\\``\n",
      problems: [closes(1, "Mock for x must be \\")],
    },
    {
      where: "the second line of a paragraph",
      source: "> `` `given` must be a record ``\n> `Mock for x must be \\`ok(...)\\``\n",
      problems: [closes(2, "Mock for x must be \\")],
    },
    {
      where: "the line after a hard break",
      source: "`` `given` must be a record ``\\\n`Mock for x must be \\`ok(...)\\``\n",
      problems: [closes(2, "Mock for x must be \\")],
    },
    {
      where: "markup between the span and the backticks it left",
      source: "`see \\`*x*\\``\n",
      problems: [closes(1, "see \\")],
    },
    {
      where: "the line after a code span that spans lines",
      source: "text `foo\nbar` and\n`x \\`y\\``\n",
      problems: [closes(3, "x \\")],
    },
    {
      where: "the line after raw HTML that spans lines",
      source: '<span\nclass="x">s</span>\n`c \\`d\\``\n',
      problems: [closes(3, "c \\")],
    },
    {
      where: "a closer left on its line that opens a span on the next",
      source: "> `a \\`b\\``\n> `c \\`d\\``\n",
      problems: [closes(1, "a \\")],
    },
    {
      where: "a table cell",
      source: "| Code | Message |\n|---|---|\n| E0109 | `only inside \\`expect\\`` |\n",
      problems: [closes(3, "only inside \\")],
    },
    {
      where: "the second body row of a table",
      source:
        "| Code | Message |\n|---|---|\n| E0001 | `fine` |\n| E0109 | `only inside \\`expect\\`` |\n",
      problems: [closes(4, "only inside \\")],
    },
    {
      where: "a longer delimiter that keeps the escapes",
      source: "> `` Mock \\`ok\\` ``\n",
      problems: [keeps(1, "Mock \\`ok\\`")],
    },
    {
      where: "two lines of one paragraph",
      source: "`` a \\`b\\` ``\ntext\n`c \\`d\\``\n",
      problems: [keeps(1, "a \\`b\\`"), closes(3, "c \\")],
    },
  ])("is reported on $where", ({ source, problems }) => {
    const read = site({ "spec/errors.md": source });
    expect(escapedBacktickProblems(md(), ["spec/errors.md"], read)).toEqual(problems);
  });

  it.each([
    {
      where: "backticks inside a span delimited by more of them",
      source: '> `` Test wildcard "<any-id>" is only valid inside a reducer-test `expect` ``\n',
    },
    {
      where: "a span that ends in a backslash, with no backtick after it",
      source: "A Windows path starts `C:\\` and goes on.\n",
    },
    {
      where: "a span that ends in a backslash, with escaped backticks later on its line",
      source: "Path `C:\\` and later \\`expect\\` literal.\n",
    },
    {
      where: "a span that ends in a backslash, with a span after it on its line",
      source: "Path `C:\\` and `x` here.\n",
    },
    {
      where: "a span that ends in a backslash, with a lone backtick on a later line",
      source: "Path `C:\\` ends here\nand a lone ` follows.\n",
    },
    {
      where: "a span that ends in a backslash, with escaped backticks in the next paragraph",
      source: "Path `C:\\`\n\nWrite \\`x\\` here.\n",
    },
    {
      where: "a span that ends in a backslash, with a lone backtick in the next paragraph",
      source: "Path `C:\\`\n\nA lone ` follows.\n",
    },
    {
      where: "an escaped backtick outside a code span",
      source: "Write `expect` here and \\`expect\\` as a literal.\n",
    },
    {
      where: "an escaped backtick in a fenced block",
      source: "```ts\nconst m = `reducer-test \\`expect\\``;\n```\n",
    },
  ])("is not reported for $where", ({ source }) => {
    const read = site({ "spec/errors.md": source });
    expect(escapedBacktickProblems(md(), ["spec/errors.md"], read)).toEqual([]);
  });

  it("is reported on each page that has one, by its path under the site", () => {
    const read = site({
      "spec/errors.md": "`a \\`b\\``\n",
      "spec/testing.md": "`` a `b` ``\n",
      "ja/spec/errors.md": "\n`c \\`d\\``\n",
    });
    expect(
      escapedBacktickProblems(
        md(),
        ["spec/errors.md", "spec/testing.md", "ja/spec/errors.md"],
        read,
      ),
    ).toEqual([
      'spec/errors.md:1: a code span closes at the backtick after "a \\"',
      'ja/spec/errors.md:2: a code span closes at the backtick after "c \\"',
    ]);
  });
});
