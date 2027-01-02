import { runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

const PHONE = 375;
const URL = "https://example.com/a/very/long/path/that/does/not/break/because/it/has/no/spaces";
const LINE =
  "const veryLongLine = someFunction(argumentNumberOne, argumentNumberTwo, argumentThree)";

async function open(page: Page, tile: string): Promise<void> {
  await page.setViewportSize({ width: PHONE, height: 700 });
  const source = `
slot a : Text = ""
tile App = page(${tile})
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report)).toBe(true);
}

for (const [what, tile] of [
  ["a long line of code", `code("${LINE}")`],
  ["a long line of code that is not stretched", `column(code("${LINE}")) {align: "start"}`],
  ["a long URL", `text("${URL}")`],
  ["a long URL in a centered column", `column(text("${URL}")) {align: "center"}`],
  ["a long URL in a box of a grid", `grid(box(text("${URL}")), text("b")) {cols: 2}`],
  [
    "a long URL as a heading, a link and a button",
    `heading("${URL}"), link("${URL}", to="/"), button(text="${URL}")`,
  ],
  [
    "two inputs side by side",
    'grid(input(bind=a, aria-label="a"), input(bind=a, aria-label="b")) {cols: 2}',
  ],
  [
    "two full inputs side by side",
    'grid(input(bind=a, aria-label="a", w="full"), input(bind=a, aria-label="b", w="full")) {cols: 2, gap: "md"}',
  ],
  [
    "a row that wraps",
    'row(text("Products"), text("Pricing"), text("Customers"), text("Documentation"), text("Changelog"), text("Sign in")) {gap: "md", wrap: true}',
  ],
] as const) {
  test(`${what} leaves the page as wide as the window of a phone`, async ({ page }) => {
    await open(page, tile);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(PHONE);
  });
}

test("a long line of code scrolls in its own box", async ({ page }) => {
  await open(page, `code("${LINE}")`);
  const [shown, whole] = await page
    .locator("[data-kumiki-tile=code]")
    .evaluate((el) => [el.clientWidth, el.scrollWidth]);
  expect(whole).toBeGreaterThan(shown ?? 0);
});

test("the words of a row that does not wrap stay whole", async ({ page }) => {
  await open(
    page,
    'row(text("Documentation"), text("Changelog"), text("Customers"), text("Products"))',
  );
  const lines = await page
    .locator("[data-kumiki-tile=text]")
    .evaluateAll((els) => els.map((el) => el.getClientRects().length));
  expect(lines).toEqual([1, 1, 1, 1]);
  const heights = await page
    .locator("[data-kumiki-tile=text]")
    .evaluateAll((els) => els.map((el) => (el as HTMLElement).offsetHeight));
  expect(Math.max(...heights)).toBeLessThan(30);
});

/** How many lines high each text is that `tile` has in it. */
async function linesOf(page: Page, tile: string, css = ""): Promise<number[]> {
  await page.addInitScript(
    (rules) =>
      document.addEventListener("DOMContentLoaded", () => {
        document.head.append(
          Object.assign(document.createElement("style"), { textContent: rules }),
        );
      }),
    css,
  );
  await open(page, tile);
  return page.locator("[data-kumiki-tile=text], button").evaluateAll((els) =>
    els.map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map(({ top }) => top)).size;
    }),
  );
}

for (const [what, tile, lines] of [
  ["a button as narrow as its words", 'button(text="Save changes") {w: "min-content"}', [2]],
  [
    "a box as narrow as the words in it",
    'box(text("Save"), text("changes")) {w: "min-content"}',
    [1, 1],
  ],
  [
    "a box whose own style stands them in a row",
    'box(text("Documentation"), text("Changelog"), text("Customers")) {style: {display: "flex"}, w: 120}',
    [1, 1, 1],
  ],
] as const) {
  test(`the words stay whole in ${what}`, async ({ page }) => {
    expect(await linesOf(page, tile)).toEqual(lines);
  });
}

test("a rule of the page says for a box how the words in it break", async ({ page }) => {
  const tile = 'box(text("Documentation"), text("Changelog")) {class: "bar", w: 120}';
  expect(await linesOf(page, tile, ".bar { display: flex; overflow-wrap: normal }")).toEqual([
    1, 1,
  ]);
});

test("two inputs side by side do not cover each other", async ({ page }) => {
  await open(
    page,
    'grid(input(bind=a, aria-label="a"), input(bind=a, aria-label="b")) {cols: 2, gap: "md"}',
  );
  const [first, second] = await Promise.all(
    ["a", "b"].map((name) => page.getByLabel(name, { exact: true }).boundingBox()),
  );
  expect((first?.x ?? 0) + (first?.width ?? 0)).toBeLessThanOrEqual(second?.x ?? 0);
});
