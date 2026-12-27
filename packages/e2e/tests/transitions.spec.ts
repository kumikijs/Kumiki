import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const example = readFileSync(feature("458-transition-in-and-out"), "utf8");

async function open(page: Page, source: string): Promise<void> {
  const report = await runOnPage(page, source, {
    steps: [{ label: "mounted", expect: { noErrors: true } }],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
}

/** Lets every animation on the page run to its end. */
const settle = (page: Page) =>
  page.evaluate(async () => {
    for (const a of document.getAnimations()) a.play();
    await Promise.allSettled(document.getAnimations().map((a) => a.finished));
  });

/**
 * Presses the button and stops every animation the render leaves running, `at` milliseconds in, so
 * what is on the page at that moment stays to be looked at.
 */
const pressAndHold = (page: Page, text: string, at = 0) =>
  page.evaluate(
    ({ label, ms }) => {
      const button = [...document.querySelectorAll("button")].find((b) => b.textContent === label);
      button?.click();
      for (const a of document.getAnimations()) {
        if (a.playState !== "running") continue;
        const out = (a.effect as KeyframeEffect).target?.closest("[inert]");
        a.pause();
        a.currentTime = Number(a.currentTime) + (out ? -ms : ms);
      }
    },
    { label: text, ms: at },
  );

const leaving = (page: Page) => page.locator("[inert]");
const opacityOf = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => Number(getComputedStyle(el).opacity));

test.describe("on example 458", () => {
  test.beforeEach(async ({ page }) => {
    await open(page, example);
  });

  test("a control, an icon and a container each play in", async ({ page }) => {
    for (const [id, name] of [
      ["count", "kumiki-fade"],
      ["tick", "kumiki-slide-down"],
      ["notice", "kumiki-fade"],
    ]) {
      await expect(page.locator(`#${id}`)).toHaveCSS("animation-name", name as string);
    }
    await expect(page.locator("#count")).toHaveCSS("animation-duration", "0.6s");
  });

  test("what a `when` takes away fades out before it goes, out of reach meanwhile", async ({
    page,
  }) => {
    await settle(page);
    await pressAndHold(page, "Notice", 300);
    await expect(leaving(page)).toHaveCount(1);
    await expect(leaving(page)).toHaveAttribute("aria-hidden", "true");
    await expect(page.locator("#notice")).toHaveCount(0);
    const opacity = await leaving(page).evaluate((el) => Number(getComputedStyle(el).opacity));
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThan(1);

    await leaving(page)
      .getByText("Count", { exact: true })
      .click({ force: true, timeout: 1000 })
      .catch(() => {});
    await expect(page.locator("#clicks")).toHaveText("Clicks: 0");
    await expect(page.getByRole("button", { name: "Count" })).toHaveCount(0);

    await settle(page);
    await expect(page.getByText("Saved")).toHaveCount(0);
  });

  test("one that comes back while leaving is there once, and goes on from there", async ({
    page,
  }) => {
    await settle(page);
    await pressAndHold(page, "Notice", 300);
    const opacity = await leaving(page).evaluate((el) => Number(getComputedStyle(el).opacity));
    await pressAndHold(page, "Notice");
    await expect(page.getByText("Saved")).toHaveCount(1);
    await expect(leaving(page)).toHaveCount(0);
    expect(await opacityOf(page, "#notice")).toBeCloseTo(opacity, 1);
    await settle(page);
    expect(await opacityOf(page, "#notice")).toBe(1);
  });

  test("the arm a `match` leaves fades out over the one that takes its place", async ({ page }) => {
    await settle(page);
    const before = await page.locator("#overview").boundingBox();
    const below = await page.locator("#below").boundingBox();
    await pressAndHold(page, "Other tab");
    await expect(leaving(page)).toHaveText("Overview");
    expect(await leaving(page).boundingBox()).toEqual(before);
    expect(await page.locator("#history").boundingBox()).toEqual(before);
    expect(await page.locator("#below").boundingBox()).toEqual(below);
    await settle(page);
    await expect(leaving(page)).toHaveCount(0);
    await expect(page.locator("#panels")).toHaveText("History");
  });

  test("a row a `for` no longer has fades out where it stood", async ({ page }) => {
    await settle(page);
    const rows = page.locator("#rows > li");
    const second = await rows.nth(1).boundingBox();
    await pressAndHold(page, "Drop first");
    await expect(rows).toHaveText(["alpha", "beta", "gamma"]);
    await expect(leaving(page)).toHaveText("alpha");
    expect(await rows.nth(1).boundingBox()).toEqual(second);
    await settle(page);
    await expect(rows).toHaveText(["beta", "gamma"]);
  });

  test("a layer of an overlay leaves without the page under it being drawn again", async ({
    page,
  }) => {
    await pressAndHold(page, "Open dialog");
    await settle(page);
    await page.locator("#below").evaluate((el) => el.setAttribute("data-same", ""));
    await page.getByLabel("Name").fill("kumiki");
    await pressAndHold(page, "Close dialog", 100);
    await expect(leaving(page).locator("input")).toHaveValue("kumiki");
    await expect(page.locator("#below")).toHaveAttribute("data-same", "");
    // The page under it takes clicks at once.
    await page.getByRole("button", { name: "Count" }).click();
    await expect(page.locator("#clicks")).toHaveText("Clicks: 1");
    await settle(page);
    await expect(page.getByText("Rename")).toHaveCount(0);
  });

  test("reduced motion takes it out at once", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator("#notice")).toHaveCSS("animation-name", "none");
    await pressAndHold(page, "Notice");
    await expect(page.getByText("Saved")).toHaveCount(0);
  });
});

test("a tile of its own kind in the other branch of an `if` still leaves and comes in", async ({
  page,
}) => {
  await open(
    page,
    `slot first : Bool = true
reducer flip on=ui.click(Flip) do= first := not first
tile Flip = button(text="Flip")
tile Panel in=Text = box(text($1)) {transition: "fade", transition-duration: "slow", id: "panel"}
tile Page = column(Flip, if first then Panel("first") else Panel("second"))
app A caps=[] routes={"/" -> Page} init=[]`,
  );
  await settle(page);
  await pressAndHold(page, "Flip", 100);
  await expect(leaving(page)).toHaveText("first");
  await expect(page.locator("#panel")).toHaveText("second");
  expect(await opacityOf(page, "#panel")).toBeLessThan(0.5);
  // The first goes on from where it was, and the second leaves in its turn.
  await pressAndHold(page, "Flip");
  await expect(leaving(page)).toHaveText("second");
  await expect(page.locator("#panel")).toHaveText("first");
  expect(await opacityOf(page, "#panel")).toBeGreaterThan(0.5);
  await settle(page);
  await expect(page.locator("#panel")).toHaveCount(1);
});

test("a page with a transition leaves for the page of another route", async ({ page }) => {
  await open(
    page,
    `reducer go on=ui.click(Go) do= emit navigate({path: "/about"})
tile Go = button(text="Go")
tile Home = page(Go, text("home")) {transition: "fade", transition-duration: "slow", id: "home"}
tile About = page(text("about")) {transition: "fade", transition-duration: "slow", id: "about"}
app A caps=[nav.push] routes={"/" -> Home, "/about" -> About} init=[]`,
  );
  await settle(page);
  await pressAndHold(page, "Go", 100);
  await expect(leaving(page)).toContainText("home");
  await expect(page.locator("#about")).toBeVisible();
  await settle(page);
  await expect(page.getByText("home")).toHaveCount(0);
});

test("the last child of a container plays out, and one redrawn by a theme switch does too", async ({
  page,
}) => {
  await open(
    page,
    `theme Light = {colors: {surface: "#ffffff"}}
theme Dark = {colors: {surface: "#000000"}}
slot themeName : Text = "Light"
slot shown : Bool = true
reducer darken on=ui.click(Darken) do= themeName := "Dark"
reducer hide on=ui.click(Hide) do= shown := false
tile Darken = button(text="Darken")
tile Hide = button(text="Hide")
tile Page = column(Darken, Hide, box(when(shown, text("only") {transition: "fade", transition-duration: "slow", id: "only"})) {id: "holder"})
app A caps=[] routes={"/" -> Page} init=[] theme=themeName`,
  );
  await page.getByRole("button", { name: "Darken" }).click();
  await expect(page.locator("#only")).toHaveCSS("opacity", "1");
  await pressAndHold(page, "Hide", 300);
  await expect(leaving(page)).toHaveText("only");
  const opacity = await leaving(page).evaluate((el) => Number(getComputedStyle(el).opacity));
  expect(opacity).toBeGreaterThan(0);
  expect(opacity).toBeLessThan(1);
  await settle(page);
  await expect(page.locator("#holder")).toBeEmpty();
});

test("a form neither waits for a field that is leaving nor sends it", async ({ page }) => {
  await open(
    page,
    `type Age = Int where between(1, 120)
slot age : Age = 1
slot asks : Bool = true
slot sent : Int = 0
slot blurs : Int = 0
reducer hide on=ui.click(Hide) do= asks := false
reducer send on=ui.submit(Form) do= sent := sent + 1
reducer left on=ui.blur(AgeField) do= blurs := blurs + 1
tile Hide = button(text="Hide")
tile AgeField = input(bind=age, type="number", aria-label="Age") {transition: "fade", transition-duration: "slow"}
tile Form = form(when(asks, AgeField()), button(text="Send", type="submit"))
tile Page = column(Hide, Form, text("sent " + sent.show + ", left " + blurs.show) {id: "out"})
app A caps=[] routes={"/" -> Page} init=[]`,
  );
  await settle(page);
  await page.getByLabel("Age").fill("0");
  await pressAndHold(page, "Hide");
  await expect(leaving(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator("#out")).toHaveText("sent 1, left 0");
});

test("a dialog that is a `modal` plays out over the page, which can be used meanwhile", async ({
  page,
}) => {
  await open(
    page,
    `slot shown : Bool = true
slot n : Int = 0
reducer hide on=ui.click(Hide) do= shown := false
reducer count on=ui.click(Count) do= n := n + 1
tile Hide = button(text="Hide")
tile Count = button(text="Count")
tile Page = column(Count, text("n " + n.show) {id: "n"}, when(shown, modal(Hide, title="Sure?") {transition: "slide-up", transition-duration: "slow"}))
app A caps=[] routes={"/" -> Page} init=[]`,
  );
  await settle(page);
  await pressAndHold(page, "Hide", 100);
  await expect(leaving(page)).toContainText("Sure?");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Count" }).click();
  await expect(page.locator("#n")).toHaveText("n 1");
  await settle(page);
  await expect(page.getByText("Sure?")).toHaveCount(0);
});
