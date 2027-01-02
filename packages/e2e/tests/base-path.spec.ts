import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { startDevServer } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const run = promisify(execFile);
const KUMIKI = fileURLToPath(import.meta.resolve("@kumikijs/cli/kumiki"));
const APP = feature("63-routing");
const BASE = "/my-app/";

type Served = { url: string; close: () => Promise<unknown> };

/**
 * A build of `APP` with the `flags`, as a static host serves a project site: its files below `BASE`,
 * the `fallback` with the `status` at every other path below it, and nothing of the app's anywhere
 * else.
 */
async function serveBuild(
  flags: readonly string[],
  fallback: string,
  status: number,
): Promise<Served> {
  const dir = mkdtempSync(join(tmpdir(), "kumiki-base-"));
  await run(process.execPath, [KUMIKI, "build", APP, dir, "--base", BASE, ...flags]);
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url ?? "/", "http://localhost");
    if (!pathname.startsWith(BASE)) {
      res.writeHead(404, { "content-type": "text/html" }).end("<h1>Another site</h1>");
      return;
    }
    const asked = join(dir, pathname.slice(BASE.length) || "index.html");
    const isThere = existsSync(asked) && statSync(asked).isFile();
    const type = extname(asked) === ".js" ? "text/javascript" : "text/html";
    res
      .writeHead(isThere ? 200 : status, { "content-type": type })
      .end(readFileSync(isThere ? asked : join(dir, fallback)));
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: async () => {
      const closed = new Promise((done) => server.close(done));
      // The browser keeps a socket open for its next request, which `close` alone waits for.
      server.closeAllConnections();
      await closed;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function serveDev(): Promise<Served> {
  const { server, url } = await startDevServer(APP, { port: 0, base: BASE });
  return { url: new URL(url).origin, close: () => server.close() };
}

const pathOf = (page: Page): string => new URL(page.url()).pathname;

for (const [how, serve] of [
  ["a build", () => serveBuild([], "index.html", 200)],
  [
    "a build on a host that answers a path of no file with 404.html",
    () => serveBuild(["--minify", "--fallback", "404.html"], "404.html", 404),
  ],
  ["kumiki dev", serveDev],
] as const) {
  test(`${how} runs under a path prefix, across a reload of a page inside it`, async ({ page }) => {
    const { url, close } = await serve();
    const thrown: string[] = [];
    page.on("pageerror", (e) => thrown.push(e.message));
    try {
      await page.goto(`${url}${BASE}`);
      await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();

      const toItem = page.getByRole("link", { name: "Go to item 42" });
      expect(await toItem.evaluate((a: HTMLAnchorElement) => a.href)).toBe(
        `${url}/my-app/items/42`,
      );
      await toItem.click();
      await expect(page.getByRole("heading", { name: "Item 42" })).toBeVisible();
      expect(pathOf(page)).toBe("/my-app/items/42");

      await page.reload();
      await expect(page.getByRole("heading", { name: "Item 42" })).toBeVisible();
      // What an `image(src="logo.png")` on this page asks for.
      expect(await page.evaluate(() => new URL("logo.png", document.baseURI).href)).toBe(
        `${url}/my-app/logo.png`,
      );

      await page.goBack();
      await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
      expect(pathOf(page)).toBe(BASE);

      await page.goto(`${url}/my-app/old`);
      await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
      expect(pathOf(page)).toBe(BASE);
      expect(thrown).toEqual([]);
    } finally {
      await close();
    }
  });
}
