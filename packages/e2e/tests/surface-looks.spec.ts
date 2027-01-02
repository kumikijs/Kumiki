// Where a modal, a drawer and a popover stand in the window, and what covers them. A headless DOM
// lays nothing out.

import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const app = (body: string, defs = ""): string => `slot up  : Bool = true
slot hit : Int  = 0
reducer hide on=ui.click(Hide) do= up := false
reducer show on=ui.click(Show) do= up := true
reducer mark on=ui.click(Under) do= hit := hit + 1
tile Hide  = button(text="hide", id="hide")
tile Show  = button(text="show", id="show")
tile Under = button(text="under", id="under")
${defs}
tile App = page(${body})
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

async function open(page: Page, source: string): Promise<void> {
  const report = await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

type Box = { left: number; top: number; right: number; bottom: number };

const boxOf = (page: Page, at: string): Promise<Box> =>
  page
    .locator(at)
    .first()
    .evaluate((el) => {
      const { left, top, right, bottom } = el.getBoundingClientRect();
      return { left, top, right, bottom };
    });

const styleOf = (page: Page, at: string, name: string): Promise<string> =>
  page
    .locator(at)
    .first()
    .evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), name);

/** The id of the closest element with one at each point of the window. */
const hits = (page: Page, points: readonly (readonly [x: number, y: number])[]) =>
  page.evaluate(
    (points) =>
      points.map(([x, y]) => document.elementFromPoint(x, y)?.closest("[id]")?.id ?? "none"),
    points,
  );

const PHONE = { width: 360, height: 640 };
const DESKTOP = { width: 1200, height: 900 };

test.describe("nothing in the page covers", () => {
  for (const kind of ["modal", "drawer"] as const) {
    test(`a ${kind}, whatever stacks there`, async ({ page }) => {
      await page.setViewportSize({ width: 800, height: 600 });
      await open(
        page,
        app(`box(text("bar")) {id: "bar", h: 600, w: 800, style: {position: "absolute", top: "0", left: "0", z-index: "50"}},
  ${kind}(text("in it"), open=up) {id: "it"},
  box(text("moved")) {id: "moved", h: 600, w: 800, style: {position: "absolute", top: "0", left: "0", transform: "translateX(0)", opacity: "0.9", z-index: "99"}}`),
      );
      const { left, top, right, bottom } = await boxOf(page, "#it");
      expect(
        await hits(page, [
          [left + 2, (top + bottom) / 2],
          [(left + right) / 2, (top + bottom) / 2],
          [790, 590],
        ]),
      ).toEqual(["it", "it", "it"]);
    });

    test(`a ${kind} in a tile that came in by a transition, which it is not held in`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 800, height: 600 });
      await open(
        page,
        app(
          `box(${kind}(text("in it"), open=up) {id: "it"}) {transition: "slide-up", transition-duration: "fast", h: 40, w: 200},
  box(${kind}(text("in it"), open=false) {id: "other"}) {motion: "turn"}`,
          `motion turn = {keyframes: {from: {rotate: 0}, to: {rotate: 360}}, duration: 4000, iteration: "infinite"}`,
        ),
      );
      await page.waitForTimeout(250);
      const { left, top, right, bottom } = await boxOf(page, "#it");
      if (kind === "modal") {
        expect((left + right) / 2).toBeCloseTo(400, 0);
        expect((top + bottom) / 2).toBeCloseTo(300, 0);
      } else expect([left, top, bottom]).toEqual([0, 0, 600]);
    });
  }

  test("the modal that opened last, wherever it is written", async ({ page }) => {
    await open(
      page,
      app(
        `modal(text("the later"), open=later) {id: "later", w: 300, h: 300},
  modal(Later, open=true) {id: "first", w: 300, h: 300}`,
        `slot later : Bool = false
reducer last on=ui.click(Later) do= later := true
tile Later = button(text="later", id="opener")`,
      ),
    );
    await page.click("#opener");
    const { left, top } = await boxOf(page, "#later");
    expect(await hits(page, [[left + 5, top + 5]])).toEqual(["later"]);
  });

  test("a popover, which opens over what stacks on the page and is cut off by nothing", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 800, height: 600 });
    await open(
      page,
      app(`box(
    box(text("menu"), popover(text("in it"), open=up, placement="bottom") {id: "it", w: 200, h: 100}) {h: 20, w: 60})
    {style: {overflow: "hidden", transform: "translateX(0)"}, h: 30, w: 100, id: "cut"},
  box(text("bar")) {id: "bar", h: 400, w: 800, style: {position: "absolute", top: "0", left: "0", z-index: "50"}}`),
    );
    const { left, top, right, bottom } = await boxOf(page, "#it");
    expect([right - left, bottom - top]).toEqual([200, 100]);
    expect(
      await hits(page, [
        [left + 3, top + 50],
        [right - 3, bottom - 3],
      ]),
    ).toEqual(["it", "it"]);
  });

  test("but a modal covers a popover of the page", async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 400 });
    await open(
      page,
      app(
        `box(text("menu"), popover(Ask, open=true, placement="bottom") {id: "menu", w: 300, h: 300}),
  modal(box(text("more"), popover(text("in the modal"), open=up, placement="bottom") {id: "inner"}), Done, open=asks) {id: "ask", w: 200, h: 200}`,
        `slot asks : Bool = false
reducer ask  on=ui.click(Ask)  do= asks := true
reducer done on=ui.click(Done) do= asks := false
tile Ask  = button(text="ask", id="ask-it")
tile Done = button(text="done", id="done")`,
      ),
    );
    const at = async (selector: string) => {
      const { left, top } = await boxOf(page, selector);
      return hits(page, [[left + 2, top + 2]]);
    };
    expect(await at("#menu")).toEqual(["menu"]);
    await page.click("#ask-it");
    expect(await hits(page, [[200, 110]])).toEqual(["ask"]);
    expect(await at("#inner")).toEqual(["inner"]);
    await page.keyboard.press("Tab");
    await page.click("#ask", { position: { x: 190, y: 190 } });
    await page.locator("#done").dispatchEvent("click");
    await expect(page.locator("#ask")).toBeHidden();
    expect(await at("#menu")).toEqual(["menu"]);
  });
});

test.describe("a modal", () => {
  for (const [name, size] of [
    ["a phone", PHONE],
    ["a desktop", DESKTOP],
  ] as const) {
    test(`has a padding, a radius and a width that fits ${name}`, async ({ page }) => {
      await page.setViewportSize(size);
      const words = "a rather long line of text ".repeat(20);
      await open(page, app(`modal(text("${words}"), open=up, title="Title") {id: "it"}`));
      const { left, top, right, bottom } = await boxOf(page, "#it");
      expect(left).toBeGreaterThanOrEqual(16);
      expect(size.width - right).toBeGreaterThanOrEqual(16);
      expect(right - left).toBeLessThanOrEqual(512);
      expect(left).toBeCloseTo(size.width - right, 0);
      expect(top).toBeCloseTo(size.height - bottom, 0);
      expect(Number.parseFloat(await styleOf(page, "#it", "padding-left"))).toBeGreaterThan(8);
      expect(Number.parseFloat(await styleOf(page, "#it", "border-radius"))).toBeGreaterThan(0);
      expect((await boxOf(page, "#it h2")).top - top).toBeCloseTo(24, 0);
    });
  }

  test("has the look its props give it, on a backdrop that covers the window", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 });
    await open(page, readFileSync(feature("111-a-dialog-with-a-look"), "utf8"));
    await page.click("#ask");
    const { left, right } = await boxOf(page, "#sure");
    expect([left, right]).toEqual([350, 650]);
    expect(await styleOf(page, "#sure", "background-color")).toBe("rgb(255, 238, 238)");
    expect(await styleOf(page, "#sure", "padding")).toBe("32px");
    expect(await styleOf(page, "#sure", "border-radius")).toBe("12px");
    expect(
      await hits(page, [
        [1, 1],
        [999, 699],
      ]),
    ).toEqual(["sure", "sure"]);
    await page.mouse.click(1, 1);
    await expect(page.locator("#sure")).toBeHidden();
  });

  test("stays in the middle where the page takes the margin off everything", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 });
    await open(page, app(`modal(text("in it"), open=up, w=300) {id: "it"}`));
    await page.addStyleTag({ content: "* { margin: 0 }" });
    const { left, top, right, bottom } = await boxOf(page, "#it");
    expect([left, right]).toEqual([350, 650]);
    expect(top).toBeCloseTo(700 - bottom, 0);
  });

  test("is hidden while it is closed, whichever display it is written with", async ({ page }) => {
    await open(
      page,
      app(
        `Show, modal(Hide, text("b"), open=up) {id: "it", style: {display: "grid", gap: "30px"}}`,
      ),
    );
    const [first, second] = [await boxOf(page, "#hide"), await boxOf(page, "#it span")];
    expect(second.top - first.bottom).toBe(30);
    await page.click("#hide");
    await expect(page.locator("#it")).toBeHidden();
    await page.click("#show");
    expect(await styleOf(page, "#it", "display")).toBe("grid");
  });
});

test.describe("a drawer", () => {
  for (const [name, size] of [
    ["a phone", PHONE],
    ["a desktop", DESKTOP],
  ] as const) {
    for (const side of ["left", "right"] as const) {
      test(`is as high as ${name} at the ${side}, and dims the rest`, async ({ page }) => {
        await page.setViewportSize(size);
        await open(
          page,
          app(
            `Under, drawer(Hide, text("Two"), open=up, side="${side}", title="Menu", onClose=hide) {id: "it"}`,
            `theme Dark = { colors: { bg: "#111111", fg: "#eeeeee", surface: "#222222" } }`,
          ).replace("caps   = []", "caps   = []\n    theme  = Dark"),
        );
        const { left, top, right, bottom } = await boxOf(page, "#it");
        expect([top, bottom]).toEqual([0, size.height]);
        expect(side === "left" ? left : size.width - right).toBe(0);
        expect(right - left).toBeGreaterThan(200);
        expect(size.width - (right - left)).toBeGreaterThan(40);
        expect(Number.parseFloat(await styleOf(page, "#it", "padding-left"))).toBeGreaterThan(8);
        expect(await styleOf(page, "#it", "background-color")).toBe("rgb(34, 34, 34)");
        expect(await styleOf(page, "#it", "color")).toBe("rgb(238, 238, 238)");

        const beside = side === "left" ? size.width - 5 : 5;
        await page.mouse.click(beside, size.height / 2);
        await expect(page.locator("#it")).toBeHidden();
      });
    }
  }

  test("holds the page where it is, and lets go of it as the tile leaves", async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 600 });
    await open(
      page,
      app(
        `box(text("high")) {h: 900}, Open, when(there, drawer(Hide, box(text("long")) {h: 1500}, open=up, onClose=leave) {id: "it"}), box(text("high")) {h: 900}`,
        `slot there : Bool = false
reducer come  on=ui.click(Open) do= there := true
reducer leave on=ui.click(Gone) do= there := false
tile Open = button(text="open", id="open")
tile Gone = button(text="gone")`,
      ),
    );
    await page.evaluate(() => window.scrollTo(0, 500));
    const at = (): Promise<number> => page.evaluate(() => window.scrollY);
    const { left } = await boxOf(page, "#open");
    await page.click("#open");
    const held = await at();
    await page.mouse.move(700, 300);
    await page.mouse.wheel(0, 300);
    await page.keyboard.press("PageDown");
    await page.waitForTimeout(100);
    expect(await at()).toBe(held);
    expect((await boxOf(page, "#open")).left).toBe(left);
    await page.mouse.move(100, 300);
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.locator("#it").evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

    await page.keyboard.press("Escape");
    await expect(page.locator("#it")).toHaveCount(0);
    expect(await at()).toBe(held);
    await page.mouse.wheel(0, 300);
    await expect.poll(at).toBeGreaterThan(held);
  });

  test("is as wide as its `w`", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await open(page, app(`drawer(text("One"), open=up, side="right") {id: "it", w: 500}`));
    const { left, right, top, bottom } = await boxOf(page, "#it");
    expect([left, right, top, bottom]).toEqual([700, 1200, 0, 900]);
  });
});

test.describe("a popover", () => {
  const menu = (placement: string, at: string): string =>
    app(
      `box(text("menu"), popover(text("a rather long text of a menu"), open=up, placement="${placement}", title="Menu") {id: "it"})
  {id: "anchor", w: 80, h: 30, style: {position: "absolute", ${at}}}`,
    );
  const inside = ({ left, top, right, bottom }: Box): boolean =>
    left >= 0 && top >= 0 && right <= 1000 && bottom <= 700;
  const overlap = (a: Box, b: Box): boolean =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  test.beforeEach(({ page }) => page.setViewportSize({ width: 1000, height: 700 }));

  for (const [corner, at] of [
    ["top left", 'top: "4px", left: "4px"'],
    ["top right", 'top: "4px", right: "4px"'],
    ["bottom left", 'bottom: "4px", left: "4px"'],
    ["bottom right", 'bottom: "4px", right: "4px"'],
  ] as const) {
    for (const placement of ["top", "bottom", "left", "right", "bottom-end"]) {
      test(`asked for at the ${placement} is in the window at its ${corner}`, async ({ page }) => {
        await open(page, menu(placement, at));
        const [it, anchor] = [await boxOf(page, "#it"), await boxOf(page, "#anchor")];
        expect(inside(it), JSON.stringify(it)).toBe(true);
        expect(overlap(it, anchor)).toBe(false);
        const [across, down] = await page.evaluate(() => {
          const { scrollWidth, scrollHeight } = document.documentElement;
          return [scrollWidth - window.innerWidth, scrollHeight - window.innerHeight];
        });
        expect([across, down]).toEqual([0, 0]);
      });
    }
  }

  const middle = 'top: "300px", left: "460px"';
  for (const [placement, sides] of [
    ["top", { bottom: "top", left: "left" }],
    ["top-end", { bottom: "top", right: "right" }],
    ["bottom", { top: "bottom", left: "left" }],
    ["bottom-end", { top: "bottom", right: "right" }],
    ["left", { right: "left", top: "top" }],
    ["left-end", { right: "left", bottom: "bottom" }],
    ["right", { left: "right", top: "top" }],
    ["right-end", { left: "right", bottom: "bottom" }],
  ] as const) {
    test(`lines up with its tile at ${placement}`, async ({ page }) => {
      await open(page, menu(placement, middle));
      const [it, anchor] = [await boxOf(page, "#it"), await boxOf(page, "#anchor")];
      for (const [own, other] of Object.entries(sides)) {
        expect(it[own as keyof Box], own).toBeCloseTo(anchor[other as keyof Box], 0);
      }
    });
  }

  test("is in the window where neither end of its tile leaves it the room", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await open(page, menu("bottom", 'top: "10px", left: "140px"'));
    await page.locator("#it").evaluate((el) => {
      el.style.width = "300px";
    });
    const [it, anchor] = [await boxOf(page, "#it"), await boxOf(page, "#anchor")];
    expect(it.left).toBeGreaterThanOrEqual(0);
    expect(it.right).toBeLessThanOrEqual(360);
    expect(it.top).toBeGreaterThanOrEqual(anchor.bottom);
  });
});
