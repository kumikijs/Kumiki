// What a browser does with a key, and no longer does once a trigger names it.

import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

async function open(page: Page, source: string): Promise<void> {
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

test("Enter sends and leaves the field empty, and Shift+Enter breaks the line", async ({
  page,
}) => {
  await open(page, readFileSync(feature("101-keys-of-a-trigger"), "utf8"));
  const message = page.getByLabel("Message");
  await message.pressSequentially("hi");
  await message.press("Enter");
  await expect(message).toHaveValue("");

  await message.pressSequentially("yo");
  await message.press("Shift+Enter");
  await message.pressSequentially("there");
  await expect(message).toHaveValue("yo\nthere");
  await message.press("Enter");
  await expect(message).toHaveValue("");
  await expect(page.getByText("hi", { exact: true })).toBeVisible();
  await expect(page.getByText("yo there")).toHaveText("yo\nthere");

  await page.getByRole("button", { name: "Help" }).press("ControlOrMeta+k");
  await expect(page.getByText("hi", { exact: true })).toHaveCount(0);
});

test("a space that is named neither ticks a box nor presses a button", async ({ page }) => {
  await open(
    page,
    `slot done  : Bool = false
slot taken : Int  = 0
slot sent  : Int  = 0
reducer take on=ui.key(Box, "Space")  do= taken := taken + 1
reducer hold on=ui.key(Send, "Space") do= taken := taken + 1
reducer send on=ui.click(Send)        do= sent := sent + 1
tile Box  = check(bind=done, label="Done")
tile Send = button(text="Send")
tile App  = column(Box, Send, text("taken " + taken.show + ", sent " + sent.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`,
  );
  await page.getByRole("checkbox", { name: "Done" }).press("Space");
  await page.getByRole("button", { name: "Send" }).press("Space");
  await expect(page.getByText("taken 2, sent 0")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Done" })).not.toBeChecked();
});

test("an arrow key that moves a choice does not scroll the page, and another does", async ({
  page,
}) => {
  await open(
    page,
    `slot at : Int = 0
reducer up   on=ui.key(Choice, "ArrowUp")   do= at := at - 1
reducer down on=ui.key(Choice, "ArrowDown") do= at := at + 1
tile Choice = button(text="choice " + at.show)
tile App = column(Choice, box() {h: "300vh"})
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`,
  );
  const scrolled = () => page.evaluate(() => window.scrollY);
  const choice = page.getByRole("button");
  await choice.press("ArrowDown");
  await expect(choice).toHaveText("choice 1");
  await page.evaluate(() => new Promise(requestAnimationFrame));
  expect(await scrolled()).toBe(0);
  await choice.press("PageDown");
  await expect.poll(scrolled).toBeGreaterThan(0);
});

test("an Enter that a trigger takes does not submit the form around it", async ({ page }) => {
  await open(
    page,
    `slot tags : List(Text) = []
slot tag : Text = ""
slot saves : Int = 0
reducer add  on=ui.key(Tag, "Enter") do= { tags := tags.push(tag); tag := "" }
reducer save on=ui.submit(Form) do= saves := saves + 1
tile Tag  = input(bind=tag, aria-label="Tag")
tile Form = form(Tag, input(aria-label="Title"), button(text="Save", type="submit"))
tile App  = column(Form, text("tags " + tags.join(",")), text("saves " + saves.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`,
  );
  await page.getByLabel("Tag").pressSequentially("red");
  await page.getByLabel("Tag").press("Enter");
  await expect(page.getByText("tags red")).toBeVisible();
  await expect(page.getByText("saves 0")).toBeVisible();
  await page.getByLabel("Title").press("Enter");
  await expect(page.getByText("saves 1")).toBeVisible();
});
