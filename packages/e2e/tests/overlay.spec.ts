import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

/** The id of what a click in the middle of `selector` would land on. */
function under(page: Page, selector: string): Promise<string | undefined> {
  return page.locator(selector).evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + height / 2)?.id;
  });
}

test.beforeEach(async ({ page }) => {
  const source = readFileSync(feature("126-overlay-lets-the-pointer-through"), "utf8");
  const report = await runOnPage(page, source, {
    steps: [{ label: "mounted", expect: { noErrors: true } }],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
});

const BASE = ["#save", "#veil", "#name"];

test("a click reaches the base wherever nothing is drawn over it", async ({ page }) => {
  for (const id of [...BASE, "#badge"]) expect(await under(page, id)).toBe(id.slice(1));
});

test("a child that covers the whole overlay keeps the pointer from what is under it", async ({
  page,
}) => {
  await page.click("#veil");
  for (const id of [...BASE, "#badge"]) expect(await under(page, id)).toBe("cover");
  await page.click("#lift");
  for (const id of [...BASE, "#badge"]) expect(await under(page, id)).toBe(id.slice(1));
});
