// What an app shares a page with that carries an earlier version of the runtime: that one has its own
// rules for the same tiles, and its own toasts and popovers in what the two share.

import { runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

/** What version 0.4 writes for its surfaces and its confirms. */
const EARLIER: Record<string, string> = {
  "kumiki-surfaces": `@layer kumiki {
:where([data-kumiki-tile="modal-content"], [data-kumiki-tile="popover-content"]) { background: #fff }
:where([data-kumiki-tile="modal"]) { overflow: auto; width: auto; height: auto; max-width: none; max-height: none; margin: 0; border: 0; padding: 0 }
:where([data-kumiki-tile="modal"])::backdrop { background: none }
:where([data-kumiki-tile="popover"][data-placement]) { position: absolute; z-index: 1; width: max-content }
:where([data-kumiki-tile="popover"][data-placement="bottom"]) { top: 100%; left: 0 }
}`,
  "kumiki-confirm": "[data-kumiki-confirm]::backdrop { background: none }",
};

/** A modal and a popover as that version draws them, whose backdrop is the dialog itself. */
const DRAWN = `<div style="font: 16px/1 monospace"><div data-kumiki-tile="box" style="position: absolute; top: 300px; left: 20px">
<div data-kumiki-tile="popover" data-placement="bottom" id="old-menu"><div data-kumiki-tile="popover-content">menu</div></div></div>
<dialog data-kumiki-tile="modal" id="old" style="position: fixed; inset: 0; display: flex; background: rgba(0, 0, 0, 0.4)">
<div data-kumiki-tile="modal-content" id="old-content" style="padding: 16px">old</div></dialog></div>`;

const SOURCE = `slot asks : Bool = false
reducer ask  on=ui.click(Ask)  do= asks := true
reducer sure on=ui.click(Sure) do= emit confirm({title: "Sure?", onYes: answered, onNo: answered})
reducer answered on=confirm.answer do= asks := false
tile Ask  = button(text="ask")
tile Sure = button(text="sure")
tile Home = page(Ask, Sure,
  box(text("menu"), popover(text("in it"), open=true, placement="bottom") {id: "menu"}) {id: "anchor", w: 80},
  modal(text("new"), open=asks) {id: "it", w: 300})
app A
    caps   = [notification.show]
    routes = {"/" -> Home}
    init   = []
`;

/** Puts in the head what an earlier version has there. */
function putEarlier(sheets: Record<string, string>): void {
  for (const [id, css] of Object.entries(sheets)) {
    if (document.getElementById(id)) continue;
    const node = document.createElement("style");
    node.id = id;
    node.textContent = css;
    document.head.append(node);
  }
}

/** Draws the surfaces of the earlier version, and has the popover among those of the page. */
function drawEarlier(html: string): void {
  const page: Document & { kumikiSurfaces?: object[] } = document;
  document.body.insertAdjacentHTML("beforeend", html);
  document.querySelector<HTMLDialogElement>("#old")?.showModal();
  const el = document.querySelector("#old-menu");
  if (el) page.kumikiSurfaces = [{ el, closing: () => undefined, open: true, holds: false }];
}

/** Has an earlier version there before the app of the page that is opened next. */
const beforeTheApp = (page: Page, html: string): Promise<unknown> =>
  page.addInitScript(`document.addEventListener(
    "readystatechange",
    () => {
      (${putEarlier})(${JSON.stringify(EARLIER)});
      (${drawEarlier})(${JSON.stringify(html)});
    },
    { once: true },
  )`);

const look = (page: Page, at: string) =>
  page.locator(at).evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const { padding, position, display } = getComputedStyle(el);
    return { left, top, width, height, padding, position, display };
  });

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1000, height: 700 });
  const report = await runOnPage(page, SOURCE, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

/** How each surface of the app looks, and the dialog of its confirm. */
async function looks(page: Page) {
  const menu = await look(page, "#menu");
  await page.getByRole("button", { name: "ask" }).click();
  const modal = await look(page, "#it");
  const dims = await page
    .locator("#it")
    .evaluate((el) => getComputedStyle(el, "::backdrop").backgroundColor);
  await page.getByRole("button", { name: "sure" }).dispatchEvent("click");
  return { menu, modal, dims, confirm: await look(page, "[role=alertdialog]") };
}

test("the surfaces look as they do alone where the other version draws first", async ({
  page,
  context,
}) => {
  const alone = await context.newPage();
  await open(alone);
  await beforeTheApp(page, "");
  await open(page);
  expect(await looks(page)).toEqual(await looks(alone));
});

test("the surfaces look as they do alone where the other version draws later", async ({
  page,
  context,
}) => {
  const alone = await context.newPage();
  await open(alone);
  await open(page);
  await page.evaluate(putEarlier, EARLIER);
  expect(await looks(page)).toEqual(await looks(alone));
});

test("the surfaces of the other version look as its own rules have them", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  const drawn = () =>
    Promise.all(["#old", "#old-content", "#old-menu"].map((at) => look(page, at)));
  await page.evaluate(putEarlier, EARLIER);
  await page.evaluate(drawEarlier, DRAWN);
  const alone = await drawn();
  await beforeTheApp(page, DRAWN);
  await open(page);
  expect(await drawn()).toEqual(alone);
});
