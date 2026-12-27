import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const app = (defs: string): string => `${defs}
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

async function open(page: Page, source: string): Promise<void> {
  const report = await runOnPage(page, source, {
    steps: [{ label: "mounted", expect: { noErrors: true } }],
  });
  expect(report.ok, JSON.stringify(report)).toBe(true);
}

async function boxOf(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`${selector} has no box`);
  return { ...box, right: box.x + box.width, bottom: box.y + box.height };
}

for (const side of ["top", "bottom", "left", "right"] as const) {
  test(`a popover stands at the ${side} of the tile it is written in, and moves nothing`, async ({
    page,
  }) => {
    await open(
      page,
      app(`slot shown : Bool = false
reducer toggle on=ui.click(Toggle) do= shown := not shown
tile Toggle = button(text="Toggle")
tile Anchor = box(Toggle, popover(text("a menu of some width"), open=shown, placement="${side}") {id: "pop"}) {w: 90, id: "anchor"}
tile App = column(Anchor, text("after") {id: "after"}) {style: {padding: 200}}`),
    );
    const after = await boxOf(page, "#after");
    await page.getByText("Toggle").click();
    const [pop, anchor] = [await boxOf(page, "#pop"), await boxOf(page, "#anchor")];
    expect(await boxOf(page, "#after")).toEqual(after);
    const gap = {
      top: anchor.y - pop.bottom,
      bottom: pop.y - anchor.bottom,
      left: anchor.x - pop.right,
      right: pop.x - anchor.right,
    }[side];
    expect(Math.abs(gap)).toBeLessThan(1);
    if (side === "top" || side === "bottom") expect(pop.x).toBeCloseTo(anchor.x, 0);
    else expect(pop.y).toBeCloseTo(anchor.y, 0);
    // On one line, however narrow the tile it is written in.
    expect(pop.width).toBeGreaterThan(anchor.width);
  });
}

test("a scroll goes the one way it is told, from its max-height on", async ({ page }) => {
  const wide = '{w: 400, h: 400, style: {flex: "none"}}';
  await open(
    page,
    app(`tile App = column(
  scroll(box(text("a")) ${wide}, direction="vertical", max-height=100) {w: 200, id: "down"},
  scroll(box(text("b")) ${wide}, direction="horizontal") {w: 200, id: "across"})`),
  );
  const reached = (id: string) =>
    page.locator(id).evaluate((el) => {
      el.scrollTo(50, 50);
      const { overflowX, overflowY } = getComputedStyle(el);
      return [overflowX, overflowY, el.clientHeight];
    });
  expect(await reached("#down")).toEqual(["hidden", "auto", 100]);
  const [x, y] = await reached("#across");
  expect([x, y]).toEqual(["auto", "hidden"]);
});

test("a skeleton circle is round in a row that is too narrow for it", async ({ page }) => {
  await open(
    page,
    app(`tile App = row(skeleton(kind="circle") {id: "circle"}, box(text("x")) {w: 400}) {w: 100}`),
  );
  const { width, height } = await boxOf(page, "#circle");
  expect([width, height]).toEqual([40, 40]);
});

test("a skeleton keeps the size of its kind when a render takes its own away", async ({ page }) => {
  await open(
    page,
    app(`slot wide : Bool = true
reducer flip on=ui.click(Flip) do= wide := not wide
tile Flip = button(text="Flip")
tile App = row(Flip, if wide then skeleton(kind="circle") {w: 80, h: 90, bg: "#ddd", id: "circle"}
                     else skeleton(kind="circle") {id: "circle"})`),
  );
  const size = async () => {
    const { width, height } = await boxOf(page, "#circle");
    return [width, height];
  };
  expect(await size()).toEqual([80, 90]);
  await page.getByText("Flip").click();
  expect(await size()).toEqual([40, 40]);
  await expect(page.locator("#circle")).toHaveCSS("background-color", "rgb(238, 238, 238)");
});

test("a class of the author's own wins over what a placed popover is laid out with", async ({
  page,
}) => {
  await open(
    page,
    app(
      `tile App = row(text("bar"), popover(text("menu"), open=true, placement="bottom") {class: "menu"}) {class: "bar"}`,
    ),
  );
  await page.addStyleTag({
    content: ".bar { position: sticky } .menu { width: 300px; z-index: 50 }",
  });
  await expect(page.locator(".bar")).toHaveCSS("position", "sticky");
  await expect(page.locator(".menu")).toHaveCSS("width", "300px");
  await expect(page.locator(".menu")).toHaveCSS("z-index", "50");
  await expect(page.locator(".menu")).toHaveCSS("position", "absolute");
});

test("the tab is called what the page shown is, through Back too", async ({ page }) => {
  await open(page, readFileSync(feature("460-page-titles"), "utf8"));
  await expect(page).toHaveTitle("Post");
  await page.getByRole("link", { name: "Mail" }).click();
  await expect(page).toHaveTitle("Inbox (2)");
  await page.getByRole("link", { name: "Drafts" }).click();
  await expect(page).toHaveTitle("Mail");
  await page.goBack();
  await expect(page).toHaveTitle("Inbox (2)");
});
