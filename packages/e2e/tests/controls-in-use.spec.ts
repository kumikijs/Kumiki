// What a control does while a real pointer or caret is in it, which a headless DOM has neither of.

import { runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

const app = (defs: string, body: string): string => `${defs}
tile App = column(${body})
app Controls
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

async function open(page: Page, source: string): Promise<void> {
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

test.describe("a slider a timer moves", () => {
  const source = (slider: string): string =>
    app(
      `slot vol : Int = 10
reducer rise on=timer(50ms) do= vol := if vol < 40 then vol + 1 else vol
`,
      `${slider}, text(vol.show) {id: "vol"}`,
    );

  test("follows the slot while it holds the focus", async ({ page }) => {
    await open(page, source(`slider(bind=vol, auto-focus=true, id="s", aria-label="Volume")`));
    await expect(page.locator("#s")).toBeFocused();
    await expect(page.locator("#s")).toHaveValue("40");
  });

  test("stays under the pointer that drags it, and follows the slot once let go", async ({
    page,
  }) => {
    await open(page, source(`slider(value=vol, id="s", aria-label="Volume")`));
    const slider = page.locator("#s");
    const box = await slider.boundingBox();
    if (!box) throw new Error("the slider has no box");
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.7, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.9, y, { steps: 4 });
    await expect(page.locator("#vol")).toHaveText("40");
    expect(Number(await slider.inputValue())).toBeGreaterThan(80);
    // Off the slider: the pointer comes up over another element.
    await page.mouse.move(box.x + box.width * 0.9, y + 200);
    await page.mouse.up();
    await expect(slider).toHaveValue("40");
  });
});

test("a field in an editable region of the page follows its disabled and required", async ({
  page,
}) => {
  await open(
    page,
    app(
      `slot off : Bool = false
reducer turnOff on=ui.click(Off) do= off := true
tile Off = button(text="Off")
`,
      `Off, input(value="", disabled=off, required=off, id="field", aria-label="Field")`,
    ),
  );
  await page.evaluate(() => {
    document.body.contentEditable = "true";
  });
  await page.getByText("Off").click();
  await expect(page.locator("#field")).toHaveJSProperty("disabled", true);
  await expect(page.locator("#field")).toHaveJSProperty("required", true);
});
