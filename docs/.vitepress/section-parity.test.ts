import { describe, expect, it } from "vitest";
import { sectionParityProblems } from "./section-parity";
import { renderer, site } from "./test-helpers";

const md = renderer();
const locales = { root: {}, ja: {} };
const page = (...blocks: string[]) => ["# Title {#title}", ...blocks, ""].join("\n\n");

const problemsOf = (pages: Record<string, string>) =>
  sectionParityProblems(md(), locales, Object.keys(pages), site(pages));

const EN = "spec/slots.md";
const JA = "ja/spec/slots.md";

describe("one spec page in two locales", () => {
  it.each([
    {
      tracks: "the same sections under translated headings",
      en: ["## 1.1 Slots {#slots}", "### Syntax {#syntax}", "## 1.2 Tiles {#tiles}"],
      ja: ["## 1.1 スロット {#slots}", "### 構文 {#syntax}", "## 1.2 タイル {#tiles}"],
      problems: [],
    },
    {
      tracks: "sections the other locale lacks, named together",
      en: ["## Slots {#slots}", "### Syntax {#syntax}", "## Tiles {#tiles}"],
      ja: ["## スロット {#slots}"],
      problems: [`${JA} lacks #syntax, #tiles, which ${EN} has`],
    },
    {
      tracks: "a section the root locale lacks",
      en: ["## Slots {#slots}"],
      ja: ["## スロット {#slots}", "## タイル {#tiles}"],
      problems: [`${EN} lacks #tiles, which ${JA} has`],
    },
    {
      tracks: "one section at two levels",
      en: ["### Slots {#slots}"],
      ja: ["#### スロット {#slots}"],
      problems: [`#slots is an h3 in ${EN} and an h4 in ${JA}`],
    },
    {
      tracks: "the same sections in another order",
      en: ["## Slots {#slots}", "## Tiles {#tiles}"],
      ja: ["## タイル {#tiles}", "## スロット {#slots}"],
      problems: [`${JA} has #tiles where ${EN} has #slots`],
    },
    {
      tracks: "another number of lines of code",
      en: ["## Slots {#slots}", "```kumiki\na\nb\n```"],
      ja: ["## スロット {#slots}", "```kumiki\na\n```"],
      problems: [`#slots has 2 lines of code in ${EN} and 1 in ${JA}`],
    },
    {
      tracks: "another number of table rows",
      en: ["| A |\n|---|\n| 1 |\n| 2 |"],
      ja: ["| A |\n|---|\n| 1 |"],
      problems: [`#title has 3 table rows in ${EN} and 2 in ${JA}`],
    },
    {
      tracks: "another number of list items",
      en: ["- one\n- two"],
      ja: ["- 一\n- 二\n- 三"],
      problems: [`#title has 2 list items in ${EN} and 3 in ${JA}`],
    },
    {
      tracks: "a difference that one of them declares, with its reason",
      en: ["- one"],
      ja: ["<!-- differs: Japanese needs a second word for it -->", "- 一\n- 二"],
      problems: [],
    },
    {
      tracks: "a difference declared without a reason",
      en: ["- one"],
      ja: ["<!-- differs: -->", "- 一\n- 二"],
      problems: [`#title has 1 list items in ${EN} and 2 in ${JA}`],
    },
    {
      tracks: "a difference declared in another section",
      en: ["- one", "## Slots {#slots}"],
      ja: ["- 一\n- 二", "## スロット {#slots}", "<!-- differs: x -->"],
      problems: [`#title has 1 list items in ${EN} and 2 in ${JA}`],
    },
  ])("has $tracks", ({ en, ja, problems }) => {
    expect(problemsOf({ [EN]: page(...en), [JA]: page(...ja) })).toEqual(problems);
  });
});

describe("the pages compared", () => {
  it("are those of both locales", () => {
    expect(
      problemsOf({
        [EN]: page(),
        [JA]: page(),
        "spec/style/theme.md": page(),
        "ja/spec/forms.md": page(),
      }),
    ).toEqual([
      "ja/spec/style/theme.md does not exist, and spec/style/theme.md does",
      "spec/forms.md does not exist, and ja/spec/forms.md does",
    ]);
  });

  it("are none outside the spec, nor in a site with one locale", () => {
    const pages = { "guide/start.md": page("## Install {#install}"), [EN]: page("## A {#a}") };
    expect(problemsOf({ ...pages, [JA]: page("## A {#a}") })).toEqual([]);
    expect(sectionParityProblems(md(), { root: {} }, Object.keys(pages), site(pages))).toEqual([]);
  });
});
