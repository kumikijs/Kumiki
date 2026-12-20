import { describe, expect, it } from "vitest";
import { runTogetherProblems } from "./line-breaks";
import { renderer, site } from "./test-helpers";

const md = renderer();

const joined = (line: number) =>
  `spec/errors.md:${line}: this line ends in an inline element and the next starts with one, so nothing renders between them`;

describe("two inline elements on consecutive lines", () => {
  it.each([
    {
      where: "two messages on consecutive lines of a quote",
      source: "# Errors\n\n> `Reference to undefined tile`\n> `Route targets undefined tile`\n",
      lines: [3],
    },
    {
      where: "each pair in a run of three",
      source: "> `first`\n> `second`\n> `third`\n",
      lines: [1, 2],
    },
    {
      where: "a pair after a line of prose",
      source: "Messages:\n`first`\n`second`\n",
      lines: [2],
    },
    {
      where: "a pair on the line after a hard break",
      source: "> `first`\\\n> `second`\n> `third`\n",
      lines: [2],
    },
    {
      where: "a span delimited by two backticks",
      source: "> `` `given` must be a record ``\n> `Mock for x must be ok(...)`\n",
      lines: [1],
    },
    {
      where: "emphasis that ends a line before a span",
      source: "Write **this**\n`code` after it.\n",
      lines: [1],
    },
    {
      where: "a link that starts the line after a span",
      source: "Run `kumiki check`\n[then smoke](./cli.md) it.\n",
      lines: [1],
    },
    {
      where: "a quote nested in a list",
      source: "- item\n\n  > `first`\n  > `second`\n",
      lines: [3],
    },
    {
      where: "two images on consecutive lines",
      source: "![a](x.png)\n![b](y.png)\n",
      lines: [1],
    },
    {
      where: "raw HTML tags on consecutive lines",
      source: "Press <kbd>Ctrl</kbd>\n<kbd>C</kbd>\n",
      lines: [1],
    },
    {
      where: "a self-closing component before a span",
      source: 'Shown as <Badge text="x"/>\n`code`\n',
      lines: [1],
    },
    {
      where: "a void HTML element before a span",
      source: 'Shown as <img src="x.png">\n`code`\n',
      lines: [1],
    },
    {
      where: "a span that closes a raw HTML tag's line",
      source: "`code`\n<kbd>C</kbd> after it\n",
      lines: [1],
    },
    {
      where: "a pair after a code span that spans lines",
      source: "`a\nb` x\n`c`\n`d`\n",
      lines: [3],
    },
    {
      where: "a pair after an image whose alt text spans lines",
      source: "![a\nb](x.png) t\n`c`\n`d`\n",
      lines: [3],
    },
    {
      where: "a pair after a link whose title spans lines",
      source: '[a](x.md "t\nu") t\n`c`\n`d`\n',
      lines: [3],
    },
    {
      where: "a pair after a raw HTML tag that spans lines",
      source: '<span\nclass="x">s</span> y\n`c`\n`d`\n',
      lines: [3],
    },
  ])("is reported on $where", ({ source, lines }) => {
    const read = site({ "spec/errors.md": source });
    expect(runTogetherProblems(md(), ["spec/errors.md"], read)).toEqual(lines.map(joined));
  });

  it.each([
    {
      where: "a blank quote line between them",
      source: "> `first`\n>\n> `second`\n",
    },
    {
      where: "a hard break between them",
      source: "> `first`\\\n> `second`\n",
    },
    {
      where: "text that ends the first line",
      source: "> `first` — when it applies\n> `second`\n",
    },
    {
      where: "text that starts the second line",
      source: "> `first`\n> or `second`\n",
    },
    {
      where: "a span that ends a paragraph",
      source: "`first`\n\n`second`\n",
    },
    {
      where: "two elements on one line, next to each other or a space apart",
      source: "`a`**b**, then `c` `d`\n",
    },
    {
      where: "an opening HTML tag that ends a line",
      source: "Press <kbd>\n`C`</kbd>\n",
    },
    {
      where: "a closing HTML tag that starts a line",
      source: "Press <kbd>`C`\n</kbd> to copy.\n",
    },
    {
      where: "an HTML comment that ends a line",
      source: "`first` <!-- note -->\n`second`\n",
    },
    {
      where: "lines of a fenced block",
      source: "```\n`first`\n`second`\n```\n",
    },
  ])("is not reported for $where", ({ source }) => {
    const read = site({ "spec/errors.md": source });
    expect(runTogetherProblems(md(), ["spec/errors.md"], read)).toEqual([]);
  });

  it("is reported on each page that has one, by its path under the site", () => {
    const read = site({
      "spec/errors.md": "`a`\n`b`\n",
      "spec/testing.md": "`a`\n\n`b`\n",
      "ja/spec/errors.md": "\n> `c`\n> `d`\n",
    });
    expect(
      runTogetherProblems(md(), ["spec/errors.md", "spec/testing.md", "ja/spec/errors.md"], read),
    ).toEqual([
      joined(1),
      "ja/spec/errors.md:2: this line ends in an inline element and the next starts with one, so nothing renders between them",
    ]);
  });
});
