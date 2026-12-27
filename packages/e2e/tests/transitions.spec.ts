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

/** The page `App` with the `slot`s, tiles and reducers of `defs`, and a button for each of `buttons`. */
const program = (children: string, defs: string, buttons: Record<string, string>): string =>
  [
    defs,
    ...Object.entries(buttons).flatMap(([name, does]) => [
      `tile ${name} = button(text="${name}")`,
      `reducer on${name} on=ui.click(${name}) do= ${does}`,
    ]),
    `tile App = column(row(${Object.keys(buttons).join(", ")}), ${children})`,
    'app A caps=[nav.push] routes={"/" -> App} init=[]',
  ].join("\n");

/** Presses the button and lets what the render starts run on. */
const press = (page: Page, name: string) => page.getByRole("button", { name }).click();

/** The opacity of the leaving tile, read while the page is held at that moment. */
const leavingOpacity = (page: Page) =>
  leaving(page).evaluate((el) => Number(getComputedStyle(el).opacity));

const SLOW = 'transition: "fade", transition-duration: "slow"';
const PULSE = `motion Pulse = {keyframes: {from: {scale: 1}, to: {scale: 1.2}}, duration: 200, iteration: "infinite", direction: "alternate"}`;

test("a tile with an endless motion under its transition leaves in the transition's time", async ({
  page,
}) => {
  await open(
    page,
    program(
      `when(shown, box(text("p")) {motion: "Pulse", ${SLOW}, id: "p"})`,
      `${PULSE}\nslot shown : Bool = true`,
      { Hide: "shown := false" },
    ),
  );
  await expect(page.locator("#p")).toHaveCSS("animation-name", "kumiki-motion-Pulse, kumiki-fade");
  await page.waitForTimeout(1200);
  await press(page, "Hide");
  await expect(leaving(page)).toHaveCount(1);
  await expect(leaving(page)).toHaveCount(0, { timeout: 1000 });
});

test("a spinner spins on under its transition", async ({ page }) => {
  await open(
    page,
    program(`when(shown, spinner() {${SLOW}, id: "s"})`, "slot shown : Bool = true", {
      Hide: "shown := false",
    }),
  );
  await expect(page.locator("#s")).toHaveCSS("animation-name", "kumiki-spin, kumiki-fade");
  await expect(page.locator("#s")).toHaveCSS("animation-iteration-count", "infinite, 1");
  await page.waitForTimeout(700);
  await press(page, "Hide");
  await expect(leaving(page)).toHaveCount(0, { timeout: 1000 });
});

for (const [name, children, defs] of [
  [
    "a row of a `for` that switches to another builtin",
    `list(for x in xs if wide then card(text(x)) {${SLOW}} else row(text(x)) {${SLOW}})`,
    "",
  ],
  [
    "a row of a `for` that switches between two of one builtin",
    `list(for x in xs if wide then card(text(x)) {${SLOW}} else card(text(x)) {${SLOW}})`,
    "",
  ],
  [
    "a tile whose own `if` switches between two builtins",
    `Panel() {${SLOW}}, text("end")`,
    `tile Panel = if wide then row(text("a")) else column(text("a"))`,
  ],
] as const) {
  test(`${name} plays out`, async ({ page }) => {
    await open(
      page,
      program(children, `slot wide : Bool = true\nslot xs : List(Text) = ["a"]\n${defs}`, {
        Switch: "wide := not wide",
      }),
    );
    await settle(page);
    await pressAndHold(page, "Switch", 100);
    await expect(leaving(page)).toHaveText("a");
    expect(await leavingOpacity(page)).toBeGreaterThan(0.5);
    await settle(page);
    await expect(page.getByText("a", { exact: true })).toHaveCount(1);
  });
}

test("a radio in a form that leaves unchecks none in what takes its place", async ({ page }) => {
  const radio = `radio(group="size", bind=size, value="s") {label: "Small"}`;
  await open(
    page,
    program(
      `if editing then form(${radio}) {${SLOW}} else row(${radio})`,
      `slot editing : Bool = true\nslot size : Text = "s"`,
      { Done: "editing := false" },
    ),
  );
  await settle(page);
  await pressAndHold(page, "Done", 100);
  await expect(page.locator("input[type=radio]:not([inert] *)")).toBeChecked();
  await expect(leaving(page).locator("input")).toBeChecked();
});

test("the only child of a container that comes back goes on from what it still showed", async ({
  page,
}) => {
  await open(
    page,
    program(`box(when(shown, text("only") {${SLOW}, id: "only"}))`, "slot shown : Bool = true", {
      Toggle: "shown := not shown",
    }),
  );
  await settle(page);
  await pressAndHold(page, "Toggle", 300);
  const opacity = await leavingOpacity(page);
  await pressAndHold(page, "Toggle");
  await expect(page.getByText("only")).toHaveCount(1);
  expect(await opacityOf(page, "#only")).toBeCloseTo(opacity, 1);
});

test("the page in a `route-outlet` leaves as its parent's route comes back", async ({ page }) => {
  await open(
    page,
    `reducer go on=ui.click(Go) do= emit navigate({path: "/settings/profile"})
reducer up on=ui.click(Up) do= emit navigate({path: "/settings"})
tile Go = button(text="Go")
tile Up = button(text="Up")
tile Home = page(Go)
tile Profile = page(text("profile")) {${SLOW}}
tile Shell = column(Up, box(route-outlet()) {id: "outlet"})
tile Settings
    sub-routes = {"/settings/profile" -> Profile}
    = Shell()
app A caps=[nav.push] routes={"/" -> Home, "/settings" -> Shell, "/settings/*" -> Settings} init=[]`,
  );
  await press(page, "Go");
  await expect(page.locator("#outlet")).toHaveText("profile");
  await settle(page);
  await pressAndHold(page, "Up", 100);
  await expect(leaving(page)).toHaveText("profile");
  await settle(page);
  await expect(page.locator("#outlet")).toBeEmpty();
});

test("a row moved in its list stays as it was drawn", async ({ page }) => {
  await open(
    page,
    program(
      `list(for x in xs list-item(text(x)) {${SLOW}}) {id: "rows"}`,
      `slot xs : List(Text) = ["a", "b", "c"]`,
      { Sort: 'xs := ["c", "a", "b"]' },
    ),
  );
  await settle(page);
  await pressAndHold(page, "Sort");
  const rows = page.locator("#rows > li");
  await expect(rows).toHaveText(["c", "a", "b"]);
  const shown = await rows.evaluateAll((all) => all.map((el) => getComputedStyle(el).opacity));
  expect(shown).toEqual(["1", "1", "1"]);
});

test("the layer under one that leaves takes its place at once", async ({ page }) => {
  await open(
    page,
    program(
      `overlay(when(shown, box(text("under")) {${SLOW}, h: 200}), box(text("main")) {id: "main"}) {id: "o"}`,
      "slot shown : Bool = true",
      { Hide: "shown := false" },
    ),
  );
  await settle(page);
  await pressAndHold(page, "Hide", 100);
  await expect(leaving(page)).toHaveText("under");
  const top = (selector: string) =>
    page.locator(selector).evaluate((el: HTMLElement) => el.offsetTop);
  expect(await top("#main")).toBe(0);
  await settle(page);
  expect(await top("#main")).toBe(0);
});

test("a tile drawn inline slides as a box does", async ({ page }) => {
  await open(
    page,
    program(
      `box(when(shown, text("t") {transition: "slide-up", transition-duration: "slow", id: "t"}))`,
      "slot shown : Bool = false",
      { Show: "shown := true" },
    ),
  );
  await pressAndHold(page, "Show");
  const top = () => page.locator("#t").evaluate((el) => el.getBoundingClientRect().top);
  const from = await top();
  await settle(page);
  expect(from - (await top())).toBeCloseTo(8, 0);
});

test("a page left for one with no transition is there once when it is back", async ({ page }) => {
  await open(
    page,
    `reducer go on=ui.click(Go) do= emit navigate({path: "/about"})
reducer back on=ui.click(Back) do= emit navigate({path: "/"})
tile Go = button(text="Go")
tile Back = button(text="Back")
tile Home = page(Go, text("home")) {${SLOW}, id: "home"}
tile About = page(Back, text("about"))
app A caps=[nav.push] routes={"/" -> Home, "/about" -> About} init=[]`,
  );
  await settle(page);
  await pressAndHold(page, "Go", 300);
  const opacity = await leavingOpacity(page);
  await pressAndHold(page, "Back");
  await expect(page.getByText("home")).toHaveCount(1);
  expect(await opacityOf(page, "#home")).toBeCloseTo(opacity, 1);
});

test("typing goes on in the control that takes the place of one that leaves", async ({ page }) => {
  await open(
    page,
    `slot long : Bool = false
slot typed : Text = ""
reducer on1 on=ui.input(Short) do= 
    typed := $event.value
    long := $event.value.length > 2
tile Short = input(value=typed, aria-label="Short")
tile Long = input(value=typed, aria-label="Long")
tile Page = column(if long then box(Long) else card(Short) {${SLOW}})
app A caps=[] routes={"/" -> Page} init=[]`,
  );
  await settle(page);
  await page.getByLabel("Short").focus();
  await page.keyboard.type("abc");
  await expect(leaving(page)).toHaveCount(1);
  await expect(page.getByLabel("Long")).toBeFocused();
  await expect(page.getByLabel("Long")).toHaveValue("abc");
});
