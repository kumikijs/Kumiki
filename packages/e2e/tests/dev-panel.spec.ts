// How much of a page the panel of `kumiki dev` covers is a matter of layout.

import { expect, type Page, test } from "@playwright/test";
import { type DevProgram, devProgram } from "./helpers/dev.ts";

const APP = `slot isSent : Bool = false
reducer send on=ui.click(Send) do= isSent := true
tile Send = button(text="Send", style={position: "fixed", bottom: "16px", left: "16px", right: "48px"})
tile Home = page(Send, when(isSent, text("Sent")), link(to="/two", "To two"))
tile Two = page(heading("Two"))
app Demo
    caps   = []
    routes = {"/" -> Home, "/two" -> Two, "/404" -> Home}
    init   = []
`;

const PHONE = { width: 375, height: 667 };
test.use({ viewport: PHONE });

let program: DevProgram | undefined;
test.afterEach(() => program?.close());

async function opened(page: Page, options: { panel?: boolean } = {}): Promise<void> {
  program = await devProgram(APP, options);
  await page.goto(program.url);
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
}

const badge = (page: Page) => page.getByRole("button", { name: "Open the Kumiki panel" });
const timeline = (page: Page) => page.getByRole("button", { name: "Timeline" });

test("a new page has the panel as a badge in its corner, beside what the app has there", async ({
  page,
}) => {
  await opened(page);
  const box = await badge(page).boundingBox();
  expect(box?.width).toBeLessThanOrEqual(32);
  expect(box?.height).toBeLessThanOrEqual(32);
  await expect(timeline(page)).toBeHidden();

  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Sent", { exact: true })).toBeVisible();
});

test("the panel opens from its badge within a phone's window, and is open after a reload", async ({
  page,
}) => {
  await opened(page);
  await badge(page).click();
  await expect(timeline(page)).toBeVisible();
  const box = await page.locator(".kdp-root").boundingBox();
  expect(box?.x).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(PHONE.width);

  await page.reload();
  await expect(timeline(page)).toBeVisible();

  await page.getByRole("button", { name: "Hide the Kumiki panel in this tab" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
  await expect(timeline(page)).toBeHidden();
  await expect(badge(page)).toBeHidden();
});

test("the inspector has the tiles of the page a link leads to", async ({ page }) => {
  await opened(page);
  await badge(page).click();
  await page.getByRole("button", { name: "Inspector" }).click();
  const inspector = page.locator('[data-pane="inspector"]');
  await expect(inspector).toContainText("- Home = page");

  await page.getByRole("link", { name: "To two" }).click();

  await expect(inspector).toContainText("- Two = page");
  await expect(inspector).toContainText('"path": "/two"');
});

test("a page served without the panel still shows a panic over it", async ({ page }) => {
  program = await devProgram(
    `slot n : Int = 0
slot none : Option(Int) = None
reducer boom on=ui.click(Boom) do= n := none.get
tile Boom = button(text="Boom")
app Demo
    caps   = []
    routes = {"/" -> Boom, "/404" -> Boom}
    init   = []
`,
    { panel: false },
  );
  await page.goto(program.url);
  await page.getByRole("button", { name: "Boom" }).click();
  await expect(page.getByText("Kumiki panic")).toBeVisible();
  await expect(badge(page)).toHaveCount(0);
  await expect(timeline(page)).toHaveCount(0);
});
