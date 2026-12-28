// What a browser makes of Enter, a shortcut and a paste in an `editable`, which a headless DOM has
// no editing of.

import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const source = readFileSync(feature("419-editable-lines"), "utf8");

const held = (page: Page): Promise<unknown> =>
  page.evaluate(
    () =>
      (window as unknown as { __kumikiApp: { live: Record<string, unknown> } }).__kumikiApp.live
        .note,
  );

test.beforeEach(async ({ page }) => {
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
  await page.locator("#note").focus();
  await page.keyboard.press("ControlOrMeta+a");
});

test("Enter starts a line in the slot as it does on the screen", async ({ page }) => {
  const note = page.locator("#note");
  const height = async () => (await note.boundingBox())?.height ?? 0;
  await page.keyboard.type("hello");
  const line = await height();
  await page.keyboard.press("Enter");
  expect(await held(page)).toBe("hello\n");
  expect(await height()).toBeCloseTo(2 * line);
  await page.keyboard.type("world");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  expect(await held(page)).toBe("hello\nworld\n\n");
  expect(await height()).toBeCloseTo(4 * line);
  // Drawn again from the slot.
  await page.locator("#toggle").click();
  await page.locator("#toggle").click();
  expect(await height()).toBeCloseTo(4 * line);
  await page.locator("#note").focus();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("!");
  expect(await held(page)).toBe("hello\nworld\n\n!");
});

test("a line typed in the middle leaves the caret in it", async ({ page }) => {
  await page.keyboard.type("ad");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await page.keyboard.type("b");
  await page.keyboard.press("Enter");
  await page.keyboard.type("c");
  expect(await held(page)).toBe("a\nb\ncd");
});

test("text that is erased leaves none", async ({ page }) => {
  await page.keyboard.press("Backspace");
  expect(await held(page)).toBe("");
});

test("formatting is refused, and what is pasted leaves its own behind", async ({ page }) => {
  await page.keyboard.type("plain");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+b");
  await page.evaluate(() => {
    const rich = document.createElement("div");
    rich.innerHTML = "<b>bold</b> and <i>italic</i>";
    document.body.append(rich);
    getSelection()?.selectAllChildren(rich);
  });
  await page.keyboard.press("ControlOrMeta+c");
  await page.locator("#note").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" ");
  await page.keyboard.press("ControlOrMeta+v");
  await expect(page.locator("#note")).toHaveText("plain bold and italic");
  await expect(page.locator("#note *")).toHaveCount(0);
  expect(await held(page)).toBe("plain bold and italic");
});
