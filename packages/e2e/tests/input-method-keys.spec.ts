// An input method takes keys of its own, which only a real browser hands it.

import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

/** Opens the page and goes into the field, with what an input method does there. */
async function writing(page: Page) {
  const source = readFileSync(feature("37-enter-sends-a-message"), "utf8");
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
  const message = page.locator("#message");
  await message.focus();
  const input = await page.context().newCDPSession(page);
  const compose = (text: string) =>
    input.send("Input.imeSetComposition", { text, selectionStart: -1, selectionEnd: -1 });
  return { message, input, compose };
}

test("the Enter that confirms a word sends no message, and the next one sends it whole", async ({
  page,
}) => {
  const { message, input, compose } = await writing(page);
  await compose("にほん");
  await compose("日本");
  await input.send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 229,
  });
  await expect(message).toHaveValue("日本");
  await expect(page.getByText("にほん")).toHaveCount(0);
  await input.send("Input.insertText", { text: "日本" });
  await expect(message).toHaveValue("日本");
  await page.keyboard.press("Enter");
  await expect(message).toHaveValue("");
  await expect(page.getByText("日本", { exact: true })).toBeVisible();
});

test("an Enter that comes with the word still open sends it, as on Android", async ({ page }) => {
  const { message, compose } = await writing(page);
  await compose("hello");
  await page.keyboard.press("Enter");
  await expect(message).toHaveValue("");
  await expect(page.getByText("hello", { exact: true })).toBeVisible();
  await compose("again");
  await page.keyboard.press("Enter");
  await expect(message).toHaveValue("");
  await expect(page.getByText("again", { exact: true })).toBeVisible();
});

for (const field of [
  'input(bind=name, aria-label="Name")',
  'textarea(bind=name, aria-label="Name")',
  'editable(bind=name, aria-label="Name")',
]) {
  test(`a word a reducer writes again is what the field shows once it is composed: ${field}`, async ({
    page,
  }) => {
    const source = `slot name : Text = ""
tile Name = ${field}
reducer norm on=ui.input(Name) do= name := name.replace("に", "ニ")
tile App = column(Name, text("[" + name + "]"))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;
    const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
    expect(report.ok, JSON.stringify(report.steps)).toBe(true);
    const shown = page.getByLabel("Name");
    const reads = () => shown.evaluate((el) => (el as HTMLInputElement).value ?? el.textContent);
    await shown.focus();
    const input = await page.context().newCDPSession(page);
    await input.send("Input.imeSetComposition", {
      text: "にん",
      selectionStart: -1,
      selectionEnd: -1,
    });
    await expect(page.getByText("[ニん]")).toBeVisible();
    expect(await reads()).toBe("にん");
    await input.send("Input.insertText", { text: "にん" });
    await expect.poll(reads).toBe("ニん");
  });
}
