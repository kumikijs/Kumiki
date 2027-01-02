import { describe, expect, it } from "vitest";
import { redirectProblems } from "./redirects";

const PAGES = ["index.md", "ja/index.md", "spec/language/program.md"];

describe("the redirects of the site", () => {
  it.each([
    "/spec /spec/language/program 301",
    "/spec/ /spec/language/program#files 301",
    "/home / 301",
    "/japanese /ja/ 301",
    "# /a /b",
    "",
  ])("passes %j", (rule) => {
    expect(redirectProblems(rule, PAGES)).toEqual([]);
  });

  it("reports one that leads to no page, and one that hides a page", () => {
    const rules = ["/spec /spec/language 301", "/spec/language/program / 301"].join("\n");
    expect(redirectProblems(rules, PAGES)).toEqual([
      "line 1: /spec/language is no page",
      "line 2: /spec/language/program is a page, which nobody would reach",
    ]);
  });
});
