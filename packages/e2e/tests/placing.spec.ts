// Where `gap`, `align` and `justify` put things, which a headless DOM lays nothing out for.

import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { regression } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

type Box = { left: number; top: number; right: number; bottom: number };

const boxOf = (page: Page, at: string): Promise<Box> =>
  page.locator(at).evaluate((el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect();
    return { left, top, right, bottom };
  });

/** Where the text of an element is, which may be narrower than the element. */
const textOf = (page: Page, at: string): Promise<Box> =>
  page.locator(at).evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const { left, top, right, bottom } = range.getBoundingClientRect();
    return { left, top, right, bottom };
  });

const middle = ({ left, right }: Box): number => (left + right) / 2;

async function open(page: Page, source: string): Promise<void> {
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

test.beforeEach(async ({ page }) => {
  await open(page, readFileSync(regression("spacing-in-a-card"), "utf8"));
});

test("a box that is laid out by its own style or a rule of the page stays so with a gap", async ({
  page,
}) => {
  await open(
    page,
    `tile Two = text("two")
tile Home = page(
    box(text("one"), Two) {style: {display: "flex"}, gap: "md", id: "own"},
    box(text("one"), Two) {class: "tools", gap: "md", id: "ruled"},
    box(text("one"), Two) {gap: "md", id: "plain"})
app A
    caps   = []
    routes = {"/" -> Home}
    init   = []
`,
  );
  await page.addStyleTag({ content: ".tools { display: grid; grid-auto-flow: column }" });
  const isRow = async (at: string): Promise<boolean> =>
    (await boxOf(page, `${at} > :nth-child(1)`)).top ===
    (await boxOf(page, `${at} > :nth-child(2)`)).top;
  expect(await Promise.all(["#own", "#ruled", "#plain"].map(isRow))).toEqual([true, true, false]);
  for (const at of ["#own", "#ruled"]) {
    const [one, two] = [
      await boxOf(page, `${at} > :nth-child(1)`),
      await boxOf(page, `${at} > :nth-child(2)`),
    ];
    expect(two.left - one.right, at).toBeGreaterThanOrEqual(16);
  }
});

test("the children of a card, a form and a list stand below each other with the gap between them", async ({
  page,
}) => {
  const between = async (above: string, below: string): Promise<number> =>
    (await boxOf(page, below)).top - (await boxOf(page, above)).bottom;
  expect(await between("#one", "#two")).toBe(24);
  expect(await between("#two", "#three")).toBe(24);
  expect(await between("#name", "#go")).toBe(24);
  expect(await between("#a", "#b")).toBe(40);
  await page.setViewportSize({ width: 400, height: 800 });
  expect(await between("#a", "#b")).toBe(8);
  const send = await boxOf(page, "#send");
  const go = await boxOf(page, "#go");
  expect([go.left, go.right < send.right]).toEqual([send.left, true]);
});

test("those of a card that says nothing of it stand on a line", async ({ page }) => {
  const [left, right] = [await boxOf(page, "#left"), await boxOf(page, "#right")];
  expect(right.top).toBe(left.top);
  expect(right.left).toBeGreaterThanOrEqual(left.right);
});

test("a text is aligned in the width it has", async ({ page }) => {
  for (const [at, within] of [
    ["#title", "#title"],
    ["#middle", "#lines"],
  ] as const) {
    expect(middle(await textOf(page, at)), at).toBeCloseTo(middle(await boxOf(page, within)), 0);
  }
  const sum = await boxOf(page, "#sum");
  expect((await textOf(page, "#sum")).right).toBeGreaterThan(sum.right - 4);
});
