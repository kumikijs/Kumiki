// How a control shows the state it is in, and what sets one container apart from another. A headless
// DOM paints nothing.

import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { regression } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const LOOKS = readFileSync(regression("looks-under-a-theme"), "utf8");
const UNTHEMED = LOOKS.replace(/^ *theme\b.*\n/gm, "");

async function open(page: Page, source = LOOKS): Promise<void> {
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

const styleOf = (page: Page, at: string, name: string, pseudo?: string): Promise<string> =>
  page
    .locator(at)
    .evaluate(
      (el, [name, pseudo]) => getComputedStyle(el, pseudo).getPropertyValue(name!),
      [name, pseudo],
    );

/** The contrast of two properties of an element, or of one with what its parent paints. */
const contrastOf = (page: Page, at: string, name: string, on?: string): Promise<number> =>
  page.locator(at).evaluate(
    (el, [name, on]) => {
      const paint = document
        .createElement("canvas")
        .getContext("2d", { willReadFrequently: true })!;
      const luminance = (colors: string[]): number => {
        for (const color of colors) {
          paint.fillStyle = color;
          paint.fillRect(0, 0, 1, 1);
        }
        const [r = 0, g = 0, b = 0] = [...paint.getImageData(0, 0, 1, 1).data].map((byte) => {
          const part = byte / 255;
          return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const page = getComputedStyle(document.body).backgroundColor;
      const style = getComputedStyle(el);
      const under = on ? [page, style.getPropertyValue(on)] : ["#fff", page];
      const [a, b] = [luminance([...under, style.getPropertyValue(name!)]), luminance(under)];
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    },
    [name, on],
  );

const look = (page: Page, at: string): Promise<string[]> =>
  Promise.all(
    ["color", "background-color", "opacity", "filter"].map((name) => styleOf(page, at, name)),
  );

const PAGES = [
  ["under a theme", LOOKS],
  ["without a theme", UNTHEMED],
] as const;

for (const [where, source] of PAGES) {
  test.describe(where, () => {
    test("a control that is disabled looks it, and does not answer the pointer", async ({
      page,
    }) => {
      await open(page, source);
      const controls = ["#off", "#waiting", "#input-off", "#notes-off", "#pick-off"];
      const disabled = new Map<string, string[]>();
      for (const at of controls) {
        expect(await styleOf(page, at, "cursor"), at).toBe("not-allowed");
        const resting = await look(page, at);
        await page.locator(at).hover({ force: true });
        expect(await look(page, at), at).toEqual(resting);
        disabled.set(at, resting);
      }
      await page.locator("#finish").click();
      for (const at of controls) expect(await look(page, at), at).not.toEqual(disabled.get(at));
    });

    test("a panel has an edge where a box has none, and a card a shadow too", async ({ page }) => {
      await open(page, source);
      const edges = (name: string): Promise<string[]> =>
        Promise.all(["#box", "#panel", "#card"].map((at) => styleOf(page, at, name)));
      expect(await edges("border-top-width")).toEqual(["0px", "1px", "1px"]);
      expect(await edges("padding-left")).toEqual(["0px", "16px", "16px"]);
      expect(await contrastOf(page, "#panel", "border-top-color")).toBeLessThan(2);
      const [box, panel, card] = await edges("box-shadow");
      expect([box, panel]).toEqual(["none", "none"]);
      expect(card).not.toBe("none");
      expect(await styleOf(page, "#own", "border-top-width")).toBe("0px");
      expect(await styleOf(page, "#own", "padding-left")).toBe("2px");
    });

    test("a switch is a track whose thumb is at the other end when it is on", async ({ page }) => {
      await open(page, source);
      const thumb = (): Promise<string> => styleOf(page, "#wifi", "left", "::before");
      const size = await page.locator("#wifi").boundingBox();
      expect(size!.width).toBeGreaterThan(size!.height * 1.5);
      expect(await styleOf(page, "#mail", "width", "::before")).toBe("auto");
      const on = { thumb: await thumb(), track: await styleOf(page, "#wifi", "background-color") };
      expect(await contrastOf(page, "#wifi", "background-color")).toBeGreaterThan(3);
      await page.locator("#wifi").click();
      await expect.poll(thumb).toBe("2px");
      expect(Number.parseFloat(on.thumb)).toBeGreaterThan(10);
      await expect.poll(() => styleOf(page, "#wifi", "background-color")).not.toBe(on.track);
      expect(await contrastOf(page, "#wifi", "background-color")).toBeGreaterThan(3);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      expect(await styleOf(page, "#wifi", "outline-style")).toBe("solid");
    });

    test("a link in a text is told by more than its color", async ({ page }) => {
      await open(page, source);
      expect(await styleOf(page, "#terms", "text-decoration-line")).toBe("underline");
    });

    test("the text of a button reads on its background, whichever color that is", async ({
      page,
    }) => {
      await open(page, source);
      expect(await contrastOf(page, "#save", "color", "background-color")).toBeGreaterThan(4.5);
      expect(await contrastOf(page, "#ghost", "color")).toBeGreaterThan(4.5);
    });
  });
}

test("the edge of a control stands out from the page under each theme", async ({ page }) => {
  await open(page);
  for (const theme of ["Light", "Dark"]) {
    for (const at of ["#enabled", "#input-off", "#ghost"]) {
      expect(await contrastOf(page, at, "border-top-color"), `${at} in ${theme}`).toBeGreaterThan(
        3,
      );
    }
    await page.locator("#flip").click();
  }
});

test("without a theme no color of one is there", async ({ page }) => {
  await open(page, UNTHEMED);
  expect(await styleOf(page, "body", "background-color")).toBe("rgba(0, 0, 0, 0)");
  expect(await styleOf(page, "#card", "border-top-color")).toBe("rgb(221, 221, 221)");
  expect(await styleOf(page, "#panel", "border-top-color")).toBe("rgb(221, 221, 221)");
});

test("a button that says how it looks when it is disabled looks like that", async ({ page }) => {
  await open(page);
  expect(await styleOf(page, "#muted", "opacity")).toBe("1");
  expect(await styleOf(page, "#muted", "background-color")).toBe("rgb(241, 245, 249)");
  expect(await contrastOf(page, "#muted", "color", "background-color")).toBeGreaterThan(4.5);
});

test("the text that reads on a button follows its background, and a color of its own stays", async ({
  page,
}) => {
  const buttons = `
tile Home = page(
    button(text="a", id="chosen") {bg: "#ffffff", hover: {bg: "#000000"}},
    button(text="a", id="own") {bg: "#ffffff", color: "#bb0000", hover: {bg: "#000000"}},
    button(text="a", id="clear") {bg: "#000000", hover: {bg: "transparent"}},
    button(text="a", id="wide") {bg: {base: "#000000", md: "#ffffff"}})
theme Blue = {colors: {bg: "#ffffff", fg: "#000080"}}
app A
    caps   = []
    routes = {"/" -> Home}
    init   = []
    theme  = Blue
`;
  await open(page, buttons);
  const text = (at: string): Promise<string> =>
    page.locator(at).evaluate((el) => {
      const paint = document.createElement("canvas").getContext("2d")!;
      paint.fillStyle = getComputedStyle(el).color;
      paint.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0] = paint.getImageData(0, 0, 1, 1).data;
      return `#${[r, g, b].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    });
  const BLACK = "#000000";
  const WHITE = "#ffffff";
  for (const [at, resting, under] of [
    ["#chosen", BLACK, WHITE],
    ["#own", "#bb0000", "#bb0000"],
    ["#clear", WHITE, "#000080"],
  ] as const) {
    expect(await text(at), at).toBe(resting);
    await page.locator(at).hover();
    expect(await text(at), at).toBe(under);
  }
  expect(await text("#wide")).toBe(BLACK);
  await page.setViewportSize({ width: 400, height: 600 });
  expect(await text("#wide")).toBe(WHITE);
});
