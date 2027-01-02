import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature, regression } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const source = readFileSync(feature("57-state-styles"), "utf8");

const PRIMARY = "rgb(0, 0, 200)";
const STRONG = "rgb(0, 0, 120)";
const MUTED = "rgb(200, 200, 200)";
const SURFACE = "rgb(250, 250, 250)";
const SHADOW = "rgb(0, 0, 0) 0px 2px 4px 0px";
const CLEAR = "rgba(0, 0, 0, 0)";

const open = async (page: Page, app: string) => {
  const report = await runOnPage(page, app, {
    steps: [{ label: "mounted", expect: { noErrors: true } }],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
};

test.beforeEach(({ page }) => open(page, source));

/** The element of a `check` or `radio`, which its styles are on, around the `<input>` its id is on. */
const boxOf = (page: Page, id: string) => page.locator(`label:has(#${id})`);

const press = (page: Page, name: string) => page.getByRole("button", { name }).click();

test("hover outranks the tile's own style and its `style` block", async ({ page }) => {
  const save = page.locator("#save");
  await expect(save).toHaveCSS("background-color", PRIMARY);
  await save.hover();
  await expect(save).toHaveCSS("background-color", STRONG);
  await expect(save).toHaveCSS("border-top-color", STRONG);
  await page.locator("#card").hover();
  await expect(save).toHaveCSS("background-color", PRIMARY);
});

test("hover reads each shorthand by the theme, on a container and on the text in it", async ({
  page,
}) => {
  const card = page.locator("#card");
  await expect(card).toHaveCSS("background-color", SURFACE);
  await page.locator("#note").hover();
  await expect(card).toHaveCSS("background-color", STRONG);
  await expect(card).toHaveCSS("border-top-left-radius", "6px");
  await expect(page.locator("#note")).toHaveCSS("color", "rgb(200, 0, 0)");
  await expect(page.locator("#note")).toHaveCSS("font-size", "20px");
});

test("focus styles a control, and the label around one", async ({ page }) => {
  await page.locator("#save").focus();
  await expect(page.locator("#save")).toHaveCSS("box-shadow", SHADOW);
  await page.locator("#terms").focus();
  await expect(boxOf(page, "terms")).toHaveCSS("box-shadow", SHADOW);
  await expect(page.locator("#save")).not.toHaveCSS("box-shadow", SHADOW);
});

test("active holds while the tile is pressed", async ({ page }) => {
  const save = page.locator("#save");
  await save.hover();
  await page.mouse.down();
  await expect(save).toHaveCSS("padding-top", "20px");
  await page.mouse.up();
  await expect(save).not.toHaveCSS("padding-top", "20px");
});

test("disabled outranks hover", async ({ page }) => {
  await press(page, "Hold");
  const save = page.locator("#save");
  await expect(save).toBeDisabled();
  await expect(save).toHaveCSS("background-color", MUTED);
  await save.hover({ force: true });
  await expect(save).toHaveCSS("background-color", MUTED);
  await press(page, "Hold");
  await expect(save).toHaveCSS("background-color", PRIMARY);
});

test("checked and selected follow the control", async ({ page }) => {
  const terms = boxOf(page, "terms");
  await expect(terms).toHaveCSS("background-color", CLEAR);
  await terms.click();
  await expect(terms).toHaveCSS("background-color", STRONG);

  await expect(boxOf(page, "monthly")).toHaveCSS("background-color", STRONG);
  await page.locator("#yearly").click();
  await expect(boxOf(page, "monthly")).toHaveCSS("background-color", CLEAR);
  await expect(boxOf(page, "yearly")).toHaveCSS("background-color", STRONG);
});

test("a theme switch restyles each state", async ({ page }) => {
  await press(page, "Theme");
  await page.locator("#save").hover();
  await expect(page.locator("#save")).toHaveCSS("background-color", "rgb(180, 180, 255)");
  await page.locator("#terms").click();
  await expect(boxOf(page, "terms")).toHaveCSS("background-color", "rgb(180, 180, 255)");
});

test("a shorthand keeps its `var()` beside a longhand of it", async ({ page }) => {
  await open(
    page,
    `tile App = box(text("a")) {
  id: "own",
  style: {"--p": "20px", "--c": "rgb(0, 0, 200)"},
  hover: {pad: "var(--p)", pad-x: "4px", bg: "var(--c)", style: {background-size: "cover"}}
}
app A caps=[] routes={"/" -> App, "/404" -> App}`,
  );
  const own = page.locator("#own");
  await own.hover();
  await expect(own).toHaveCSS("padding", "20px 4px");
  await expect(own).toHaveCSS("background-color", PRIMARY);
  await expect(own).toHaveCSS("background-size", "cover");
});

test("a value that changes is shown, and adds no rule to the page", async ({ page }) => {
  await open(page, readFileSync(regression("a-hover-of-a-changing-value"), "utf8"));
  const rules = (): Promise<number> =>
    page.evaluate(() => {
      const count = (of: CSSRuleList): number =>
        [...of].reduce((n, rule) => n + 1 + count((rule as CSSGroupingRule).cssRules ?? []), 0);
      return [...document.styleSheets].reduce((n, { cssRules }) => n + count(cssRules), 0);
    });
  const atFirst = await rules();
  const more = page.locator("#more");
  for (let n = 0; n < 50; n += 1) await more.dispatchEvent("click");
  expect(await rules()).toBe(atFirst);
  await more.hover();
  await expect(more).toHaveCSS("background-color", "rgb(0, 0, 50)");
  const box = page.locator("#box");
  await expect(box).toHaveCSS("padding-left", "4px");
  await box.hover();
  await expect(box).toHaveCSS("padding-left", "50px");
});
