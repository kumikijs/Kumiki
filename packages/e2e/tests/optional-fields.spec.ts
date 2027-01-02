// A field that may be empty tells its user's clearing it from typing what the browser cannot read,
// which it gives the empty text for as well.

import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const show = (page: Page, what: string) =>
  expect(page.getByText(what, { exact: true })).toBeVisible();

test.beforeEach(async ({ page }) => {
  const report = await runOnPage(page, readFileSync(feature("100-optional-fields"), "utf8"), {
    steps: [{ expect: { noErrors: true } }],
  });
  expect(report.ok).toBe(true);
});

test("an emptied number is None, and text that is no number leaves the slot", async ({ page }) => {
  const hours = page.getByLabel("Hours");
  await hours.pressSequentially("12");
  await show(page, "hours=12");

  await hours.press("End");
  await hours.pressSequentially("e");
  await hours.press("Tab");
  await show(page, "hours=12");
  await expect(hours).toHaveAccessibleDescription("Must be a whole number");
  expect(await hours.evaluate((el: HTMLInputElement) => [el.value, el.validity.badInput])).toEqual([
    "",
    true,
  ]);

  await page.getByRole("button", { name: "Clear" }).click();
  await show(page, "hours=none");
  expect(await hours.evaluate((el: HTMLInputElement) => el.validity.badInput)).toBe(false);

  await hours.pressSequentially("7");
  await show(page, "hours=7");
  await hours.press("Backspace");
  await show(page, "hours=none");
  await hours.press("Tab");
  await expect(hours).toHaveAccessibleDescription("");
});

test("a date is None once every part of it is cleared", async ({ page }) => {
  const due = page.getByLabel("Due");
  await due.click({ position: { x: 8, y: 8 } });
  await page.keyboard.type("03042026");
  await show(page, "due=2026-03-04");

  await page.keyboard.press("Backspace");
  await show(page, "due=2026-03-04");
  await expect(due).toHaveValue("");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Backspace");
  await show(page, "due=2026-03-04");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Backspace");
  await show(page, "due=none");
});
