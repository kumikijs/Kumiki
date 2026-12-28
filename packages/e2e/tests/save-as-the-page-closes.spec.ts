import { readFileSync } from "node:fs";
import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader } from "@kumikijs/compiler/node";
import { feature } from "@kumikijs/examples";
import { expect, test } from "@playwright/test";

const source = readFileSync(feature("354-save-as-the-page-closes"), "utf8");

test.beforeEach(async ({ page }) => {
  const built = compile(source, {
    runtimeSpecifier: "",
    bundle: true,
    readRuntimeBundle: nodeRuntimeBundleReader,
  });
  if (built.kind !== "ok") throw new Error(JSON.stringify(built.errors));
  const js = built.js.replaceAll(/<\/script/gi, "<\\/script");
  await page.route("http://kumiki.local/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><div id="root"></div><script type="module">${js}</script>`,
    }),
  );
  await page.goto("http://kumiki.local/");
  await expect(page.locator("#seen")).toHaveText("visit 1");
  await page.locator("#draft").pressSequentially("hello");
});

test("a draft typed just before a reload is there after it", async ({ page }) => {
  await page.reload();
  await expect(page.locator("#draft")).toHaveValue("hello");
  await expect(page.locator("#seen")).toHaveText("visit 2");
});

test("so is one typed just before the page is left for another", async ({ page }) => {
  await page.goto("about:blank");
  await page.goto("http://kumiki.local/");
  await expect(page.locator("#draft")).toHaveValue("hello");
  await expect(page.locator("#seen")).toHaveText("visit 2");
});
