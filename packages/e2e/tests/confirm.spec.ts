// The dialog of a `confirm`: what a screen reader calls it, where the focus and the keys go, and how it
// looks. A headless DOM moves no focus on Tab, and computes no colors.

import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Locator, type Page, test } from "@playwright/test";

const SOURCE = readFileSync(feature("113-ask-before-deleting"), "utf8");

async function ask(page: Page): Promise<{ dialog: Locator; asks: Locator }> {
  const report = await runOnPage(page, SOURCE, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
  const asks = page.getByRole("button", { name: "Delete draft.md" });
  await asks.focus();
  await page.keyboard.press("Enter");
  return { dialog: page.getByRole("alertdialog"), asks };
}

const FILES = ["notes.txt", "draft.md", "photo.png"];

const files = (page: Page): Promise<string[]> =>
  page.locator("[data-kumiki-tile='page'] [data-kumiki-tile='row'] > span").allTextContents();

/** Hands back what has come into the regions that toasts are read from, which has it for a moment. */
async function listen(page: Page): Promise<() => Promise<string[]>> {
  const heard = await page.evaluateHandle(() => {
    const texts: string[] = [];
    const observer = new MutationObserver((changes) => {
      for (const { target, addedNodes } of changes) {
        const role = target instanceof Element && target.getAttribute("role");
        for (const { textContent } of addedNodes) if (role) texts.push(`${role}: ${textContent}`);
      }
    });
    for (const region of document.querySelectorAll("[data-kumiki-toast-stack] [role]")) {
      if (region.childNodes.length === 0) observer.observe(region, { childList: true });
    }
    return texts;
  });
  return () => heard.jsonValue();
}

test("it is an alertdialog, named by its title and described by its message", async ({ page }) => {
  const { dialog } = await ask(page);
  await expect(dialog).toHaveAccessibleName("Delete draft.md?");
  await expect(dialog).toHaveAccessibleDescription("This cannot be undone.");
});

test("a second Enter on what asked changes nothing, and the user is back there", async ({
  page,
}) => {
  const { dialog, asks } = await ask(page);
  await expect(page.getByRole("button", { name: "Keep" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(asks).toBeFocused();
  expect(await files(page)).toEqual(FILES);
});

test("Tab stays in it, and Escape answers No", async ({ page }) => {
  const { dialog, asks } = await ask(page);
  const seen = new Set<string>();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    seen.add(await page.evaluate(() => document.activeElement?.textContent ?? ""));
  }
  expect(seen).toContain("Keep");
  expect(seen).toContain("Delete");
  // The third stop is the window of the browser, which has the focus as the page's body.
  const inPage = await page.evaluate(() => document.body.textContent ?? "");
  expect([...seen].filter((text) => !["Keep", "Delete", inPage].includes(text))).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(asks).toBeFocused();
  expect(await files(page)).toEqual(FILES);
});

test("the answer that asks for it deletes the file, and its toast is read aloud", async ({
  page,
}) => {
  const { dialog } = await ask(page);
  const heard = await listen(page);
  await dialog.getByRole("button", { name: "Delete" }).click();
  expect(await files(page)).toEqual(["notes.txt", "photo.png"]);
  await expect.poll(heard).toEqual(["status: Deleted draft.md"]);
  const dismiss = await page.getByRole("button", { name: "Close" }).boundingBox();
  expect(dismiss?.width).toBeGreaterThanOrEqual(24);
  expect(dismiss?.height).toBeGreaterThanOrEqual(24);
});

test("it has the colors of the theme, and is in the middle of the window", async ({ page }) => {
  const { dialog } = await ask(page);
  const look = (at: Locator) =>
    at.evaluate((el) => {
      const { color, backgroundImage, backgroundColor, fontFamily } = getComputedStyle(el);
      return { color, background: backgroundImage, under: backgroundColor, fontFamily };
    });
  const SURFACE = "rgb(28, 35, 43)";
  const TEXT = "rgb(230, 237, 243)";
  expect((await look(dialog)).color).toBe(TEXT);
  expect(Object.values(await look(dialog)).join(" ")).toContain(SURFACE);
  for (const button of await dialog.getByRole("button").all()) {
    expect(await look(button)).toMatchObject({ color: TEXT, under: SURFACE });
  }
  const box = await dialog.boundingBox();
  const view = page.viewportSize();
  if (!box || !view) throw new Error("nothing is drawn");
  expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(box.y + box.height / 2 - view.height / 2)).toBeLessThanOrEqual(1);
});

test("a toast over a dialog is read from a region that is in it", async ({ page }) => {
  const source = `reducer fail on=ui.click(Fail) do= emit toast({kind: "error", text: "Not saved"})
tile Fail = button(text="fail")
tile Home = page(modal(Fail, title="Edit", open=true))
app A
    caps   = [notification.show]
    routes = {"/" -> Home}
    init   = []
`;
  await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  const heard = await listen(page);
  await page.getByRole("button", { name: "fail" }).click();
  await expect.poll(heard).toEqual(["alert: Not saved"]);
  await expect(page.locator("dialog [role='alert']")).toHaveCount(1);
});
