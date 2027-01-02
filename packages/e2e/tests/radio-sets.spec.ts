// What a set of radios is to the keyboard and to a form, which only a browser decides.

import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { regression } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

async function open(page: Page, source: string): Promise<void> {
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

const focused = (page: Page) => page.evaluate(() => document.activeElement?.id);

test("Tab stops once at the radios of a bind, and the arrow keys stay among them", async ({
  page,
}) => {
  await open(page, readFileSync(regression("radios-of-one-bind"), "utf8"));
  const stops: (string | undefined)[] = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab");
    stops.push(await focused(page));
  }
  expect(stops).toEqual(["free", "aisle", "tea-small", "cake-large"]);

  await page.locator("#free").focus();
  await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toBe("pro");
  await expect(page.locator("#chosen")).toHaveText("pro, aisle");
  await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toBe("free");
  await expect(page.locator("#chosen")).toHaveText("free, aisle");
});

test("a page that has them twice shows the choice in both, each a Tab stop", async ({ page }) => {
  await open(
    page,
    `type Plan = Free | Pro
slot plan : Plan = Free
fn planned(p: Plan) -> Text =
    match p with
    | Free -> "Free"
    | Pro -> "Pro"
tile Plans = row(radio(bind=plan, value=Free, label="Free"), radio(bind=plan, value=Pro, label="Pro"))
tile App = column(Plans, Plans, text("plan " + planned(plan)))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`,
  );
  const radios = page.getByRole("radio");
  const chosen = () =>
    radios.evaluateAll((all) => all.map((radio) => (radio as HTMLInputElement).checked));
  expect(await chosen()).toEqual([true, false, true, false]);
  await radios.nth(1).check();
  await expect(page.getByText("plan Pro")).toBeVisible();
  expect(await chosen()).toEqual([false, true, false, true]);
  await radios.nth(2).check();
  await expect(page.getByText("plan Free")).toBeVisible();
  expect(await chosen()).toEqual([true, false, true, false]);

  await page.keyboard.press("Shift+Tab");
  await expect(radios.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(radios.nth(1)).toBeFocused();
  expect(await chosen()).toEqual([false, true, false, true]);
});

test("a form sends no name for them, and asks for a choice that is required", async ({ page }) => {
  await open(
    page,
    `slot size : Option(Text) = None
slot sent : Int = 0
tile Order = form(
    radio(bind=size, value=Some("S"), required=true, label="Small"),
    radio(bind=size, value=Some("L"), required=true, label="Large"),
    button(text="Send"))
reducer send on=ui.submit(Order) do= sent := sent + 1
tile App = column(Order, text("sent " + sent.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`,
  );
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("sent 0")).toBeVisible();
  await page.getByLabel("Large").check();
  const names = await page.evaluate(() => [
    ...new FormData(document.forms[0] as HTMLFormElement).keys(),
  ]);
  expect(names).toEqual([]);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("sent 1")).toBeVisible();
});
