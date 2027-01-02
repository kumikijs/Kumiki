// Tabs and a menu that a program is written with, used with the keyboard alone.

import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

async function open(page: Page, name: string): Promise<void> {
  const source = readFileSync(feature(name), "utf8");
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

const violations = async (page: Page) =>
  (await new AxeBuilder({ page }).include("main").analyze()).violations;

test.describe("tabs", () => {
  test.beforeEach(({ page }) => open(page, "116-tabs-for-the-keyboard"));

  const tab = (page: Page, name: string) => page.getByRole("tab", { name });

  test("are one stop of the Tab key, after which comes the panel", async ({ page }) => {
    await expect(page.locator("body")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(tab(page, "Hours")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("tabpanel", { name: "Hours" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(tab(page, "Hours")).toBeFocused();
  });

  test("are gone through with the arrows, Home and End", async ({ page }) => {
    await page.keyboard.press("Tab");
    for (const [key, name] of [
      ["ArrowRight", "Tickets"],
      ["ArrowRight", "Access"],
      ["ArrowRight", "Hours"],
      ["ArrowLeft", "Access"],
      ["Home", "Hours"],
      ["End", "Access"],
    ] as const) {
      await page.keyboard.press(key);
      await expect(tab(page, name)).toBeFocused();
      await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
      await expect(page.locator("[role=tab][tabindex='0']")).toHaveText([name]);
    }
    await page.keyboard.press("Tab");
    await expect(page.getByRole("tabpanel", { name: "Access" })).toBeFocused();
    await expect(page.getByRole("tabpanel")).toHaveText("Five minutes on foot from the station.");
  });

  test("have what axe looks for", async ({ page }) => {
    expect(await violations(page)).toEqual([]);
    await tab(page, "Tickets").click();
    await expect(tab(page, "Tickets")).toBeFocused();
    expect(await violations(page)).toEqual([]);
  });
});

test.describe("a menu", () => {
  test.beforeEach(({ page }) => open(page, "117-a-menu-for-the-keyboard"));

  const item = (page: Page, name: string) => page.getByRole("menuitem", { name });
  const opener = (page: Page) => page.getByRole("button", { name: "Actions" });

  for (const key of ["Enter", "ArrowDown"]) {
    test(`has the focus as ${key} opens it, and the arrows go through its items`, async ({
      page,
    }) => {
      await page.keyboard.press("Tab");
      await page.keyboard.press(key);
      await expect(item(page, "Rename")).toBeFocused();
      expect(await violations(page)).toEqual([]);
      await page.keyboard.press("ArrowDown");
      await expect(item(page, "Duplicate")).toBeFocused();
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowUp");
      await expect(item(page, "Delete")).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByText("Chosen: Delete")).toBeVisible();
      await expect(page.getByRole("menu")).toBeHidden();
      await expect(opener(page)).toBeFocused();
    });
  }

  for (const key of ["Escape", "Tab"]) {
    test(`gives the focus back to its button as ${key} closes it`, async ({ page }) => {
      await opener(page).click();
      await expect(item(page, "Rename")).toBeFocused();
      await page.keyboard.press(key);
      await expect(page.getByRole("menu")).toBeHidden();
      await expect(opener(page)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(item(page, "Rename")).toBeFocused();
    });
  }
});
