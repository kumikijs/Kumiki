import { describe, expect, it } from "vitest";
import { llmsFiles } from "./llms";
import { site } from "./test-helpers";

const PAGES = {
  "guide/index.md": "# Guide",
  "spec/app.md": "# App",
  "ja/guide/index.md": "# ガイド",
};

describe("what the site has for a reader of text", () => {
  it("is a list of its pages in each locale, and the Markdown of each", () => {
    const locales = {
      root: {
        label: "English",
        description: "A language",
        themeConfig: {
          sidebar: {
            "/guide/": [{ text: "Guide", items: [{ text: "Start", link: "/guide/" }] }],
            "/spec/": {
              base: "",
              items: [
                {
                  text: "Spec",
                  items: [
                    { text: "More", items: [{ text: "App", link: "/spec/app" }] },
                    { text: "Playground", link: "/playground" },
                  ],
                },
              ],
            },
          },
        },
      },
      ja: {
        label: "日本語",
        description: "言語",
        themeConfig: {
          sidebar: [{ text: "ガイド", items: [{ text: "はじめに", link: "/ja/guide/" }] }],
        },
      },
    };
    expect(
      llmsFiles("Kumiki", "https://site.example", locales, Object.keys(PAGES), site(PAGES)),
    ).toEqual([
      {
        path: "llms.txt",
        text: `# Kumiki

> A language

## Guide

- [Start](https://site.example/guide/index.md)

## Spec

- [App](https://site.example/spec/app.md)
`,
      },
      { path: "guide/index.md", text: "# Guide" },
      { path: "spec/app.md", text: "# App" },
      {
        path: "ja/llms.txt",
        text: "# Kumiki\n\n> 言語\n\n## ガイド\n\n- [はじめに](https://site.example/ja/guide/index.md)\n",
      },
      { path: "ja/guide/index.md", text: "# ガイド" },
    ]);
  });
});
