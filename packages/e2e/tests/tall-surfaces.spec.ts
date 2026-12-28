import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Locator, type Page, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  const source = readFileSync(feature("148-a-dialog-taller-than-the-window"), "utf8");
  const report = await runOnPage(page, source, {
    steps: [{ label: "mounted", expect: { noErrors: true } }],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
});

const pageAt = (page: Page): Promise<number> => page.evaluate(() => window.scrollY);

/** Turns the wheel over the middle of the window until nothing moves any more. */
async function wheel(page: Page, by: number): Promise<void> {
  await page.mouse.move(320, 180);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, by);
  await page.waitForTimeout(100);
}

const inWindow = (at: Locator): Promise<boolean> =>
  at.evaluate((el) => {
    const { top, bottom, left, right } = el.getBoundingClientRect();
    return top >= 0 && left >= 0 && bottom <= window.innerHeight && right <= window.innerWidth;
  });

for (const [name, opener, closer] of [
  ["#terms", "#open-terms", "#close-terms"],
  ["#index", "#open-index", "#close-index"],
] as const) {
  test(`${name} shows its title first, and its last button after a scroll`, async ({ page }) => {
    await page.click(opener);
    const [title, close] = [page.locator(`${name} h2`), page.locator(closer)];
    expect(await inWindow(title)).toBe(true);
    expect(await inWindow(close)).toBe(false);
    await page.locator(name).hover({ position: { x: 100, y: 100 } });
    await page.mouse.wheel(0, 3000);
    await expect.poll(() => inWindow(close)).toBe(true);
    await close.click();
    await expect(page.locator(name)).toBeHidden();
  });

  test(`${name} keeps the wheel at its end from the page`, async ({ page }) => {
    await page.click(opener);
    await page.locator(name).hover({ position: { x: 100, y: 100 } });
    for (const by of [3000, 3000, -3000, -3000, 3000]) await page.mouse.wheel(0, by);
    await page.waitForTimeout(100);
    expect(await pageAt(page)).toBe(0);
  });
}

test("a modal that fits stands in the middle, and holds the page where it is", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await wheel(page, 20);
  const scrolled = await pageAt(page);
  expect(scrolled).toBeGreaterThan(0);
  const { x } = (await page.locator("#open-terms").boundingBox()) ?? { x: Number.NaN };

  await page.evaluate(() => document.querySelector<HTMLElement>("#open-terms")?.click());
  const box = await page.locator("[data-kumiki-tile=modal-content]").boundingBox();
  if (!box) throw new Error("the modal has no box");
  const free = await page.evaluate(() => [
    document.documentElement.clientWidth,
    window.innerHeight,
  ]);
  expect(box.x + box.width / 2).toBeCloseTo((free[0] as number) / 2, 0);
  expect(box.y + box.height / 2).toBeCloseTo((free[1] as number) / 2, 0);

  await wheel(page, 100);
  await page.keyboard.press("End");
  await page.waitForTimeout(100);
  expect(await pageAt(page)).toBe(scrolled);
  expect((await page.locator("#open-terms").boundingBox())?.x).toBe(x);

  await page.keyboard.press("Escape");
  expect(await pageAt(page)).toBe(scrolled);
  await wheel(page, 100);
  expect(await pageAt(page)).toBeGreaterThan(scrolled);
});

test("a drawer wider than the window ends at its edge", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.click("#open-index");
  expect((await page.locator("#index").boundingBox())?.width).toBe(360);
});
