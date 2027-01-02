// Which option a `select` shows when its value is none of them is the browser's to decide.

import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { regression } from "@kumikijs/examples";
import { expect, type Locator, type Page, test } from "@playwright/test";

const shown = (select: Locator) =>
  select.evaluate((el) => (el as HTMLSelectElement).selectedOptions[0]?.label ?? "");

async function open(page: Page): Promise<void> {
  const source = readFileSync(regression("a-select-with-no-such-option"), "utf8");
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

test("is blank, and takes the first option from the keyboard", async ({ page }) => {
  await open(page);
  const plan = page.getByLabel("Plan");
  expect(await shown(plan)).toBe("");
  await plan.focus();
  await page.keyboard.press("ArrowDown");
  expect(await shown(plan)).toBe("Free");
  await expect(page.locator("#chosen")).toHaveText("[free]");
});

test("turns blank as the options change under its value", async ({ page }) => {
  await open(page);
  const plan = page.getByLabel("Plan");
  await plan.selectOption({ label: "Pro" });
  await page.getByRole("button", { name: "For teams" }).click();
  expect(await shown(plan)).toBe("");
  await expect(page.locator("#chosen")).toHaveText("[pro]");
});

test("holds back a form that requires a choice", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Order" }).click();
  await expect(page.locator("#orders")).toHaveText("0");
  await page.getByLabel("Plan").selectOption({ label: "Free" });
  await page.getByRole("button", { name: "Order" }).click();
  await expect(page.locator("#orders")).toHaveText("1");
});
