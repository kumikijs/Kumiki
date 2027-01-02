import { describe, expect, it } from "vitest";
import { anchorProblems } from "./anchors";
import { renderer, site } from "./test-helpers";

const md = renderer();

const PAGES = {
  "spec/forms/form.md": '# Forms {#forms}\n\n## Send {#send}\n\n<a id="kept"></a>',
  "ja/index.md": "# Home {#top}",
};

const problemsOf = (link: string, page = "spec/language/app.md") => {
  const pages = { ...PAGES, [page]: `# App {#app}\n\nSee [there](${link}).` };
  return anchorProblems(md(), Object.keys(pages), site(pages));
};

describe("a link to a section", () => {
  it.each([
    "../forms/form.md#send",
    "../forms/form#send",
    "../forms/form.html#send",
    "/spec/forms/form#send",
    "../forms/form.md#kept",
    "#app",
    "/ja/#top",
    "https://example.com/#nowhere",
    "../forms/form.md",
  ])("passes %s", (link) => {
    expect(problemsOf(link)).toEqual([]);
  });

  it.each([
    { link: "../forms/form.md#sent", problem: "spec/forms/form.md has no section #sent" },
    { link: "/spec/forms/form#sent", problem: "spec/forms/form.md has no section #sent" },
    { link: "#apps", problem: "spec/language/app.md has no section #apps" },
  ])("reports $link", ({ link, problem }) => {
    expect(problemsOf(link)).toEqual([`spec/language/app.md:3: ${problem}`]);
  });
});
