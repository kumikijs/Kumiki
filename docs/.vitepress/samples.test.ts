import { describe, expect, it } from "vitest";
import { sampleProblems } from "./samples";
import { renderer, site } from "./test-helpers";

const md = renderer();

const block = (info: string, ...lines: string[]) =>
  [`\`\`\`${info}`, ...lines, "```", ""].join("\n");

const problemsOf = (pages: Record<string, string>, page = "page.md") =>
  sampleProblems(md(), [page], site(pages));

const PROGRAM = ['tile Home = text("a")', 'app A caps=[] routes={"/" -> Home} init=[]'];

describe("the kumiki blocks of a page", () => {
  it.each([
    { block: "a whole program", source: block("kumiki", ...PROGRAM) },
    { block: "definitions without an app", source: block("kumiki fragment", PROGRAM[0] ?? "") },
    {
      block: "a fragment with a link to a page it does not show",
      source: block("kumiki fragment", 'tile Menu = link("Todos", to="/todos")'),
    },
    {
      block: "a fragment with an effect on a capability of its host",
      source: block("kumiki fragment", "effect pay cap=shop.pay in=Int out=Result(Unit, Text)"),
    },
    {
      block: "an error that is named",
      source: block("kumiki invalid E0201", 'slot n : Int = "0"'),
    },
    {
      block: "an error that only a strict check reports",
      source: block("kumiki invalid E0702", 'tile Pic = image(src="/a.png")'),
    },
    {
      block: "text that is no program, with the reason",
      source: block("kumiki uncompiled a statement", "n := 1"),
    },
    { block: "a tab of a code group", source: block("kumiki [app.kumiki]", ...PROGRAM) },
    { block: "another language", source: block("ts", "const n = ;") },
  ])("passes $block", ({ source }) => {
    expect(problemsOf({ "page.md": source })).toEqual([]);
  });

  it.each([
    {
      block: "a program without an app",
      source: block("kumiki", PROGRAM[0] ?? ""),
      problem: /^page\.md:1: E0003 at /,
    },
    {
      block: "a fragment with an error",
      source: `Text.\n\n${block("kumiki fragment", 'slot n : Int = "0"')}`,
      problem: /^page\.md:3: E0201 at 1:16: /,
    },
    {
      block: "a fragment with a warning",
      source: block("kumiki fragment", 'tile Save = button(text="Save", disable=true)'),
      problem: /^page\.md:1: W0222 at /,
    },
    {
      block: "text that does not parse",
      source: block("kumiki fragment", "slot n :"),
      problem: /^page\.md:1: E0000 at /,
    },
    {
      block: "an error that is not there",
      source: block("kumiki invalid E0201", "slot n : Int = 0"),
      problem: "page.md:1: has no E0201",
    },
    {
      block: "an error beside the one that is named",
      source: block("kumiki invalid E0201", 'slot n : Int = "0"', "slot n : Int = 1"),
      problem: /^page\.md:1: E0007 at /,
    },
    {
      block: "an invalid block that names no code",
      source: block("kumiki invalid", "slot n :"),
      problem: "page.md:1: names no code that it is invalid for",
    },
    {
      block: "an uncompiled block without a reason",
      source: block("kumiki uncompiled", "n := 1"),
      problem: "page.md:1: says no reason why it is not compiled",
    },
    {
      block: "a word that means nothing",
      source: block("kumiki snippet", "slot n : Int = 0"),
      problem: 'page.md:1: is marked "snippet", which means nothing',
    },
  ])("reports $block", ({ source, problem }) => {
    expect(problemsOf({ "page.md": source })).toEqual([
      typeof problem === "string" ? problem : expect.stringMatching(problem),
    ]);
  });
});

describe("the parts of one program", () => {
  const counter = [
    block("kumiki part", "slot count : Int = 0"),
    block("kumiki part", "reducer inc on=ui.click(IncBtn) do= count := count + 1"),
    block("kumiki part", 'tile IncBtn = button(text="+1")', "tile App = column(IncBtn)"),
    block("kumiki part", 'app A caps=[] routes={"/" -> App} init=[]'),
  ];

  it("may use what an earlier or a later part defines", () => {
    expect(problemsOf({ "page.md": counter.join("\n") })).toEqual([]);
  });

  it("reports an error at the part it is in", () => {
    const wrong = block("kumiki part", "reducer reset on=app.start do= cuont := 0");
    expect(problemsOf({ "page.md": [...counter, wrong].join("\n") })).toEqual([
      expect.stringMatching(/^page\.md:18: E0103 at 1:\d+: /),
    ]);
  });

  it.each([
    { open: "a missing value", line: "slot total : Int =" },
    { open: "a bracket", line: "tile Total = column(text(count)" },
    { open: "a text", line: 'tile Total = text("total)' },
  ])("reports a part that leaves $open open", ({ line }) => {
    const pages = { "page.md": [block("kumiki part", line), ...counter].join("\n") };
    expect(problemsOf(pages)).toEqual([expect.stringMatching(/^page\.md:1: E0000 at /)]);
  });

  it("may define a name again, which the parts after it read", () => {
    const again = [
      block("kumiki part", 'slot count : Text = "0"'),
      block("kumiki part", "tile Label = text(count.trim)"),
    ];
    expect(problemsOf({ "page.md": [...counter, ...again].join("\n") })).toEqual([]);
  });

  it("gives every part the last app", () => {
    const saved = [
      block(
        "kumiki part",
        "effect save cap=storage.write in=Int out=Result(Unit, Text)",
        '            map-request={key: "count", value: $1}',
      ),
      block("kumiki part", 'app A caps=[storage.write] routes={"/" -> App} init=[]'),
    ];
    expect(problemsOf({ "page.md": [...counter, ...saved].join("\n") })).toEqual([]);
  });

  it("goes on with the program of a page it names", () => {
    const more =
      "test adds = reducer-test inc given={slots: {count: 1}} expect={slots: {count: 2}}";
    const pages = {
      "guide/first.md": counter.join("\n"),
      "guide/more.md": block("kumiki part ./first.md", more),
      "guide/alone.md": block("kumiki part", more),
    };
    expect(problemsOf(pages, "guide/more.md")).toEqual([]);
    expect(problemsOf(pages, "guide/alone.md")).not.toEqual([]);
  });
});
