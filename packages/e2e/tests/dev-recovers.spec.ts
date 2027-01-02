// What a page that Vite's client keeps does on a save: no headless DOM runs that client.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { startDevServer } from "@kumikijs/cli";
import { expect, type Page, test } from "@playwright/test";

const APP = `slot n : Int = 0
reducer inc on=ui.click(Plus) do= n := n + 1
tile Plus = button(text="Plus")
tile Home = page(text("Count " + n.show), Plus)
app Demo
    caps   = []
    routes = {"/" -> Home, "/404" -> Home}
    init   = []
`;
const HALF_WRITTEN = APP.replace('button(text="Plus")', "button(text=");
const MISTYPED = APP.replace("slot n : Int = 0", 'slot n : Int = "none"');

let stop: () => Promise<void> = async () => {};
test.afterEach(() => stop());

/** `kumiki dev` on a program of one file with `text`, and a way to save another text there. */
async function dev(
  text: string,
  file = "app.kumiki",
): Promise<{ url: string; save: (text: string) => void }> {
  const dir = mkdtempSync(join(tmpdir(), "kumiki-e2e-dev-"));
  const program = join(dir, "app.kumiki");
  const path = join(dir, file);
  const save = (next: string) => writeFileSync(path, next);
  mkdirSync(dirname(path), { recursive: true });
  save(text);
  const { server, url } = await startDevServer(program, { port: 0 });
  stop = async () => {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { url, save };
}

const count = (page: Page, n: number) => expect(page.getByText(`Count ${n}`)).toBeVisible();
const overlay = (page: Page) => page.locator("vite-error-overlay");

for (const [what, broken, code] of [
  ["does not parse", HALF_WRITTEN, "E0000"],
  ["has a type error", MISTYPED, "E0201"],
] as const) {
  test(`a page opened while the program ${what} shows the app once that is repaired`, async ({
    page,
  }) => {
    const { url, save } = await dev(broken);
    await page.goto(url);
    await expect(overlay(page)).toContainText(code);

    save(APP);

    await count(page, 0);
    await expect(overlay(page)).toHaveCount(0);
  });

  test(`a page reloaded while the program ${what} shows the app once that is repaired`, async ({
    page,
  }) => {
    const { url, save } = await dev(APP);
    await page.goto(url);
    await count(page, 0);
    save(broken);
    await expect(overlay(page)).toContainText(code);
    await page.reload();
    await expect(overlay(page)).toContainText(code);

    save(APP);

    await count(page, 0);
    await expect(overlay(page)).toHaveCount(0);
  });
}

test("a page opened while a file of a program directory is broken shows the app once it is repaired", async ({
  page,
}) => {
  const { url, save } = await dev(HALF_WRITTEN, join("app.kumiki", "app.kumiki"));
  await page.goto(url);
  await expect(overlay(page)).toContainText("E0000");

  save(APP);

  await count(page, 0);
});

test("a page opened while the program is broken shows the error the next save leaves", async ({
  page,
}) => {
  const { url, save } = await dev(HALF_WRITTEN);
  await page.goto(url);
  await expect(overlay(page)).toContainText("E0000");

  save(MISTYPED);

  await expect(overlay(page)).toContainText("E0201");
  await expect(overlay(page)).not.toContainText("E0000");
});

test("an error saved after a good load keeps the state the app had", async ({ page }) => {
  const { url, save } = await dev(APP);
  await page.goto(url);
  await page.getByRole("button", { name: "Plus" }).click();
  await count(page, 1);

  save(HALF_WRITTEN);
  await expect(overlay(page)).toContainText("E0000");
  save(APP);

  await expect(overlay(page)).toHaveCount(0);
  await count(page, 1);
});
