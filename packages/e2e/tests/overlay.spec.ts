import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { regression } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

/** The id of what a click in the middle of `selector` would land on. */
function under(page: Page, selector: string): Promise<string | undefined> {
  return page.locator(selector).evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + height / 2)?.id;
  });
}

async function open(page: Page, source: string): Promise<void> {
  const report = await runOnPage(page, source, {
    steps: [{ label: "mounted", expect: { noErrors: true } }],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

const openExample = (page: Page): Promise<void> =>
  open(page, readFileSync(regression("overlay-lets-the-pointer-through"), "utf8"));

const BASE = ["#save", "#veil", "#name"];

test("a click reaches the base wherever nothing is drawn over it", async ({ page }) => {
  await openExample(page);
  for (const id of [...BASE, "#badge"]) expect(await under(page, id)).toBe(id.slice(1));
});

test("a child that covers the whole overlay keeps the pointer from what is under it", async ({
  page,
}) => {
  await openExample(page);
  await page.click("#veil");
  for (const id of [...BASE, "#badge"]) expect(await under(page, id)).toBe("cover");
  await page.click("#lift");
  for (const id of [...BASE, "#badge"]) expect(await under(page, id)).toBe(id.slice(1));
});

for (const [where, body, reached] of [
  ["around the overlay", `column(overlay(Page, Del)) {style: Off}`, false],
  ["on the overlay", `overlay(Page, Del) {style: Off}`, false],
  ["on one within another", `overlay(Page, overlay(Page, Del) {style: Off})`, false],
  ["around one that turns it on", `column(overlay(Page, Del) {style: On}) {style: Off}`, true],
] as const) {
  test(`a style that turns the pointer off ${where} turns it off for what is laid over`, async ({
    page,
  }) => {
    const styled = body.replaceAll("Off", `{pointer-events: "none"}`);
    await open(
      page,
      `tile Page = box() {w: 200, h: 200}
tile Del = button(text="Delete", id="del")
tile App = ${styled.replaceAll("On", `{pointer-events: "auto"}`)}
app Off
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`,
    );
    expect((await under(page, "#del")) === "del").toBe(reached);
  });
}
