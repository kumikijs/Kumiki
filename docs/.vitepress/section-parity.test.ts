import { describe, expect, it } from "vitest";
import { sectionParityProblems } from "./section-parity";
import { renderer, site } from "./test-helpers";

const md = renderer();
const locales = { root: {}, ja: {} };
const page = (...headings: string[]) => ["# Title", ...headings, ""].join("\n\n");

const problemsOf = (pages: Record<string, string>) =>
  sectionParityProblems(md(), locales, Object.keys(pages), site(pages));

describe("the sections of one spec page in two locales", () => {
  it.each([
    {
      tracks: "the same sections under translated headings",
      en: ["## 1.1 Slots", "### 1.1.1 Syntax", "## 1.2 Tiles"],
      ja: ["## 1.1 スロット", "### 1.1.1 構文 {#syntax}", "## 1.2 タイル"],
      problems: [],
    },
    {
      tracks: "sections the other locale lacks, named together",
      en: ["## 1.1 Slots", "### 1.1.1 Syntax", "## 1.2 Tiles"],
      ja: ["## 1.1 スロット"],
      problems: ["ja/spec/language.md lacks 1.1.1, 1.2, which spec/language.md has"],
    },
    {
      tracks: "a section the root locale lacks",
      en: ["## 1.1 Slots"],
      ja: ["## 1.1 スロット", "## 1.2 タイル"],
      problems: ["spec/language.md lacks 1.2, which ja/spec/language.md has"],
    },
    {
      tracks: "one section at two levels",
      en: ["## 1.1 Slots", "### 1.1.1 Syntax"],
      ja: ["## 1.1 スロット", "#### 1.1.1 構文"],
      problems: ["1.1.1 is an h3 in spec/language.md and an h4 in ja/spec/language.md"],
    },
    {
      tracks: "the same sections in another order",
      en: ["## 1.1 Slots", "## 1.2 Tiles", "## 1.3 Fns"],
      ja: ["## 1.1 スロット", "## 1.3 fn", "## 1.2 タイル"],
      problems: ["ja/spec/language.md has 1.3 where spec/language.md has 1.2"],
    },
    {
      tracks: "a last section the other locale repeats",
      en: ["## 1.1 Slots", "## 1.2 Tiles"],
      ja: ["## 1.1 スロット", "## 1.2 タイル", "## 1.2 タイル"],
      problems: ["ja/spec/language.md has 1.2 where spec/language.md has no more"],
    },
    {
      tracks: "a last section the root locale repeats",
      en: ["## 1.1 Slots", "## 1.2 Tiles", "## 1.2 Tiles"],
      ja: ["## 1.1 スロット", "## 1.2 タイル"],
      problems: ["ja/spec/language.md has no more where spec/language.md has 1.2"],
    },
    {
      tracks: "a heading that opens with a count, in one locale alone",
      en: ["## 1.1 Slots", "#### The ways to bind"],
      ja: ["## 1.1 スロット", "#### 3 つの束縛の形", "### 1 つの束縛"],
      problems: [],
    },
    {
      tracks: "a number in a fenced block, which is no heading",
      en: ["## 1.1 Slots", "```sh\n## 1.2 a comment\n```"],
      ja: ["## 1.1 スロット"],
      problems: [],
    },
  ])("against $tracks", ({ en, ja, problems }) => {
    const pages = { "spec/language.md": page(...en), "ja/spec/language.md": page(...ja) };
    expect(problemsOf(pages)).toEqual(problems);
  });

  it("names a page only one locale has", () => {
    expect(
      problemsOf({
        "spec/language.md": page("## 1.1 Slots"),
        "spec/style.md": page("## 4.1 Themes"),
        "ja/spec/language.md": page("## 1.1 スロット"),
        "ja/spec/forms.md": page("## 5.1 束縛"),
      }),
    ).toEqual([
      "ja/spec/style.md does not exist, and spec/style.md does",
      "spec/forms.md does not exist, and ja/spec/forms.md does",
    ]);
  });

  it("compares nothing outside the spec, nor in a site with one locale", () => {
    const pages = {
      "guide/start.md": page("## 1.1 Install"),
      "spec/language.md": page("## 1.1 A"),
    };
    expect(problemsOf({ ...pages, "ja/spec/language.md": page("## 1.1 A") })).toEqual([]);
    expect(sectionParityProblems(md(), { root: {} }, Object.keys(pages), site(pages))).toEqual([]);
  });
});
