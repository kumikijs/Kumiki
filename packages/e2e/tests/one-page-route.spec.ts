// What a modular build leaves out of an app shows only in that build: the rest of this tier runs a
// bundle that holds the whole runtime.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { compile } from "@kumikijs/compiler";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const HOST = "http://kumiki.local";
const APP = readFileSync(feature("455-one-page-reads-its-url"), "utf8");

const require = createRequire(import.meta.url);

/** Serves `source` as `kumiki build` writes it, with its page at every path. */
async function serveBuild(page: Page, source: string): Promise<void> {
  const built = compile(source, { runtimeSpecifier: "", runtimeModulesDir: "./runtime" });
  if (built.kind !== "ok") throw new Error(built.errors.map((e) => e.message).join("\n"));
  await page.route(`${HOST}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    const module = /^\/runtime\/(.+\.js)$/.exec(pathname)?.[1];
    const contentType = "text/javascript";
    if (module !== undefined) {
      return route.fulfill({
        contentType,
        path: require.resolve(`@kumikijs/runtime/modules/${module}`),
      });
    }
    if (pathname === "/app.js") return route.fulfill({ contentType, body: built.js });
    return route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><div id="root"></div><script type="module" src="/app.js"></script>`,
    });
  });
}

const shown = (page: Page) => page.locator("#root");

test("a built app of one page reads the query, path and hash it is opened at", async ({ page }) => {
  await serveBuild(page, APP);
  await page.goto(`${HOST}/?q=tea`);
  await expect(shown(page)).toContainText("asked for tea");
  await page.goto(`${HOST}/nowhere?q=cup#top`);
  for (const text of ["asked for cup", "at /nowhere", "section top"]) {
    await expect(shown(page)).toContainText(text);
  }
});

test("Back and Forward read the query of the entry they reach", async ({ page }) => {
  await serveBuild(page, APP);
  await page.goto(`${HOST}/?q=one`);
  // A host page's own script moves the URL: nothing in the app does.
  await page.evaluate(() => {
    history.pushState(null, "", "/?q=two");
    history.pushState(null, "", "/?q=three");
  });
  await page.goBack();
  await expect(shown(page)).toContainText("asked for two");
  await page.goBack();
  await expect(shown(page)).toContainText("asked for one");
  await page.goForward();
  await expect(shown(page)).toContainText("asked for two");
});
