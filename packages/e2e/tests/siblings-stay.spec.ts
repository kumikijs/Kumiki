// What a browser keeps on an element that a `when` comes or goes beside: the word an input method
// is composing, the focus of a button and where the page is scrolled. A headless DOM has none of it.

import { runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

async function open(page: Page, body: string): Promise<void> {
  const source = `slot name  : Text = ""
slot error : Text = "missing"
slot open  : Bool = false
${body}
app Siblings
  caps   = []
  routes = {"/" -> App, "/404" -> App}
  init   = []`;
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

test("a word is composed once in a field whose message goes away as it is typed", async ({
  page,
}) => {
  await open(
    page,
    `reducer typed on=ui.input(Field) do= error := ""
tile Field = input(bind=name, id="name")
tile App = column(when(error != "", text(error)), Field, text("[" + name + "]"))`,
  );
  await page.locator("#name").focus();
  const input = await page.context().newCDPSession(page);
  for (const text of ["n", "に", "にh", "にほ", "にほn", "にほん"]) {
    await input.send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  }
  await input.send("Input.insertText", { text: "日本" });
  await expect(page.getByText("missing")).toHaveCount(0);
  await expect(page.locator("#name")).toHaveValue("日本");
  await expect(page.getByText("[日本]")).toBeVisible();
});

const TOGGLE = `reducer toggle on=ui.click(Toggle) do= open := not open
tile Toggle = button(text=if open then "Hide" else "Show", id="toggle")`;

test("a second Enter on the button that shows a text hides it again", async ({ page }) => {
  await open(page, `${TOGGLE}\ntile App = column(Toggle, when(open, text("details")))`);
  await page.locator("#toggle").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("details")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByText("details")).toHaveCount(0);
  await expect(page.locator("#toggle")).toBeFocused();
});

for (const [name, control] of [
  ["button", "Toggle"],
  ["link", 'row(link("Home", to="/") {id: "link"}, Toggle)'],
] as const) {
  test(`a ${name} that is drawn again has the focus again`, async ({ page }) => {
    await open(
      page,
      `${TOGGLE}
tile App = if open then card(${control}, text("details")) else box(${control})`,
    );
    const id = name === "link" ? "#link" : "#toggle";
    const was = await page.locator(id).elementHandle();
    await page.locator(id).focus();
    await page.evaluate(() => document.querySelector<HTMLElement>("#toggle")?.click());
    await expect(page.getByText("details")).toBeVisible();
    expect(await was?.evaluate((el) => el.isConnected)).toBe(false);
    await expect(page.locator(id)).toBeFocused();
  });
}

test("a render leaves the page where it is scrolled, away from the focused button", async ({
  page,
}) => {
  await open(
    page,
    `reducer toggle on=ui.key(Toggle) do= open := not open
tile Toggle = button(text="Toggle", id="toggle")
tile Tall = box() {h: "3000px"}
tile App = if open then card(Toggle, Tall, text("open")) else box(Toggle, Tall)`,
  );
  await page.locator("#toggle").focus();
  await page.evaluate(() => window.scrollTo(0, 1500));
  await page.evaluate(() =>
    document.querySelector("#toggle")?.dispatchEvent(new KeyboardEvent("keydown", { key: "a" })),
  );
  await expect(page.getByText("open")).toHaveCount(1);
  await expect(page.locator("#toggle")).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(1500);
});
