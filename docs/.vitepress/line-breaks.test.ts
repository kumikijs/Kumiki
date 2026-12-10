import { createMarkdownRenderer, type MarkdownRenderer } from "vitepress";
import { beforeAll, describe, expect, it } from "vitest";
import { runTogetherProblems } from "./line-breaks";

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

const joined = (line: number) =>
  `spec/errors.md:${line}: this line ends in an inline element and the next starts with one, so nothing renders between them`;

describe("two inline elements on consecutive lines", () => {
  it.each([
    {
      page: "two messages on consecutive lines of a quote",
      source: "# Errors\n\n> `Reference to undefined tile`\n> `Route targets undefined tile`\n",
      lines: [3],
    },
    {
      page: "each pair in a run of three",
      source: "> `first`\n> `second`\n> `third`\n",
      lines: [1, 2],
    },
    {
      page: "a pair after a line of prose",
      source: "Messages:\n`first`\n`second`\n",
      lines: [2],
    },
    {
      page: "a pair on the line after a hard break",
      source: "> `first`\\\n> `second`\n> `third`\n",
      lines: [2],
    },
    {
      page: "a span delimited by two backticks",
      source: "> `` `given` must be a record ``\n> `Mock for x must be ok(...)`\n",
      lines: [1],
    },
    {
      page: "emphasis that ends a line before a span",
      source: "Write **this**\n`code` after it.\n",
      lines: [1],
    },
    {
      page: "a link that starts the line after a span",
      source: "Run `kumiki check`\n[then smoke](./cli.md) it.\n",
      lines: [1],
    },
    {
      page: "a quote nested in a list",
      source: "- item\n\n  > `first`\n  > `second`\n",
      lines: [3],
    },
  ])("is reported on $page", ({ source, lines }) => {
    const read = site({ "spec/errors.md": source });
    expect(runTogetherProblems(md, ["spec/errors.md"], read)).toEqual(lines.map(joined));
  });

  it.each([
    {
      page: "a blank quote line between them",
      source: "> `first`\n>\n> `second`\n",
    },
    {
      page: "a hard break between them",
      source: "> `first`\\\n> `second`\n",
    },
    {
      page: "text that ends the first line",
      source: "> `first` — when it applies\n> `second`\n",
    },
    {
      page: "text that starts the second line",
      source: "> `first`\n> or `second`\n",
    },
    {
      page: "a span that ends a paragraph",
      source: "`first`\n\n`second`\n",
    },
    {
      page: "two spans on one line",
      source: "`first``second` and `third` `fourth`\n",
    },
    {
      page: "lines of a fenced block",
      source: "```\n`first`\n`second`\n```\n",
    },
  ])("is not reported for $page", ({ source }) => {
    const read = site({ "spec/errors.md": source });
    expect(runTogetherProblems(md, ["spec/errors.md"], read)).toEqual([]);
  });

  it("is reported on each page that has one, by its path under the site", () => {
    const read = site({
      "spec/errors.md": "`a`\n`b`\n",
      "spec/testing.md": "`a`\n\n`b`\n",
      "ja/spec/errors.md": "\n> `c`\n> `d`\n",
    });
    expect(
      runTogetherProblems(md, ["spec/errors.md", "spec/testing.md", "ja/spec/errors.md"], read),
    ).toEqual([
      joined(1),
      "ja/spec/errors.md:2: this line ends in an inline element and the next starts with one, so nothing renders between them",
    ]);
  });
});
