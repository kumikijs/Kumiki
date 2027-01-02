// What a browser puts in the controls of a page its user comes back to. It sends no event for it,
// so a control and its slot would tell two stories.

import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader } from "@kumikijs/compiler/node";
import { expect, type Page, test } from "@playwright/test";

const source = (ids: { radio: string; fill: string }) => `type Size = Small | Large

slot draft  : Text = ""
slot code   : Text where len-lt(4) = "ab"
slot note   : Text = "start"
slot agreed : Bool = false
slot loud   : Bool = true
slot size   : Size = Small
slot pick   : Text = "a"
slot level  : Int  = 5

tile Held = text(draft + "|" + code + "|" + note + "|" + agreed.show + "|" + loud.show + "|" + size.show + "|" + pick + "|" + level.show) {id: "held"}
tile App = column(
    input(bind=draft, id="draft", aria-label="Draft"${ids.fill}),
    input(bind=code, id="code", aria-label="Code"${ids.fill}),
    textarea(bind=note, id="note", aria-label="Note"${ids.fill}),
    check(bind=agreed, label="Agreed", id="agreed"${ids.fill}),
    switch(bind=loud, aria-label="Loud", id="loud"${ids.fill}),
    radio(bind=size, value=Small, label="Small", id="small"${ids.radio}),
    radio(bind=size, value=Large, label="Large", id="large"${ids.radio}),
    select(bind=pick, options=[{label: "A", value: "a"}, {label: "B", value: "b"}], id="pick", aria-label="Pick"${ids.fill}),
    slider(bind=level, min=0, max=10, id="level", aria-label="Level"${ids.fill}),
    Held)
app Back
    caps   = []
    routes = {"/" -> App}
    init   = []
`;

async function open(page: Page, program: string): Promise<void> {
  const compiled = compile(program, {
    runtimeSpecifier: "",
    bundle: true,
    readRuntimeBundle: nodeRuntimeBundleReader,
  });
  if (compiled.kind !== "ok") throw new Error(compiled.errors.map((e) => e.message).join("\n"));
  await page.route("http://*.local/**", (route) => {
    const { hostname, pathname } = new URL(route.request().url());
    return pathname === "/app.js"
      ? route.fulfill({ contentType: "text/javascript", body: compiled.js })
      : route.fulfill({
          contentType: "text/html",
          body:
            hostname === "kumiki.local"
              ? '<!doctype html><div id="root"></div><script type="module" src="/app.js"></script>'
              : "elsewhere",
        });
  });
  await page.goto("http://kumiki.local/");
}

/** What each control shows, in the order the program shows the slots. */
const shown = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const field = (id: string) => document.getElementById(id) as HTMLInputElement;
    const pick = document.getElementById("pick") as HTMLSelectElement;
    return [
      ...["draft", "code", "note"].map((id) => field(id).value),
      field("agreed").checked,
      field("loud").checked,
      field("small").checked ? "Small" : "Large",
      pick.selectedOptions[0]?.label.toLowerCase(),
      field("level").value,
    ].join("|");
  });

for (const [what, ids] of [
  ["controls the program names nothing of", { radio: "", fill: "" }],
  [
    "a group, and controls the browser may fill in",
    { radio: ', group="g"', fill: ', auto-complete="on"' },
  ],
] as const) {
  test(`coming back shows what the slots hold: ${what}`, async ({ page }) => {
    await open(page, source(ids));
    await page.locator("#draft").fill("abc");
    await page.locator("#code").fill("too long");
    await page.locator("#note").fill("more");
    await page.locator("#agreed").check();
    await page.locator("#loud").uncheck();
    await page.locator("#large").check();
    await page.locator("#pick").selectOption({ label: "B" });
    await page.locator("#level").fill("7");
    await expect(page.locator("#held")).toHaveText("abc|ab|more|true|false|Large|b|7");
    await page.goto("http://other.local/");
    await page.goBack();
    await expect(page.locator("#held")).toHaveText("|ab|start|false|true|Small|a|5");
    await page.waitForFunction(() => document.readyState === "complete");
    expect(await shown(page)).toBe("|ab|start|false|true|Small|a|5");
    // And goes on from there.
    await page.locator("#draft").fill("again");
    await expect(page.locator("#held")).toHaveText("again|ab|start|false|true|Small|a|5");
  });
}

test("what the program lets the browser fill in stays in the markup", async ({ page }) => {
  await open(page, source({ radio: "", fill: ', auto-complete="on"' }));
  await page.goto("http://other.local/");
  await page.goBack();
  await expect(page.locator("#draft")).toHaveAttribute("autocomplete", "on");
  await expect(page.locator("#pick")).toHaveAttribute("autocomplete", "on");
});
