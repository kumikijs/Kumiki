import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { specSidebar } from "./spec-sidebar";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "kumiki-sidebar-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function write(pages: Record<string, string>) {
  for (const [page, source] of Object.entries(pages)) {
    mkdirSync(dirname(join(dir, page)), { recursive: true });
    writeFileSync(join(dir, page), source);
  }
}

describe("the sidebar of the spec", () => {
  it("has a group for each chapter in the order given, and its pages in the order of their numbers", () => {
    write({
      "forms/form.md": "# 2.10 Forms {#forms}\n",
      "forms/binding.md": "# 2.2 `bind` {#bind}\n\n# Other\n",
      "language/app.md": "# 1.1 `app`\n",
    });
    expect(specSidebar(dir, "/spec/", { language: "Language", forms: "Forms" })).toEqual([
      {
        text: "1. Language",
        collapsed: true,
        items: [{ text: "1.1 app", link: "/spec/language/app" }],
      },
      {
        text: "2. Forms",
        collapsed: true,
        items: [
          { text: "2.2 bind", link: "/spec/forms/binding" },
          { text: "2.10 Forms", link: "/spec/forms/form" },
        ],
      },
    ]);
  });
});
