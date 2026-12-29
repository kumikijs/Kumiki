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

/** Serves `source` as `kumiki build` writes it, on a page of `host` markup at every path. */
async function serveBuild(page: Page, source: string, host = ""): Promise<void> {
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
      body: `<!doctype html>${host}<div id="root"></div><script type="module" src="/app.js"></script>`,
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

test("a path linked from a text of data loads the page it names", async ({ page }) => {
  await serveBuild(
    page,
    `tile App = column(text("at " + route.path), markdown("See [pricing](/pricing)."))
app OnePage
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`,
  );
  await page.goto(`${HOST}/`);
  await expect(shown(page)).toContainText("at /");
  await page.getByRole("link", { name: "pricing" }).click();
  await expect(shown(page)).toContainText("at /pricing");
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

test("the page it is on keeps its own scroll over Back and a reload", async ({ page }) => {
  await serveBuild(page, APP, `<div style="height: 5000px">the host's page</div>`);
  await page.goto(`${HOST}/?q=one`);
  await expect(shown(page)).toContainText("asked for one");
  const scrollY = () => page.evaluate(() => window.scrollY);
  const leaveAt = (y: number, url: string) =>
    page.evaluate(
      ([to, href]) => {
        window.scrollTo(0, to);
        history.pushState(null, "", href);
      },
      [y, url] as const,
    );
  await leaveAt(300, "/?q=two");
  await leaveAt(1500, "/?q=three");
  await page.evaluate(() => window.scrollTo(0, 2500));

  await page.goBack();
  await expect(shown(page)).toContainText("asked for two");
  await expect.poll(scrollY).toBe(1500);
  await page.goBack();
  await expect(shown(page)).toContainText("asked for one");
  await expect.poll(scrollY).toBe(300);

  await page.evaluate(() => window.scrollTo(0, 2000));
  await page.reload();
  await expect(shown(page)).toContainText("asked for one");
  await expect.poll(scrollY).toBe(2000);
});
