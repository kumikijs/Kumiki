// The browser's own history: a Back that a leave guard asks about has already moved it, and the way
// back to the page takes the browser some time.

import { readFileSync } from "node:fs";
import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader } from "@kumikijs/compiler/node";
import { regression } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const HOST = "http://kumiki.local";
const APP = readFileSync(regression("leave-guard-keeps-history"), "utf8");

async function open(page: Page): Promise<void> {
  const built = compile(APP, {
    runtimeSpecifier: "",
    bundle: true,
    readRuntimeBundle: nodeRuntimeBundleReader,
  });
  if (built.kind !== "ok") throw new Error(built.errors.map((e) => e.message).join("\n"));
  await page.route(`${HOST}/**`, (route) =>
    new URL(route.request().url()).pathname === "/app.js"
      ? route.fulfill({ contentType: "text/javascript", body: built.js })
      : route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><div id="root"></div><script type="module" src="/app.js"></script>`,
        }),
  );
  await page.goto(`${HOST}/`);
}

const link = (page: Page, name: string) => page.getByRole("link", { name });
const at = async (page: Page, path: string, heading: string): Promise<void> => {
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
  await expect(page).toHaveURL(HOST + path);
};
const onNote = (page: Page) => at(page, "/note", "Your note");

/** The inbox, the help page, the note and the inbox once more, with the note shown and unsaved. */
async function openNote(page: Page): Promise<void> {
  await open(page);
  for (const name of ["Help", "Note", "Inbox"]) await link(page, name).click();
  await page.goBack();
  await onNote(page);
  await page.getByLabel("Text").fill("milk");
}

async function answer(page: Page, outcome: "Yes" | "No"): Promise<void> {
  await page.getByRole("button", { name: outcome, exact: true }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
}

/** Go through the whole history, back to the first page and on to the last. */
async function expectHistoryAsItWas(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Save" }).click();
  await page.goBack();
  await at(page, "/help", "How it works");
  await page.goBack();
  await at(page, "/", "Your inbox");
  for (const [path, heading] of [
    ["/help", "How it works"],
    ["/note", "Your note"],
    ["/", "Your inbox"],
  ] as const) {
    await page.goForward();
    await at(page, path, heading);
  }
}

for (const browser of ["as it is", "without the Navigation API"] as const) {
  test.describe(`in a browser ${browser}`, () => {
    test.beforeEach(async ({ page }) => {
      if (browser === "as it is") return;
      await page.addInitScript(() => {
        Object.defineProperty(window, "navigation", { value: undefined });
      });
    });

    test("No to Back, to Forward and to a jump, each twice, leaves the history as it was", async ({
      page,
    }) => {
      await openNote(page);
      for (const delta of [-1, -1, 1, 1, -2, -2]) {
        await page.evaluate((by) => history.go(by), delta);
        await answer(page, "No");
        await onNote(page);
      }
      await expectHistoryAsItWas(page);
    });

    test("No to a link, three times, leaves the history as it was", async ({ page }) => {
      await openNote(page);
      const length = await page.evaluate(() => history.length);
      for (let i = 0; i < 3; i++) {
        await link(page, "Help").click();
        await onNote(page);
        await answer(page, "No");
        await onNote(page);
      }
      expect(await page.evaluate(() => history.length)).toBe(length);
      await expectHistoryAsItWas(page);
    });

    test("Yes to Back is at the page before, with the note ahead", async ({ page }) => {
      await openNote(page);
      await page.goBack();
      await answer(page, "No");
      await onNote(page);
      await page.goBack();
      await answer(page, "Yes");
      await at(page, "/help", "How it works");
      await page.goForward();
      await onNote(page);
    });

    test("Yes to a link adds one entry", async ({ page }) => {
      await openNote(page);
      await link(page, "Help").click();
      await answer(page, "No");
      await link(page, "Help").click();
      await answer(page, "Yes");
      await at(page, "/help", "How it works");
      await page.goBack();
      await onNote(page);
      await page.goBack();
      await at(page, "/help", "How it works");
    });

    test("a link followed while Back is held leaves from the note", async ({ page }) => {
      await openNote(page);
      await page.goBack();
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await link(page, "Inbox").dispatchEvent("click");
      await answer(page, "Yes");
      await at(page, "/", "Your inbox");
      await page.goBack();
      await onNote(page);
      await page.goBack();
      await at(page, "/help", "How it works");
    });
  });
}
