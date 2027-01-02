import { runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

const SOURCE = `
slot menu   : Bool = false
slot panel  : Bool = false
slot asked  : Text = ""
slot n      : Int  = 0
reducer toggle     on=ui.click(More)  do= menu := not menu
reducer show       on=ui.click(Show)  do= panel := true
reducer add        on=ui.click(Add)   do= n := n + 1
reducer closeMenu  on=ui.click(CloseMenu)
    do= menu := false
        asked := asked + "menu "
reducer closePanel on=ui.click(ClosePanel)
    do= panel := false
        asked := asked + "panel "
tile More       = button(text="more", id="more")
tile Show       = button(text="show", id="show")
tile Add        = button(text="add", id="add")
tile CloseMenu  = button(text="close the menu", id="close-menu")
tile ClosePanel = button(text="close the panel", id="close-panel")
tile App = column(
    row(Show, Add),
    text("a line of the page", id="line"),
    box(More, popover(CloseMenu, open=menu, title="Menu", placement="bottom", onClose=closeMenu) {id: "menu"}),
    drawer(ClosePanel, text("a line of the panel", id="panel-line"),
           open=panel, side="right", title="Panel", onClose=closePanel) {id: "panel"})
    {gap: "md", h: 400}
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

type Live = { menu: boolean; panel: boolean; asked: string; n: number };

const live = (page: Page): Promise<Live> =>
  page.evaluate(() => {
    const { live } = (window as unknown as { __kumikiApp: { live: Live } }).__kumikiApp;
    return { menu: live.menu, panel: live.panel, asked: live.asked, n: live.n };
  });

const focused = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => document.activeElement?.id);

test.beforeEach(async ({ page }) => {
  const report = await runOnPage(page, SOURCE, {
    steps: [{ label: "mounted", expect: { noErrors: true } }],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
});

for (const [name, opener, inside] of [
  ["menu", "#more", "#menu h2"],
  ["panel", "#show", "#panel-line"],
] as const) {
  test(`a click outside the ${name} and Escape ask it to close, and a click inside does not`, async ({
    page,
  }) => {
    for (const dismiss of [
      // A panel covers the line, for the press that it takes there.
      () => page.locator("#line").click({ force: true }),
      () => page.mouse.click(5, 395),
      () => page.keyboard.press("Escape"),
    ]) {
      const { asked } = await live(page);
      await page.click(opener);
      expect(await live(page)).toMatchObject({ [name]: true, asked });
      await page.click(inside);
      expect(await live(page)).toMatchObject({ [name]: true, asked });
      await dismiss();
      expect(await live(page)).toMatchObject({ [name]: false, asked: `${asked}${name} ` });
    }
  });
}

test("the button that opens the menu closes it, with the pointer and with the keyboard", async ({
  page,
}) => {
  await page.click("#more");
  await page.click("#more");
  expect(await live(page)).toMatchObject({ menu: false, asked: "" });
  for (const menu of [true, false]) {
    await page.keyboard.press("Enter");
    expect(await live(page)).toMatchObject({ menu, asked: "" });
  }
});

test("a click outside still does what it is on", async ({ page }) => {
  await page.click("#more");
  await page.click("#add");
  expect(await live(page)).toMatchObject({ menu: false, asked: "menu ", n: 1 });
});

test("a text selected from the panel out to the page leaves it open", async ({ page }) => {
  await page.click("#show");
  const from = await page.locator("#panel-line").boundingBox();
  const to = await page.locator("#line").boundingBox();
  if (!from || !to) throw new Error("neither line may be without a box");
  await page.mouse.move(from.x + 5, from.y + 5);
  await page.mouse.down();
  await page.mouse.move(to.x + 5, to.y + 5, { steps: 4 });
  await page.mouse.up();
  expect(await live(page)).toMatchObject({ panel: true, asked: "" });
});

test("the focus goes back to what opened the menu when Escape closes it with the focus in it", async ({
  page,
}) => {
  await page.click("#more");
  await page.keyboard.press("Tab");
  expect(await focused(page)).toBe("close-menu");
  await page.keyboard.press("Escape");
  expect(await focused(page)).toBe("more");
});
