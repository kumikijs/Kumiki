// When the text of a tooltip shows, where, and what a screen reader is told. A headless DOM has no
// pointer and lays nothing out.

import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Locator, type Page, test } from "@playwright/test";

const app = (body: string, more = ""): string => `slot up : Bool = false
reducer show on=ui.click(Show) do= up := true
reducer hide on=ui.click(Hide) do= up := false
tile Show = button(text="show", id="show")
tile Hide = button(text="hide", id="hide")
tile Help = button(text="?", aria-label="Help", id="help")
tile App = page(${body})
theme Dark = { colors: { bg: "#111111", fg: "#eeeeee", surface: "#222222" } }
app A
    caps   = []${more}
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

async function open(page: Page, source: string): Promise<Locator> {
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
  return page.getByRole("tooltip", { includeHidden: true });
}

const centered = 'style: {position: "absolute", top: "200px", left: "300px"}';

test("shows while the pointer is on the control or on the text", async ({ page }) => {
  const tip = await open(page, app(`box(tooltip(Help, text="More about it")) {${centered}}`));
  await expect(tip).toBeHidden();
  await page.hover("#help");
  await expect(tip).toBeVisible();
  await tip.hover();
  await page.waitForTimeout(200);
  await expect(tip).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(tip).toBeHidden();
});

test("shows while the keyboard is on the control, and Escape hides it until the next time", async ({
  page,
}) => {
  const tip = await open(page, app(`Show, tooltip(Help, text="More about it"), Hide`));
  await page.focus("#show");
  await page.keyboard.press("Tab");
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(tip).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(tip).toBeHidden();
});

test("takes the Escape that hides it from the modal it is in", async ({ page }) => {
  const tip = await open(
    page,
    app(
      `Show, modal(tooltip(Help, text="More about it"), open=up, onClose=hide) {id: "m"}, when(false, Hide)`,
    ),
  );
  await page.click("#show");
  await page.hover("#help");
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await expect(page.locator("#m")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#m")).toBeHidden();
});

for (const [placement, at] of [
  ["top", { bottom: "top" }],
  ["bottom", { top: "bottom" }],
  ["left", { right: "left" }],
  ["right", { left: "right" }],
] as const) {
  test(`shows at the ${placement} of the control, in the middle of it`, async ({ page }) => {
    const tip = await open(
      page,
      app(`box(tooltip(Help, text="More about it", placement="${placement}")) {${centered}}`),
    );
    await page.hover("#help");
    await expect(tip).toBeVisible();
    const [box, help] = [await tip.boundingBox(), await page.locator("#help").boundingBox()];
    if (!box || !help) throw new Error("not shown");
    const sides = (of: typeof box) => ({
      left: of.x,
      right: of.x + of.width,
      top: of.y,
      bottom: of.y + of.height,
    });
    for (const [own, other] of Object.entries(at)) {
      const apart = Math.abs(sides(box)[own as "top"] - sides(help)[other as "top"]);
      expect(apart).toBeLessThan(8);
    }
    const isAcross = placement === "top" || placement === "bottom";
    const middle = (of: typeof box): number =>
      isAcross ? of.x + of.width / 2 : of.y + of.height / 2;
    expect(Math.abs(middle(box) - middle(help))).toBeLessThan(2);
  });
}

test("leaves what is in it as wide as the column around the tooltip", async ({ page }) => {
  const tip = await open(
    page,
    app(`column(
      tooltip(button(text="Save", id="save") {w: "full"}, text="Keeps the draft"),
      tooltip(row(Show, Hide, id="ends") {justify: "between"}, text="Two ends"),
      tooltip(Help, text="More about it")) {w: 400, id: "around"}`),
  );
  const widthOf = async (at: string) => (await page.locator(at).boundingBox())?.width;
  expect([await widthOf("#save"), await widthOf("#ends")]).toEqual([400, 400]);

  // The text is that of the control, not of the line that the control stands in.
  const last = tip.filter({ hasText: "More about it" });
  const help = await page.locator("#help").boundingBox();
  if (!help) throw new Error("not shown");
  await page.mouse.move(help.x + help.width + 100, help.y + help.height / 2);
  await page.waitForTimeout(400);
  await expect(last).toBeHidden();
  await page.hover("#help");
  await expect(last).toBeVisible();
  const box = await last.boundingBox();
  const middle = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  // It is moved no farther than the window has room for it.
  expect(middle - (help.x + help.width / 2)).toBeLessThan((box?.width ?? 0) / 2);
});

test("is reached with the keyboard around a control that is disabled", async ({ page }) => {
  const tip = await open(
    page,
    app(`column(Show, tooltip(button(text="Send", disabled=true), text="Fill in the form first"))`),
  );
  await page.locator("#show").focus();
  await page.keyboard.press("Tab");
  await expect(tip).toBeVisible();
});

test("is in the window at its corner, and cut off by nothing", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 300 });
  const tip = await open(
    page,
    app(
      `box(tooltip(Help, text="A text that is a good deal wider than the control")) {style: {position: "absolute", top: "0", right: "0", overflow: "hidden"}}`,
    ),
  );
  await page.hover("#help");
  await expect(tip).toBeVisible();
  const { x, y, width, height } = (await tip.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  expect(x + width).toBeLessThanOrEqual(400);
  expect(y).toBeGreaterThan(20);
  const onTop = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x as number, y as number)?.getAttribute("role"),
    [x + width / 2, y + height - 3],
  );
  expect(onTop).toBe("tooltip");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(
    0,
  );
});

test("has the colors of the theme", async ({ page }) => {
  const tip = await open(page, app(`tooltip(Help, text="More about it")`, "\n    theme  = Dark"));
  await expect(tip).toHaveCSS("background-color", "rgb(34, 34, 34)");
  await expect(tip).toHaveCSS("color", "rgb(238, 238, 238)");
});

test("is told of as what describes the control, or as the name of an icon", async ({ page }) => {
  await open(page, readFileSync(feature("112-what-a-button-is-for"), "utf8"));
  await expect(page.locator("#archive")).toHaveAccessibleName("Archive");
  await expect(page.locator("#archive")).toHaveAccessibleDescription(
    "Moves the letter out of the inbox. It is not deleted.",
  );
  await expect(page.getByRole("img", { name: "Only you see this page." })).toHaveCount(1);
});
