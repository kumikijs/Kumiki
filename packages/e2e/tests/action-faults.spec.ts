import { readFileSync } from "node:fs";
import { type Action, runOnPage } from "@kumikijs/e2e";
import { regression } from "@kumikijs/examples";
import { expect, test } from "@playwright/test";

const SOURCE = `slot note : Text = ""
tile Box   = box(text("not a field")) {id: "box"}
tile Field = input(bind=note) {id: "field"}
tile App   = column(Box, Field, check(id="tick"), text("note: " + note))
app Fillable
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

test("fill names the element it found instead of writing an expando", async ({ page }) => {
  const report = await runOnPage(page, SOURCE, {
    steps: [{ do: { fill: "#box", value: "hello" } }],
  });
  expect(report.ok).toBe(false);
  expect(report.steps[0]?.actionError).toContain("#box matched <div>");
  expect(report.steps[0]?.actionError).toContain("holds no text to fill");
  // The app did nothing wrong, and said nothing.
  expect(report.steps[0]?.errors).toEqual([]);
  expect(report.steps[0]?.state.note).toBe("");
});

test("fill refuses a box, which is ticked and not typed in", async ({ page }) => {
  const report = await runOnPage(page, SOURCE, {
    steps: [{ do: { fill: "#tick", value: "hello" } }],
  });
  expect(report.steps[0]?.actionError).toContain(
    "#tick matched <input type=checkbox>, which holds no text to fill",
  );
});

test("fill still drives the control that does hold text", async ({ page }) => {
  const report = await runOnPage(page, SOURCE, {
    steps: [{ do: { fill: "#field", value: "hello" }, expect: { state: { note: "hello" } } }],
  });
  expect(report.steps[0]?.actionError).toBeUndefined();
  expect(report.ok).toBe(true);
});

test("a selector matching nothing fails the step off the error channel", async ({ page }) => {
  const report = await runOnPage(page, SOURCE, {
    steps: [
      { do: { click: "#typo" }, expect: { noErrors: true } },
      { do: { fill: "#typo", value: "x" } },
    ],
  });
  expect(report.ok).toBe(false);
  expect(report.steps[0]?.actionError).toBeTruthy();
  expect(report.steps[0]?.errors).toEqual([]);
  expect(report.steps[0]?.failures).toEqual([]);
  expect(report.steps[1]?.actionError).toBeTruthy();
  expect(report.steps[1]?.errors).toEqual([]);
});

// One test each, so a verb that waits out the test's own timeout is named rather than taking its
// neighbours down with it.
const UNMATCHED: Action[] = [
  { key: "#typo", value: "Enter" },
  { hover: "#typo" },
  { submit: "#typo" },
  { choose: "#typo", value: "x" },
  { setProperty: "#typo", property: "value", value: "x" },
];

for (const action of UNMATCHED) {
  test(`${Object.keys(action)[0]} on a selector matching nothing fails the step`, async ({
    page,
  }) => {
    const report = await runOnPage(page, SOURCE, { steps: [{ do: action }] });
    expect(report.ok).toBe(false);
    expect(report.steps[0]?.actionError).toContain("#typo");
    // Each waits as long as the element verbs do for a render to attach its element.
    expect(report.steps[0]?.actionError).toContain("Timeout 3000ms");
    expect(report.steps[0]?.errors).toEqual([]);
  });
}

const PRESS_SOURCE = `slot keys    : Text = ""
slot entered : Int  = 0
slot sent    : Int  = 0
slot note    : Text = ""
slot agreed  : Bool = false
reducer typed on=ui.key(Panel)   do= keys := keys + $el.key
reducer enter on=ui.hover(Under) do= entered := entered + 1
reducer send  on=ui.submit(Send) do= sent := sent + 1
tile Plain = box(text("no control in here")) {id: "plain"}
tile Panel = box(input(bind=note) {id: "note"}) {id: "panel"}
tile Agree = check(label="Agree", bind=agreed) {id: "agree"}
tile Under = box(text("under")) {id: "under"}
tile Send  = form(input(value="") {id: "in-form"})
tile App   = column(Plain, Panel, Agree, overlay(Under, box(text("over")) {id: "over"}), Send)
app Presses
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

test("a key on an element that takes no focus fails the step instead of going elsewhere", async ({
  page,
}) => {
  const report = await runOnPage(page, PRESS_SOURCE, {
    steps: [{ do: { focus: "#note" } }, { do: { key: "#plain", value: "a" } }],
  });
  expect(report.steps[1]?.actionError).toBe(
    'key #plain "a": #plain matched <div>, which takes no focus, so a key pressed on it reaches ' +
      "another element — key targets an element that takes focus",
  );
  expect(report.steps[1]?.state).toMatchObject({ keys: "", note: "" });
});

test("a key on a container reaches the control in it that holds focus", async ({ page }) => {
  const report = await runOnPage(page, PRESS_SOURCE, {
    steps: [
      { do: { focus: "#note" } },
      { do: { key: "#panel", value: "a" }, expect: { state: { keys: "a", note: "a" } } },
    ],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
});

test("a key on a <label> reaches the control it labels", async ({ page }) => {
  const report = await runOnPage(page, PRESS_SOURCE, {
    steps: [{ do: { key: "#agree", value: "Space" }, expect: { state: { agreed: true } } }],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
});

test("Enter pressed in a form's field submits the form", async ({ page }) => {
  const report = await runOnPage(page, PRESS_SOURCE, {
    steps: [{ do: { key: "#in-form", value: "Enter" }, expect: { state: { sent: 1 } } }],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
});

test("a key that types no character on the keyboard fails the step, naming it", async ({
  page,
}) => {
  const report = await runOnPage(page, PRESS_SOURCE, {
    steps: [{ do: { key: "#note", value: "é" } }],
  });
  expect(report.steps[0]?.actionError).toContain('Unknown key: "é"');
});

test("a key pressed with a modifier that fails lets the modifier go", async ({ page }) => {
  const report = await runOnPage(page, PRESS_SOURCE, {
    steps: [
      { do: { key: "#note", value: "ctrl+é" } },
      { do: { key: "#note", value: "k" }, expect: { state: { note: "k" } } },
    ],
  });
  expect(report.steps[0]?.actionError).toContain('Unknown key: "é"');
  expect(report.steps[1]?.failures).toEqual([]);
});

test("a hover on an element another one covers fails the step", async ({ page }) => {
  const report = await runOnPage(page, PRESS_SOURCE, {
    steps: [{ do: { hover: "#under" }, expect: { state: { entered: 0 } } }],
  });
  expect(report.ok).toBe(false);
  expect(report.steps[0]?.actionError).toContain("intercepts pointer events");
  expect(report.steps[0]?.failures).toEqual([]);
});

// What the example's browser fixture cannot hold: a step that fails without a refusal fails the
// fixture. `packages/tests/src/scenario-action-faults.test.ts` asserts the same two at the
// scenario tier.
const CHOOSE_SOURCE = readFileSync(regression("choose-option"), "utf8");

test("choose on anything that is no select fails the step, naming the element", async ({
  page,
}) => {
  const report = await runOnPage(page, CHOOSE_SOURCE, {
    steps: [{ do: { choose: "#box", value: "Ay" } }],
  });
  expect(report.ok).toBe(false);
  expect(report.steps[0]?.actionError).toBe(
    "#box matched <div>, which holds no options to choose — choose targets a select",
  );
  expect(report.steps[0]?.errors).toEqual([]);
});

test("choose on a select with no such option fails the step, naming the value", async ({
  page,
}) => {
  const report = await runOnPage(page, CHOOSE_SOURCE, {
    steps: [{ do: { choose: "#pick", value: "Zed" } }],
  });
  expect(report.ok).toBe(false);
  expect(report.steps[0]?.actionError).toBe('no option "Zed" in select #pick');
  expect(report.steps[0]?.errors).toEqual([]);
  expect(report.steps[0]?.state.pick).toBe("a");
});

test("choose fails when the options move between finding one and taking it", async ({ page }) => {
  // The rule reads `closest` on the option it found; moving that option to the end there stands
  // in for a re-render landing between the two calls the browser tier makes.
  await page.addInitScript(() => {
    const closest = Element.prototype.closest;
    HTMLOptionElement.prototype.closest = function (this: HTMLOptionElement, selectors: string) {
      this.parentElement?.append(this);
      return closest.call(this, selectors);
    };
  });
  const report = await runOnPage(page, CHOOSE_SOURCE, {
    steps: [{ do: { choose: "#pick", value: "Bee" } }],
  });
  expect(report.ok).toBe(false);
  expect(report.steps[0]?.actionError).toBe(
    'choose #pick="Bee": the options of select #pick changed under the step — option "Bee" had ' +
      `the value ${JSON.stringify('"b"')}, and the select took ${JSON.stringify('"c"')}`,
  );
  // The select did take an option: the step says so rather than leaving it unnoticed.
  expect(report.steps[0]?.state.pick).toBe("c");
});

const NAVIGATE_SOURCE = `tile Home  = text("the home page")
tile About = text("the about page")
app Pages
    caps   = []
    routes = {"/" -> Home, "/about" -> About, "/404" -> Home}
    init   = []
`;

const DISPATCH_SOURCE = `slot log : Text = ""
reducer addTodoItem on=ui.click(AddBtn)       do= log := log + "add;"
reducer scopedMiss  on=ui.click(AddBtn#other) do= log := log + "miss;"
tile AddBtn = button(text="add") {id: "add"}
tile App    = column(AddBtn, text("log: " + log))
app Dispatches
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

test("a dispatch naming no reducer fails the step, with the near-miss", async ({ page }) => {
  const report = await runOnPage(page, DISPATCH_SOURCE, {
    steps: [{ do: { dispatch: "addTodoIten" }, expect: { state: { log: "" } } }],
  });
  expect(report.ok).toBe(false);
  const fault = report.steps[0]?.actionError ?? "";
  expect(fault).toContain('no reducer named "addTodoIten"');
  expect(fault).toContain('did you mean "addTodoItem"');
  expect(report.steps[0]?.errors).toEqual([]);
});

test("a dispatch the id scope would drop fails rather than passing", async ({ page }) => {
  const report = await runOnPage(page, DISPATCH_SOURCE, {
    steps: [{ do: { dispatch: "scopedMiss" }, expect: { state: { log: "" } } }],
  });
  expect(report.ok).toBe(false);
  expect(report.steps[0]?.actionError).toContain("is scoped to #other");
});

test("a dispatch that can run still runs", async ({ page }) => {
  const report = await runOnPage(page, DISPATCH_SOURCE, {
    steps: [
      { do: { dispatch: "addTodoItem" }, expect: { state: { log: "add;" } } },
      {
        do: { dispatch: "scopedMiss", payload: { id: "other" } },
        expect: { state: { log: "add;miss;" } },
      },
    ],
  });
  expect(report.steps.flatMap((s) => [...s.errors, ...s.failures])).toEqual([]);
  expect(report.ok).toBe(true);
});

test("a selector no engine reads fails the step off the error channel", async ({ page }) => {
  const report = await runOnPage(page, SOURCE, { steps: [{ do: { click: "##bad" } }] });
  expect(report.ok).toBe(false);
  expect(report.steps[0]?.actionError).toContain("##bad");
  expect(report.steps[0]?.errors).toEqual([]);
});

test("a navigate out of the app fails the step off the error channel", async ({ page }) => {
  const report = await runOnPage(page, SOURCE, {
    steps: [{ do: { navigate: "https://example.com/" } }],
  });
  expect(report.ok).toBe(false);
  expect(report.steps[0]?.actionError).toContain("leaves the app");
  expect(report.steps[0]?.errors).toEqual([]);
});

test("a throw out of the app under a navigate is the app's error", async ({ page }) => {
  await page.addInitScript(() => {
    history.pushState = () => {
      throw new Error("the history is full");
    };
  });
  const report = await runOnPage(page, SOURCE, { steps: [{ do: { navigate: "/next" } }] });
  expect(report.ok).toBe(false);
  expect(report.steps[0]?.actionError).toBeUndefined();
  expect(report.steps[0]?.errors).toContain("navigate /next threw: the history is full");
});

test("a navigate to the app's own address, written in full, is a place in the app", async ({
  page,
}) => {
  const report = await runOnPage(page, NAVIGATE_SOURCE, {
    steps: [
      {
        do: { navigate: "http://kumiki.local/about" },
        expect: { domIncludes: ["the about page"] },
      },
    ],
  });
  expect(report.steps.map((s) => [s.actionError, s.errors, s.failures])).toEqual([
    [undefined, [], []],
  ]);
});

test("a page that goes away under the action is the browser's failure", async ({ page }) => {
  // Stands in for a navigation landing while the page is asked: the runner's first question for a
  // `{dispatch}` is the one that finds the page gone.
  const evaluate = page.evaluate.bind(page);
  page.evaluate = (async () => {
    page.evaluate = evaluate;
    throw new Error(
      "page.evaluate: Execution context was destroyed, most likely because of a navigation",
    );
  }) as typeof page.evaluate;
  const report = await runOnPage(page, DISPATCH_SOURCE, {
    steps: [{ do: { dispatch: "addTodoItem" } }],
  });
  expect(report.ok).toBe(false);
  expect(report.steps[0]?.driverError).toContain("Execution context was destroyed");
  expect(report.steps[0]?.actionError).toBeUndefined();
  expect(report.steps[0]?.errors).toEqual([]);
});

test("a page that is lost under the action fails that step, and ends the run", async ({ page }) => {
  await page.exposeFunction("closeThePage", () => page.close());
  await page.addInitScript(() => {
    // The dispatch never answers, so the page closes under it.
    history.pushState = () => {
      void (window as unknown as { closeThePage(): Promise<void> }).closeThePage();
      for (const until = Date.now() + 2000; Date.now() < until; );
    };
  });
  const report = await runOnPage(page, NAVIGATE_SOURCE, {
    steps: [
      { do: { wait: 0 }, expect: { domIncludes: ["the home page"] } },
      { label: "leave", do: { navigate: "/about" }, expect: { domIncludes: ["the about page"] } },
      { do: { navigate: "/" } },
    ],
  });
  expect(report.ok).toBe(false);
  expect(report.steps.map((s) => s.ok)).toEqual([true, false]);
  expect(report.steps[1]).toMatchObject({
    label: "leave",
    action: "navigate /about",
    failures: [],
  });
  expect(report.steps[1]?.driverError).toContain("has been closed");
});

test("a page that crashes under the action fails that step", async ({ page }) => {
  const evaluate = page.evaluate.bind(page);
  page.evaluate = (async (...args: Parameters<typeof evaluate>) => {
    page.evaluate = evaluate;
    await page.goto("chrome://crash").catch(() => {});
    return evaluate(...args);
  }) as typeof page.evaluate;
  const report = await runOnPage(page, NAVIGATE_SOURCE, {
    steps: [{ do: { navigate: "/about" } }],
  });
  expect(report.steps).toHaveLength(1);
  expect(report.steps[0]?.driverError).toContain("crashed");
});
