import type { AppShape, MountedApp, TileNode } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountAt } from "./helpers/routing.ts";
import { clientElement, serverElement } from "./helpers/ssr-elements.ts";

const md = (text: string): TileNode => ({ kind: "markdown", text });

/** The page and the server draw `source` as the same elements, and this is their HTML. */
function htmlOf(source: string): string {
  const client = clientElement(md(source));
  expect(serverElement(md(source)).isEqualNode(client)).toBe(true);
  return client.innerHTML
    .replaceAll(' data-kumiki-tile="link"', "")
    .replaceAll(' target="_blank" rel="noopener noreferrer"', "")
    .replaceAll(' style="overflow-x: auto;"', "");
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("markdown", () => {
  it.each<[string, string, string]>([
    ["a paragraph per block", "one\n\n  two  \n\n\n", "<p>one</p><p>two</p>"],
    ["a line break as one", "one  \ntwo\\\nthree", "<p>one<br>\ntwo<br>\nthree</p>"],
    ["headings", "# One\n###### Six ##", "<h1>One</h1><h6>Six</h6>"],
    ["underlined headings", "One\n===\nTwo\n---", "<h1>One</h1><h2>Two</h2>"],
    ["no heading without a space", "#tag\n####### x", "<p>#tag<br>\n####### x</p>"],
    ["a rule", "a\n\n* * *\n\nb", "<p>a</p><hr><p>b</p>"],
    [
      "emphasis",
      "*a* _b_ **c** __d__ ***e***",
      "<p><em>a</em> <em>b</em> <strong>c</strong> <strong>d</strong> <em><strong>e</strong></em></p>",
    ],
    ["no emphasis within a word or a space", "a_b_c 2 * 3 * 4", "<p>a_b_c 2 * 3 * 4</p>"],
    [
      "emphasis beside punctuation without spaces",
      "これは**「重要」**です。**注意!**と",
      "<p>これは<strong>「重要」</strong>です。<strong>注意!</strong>と</p>",
    ],
    [
      "emphasis by underscores beside text without spaces",
      "これは__重要__です。これは_「重要」_です",
      "<p>これは<strong>重要</strong>です。これは<em>「重要」</em>です</p>",
    ],
    ["no emphasis in a name of two scripts", "日本_語_x", "<p>日本_語_x</p>"],
    [
      "inline code as written",
      "`a *b* <i>` ``c ` d``",
      "<p><code>a *b* &lt;i&gt;</code> <code>c ` d</code></p>",
    ],
    ["marks left without a partner", "**a `b [c", "<p>**a `b [c</p>"],
    ["escapes", "\\*a\\* \\[b](c) \\d", "<p>*a* [b](c) \\d</p>"],
    [
      "fenced code",
      "```ts\nif (a) {\n\n  b\n}\n```\nend",
      '<pre><code data-lang="ts">if (a) {\n\n  b\n}</code></pre><p>end</p>',
    ],
    ["fenced code that is not closed yet", "~~~\n# a", "<pre><code># a</code></pre>"],
    ["a fence at the end of the text", "```\n", "<pre><code></code></pre>"],
    ["indented code", "a\n\n    b\n      c\n\nd", "<p>a</p><pre><code>b\n  c</code></pre><p>d</p>"],
    [
      "a quote and what goes on with it",
      "> a\nb\n>\n> > c\n\nd",
      "<blockquote><p>a<br>\nb</p><blockquote><p>c</p></blockquote></blockquote><p>d</p>",
    ],
    [
      "lists",
      "- a\n- b\n  1. c\n  2. d\n* e",
      "<ul><li>a</li><li>b<ol><li>c</li><li>d</li></ol></li></ul><ul><li>e</li></ul>",
    ],
    [
      "a list that begins at another number",
      "3) a\n4) b",
      '<ol start="3"><li>a</li><li>b</li></ol>',
    ],
    [
      "paragraphs in a list with blank lines",
      "- a\n\n  b\n- c",
      "<ul><li><p>a</p><p>b</p></li><li><p>c</p></li></ul>",
    ],
    [
      "code in a list",
      "1. a\n   ```\n   b\n   ```",
      "<ol><li>a<pre><code>b</code></pre></li></ol>",
    ],
    [
      "code in a list with its tabs",
      "1. Do:\n   ```go\n   \tif x {\n   \t\treturn\n   ```",
      '<ol><li>Do:<pre><code data-lang="go">\tif x {\n\t\treturn</code></pre></li></ol>',
    ],
    [
      "code in a quote with its tabs, and the part of one that the indentation leaves",
      ">     a:\n> \t\tb",
      "<blockquote><pre><code>a:\n  b</code></pre></blockquote>",
    ],
    [
      "a paragraph after code in a list",
      "- a\n\n      code\ntext",
      "<ul><li><p>a</p><pre><code>code</code></pre></li></ul><p>text</p>",
    ],
    [
      "a paragraph after a fence deep in a list",
      "- a\n  - b\n    - c\n      ```\n      d\n      ```\ntext",
      "<ul><li>a<ul><li>b<ul><li>c<pre><code>d</code></pre></li></ul></li></ul></li></ul><p>text</p>",
    ],
    [
      "a line of = after a list in a quote as text of its item",
      "> - a\n===",
      "<blockquote><ul><li>a<br>\n===</li></ul></blockquote>",
    ],
    [
      "a line of = after a list in a list as text of its item",
      "1. - a\n===",
      "<ol><li><ul><li>a<br>\n===</li></ul></li></ol>",
    ],
    [
      "spaces of another kind as text",
      "　本文です。\n\n　　　　山田太郎\n\n\u00a0\u00a0\u00a0\u00a0b",
      "<p>　本文です。</p><p>　　　　山田太郎</p><p>&nbsp;&nbsp;&nbsp;&nbsp;b</p>",
    ],
    ["no list from a number that wrapped", "born in\n1984. Then", "<p>born in<br>\n1984. Then</p>"],
    [
      "a link",
      'see [the *docs*](/docs?a=1#b "The docs").',
      '<p>see <a href="/docs?a=1#b" title="The docs">the <em>docs</em></a>.</p>',
    ],
    [
      "a link with parentheses and spaces",
      "[a](/b_(c)) [d](</e f>)",
      '<p><a href="/b_(c)">a</a> <a href="/e f">d</a></p>',
    ],
    ["no link whose parentheses stay open", "[a](/b_(c)", "<p>[a](/b_(c)</p>"],
    [
      "an address in angle brackets",
      "<https://a.example/b> <me@a.example>",
      '<p><a href="https://a.example/b">https://a.example/b</a> <a href="mailto:me@a.example">me@a.example</a></p>',
    ],
    [
      "an image as a link to it",
      "![A cat](/cat.png) ![](/dog.png)",
      '<p><a href="/cat.png">A cat</a> <a href="/dog.png">/dog.png</a></p>',
    ],
    [
      "an image within a link as its text",
      "[![Build](/b.svg)](/ci)",
      '<p><a href="/ci">Build</a></p>',
    ],
    [
      "HTML as text",
      '<b onclick="x()">a</b>\n\n<script>b</script> &amp;',
      '<p>&lt;b onclick="x()"&gt;a&lt;/b&gt;</p><p>&lt;script&gt;b&lt;/script&gt; &amp;amp;</p>',
    ],
    ["what it does not know as written", "~~a~~ [b][c]\n| d |", "<p>~~a~~ [b][c]<br>\n| d |</p>"],
    ["nothing", " \n", ""],
  ])("draws %s", (_, source, html) => {
    expect(htmlOf(source)).toBe(html);
  });

  it.each([
    ["quotes", ">".repeat(5000)],
    ["lists", "1. ".repeat(5000)],
    ["emphasis", `${"*a ".repeat(5000)}${"a* ".repeat(5000)}`],
    ["images", `${"![a ".repeat(5000)}${"](b)".repeat(5000)}`],
  ])("draws what nests thousands of %s as deep as it goes and the rest as text", (_, source) => {
    expect(clientElement(md(source)).textContent).not.toBe("");
  });

  // Reading a part of the text again for each mark in it takes from seconds to minutes here.
  it.each([
    ["links that never end", "[a](b".repeat(100_000)],
    ["a line of list marks", `${"- ".repeat(250_000)}x`],
    ["lines of rules that are none", `${"* ".repeat(5000)}x\n`.repeat(20)],
    ["code marks without a partner", "`a``b".repeat(20_000)],
    ["spaces within a line", `# a${" ".repeat(500_000)}b`],
  ])("reads %s in one go", (_, source) => {
    expect(clientElement(md(source)).textContent).not.toBe("");
  });

  it("draws a paragraph of more lines than a call takes arguments", () => {
    const { lastChild } = clientElement(md("a\n".repeat(65_000)));
    expect(lastChild?.childNodes.length).toBe(2 * 65_000 - 1);
  });
});

describe("a link in markdown", () => {
  let root: HTMLElement;
  beforeEach(() => {
    root = freshRoot();
  });

  function pages(text: string, routes = ["/a", "/b"]): AppShape {
    const app = bareApp({ slots: { text: { value: text } } });
    app.routes = routes.map((pattern) => ({
      pattern,
      tile: () => ({
        kind: "page",
        children: [{ kind: "heading", text: pattern }, md(app.live?.text as string)],
      }),
    }));
    return app;
  }

  /** Click the link, and say whether the browser was left to follow it. */
  function follow(a: Element | null): boolean {
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    let left = false;
    window.addEventListener(
      "click",
      (e) => {
        left = !e.defaultPrevented;
        e.preventDefault();
      },
      { once: true },
    );
    a?.dispatchEvent(click);
    return left;
  }

  it("moves within the app without loading a page, from the nodes inside it too", () => {
    mountAt(pages("go to [the **next** page](/b)"), root, "memory");
    expect(follow(root.querySelector("a strong"))).toBe(false);
    expect(root.querySelector("h1")?.textContent).toBe("/b");
  });

  it("loads the page a path names in an app of one page, though it has a router", () => {
    const warnings = captureConsole("warn");
    const app = pages("[pricing](/pricing)", ["/"]);
    const [only] = app.routes ?? [];
    app.routes = [only, only && { ...only, pattern: "/404" }].filter((r) => r !== undefined);
    mountAt(app, root, "memory", "/");
    expect(follow(root.querySelector("a"))).toBe(true);
    expect(app.live?.route).toMatchObject({ path: "/" });
    expect(warnings).toEqual([]);
  });

  it("opens another site in a new tab, with nothing to warn of", () => {
    const warnings = captureConsole("warn");
    mountAt(pages("[docs](https://example.com)"), root, "memory");
    const a = root.querySelector("a");
    expect([a?.target, a?.rel]).toEqual(["_blank", "noopener noreferrer"]);
    expect(follow(a)).toBe(true);
    expect(warnings).toEqual([]);
  });

  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html,x",
  ])("leads nowhere for %s", (to) => {
    const warnings = captureConsole("warn");
    mountAt(pages(`[run](${to})`), root, "memory");
    const a = root.querySelector("a");
    expect(a?.hasAttribute("href")).toBe(false);
    expect(follow(a)).toBe(false);
    expect(warnings).toEqual([expect.stringContaining('link "run"')]);
  });
});

describe("markdown whose text changes", () => {
  let root: HTMLElement;
  let m: MountedApp;
  beforeEach(() => {
    root = freshRoot();
  });

  function show(text: string): void {
    const app = bareApp({
      slots: { text: { value: text } },
      reducers: [
        {
          name: "write",
          event: { kind: "ui", ev: "input" },
          apply: (slots, { $el }) => ({
            slots: { ...slots, ...($el as { text: string }) },
            emits: [],
          }),
        },
      ],
    });
    app.routes = [
      { pattern: "/a", tile: () => ({ kind: "page", children: [md(app.live?.text as string)] }) },
      { pattern: "/404", tile: () => ({ kind: "text", text: "not found" }) },
    ];
    m = mountAt(app, root, "memory");
  }
  const tile = (): Element => root.querySelector("[data-kumiki-tile=markdown]") as Element;

  /** Write `next`, and give the elements of the tile that are still there. */
  function write(next: string): Element[] {
    const before = [...tile().querySelectorAll("*")];
    m._dispatch("write", { text: next });
    expect(tile().outerHTML).toBe(clientElement(md(next)).outerHTML);
    return before.filter((el) => tile().contains(el));
  }
  const tags = (els: Element[]): string[] => els.map((el) => el.localName);

  it.each([
    {
      change: "text added at the end",
      from: "# a\n\n- b\n- c",
      to: "# a\n\n- b\n- c d",
      kept: ["h1", "ul", "li", "li"],
    },
    { change: "a block added at the end", from: "a\n\nb", to: "a\n\nb\n\n> c", kept: ["p", "p"] },
    {
      change: "a block added at the start",
      from: "*a*\n\nb",
      to: "# c\n\n*a*\n\nb",
      kept: ["p", "em", "p"],
    },
    {
      change: "a block taken from the middle",
      from: "a\n\n## b\n\n[c](/c)",
      to: "a\n\n[c](/c)",
      kept: ["p", "p", "a"],
    },
    { change: "another kind of block", from: "a *b*\n\nc", to: "# a *b*\n\nc", kept: ["p"] },
    { change: "emphasis that closes", from: "a **b\n\nc", to: "a **b**\n\nc", kept: ["p", "p"] },
    { change: "another target and title", from: '[a](/a "x")', to: "[a](/b)", kept: ["p", "a"] },
    { change: "a longer list start", from: "2. a", to: "1. a", kept: ["ol", "li"] },
    { change: "everything gone", from: "a\n\nb", to: "", kept: [] },
  ])("keeps the elements $change leaves as they were", ({ from, to, kept }) => {
    show(from);
    expect(tags(write(to))).toEqual(kept);
  });

  it("shows the new text where the browser has put a translation in place of the old", () => {
    show("Hello *you*");
    for (const text of [
      tile().querySelector("p")?.firstChild,
      tile().querySelector("em")?.firstChild,
    ]) {
      const translated = document.createElement("font");
      translated.textContent = "translated";
      text?.replaceWith(translated);
    }
    write("Hello again *all*");
  });

  it("follows a link whose target changed to where it leads now", () => {
    show("[a](/zz)");
    write("[a](https://example.com)");
    expect(root.querySelector("a")?.target).toBe("_blank");
    write("[a](/a?x=1)");
    root.querySelector("a")?.click();
    expect(m.live.route).toMatchObject({ path: "/a", query: { x: "1" } });
  });
});
