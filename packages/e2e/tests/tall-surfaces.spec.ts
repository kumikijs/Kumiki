import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { regression } from "@kumikijs/examples";
import { expect, type Locator, type Page, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  const source = readFileSync(regression("a-dialog-taller-than-the-window"), "utf8");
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
  const box = await page.locator("#terms").boundingBox();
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

for (const [name, opener, closer] of [
  ["#terms", "#open-terms", "#close-terms"],
  ["#index", "#open-index", "#close-index"],
] as const) {
  test(`${name} shows its title again when it is opened again`, async ({ page }) => {
    await page.click(opener);
    await page.locator(closer).scrollIntoViewIfNeeded();
    expect(await inWindow(page.locator(`${name} h2`))).toBe(false);
    await page.click(closer);
    await expect(page.locator(name)).toBeHidden();
    await page.click(opener);
    expect(await inWindow(page.locator(`${name} h2`))).toBe(true);
  });
}

test("a modal leaves the page the overflow it had", async ({ page }) => {
  const overflow = (): Promise<string[]> =>
    page.evaluate(() => {
      const { overflowX, overflowY } = document.body.style;
      return [overflowX, overflowY];
    });
  await page.evaluate(() => {
    document.body.style.overflowX = "clip";
  });
  await page.click("#open-terms");
  expect(await overflow()).toEqual(["hidden", "hidden"]);
  await page.keyboard.press("Escape");
  await expect(page.locator("#terms")).toBeHidden();
  expect(await overflow()).toEqual(["clip", ""]);
});

test.describe("a popover in a drawer", () => {
  for (const [placement, side] of [
    ["left", "right"],
    ["right", "left"],
    ["bottom", "right"],
    ["top", "right"],
  ] as const) {
    test(`is whole where it goes past the edge: ${placement}`, async ({ page }) => {
      const report = await runOnPage(
        page,
        `slot picked : Int = 0
reducer pick on=ui.click(Pick) do= picked := picked + 1
tile Pick = button(text="pick this one of all there are", id="pick") {style: {white-space: "nowrap"}}
tile App = column(
  text("picked " + picked),
  drawer(
    box(text("before")) {h: "100px"},
    box(text("menu"), popover(Pick, open=true, placement="${placement}")) {id: "anchor", w: "80px"},
    box(text("after")) {h: "900px"},
    open=true, side="${side}") {w: "100px"})
app Menu
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`,
        { steps: [{ expect: { noErrors: true } }] },
      );
      expect(report.ok, JSON.stringify(report.steps)).toBe(true);
      const boxes = async () => {
        const [anchor, menu] = await Promise.all(
          ["#anchor", "[data-kumiki-tile=popover]"].map((at) => page.locator(at).boundingBox()),
        );
        if (!anchor || !menu) throw new Error("not shown");
        return { anchor, menu };
      };
      const stands = async (): Promise<void> => {
        const { anchor, menu } = await boxes();
        const [across, down] = [menu.x - anchor.x, menu.y - anchor.y];
        // At the right edge of the window, its right edge lines up instead.
        const at = {
          left: [-menu.width, 0],
          right: [anchor.width, 0],
          bottom: [anchor.width - menu.width, anchor.height],
          top: [anchor.width - menu.width, -menu.height],
        }[placement];
        expect(across).toBeCloseTo(at[0] as number, 0);
        expect(down).toBeCloseTo(at[1] as number, 0);
      };
      await stands();
      const { menu } = await boxes();
      expect(menu.width).toBeGreaterThan(100);
      await page.mouse.click(menu.x + 20, menu.y + 20);
      await expect(page.getByText("picked 1")).toBeVisible();
      await page.locator("[data-kumiki-tile=drawer]").evaluate((el) => {
        el.scrollTop = 30;
      });
      await page.waitForTimeout(50);
      await stands();
    });
  }
});
