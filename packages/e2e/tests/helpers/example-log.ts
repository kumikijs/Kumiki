import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

/**
 * Mounts the example at `file` before each test of the calling file, with its `log` slot
 * empty, and returns a reader for that slot.
 */
export function useExampleLog(file: string): (page: Page) => Promise<string> {
  const source = readFileSync(file, "utf8");
  test.beforeEach(async ({ page }) => {
    const report = await runOnPage(page, source, {
      steps: [{ label: "mounted", expect: { noErrors: true, state: { log: "" } } }],
    });
    expect(report.ok, JSON.stringify(report.steps)).toBe(true);
  });
  return (page) =>
    page.evaluate(() =>
      String(
        (window as unknown as { __kumikiApp: { live: { log: unknown } } }).__kumikiApp.live.log,
      ),
    );
}
