// What stays selected in a text that changes, which a headless DOM does not track.

import { runOnPage } from "@kumikijs/e2e";
import { expect, test } from "@playwright/test";

const ANSWER = `slot answer : Text = "# Reply\\n\\nhello"
reducer grow on=ui.click(Grow) do= answer := answer + " and more"
tile Grow = button(text="Grow")
tile App = column(markdown(answer), Grow)
app Chat
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

test("a text that grows keeps what is selected in its last paragraph", async ({ page }) => {
  const report = await runOnPage(page, ANSWER, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
  await page.locator("p").evaluate(({ firstChild }) => {
    if (firstChild) getSelection()?.setBaseAndExtent(firstChild, 0, firstChild, 5);
  });
  // A real click would select something else.
  await page.getByRole("button").evaluate((button: HTMLElement) => button.click());
  await expect(page.locator("p")).toHaveText("hello and more");
  expect(await page.evaluate(() => String(getSelection()))).toBe("hello");
});
