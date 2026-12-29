import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";
import { renderedBy } from "./helpers/server.ts";

const source = readFileSync(feature("158-responsive-breakpoints"), "utf8");

/** The same grid and column with no theme, so the default breakpoints apply. */
const NO_THEME = `
tile App = column(
    grid(text("a"), text("b"), text("c"), text("d")) {cols: {base: 1, md: 2, lg: 4}, id: "tracks"},
    column(text("x")) {gap: {base: "sm", md: "lg"}, id: "spaced"})
app Resp
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

/** A theme that writes `md` in rem: 48rem is 768px, wider than sm's 640px. */
const REM_THEME = `
theme T = {
    breakpoints: { md: "48rem" }
}
tile App = column(
    grid(text("a"), text("b"), text("c")) {cols: {base: 1, sm: 2, md: 3}, id: "tracks"})
app Resp
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
    theme  = T
`;

async function mountAt(page: Page, width: number, src = source): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  const report = await runOnPage(page, src, {
    steps: [{ label: "mounted", expect: { noErrors: true } }],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

/** How many column tracks the grid is laid out with. */
const columnCount = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      getComputedStyle(document.querySelector("#tracks") as HTMLElement)
        .gridTemplateColumns.split(" ")
        .filter(Boolean).length,
  );

const gap = (page: Page): Promise<string> =>
  page.evaluate(() => getComputedStyle(document.querySelector("#spaced") as HTMLElement).rowGap);

// Narrow's breakpoints: md 500px, lg 900px, wide 1800px.
for (const [width, cols] of [
  [400, 1],
  [600, 2],
  [1000, 4],
  [1900, 6],
] as const) {
  test(`at ${width}px the grid has ${cols} column(s)`, async ({ page }) => {
    await mountAt(page, width);
    expect(await columnCount(page)).toBe(cols);
  });
}

test("600px is md under a theme that puts md at 500px", async ({ page }) => {
  await mountAt(page, 600);
  expect(await gap(page)).toBe("24px");
});

test("a rows map gives an 80px row from lg (900px under Narrow)", async ({ page }) => {
  await mountAt(page, 1000);
  const rows = await page.evaluate(
    () => getComputedStyle(document.querySelector("#tracks") as HTMLElement).gridTemplateRows,
  );
  expect(rows.split(" ")[0]).toBe("80px");
});

test("below md the gap is back to base's 8px", async ({ page }) => {
  await mountAt(page, 400);
  expect(await gap(page)).toBe("8px");
});

for (const [width, cols, g] of [
  [600, 1, "8px"],
  [800, 2, "24px"],
  [1100, 4, "24px"],
] as const) {
  test(`with no theme, ${width}px uses the default breakpoints (${cols} column(s))`, async ({
    page,
  }) => {
    await mountAt(page, width, NO_THEME);
    expect(await columnCount(page)).toBe(cols);
    expect(await gap(page)).toBe(g);
  });
}

test("a rem breakpoint is ordered by its px size and matched as rem", async ({ page }) => {
  await mountAt(page, 800, REM_THEME);
  expect(await columnCount(page)).toBe(3);
  await mountAt(page, 700, REM_THEME);
  expect(await columnCount(page)).toBe(2);
});

/** A menu beside the page from `md` on, a bar in its place below that, and four cards. */
const SHOP = `
tile App = page(
    column(link(to="/", text="home")) {hidden: {base: true, md: false}, id: "menu"},
    row(text("bar")) {hidden: {md: true}, id: "bar"},
    grid(text("a"), text("b"), text("c"), text("d")) {cols: {base: 1, md: 2, lg: 4}, id: "tracks"},
    button(text="buy") {pad: {base: "sm", md: "md"}, hover: {pad: {base: "md", md: "xl"}}, id: "buy"})
app Shop
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

/** What a window of each width shows of `SHOP`. */
const LAYOUTS = [
  { width: 1200, cols: 4, menu: true },
  { width: 360, cols: 1, menu: false },
  { width: 800, cols: 2, menu: true },
];

async function expectLayouts(page: Page): Promise<void> {
  for (const { width, cols, menu } of LAYOUTS) {
    await page.setViewportSize({ width, height: 800 });
    expect(await columnCount(page), `the columns at ${width}px`).toBe(cols);
    await expect(page.locator("#menu")).toBeVisible({ visible: menu });
    await expect(page.locator("#bar")).toBeVisible({ visible: !menu });
  }
}

test("the layout follows the window as it is resized, with no render", async ({ page }) => {
  await mountAt(page, 1200, SHOP);
  await page.evaluate(() => {
    const grid = document.querySelector("#tracks") as HTMLElement;
    new MutationObserver(() => {
      document.title = "changed";
    }).observe(grid.parentElement as HTMLElement, { attributes: true, subtree: true });
  });
  await expectLayouts(page);
  expect(await page.title()).not.toBe("changed");
});

test("a page from the server has the layout of its window with no script", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const html = await renderedBy(SHOP);
  await page.setContent(`<!doctype html><body><div id="root">${html}</div></body>`);
  for (const { width, menu } of LAYOUTS) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.locator("#menu")).toBeVisible({ visible: menu });
    await expect(page.locator("#bar")).toBeVisible({ visible: !menu });
    const [first, last] = await Promise.all(
      ["a", "d"].map((text) => page.getByText(text, { exact: true }).boundingBox()),
    );
    expect(first?.y === last?.y, `one row at ${width}px`).toBe(width === 1200);
  }
  await context.close();
});

test("the style of a state follows the window over what the tile has there", async ({ page }) => {
  await mountAt(page, 1200, SHOP);
  const buy = page.locator("#buy");
  await expect(buy).toHaveCSS("padding-top", "16px");
  await buy.hover();
  await expect(buy).toHaveCSS("padding-top", "40px");
  await page.setViewportSize({ width: 360, height: 800 });
  await buy.hover();
  await expect(buy).toHaveCSS("padding-top", "16px");
  await page.mouse.move(0, 700);
  await expect(buy).toHaveCSS("padding-top", "8px");
});

/** One tile, `#it`, in a page with the theme `T` and what `body` declares beside it. */
const oneTile = (body: string, breakpoints = ""): string => `
theme T = {breakpoints: {${breakpoints}}}
slot busy : Bool = false
slot count : Int = 0
reducer inc on=ui.click(Inc) do= count := count + 1
reducer flip on=ui.click(Flip) do= busy := not busy
tile Inc = button(text="inc")
tile Flip = button(text="flip")
${body}
app One
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
    theme  = T
`;

test("the last breakpoint reached wins, in whatever order a larger font puts them", async ({
  page,
}) => {
  // 48rem is 1152px for a reader whose font is 24px.
  const session = await page.context().newCDPSession(page);
  await session.send("Page.enable");
  await session.send("Page.setFontSizes", { fontSizes: { standard: 24 } });
  const source = oneTile(
    `tile App = row(text("a")) {hidden: {base: true, lg: false}, gap: {base: "1px", md: "2px", lg: "3px"}, id: "it"}`,
    `md: "48rem", lg: "1024px"`,
  );
  await mountAt(page, 1100, source);
  for (const [width, shown] of [
    [1100, true],
    [1200, true],
    [1000, false],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.locator("#it")).toBeVisible({ visible: shown });
    await expect(page.locator("#it")).toHaveCSS("row-gap", shown ? "3px" : "1px");
  }
});

test("a hidden child of an overlay lets the pointer through to what is under it", async ({
  page,
}) => {
  await mountAt(
    page,
    800,
    oneTile(`tile App = column(Flip, overlay(column(Inc, text(count.show, id="count")) {pad: "xl"},
    box(text("busy")) {hidden: not busy, bg: "white"}))`),
  );
  await page.getByText("inc").click({ timeout: 2000 });
  await expect(page.locator("#count")).toHaveText("1");
  await page.getByText("flip").click();
  await expect(page.getByText("busy")).toBeVisible();
});

test("an animation plays over what a tile with a value for each width has", async ({ page }) => {
  await mountAt(
    page,
    800,
    oneTile(`motion Pulse = {keyframes: {from: {opacity: 0.1}, to: {opacity: 0.2}}, duration: 60000, easing: "linear"}
tile App = column(
    box(text("a"), motion="Pulse") {pad: {base: "sm", md: "lg"}, style: {opacity: "0.9"}, id: "it"},
    box(text("b")) {w: {base: 300, md: 400}, class: "grow", id: "own"})`),
  );
  await page.addStyleTag({
    content: "@keyframes grow { from, to { width: 15px } } .grow { animation: grow 60s }",
  });
  const opacity = await page.locator("#it").evaluate((el) => Number(getComputedStyle(el).opacity));
  expect(opacity).toBeLessThan(0.21);
  await expect(page.locator("#own")).toHaveCSS("width", "15px");
});

test("a tile keeps its size as it leaves, whatever its props say of a narrower parent", async ({
  page,
}) => {
  await mountAt(
    page,
    1000,
    oneTile(`tile One = box(text("one")) {transition: "fade", w: {base: "full", md: "50%"}, id: "one"}
tile Two = box(text("two")) {transition: "fade", id: "two"}
tile App = column(Flip, box(if busy then Two else One) {w: 400})`),
  );
  const width = () => page.getByText("one").evaluate((el) => el.parentElement?.offsetWidth);
  expect(await width()).toBe(200);
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running"),
  );
  await page.evaluate(() => {
    [...document.querySelectorAll("button")].find((b) => b.textContent === "flip")?.click();
    for (const a of document.getAnimations()) a.pause();
  });
  await expect(page.locator("[inert]")).toHaveText("one");
  expect(await width()).toBe(200);
});

test("a value for a width wins over the page's rules, and over a side the tile resets", async ({
  page,
}) => {
  await mountAt(
    page,
    1000,
    oneTile(`tile App = column(
    row(text("a")) {gap: {base: "1px", md: "2px"}, id: "it"},
    fieldset(text("b")) {pad-x: {md: "7px"}, id: "group"})`),
  );
  await page.addStyleTag({ content: "#it#it.x, #it#it { gap: 99px }" });
  await expect(page.locator("#it")).toHaveCSS("row-gap", "2px");
  await expect(page.locator("#group")).toHaveCSS("padding", "0px 7px");
  await page.setViewportSize({ width: 400, height: 800 });
  await expect(page.locator("#it")).toHaveCSS("row-gap", "1px");
  await expect(page.locator("#group")).toHaveCSS("padding", "0px");
});
