// What asks a drawer or a popover to close, with the events a browser makes of a press, a tap or a
// key, which a headless DOM makes none of.

import { runMultiOnPage, runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

const app = (defs: string, body: string): string => `${defs}
tile App = column(${body})
app Surfaces
    caps   = [notification.show]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

async function open(page: Page, source: string): Promise<void> {
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

const focused = (page: Page): Promise<string> =>
  page.evaluate(() => document.activeElement?.id || (document.activeElement?.tagName ?? ""));

test.describe("a popover that opens between a press and its click stays open", () => {
  test.use({ hasTouch: true });

  const source = (event: string): string =>
    app(
      `slot up   : Bool = false
slot word : Text = ""
reducer show on=${event} do= up := true
reducer hide on=ui.click(Hide) do= up := false
tile Field = input(bind=word, id="field", aria-label="Field")
tile Hide  = button(text="hide")
tile Page  = text("page") {id: "page"}
`,
      `Page, Field, popover(text("in it"), open=up, onClose=hide), when(false, Hide)`,
    );
  const isUp = (page: Page) => page.getByText("in it");

  test("on the focus of the field that is clicked", async ({ page }) => {
    await open(page, source("ui.focus(Field)"));
    await page.click("#field");
    await expect(isUp(page)).toBeVisible();
    await page.click("#page");
    await expect(isUp(page)).toBeHidden();
  });

  test("on a tap, which hovers first", async ({ page }) => {
    await open(page, source("ui.hover(Field)"));
    await page.tap("#field");
    await expect(isUp(page)).toBeVisible();
    await page.tap("#page");
    await expect(isUp(page)).toBeHidden();
  });

  test("on the change of the field that is left by the click", async ({ page }) => {
    await open(page, source("ui.change(Field)"));
    await page.click("#field");
    await page.keyboard.type("a");
    await page.click("#page");
    await expect(isUp(page)).toBeVisible();
    await page.click("#page");
    await expect(isUp(page)).toBeHidden();
  });
});

test("a click on a label outside a drawer asks it to close once", async ({ page }) => {
  await open(
    page,
    app(
      `slot asks : Int  = 0
slot done : Bool = false
reducer hide on=ui.click(Hide) do= asks := asks + 1
tile Hide = button(text="hide")
`,
      `check(bind=done, label="tick me"), text("asks " + asks), when(false, Hide),
  drawer(text("in it"), onClose=hide, side="right")`,
    ),
  );
  await page.getByText("tick me").click();
  await expect(page.locator("input")).toBeChecked();
  await expect(page.getByText("asks 1")).toBeVisible();
  await page.locator("input").click();
  await expect(page.getByText("asks 2")).toBeVisible();
});

for (const kind of ["drawer", "popover"]) {
  test(`the Enter that closes a ${kind} does not press the button that opened it`, async ({
    page,
  }) => {
    await open(
      page,
      app(
        `slot up    : Bool = false
slot opens : Int  = 0
slot word  : Text = ""
reducer show on=ui.click(Edit) do=
    up    := true
    opens := opens + 1
reducer hide on=ui.key(Name) do= if $event.key == "Enter" then up := false
tile Edit = button(text="edit", id="edit")
tile Name = input(bind=word, id="name", aria-label="Name")
`,
        `Edit, ${kind}(Name, open=up), text("opens " + opens)`,
      ),
    );
    await page.click("#edit");
    await page.focus("#name");
    await page.keyboard.press("Enter");
    expect(await focused(page)).toBe("edit");
    await expect(page.getByText("opens 1")).toBeVisible();
    await expect(page.locator("#name")).toBeHidden();
  });
}

test("a menu that closes with the modal its item opened gives the focus back to its button", async ({
  page,
}) => {
  await open(
    page,
    app(
      `slot menu : Bool = false
slot ask  : Bool = false
reducer show on=ui.click(More) do= menu := true
reducer pick on=ui.click(Item) do= ask := true
reducer done on=ui.click(Done) do=
    ask  := false
    menu := false
tile More = button(text="more", id="more")
tile Item = button(text="rename", id="item")
tile Done = button(text="done", id="done")
`,
      `More, popover(Item, open=menu), modal(Done, open=ask)`,
    ),
  );
  await page.click("#more");
  await page.click("#item");
  expect(await focused(page)).toBe("done");
  await page.click("#done");
  expect(await focused(page)).toBe("more");
});

test("Escape asks the uppermost drawer alone of two apps with a runtime each", async ({ page }) => {
  const source = app(
    `slot up : Bool = false
reducer show on=ui.focus(Show) do= up := true
reducer hide on=ui.click(Hide) do= up := false
tile Show = button(text="show")
tile Hide = button(text="hide")
`,
    `Show, drawer(Hide, open=up, onClose=hide)`,
  );
  await runMultiOnPage(page, [source, source], { steps: [{ expect: { noErrors: true } }] });
  const at = (i: number, name: string) =>
    page.locator(`#kumiki-root-${i}`).getByRole("button", { name });
  for (const i of [1, 0]) await at(i, "show").focus();
  await page.keyboard.press("Escape");
  await expect(at(0, "hide")).toBeHidden();
  await expect(at(1, "hide")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(at(1, "hide")).toBeHidden();
});
