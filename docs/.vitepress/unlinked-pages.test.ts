import { describe, expect, it } from "vitest";
import { unlinkedPages } from "./unlinked-pages";

const item = (link: string) => ({ text: link, link });
const locale = (themeConfig: object) => ({ label: "", lang: "", themeConfig });

describe("the pages a reader finds by search alone", () => {
  it.each([
    { linked: "from the nav", themeConfig: { nav: [item("/guide/a")] } },
    {
      linked: "from a menu of the nav",
      themeConfig: { nav: [{ text: "", items: [item("/guide/a")] }] },
    },
    { linked: "from a sidebar", themeConfig: { sidebar: { "/guide/": [item("/guide/a")] } } },
    {
      linked: "from a group of a sidebar",
      themeConfig: { sidebar: { "/guide/": [{ text: "", items: [item("/guide/a")] }] } },
    },
    {
      linked: "from a sidebar with a base",
      themeConfig: { sidebar: { "/guide/": { base: "", items: [item("/guide/a")] } } },
    },
    { linked: "from the one sidebar of every page", themeConfig: { sidebar: [item("/guide/a")] } },
  ])("leaves out a page linked $linked", ({ themeConfig }) => {
    expect(unlinkedPages({ root: locale(themeConfig) }, ["guide/a.md"])).toEqual([]);
  });

  it("names a page that nothing links to", () => {
    const root = locale({ nav: [item("/guide/a")] });
    expect(unlinkedPages({ root }, ["guide/a.md", "design/b.md"])).toEqual(["design/b.md"]);
  });

  it("reads an index page as its directory", () => {
    const root = locale({ nav: [item("/spec/")] });
    expect(unlinkedPages({ root }, ["spec/index.md", "guide/index.md"])).toEqual([
      "guide/index.md",
    ]);
  });

  it("asks for a link in each locale, and for none to a home page", () => {
    const locales = { root: locale({ nav: [item("/guide/a")] }), ja: locale({ nav: [] }) };
    const pages = ["index.md", "guide/a.md", "ja/index.md", "ja/guide/a.md"];
    expect(unlinkedPages(locales, pages)).toEqual(["ja/guide/a.md"]);
  });
});
