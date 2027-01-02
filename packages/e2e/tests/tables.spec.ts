// What a browser tells a screen reader of a table. A headless DOM computes no roles.

import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  const source = readFileSync(feature("115-a-table-with-headers"), "utf8");
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
});

test("a table has the name of its caption, and its columns and rows have theirs", async ({
  page,
}) => {
  const table = page.getByRole("table", { name: "Trains from Kyoto" });
  await expect(table.getByRole("columnheader")).toHaveText(["Train", "To", "Leaves"]);
  await expect(table.getByRole("rowheader")).toHaveText(["Nozomi 1", "Sakura 545"]);
  await expect(table.getByRole("cell")).toHaveText(["Tokyo", "09:02", "Kagoshima", "09:21"]);
  const { violations } = await new AxeBuilder({ page }).include("table").analyze();
  expect(violations).toEqual([]);
});

test("a header begins where the cells of its column do", async ({ page }) => {
  const textStarts = (at: string) =>
    page.locator(at).evaluateAll((cells) =>
      cells.map((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        return range.getBoundingClientRect().left;
      }),
    );
  const heads = await textStarts("thead th");
  expect(heads).toEqual((await textStarts("tbody tr:first-child > *")).slice(0, 3));
});

test("a header stands as the cells do in a page that centers its text", async ({ page }) => {
  await page.locator("body").evaluate((body) => {
    body.style.textAlign = "center";
  });
  const aligned = page
    .locator("th, td")
    .evaluateAll((cells) => new Set(cells.map((cell) => getComputedStyle(cell).textAlign)).size);
  expect(await aligned).toBe(1);
});
