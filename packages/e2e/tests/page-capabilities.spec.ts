// A headless DOM has no permissions to grant or refuse, and no position to give, so only here do
// the handlers meet the browser's own.

import { readFile } from "node:fs/promises";
import { startDevServer } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";

let close: () => Promise<unknown> = async () => {};
test.afterEach(() => close());

/** The example on `kumiki dev`, whose `localhost` is a secure context as an HTTPS page is. */
async function opened(page: Page, name: string): Promise<void> {
  const { server, url } = await startDevServer(feature(name), { port: 0 });
  close = () => server.close();
  await page.goto(url);
}

const press = (page: Page, name: string) => page.getByRole("button", { name }).click();

test.describe("clipboard.write", () => {
  test("puts the text on the clipboard", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await opened(page, "89-copy-a-text");

    await press(page, "Copy link");

    await expect(page.getByText("Copied https://kumiki.example/r/7f3a")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "https://kumiki.example/r/7f3a",
    );
  });
});

test.describe("geo.read", () => {
  const asked = async (page: Page, context: BrowserContext, permissions: string[]) => {
    await context.grantPermissions(permissions);
    await context.setGeolocation({ latitude: 35.68, longitude: 139.77, accuracy: 20 });
    await opened(page, "90-where-the-device-is");
    await press(page, "Find me");
  };

  test("answers where the device is", async ({ page, context }) => {
    await asked(page, context, ["geolocation"]);
    await expect(page.getByText("35.68, 139.77 within 20 m")).toBeVisible();
  });

  test("says that the visitor refused", async ({ page, context }) => {
    await asked(page, context, []);
    await expect(page.getByText("Could not tell: permission denied")).toBeVisible();
  });
});

test.describe("file.save", () => {
  test("saves the text under the name, and stays on the page", async ({ page }) => {
    await opened(page, "121-save-a-file");

    const [download] = await Promise.all([page.waitForEvent("download"), press(page, "Export")]);

    expect(download.suggestedFilename()).toBe("expenses.csv");
    expect(await readFile(await download.path(), "utf8")).toBe(
      '\u{FEFF}What,Yen\r\n"Tea, two cups",1200\r\n"The ""good"" bowl",8800\r\nRice,540\r\n',
    );
    await expect(page.getByText("Saved as expenses.csv")).toBeVisible();
  });
});
