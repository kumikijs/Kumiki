// The runtime's own tests fire the effect on a stub app and mount nothing, and
// do no layout and no real focus, so a banner that moved under the root,
// scrolled away with the page or was drawn over another, or a dismiss button
// Tab cannot reach, would pass them. The rest of the banner's behaviour is the
// example's `.browser.json`, which `fixtures.spec.ts` runs.

import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { regression } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const SOURCE = readFileSync(regression("toast-in-the-browser"), "utf8");

test("a toast stays in the viewport on a page taller than it", async ({ page }) => {
  // The error toast, which stays: the assertion below retries, and a banner
  // that timed out meanwhile would fail it as missing rather than as misplaced.
  const report = await runOnPage(page, SOURCE, { steps: [{ do: { clickText: "Show error" } }] });
  expect(report.ok).toBe(true);
  // Otherwise the next line holds for a banner placed anywhere in the page.
  expect(await page.evaluate(() => document.body.scrollHeight > window.innerHeight)).toBe(true);
  await expect(page.locator("[data-kumiki-toast]")).toBeInViewport();
});

/** Where the banner of `level` is drawn, in viewport pixels. */
async function box(page: Page, level: string) {
  const found = await page.locator(`[data-kumiki-toast][data-level='${level}']`).boundingBox();
  if (!found) throw new Error(`no ${level} toast is drawn`);
  return found;
}

// A headless DOM computes no layout, so only here does "stacked" mean apart on screen.
test("a toast tile is read aloud as the page comes to show it", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 600 });
  const report = await runOnPage(
    page,
    `slot saved : Bool = false
slot open : Bool = false
reducer save on=ui.click(Save) do= saved := true
reducer ask on=ui.click(Ask) do= open := true
tile Save = button(text="Save")
tile Ask = button(text="Ask")
tile App = column(Save, Ask,
    toast(text="Saved") {hidden: not saved},
    modal(toast(text="Are you there?"), title="Hello", open=open, closable=false),
    toast(text="Wide enough") {hidden: {base: true, md: false}})
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`,
    { steps: [{ expect: { noErrors: true } }] },
  );
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
  // All that the region says, which has each text for a second.
  await page.evaluate(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    const region = document.querySelector("[data-kumiki-toast-stack] [role=status]") as Element;
    said.push(region.textContent ?? "");
    new MutationObserver((records) => {
      for (const { addedNodes } of records)
        for (const node of addedNodes) said.push(node.textContent ?? "");
    }).observe(region, { childList: true });
  });
  const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said);
  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(said).toEqual(["", "Saved"]);
  await page.setViewportSize({ width: 1000, height: 600 });
  await expect.poll(said).toEqual(["", "Saved", "Wide enough"]);
  await page.getByRole("button", { name: "Ask" }).click();
  await expect.poll(said).toEqual(["", "Saved", "Wide enough", "Are you there?"]);
});

test("toasts shown together stack at the bottom-right, and close the gap one leaves", async ({
  page,
}) => {
  const report = await runOnPage(page, SOURCE, {
    steps: [{ do: { clickText: "Show error" } }, { do: { clickText: "Show info" } }],
  });
  expect(report.ok).toBe(true);
  // The area `position: fixed` places against: the viewport less any scrollbar.
  const view = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  }));
  const error = await box(page, "error");
  const info = await box(page, "info");
  // Apart, the newer one nearer the corner, and both against the right edge.
  expect(error.y + error.height).toBeLessThanOrEqual(info.y);
  expect(Math.abs(info.y + info.height - (view.height - 24))).toBeLessThanOrEqual(1);
  for (const b of [error, info]) {
    expect(Math.abs(b.x + b.width - (view.width - 24))).toBeLessThanOrEqual(1);
  }
  // The stack spans the gap between them, and a pointer there still reaches the page.
  const under = await page.evaluate(
    ({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      if (!el) return "nothing";
      return el.closest("[data-kumiki-toast-stack]") ? "the stack" : "the page";
    },
    { x: info.x + info.width - 12, y: (error.y + error.height + info.y) / 2 },
  );
  expect(under).toBe("the page");

  await page.locator("[data-kumiki-toast][data-level='info'] [data-kumiki-toast-dismiss]").click();
  await expect(page.locator("[data-kumiki-toast]")).toHaveCount(1);
  const moved = await box(page, "error");
  expect(Math.abs(moved.y + moved.height - (info.y + info.height))).toBeLessThanOrEqual(1);
});

for (const key of ["Escape", "Enter"]) {
  test(`a keyboard user reaches a toast's dismiss button with Tab, dismisses it with ${key}, and is back where they were`, async ({
    page,
  }) => {
    const report = await runOnPage(page, SOURCE, { steps: [{ do: { clickText: "Show error" } }] });
    expect(report.ok).toBe(true);
    // The click left focus on "Show error", and the stack follows the app in the tab order.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Dismiss" })).toBeFocused();
    await page.keyboard.press(key);
    await expect(page.locator("[data-kumiki-toast]")).toHaveCount(0);
    // No toast took its place, so focus goes back to the button it came from, not to <body>.
    await expect(page.getByRole("button", { name: "Show error" })).toBeFocused();
  });
}
