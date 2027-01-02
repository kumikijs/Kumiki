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

const FULL = `
type Draft = {name: Text}
theme Look = {colors: {bg: "#ffffff", fg: "#111111", surface: "#f0f0f0"}}
slot draft : Draft = {name: "x"}
slot pick  : Text = "a"
tile App = column(
    box(text("a box"), pad="lg", w="full"),
    card(text("a card"), w="full"),
    card(input(bind=pick, aria-label="in a card") {w: "full"}),
    row(text("a row"), pad-x="xl", w="full"),
    scroll(text("scroll"), pad="md", w="full"),
    input(bind=pick, aria-label="input", w="full"),
    textarea(bind=pick, aria-label="textarea", w="full"),
    select(options=[{label: "A", value: "a"}], bind=pick, aria-label="select", w="full"),
    editable(bind=pick, aria-label="editable", w="full", pad="md"),
    button(text="button", w="full"),
    link(text="link", to="/", w="full", pad="sm"),
    fieldset(text("field"), legend="a legend", pad="md", w="full"),
    form(input(bind=draft.name, aria-label="name") {w: "full"}, pad="md", w="full"),
    details(text("more"), summary="summary", pad="md", w="full"),
    list(list-item(text("item")), w="full"),
    table(table-body(table-row(table-cell(text("cell"), pad="md"))), w="full"),
    code("let x = 1", pad="md", w="full"),
    toast(text="toast", w="full"),
    skeleton(w="full"),
    text("in a border", w="full", style={border: "5px solid", padding: 11})) {id: "all"}
`;

for (const [name, look] of [
  ["a theme", "\n    theme  = Look\n"],
  ["no theme", ""],
] as const) {
  test(`with ${name}, a tile that is "full" wide is as wide as what it is in, on a phone`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await open(page, app(FULL).trimEnd() + look);
    const measured = await page.evaluate(() => {
      const room = (el: Element): number => {
        const { paddingLeft, paddingRight, borderLeftWidth, borderRightWidth } =
          getComputedStyle(el);
        const taken = [paddingLeft, paddingRight, borderLeftWidth, borderRightWidth];
        return taken.reduce(
          (left, width) => left - Number.parseFloat(width),
          el.getBoundingClientRect().width,
        );
      };
      const full = [...document.querySelectorAll<HTMLElement>("#all [data-kumiki-tile]")].filter(
        (el) => el.style.width === "100%",
      );
      return full.map((el) => ({
        tile: el.dataset.kumikiTile,
        over: Math.round(el.getBoundingClientRect().width - room(el.parentElement!)),
      }));
    });
    expect(measured.length).toBe(21);
    expect(measured.filter(({ over }) => over !== 0)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  });
}

test("a divider is as long as the side of what it is in, and moves nothing aside", async ({
  page,
}) => {
  const parted = (inside: string): string => `text("above"), ${inside}, text("below")`;
  await open(
    page,
    `theme Look = {colors: {bg: "#ffffff", fg: "#111111", border: "#00ff00"}}
${app(`tile App = page(
    column(${parted("divider()")}) {id: "column"},
    column(${parted("divider()")}) {id: "centred", align: "center"},
    box(${parted("divider()")}) {id: "box"},
    card(${parted("divider()")}) {id: "card"},
    divider(),
    row(text("L") {id: "l"}, divider() {orientation: "vertical"}, text("R") {id: "r"}) {id: "row", gap: "md", h: 50},
    row(text("L"), divider() {orientation: "vertical"}, text("R")) {id: "low", align: "center", h: 50},
    row(divider() {orientation: "vertical", color: "danger", id: "red"}) {h: 50}) {id: "page"}`).trimEnd()}
    theme  = Look
`,
  );
  const lines = await page.locator("#page hr").evaluateAll((all) =>
    all.map((el) => {
      const { width, height } = el.getBoundingClientRect();
      const { clientWidth, clientHeight } = el.parentElement!;
      const { paddingLeft, paddingRight, color } = getComputedStyle(el.parentElement!);
      const room = clientWidth - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight);
      const drawn = getComputedStyle(el);
      const vertical = el.getAttribute("aria-orientation") === "vertical";
      return {
        thin: vertical ? width : height,
        short: vertical ? clientHeight - height : room - width,
        color: vertical ? drawn.borderLeftColor : drawn.borderTopColor,
        ofText: color,
      };
    }),
  );
  const green = { thin: 1, short: 0, color: "rgb(0, 255, 0)", ofText: "rgb(17, 17, 17)" };
  expect(lines).toEqual([...Array(7).fill(green), { ...green, color: "rgb(196, 34, 42)" }]);
  const [row, l, r] = [await boxOf(page, "#row"), await boxOf(page, "#l"), await boxOf(page, "#r")];
  expect(l.x).toBe(row.x);
  expect(r.x).toBeCloseTo(l.right + 16 + 1 + 16, 0);
});

test("a divider with a width is placed by the column, and one in a row takes the room that is left", async ({
  page,
}) => {
  await open(
    page,
    app(`tile App = column(
    column(text("above"), divider() {w: 80, id: "short"}, text("below")) {id: "centred", align: "center"},
    row(text("sign in with a password"), divider() {id: "between"}, text("or")) {id: "row"})`),
  );
  const [column, short] = [await boxOf(page, "#centred"), await boxOf(page, "#short")];
  expect(short.width).toBe(80);
  expect(short.x - column.x).toBeCloseTo(column.right - short.right, 0);
  const [row, between] = [await boxOf(page, "#row"), await boxOf(page, "#between")];
  const words = await page
    .locator("#row span")
    .evaluateAll((all) => all.map((el) => [el.getBoundingClientRect().width, el.scrollWidth]));
  expect(words.map(([width = 0, needed = 0]) => Math.ceil(width) >= needed)).toEqual([true, true]);
  const text = words.reduce((sum, [width = 0]) => sum + width, 0);
  expect(between.width).toBeCloseTo(row.width - text, 0);
});

for (const [name, reset] of [
  ["Tailwind's", "* { border: 0 solid } hr { height: 0; color: inherit; border-top-width: 1px }"],
  ["normalize.css's", "hr { box-sizing: content-box; height: 0; overflow: visible }"],
  ["Bootstrap's", "hr { margin: 1rem 0; color: inherit; border: 0; border-top: 1px solid }"],
] as const) {
  test(`a vertical divider is a line as high as its row under ${name} reset`, async ({ page }) => {
    await open(
      page,
      app(
        `tile App = row(text("L"), divider() {orientation: "vertical", id: "line", color: "danger"}, text("R")) {h: 50}`,
      ),
    );
    await page.addStyleTag({ content: reset });
    const line = await page.locator("#line").evaluate((el) => {
      const { borderLeftWidth, borderLeftStyle, borderTopWidth, marginTop } = getComputedStyle(el);
      const { height } = el.getBoundingClientRect();
      return {
        height: height + 2 * Number.parseFloat(marginTop),
        borderLeftWidth,
        borderLeftStyle,
        borderTopWidth,
      };
    });
    expect(line).toEqual({
      height: 50,
      borderLeftWidth: "1px",
      borderLeftStyle: "solid",
      borderTopWidth: "0px",
    });
  });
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
tile App = column(Anchor, text("after") {id: "after"}) {style: {padding: "200px 400px"}}`),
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
  await expect(page.locator(".menu")).toHaveCSS("position", "fixed");
});

test("the tab is called what the page shown is, through Back too", async ({ page }) => {
  await open(page, readFileSync(feature("72-page-titles"), "utf8"));
  await expect(page).toHaveTitle("Post");
  await page.getByRole("link", { name: "Mail" }).click();
  await expect(page).toHaveTitle("Inbox (2)");
  await page.getByRole("link", { name: "Drafts" }).click();
  await expect(page).toHaveTitle("Mail");
  await page.goBack();
  await expect(page).toHaveTitle("Inbox (2)");
});
