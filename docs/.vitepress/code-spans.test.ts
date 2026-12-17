import { createMarkdownRenderer, type MarkdownRenderer } from "vitepress";
import { beforeAll, describe, expect, it } from "vitest";
import { escapedBacktickProblems } from "./code-spans";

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

describe("a code span that escapes a backtick", () => {
  it.each([
    {
      page: "a quoted message whose backticks are escaped",
      source:
        '# Errors\n\n> `Test wildcard "<any-id>" is only valid inside a reducer-test \\`expect\\``\n',
      problems: [
        'spec/errors.md:3: a code span closes at the backtick after "Test wildcard "<any-id>" is only valid inside a reducer-test \\"',
      ],
    },
    {
      page: "several escaped backticks in one span",
      source: "> `Mock for x must be \\`from-log\\`, \\`ignore\\`, or \\`ok(...)\\``\n",
      problems: [
        'spec/errors.md:1: a code span closes at the backtick after "Mock for x must be \\"',
      ],
    },
    {
      page: "the second line of a paragraph",
      source: "> `` `given` must be a record ``\n> `Mock for x must be \\`ok(...)\\``\n",
      problems: [
        'spec/errors.md:2: a code span closes at the backtick after "Mock for x must be \\"',
      ],
    },
    {
      page: "the line after a hard break",
      source: "`` `given` must be a record ``\\\n`Mock for x must be \\`ok(...)\\``\n",
      problems: [
        'spec/errors.md:2: a code span closes at the backtick after "Mock for x must be \\"',
      ],
    },
    {
      page: "markup between the span and the backticks it left",
      source: "`see \\`*x*\\``\n",
      problems: ['spec/errors.md:1: a code span closes at the backtick after "see \\"'],
    },
    {
      page: "the line after a code span that spans lines",
      source: "`a\nb` x\n`c \\`d\\``\n",
      problems: ['spec/errors.md:3: a code span closes at the backtick after "c \\"'],
    },
    {
      page: "the line after raw HTML that spans lines",
      source: '<span\nclass="x">s</span>\n`c \\`d\\``\n',
      problems: ['spec/errors.md:3: a code span closes at the backtick after "c \\"'],
    },
    {
      page: "a table cell",
      source: "| Code | Message |\n|---|---|\n| E0109 | `only inside \\`expect\\`` |\n",
      problems: ['spec/errors.md:3: a code span closes at the backtick after "only inside \\"'],
    },
  ])("is reported on $page", ({ source, problems }) => {
    const read = site({ "spec/errors.md": source });
    expect(escapedBacktickProblems(md, ["spec/errors.md"], read)).toEqual(problems);
  });

  it.each([
    {
      page: "backticks inside a span delimited by more of them",
      source: '> `` Test wildcard "<any-id>" is only valid inside a reducer-test `expect` ``\n',
    },
    {
      page: "a span that ends in a backslash, with no backtick after it",
      source: "A Windows path starts `C:\\` and goes on.\n",
    },
    {
      page: "an escaped backtick outside a code span",
      source: "Write `expect` here and \\`expect\\` as a literal.\n",
    },
    {
      page: "an escaped backtick in a fenced block",
      source: "```ts\nconst m = `reducer-test \\`expect\\``;\n```\n",
    },
  ])("is not reported for $page", ({ source }) => {
    const read = site({ "spec/errors.md": source });
    expect(escapedBacktickProblems(md, ["spec/errors.md"], read)).toEqual([]);
  });

  it("is reported on each page that has one, by its path under the site", () => {
    const read = site({
      "spec/errors.md": "`a \\`b\\``\n",
      "spec/testing.md": "`` a `b` ``\n",
      "ja/spec/errors.md": "\n`c \\`d\\``\n",
    });
    expect(
      escapedBacktickProblems(md, ["spec/errors.md", "spec/testing.md", "ja/spec/errors.md"], read),
    ).toEqual([
      'spec/errors.md:1: a code span closes at the backtick after "a \\"',
      'ja/spec/errors.md:2: a code span closes at the backtick after "c \\"',
    ]);
  });
});
