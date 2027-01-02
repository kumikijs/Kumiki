import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { regression } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const source = readFileSync(regression("submit-button-click"), "utf8");

const counts = (page: Page): Promise<{ clicks: unknown; submits: unknown }> =>
  page.evaluate(() => {
    const live = (window as unknown as { __kumikiApp: { live: Record<string, unknown> } })
      .__kumikiApp.live;
    return { clicks: live.clicks, submits: live.submits };
  });

test.beforeEach(async ({ page }) => {
  const report = await runOnPage(page, source, {
    steps: [{ label: "mounted", expect: { noErrors: true, state: { clicks: 0, submits: 0 } } }],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
});

test("clicking a submit button runs its click reducer and submits the form", async ({ page }) => {
  await page.getByRole("button", { name: "Log in" }).click();
  expect(await counts(page)).toEqual({ clicks: 1, submits: 1 });
});

test("a click reducer lifted across a tile boundary and an onClick= argument do not stop the submit", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Wrapped" }).click();
  await page.getByRole("button", { name: "By arg" }).click();
  expect(await counts(page)).toEqual({ clicks: 110, submits: 110 });
});

test("a type=button button runs its reducer and does not submit", async ({ page }) => {
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(await counts(page)).toEqual({ clicks: 1000, submits: 0 });
});

test("a button with no type is a submit button: its click reducer runs and it submits", async ({
  page,
}) => {
  await page.getByRole("button", { name: "No type" }).click();
  expect(await counts(page)).toEqual({ clicks: 10000, submits: 10000 });
});

test("Enter in the form's input submits it through the submit button", async ({ page }) => {
  await page.locator("#em").fill("ada@example.com");
  await page.locator("#em").press("Enter");
  expect(await counts(page)).toEqual({ clicks: 1, submits: 1 });
});
