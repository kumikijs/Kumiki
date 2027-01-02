// What a visitor enters in a served page before its script arrives. The page is held to what a
// real browser tells of a control nobody has touched, and to a real caret.

import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader } from "@kumikijs/compiler/node";
import type { AppShape } from "@kumikijs/runtime";
import { renderToString } from "@kumikijs/runtime";
import { expect, type Page, test } from "@playwright/test";

const SOURCE = `type Size = Small | Large

slot draft  : Text = ""
slot note   : Text = "served"
slot agreed : Bool = false
slot loud   : Bool = true
slot size   : Size = Small
slot pick   : Text = "a"
slot plan   : Text = ""
slot level  : Int  = 5
slot memo   : Text = "memo"
slot code   : Text where len-lt(4) = "ab"
slot files  : Text = ""
slot sent   : Text = ""

reducer email on=ui.change(Email) do= sent := $event.value
reducer send  on=ui.submit(SignUp) do= sent := "sent " + sent
reducer chose on=ui.change(Upload) do= files := match $event.files.head with | Some(f) -> f.name | None -> ""

tile Upload = input(type="file", id="upload", aria-label="Upload")
tile Email  = input(type="email", id="email", aria-label="Email")
tile SignUp = form(Email)
tile Held   = text(draft + "|" + note + "|" + agreed.show + "|" + loud.show + "|" + size.show + "|" + pick + "|" + level.show + "|" + memo + "|" + code + "|" + files) {id: "held"}
tile App = column(
    input(bind=draft, id="draft", aria-label="Draft"),
    textarea(bind=note, id="note", aria-label="Note"),
    check(bind=agreed, label="Agreed"),
    switch(bind=loud, aria-label="Loud"),
    radio(bind=size, value=Small, label="Small"),
    radio(bind=size, value=Large, label="Large"),
    select(bind=pick, options=[{label: "A", value: "a"}, {label: "B", value: "b"}], id="pick", aria-label="Pick"),
    select(bind=plan, options=[{label: "Free", value: "free"}, {label: "Pro", value: "pro"}], id="plan", aria-label="Plan"),
    text("plan " + plan) {id: "planned"},
    slider(bind=level, min=0, max=10, id="level", aria-label="Level"),
    editable(bind=memo, id="memo", aria-label="Memo"),
    input(bind=code, id="code", aria-label="Code"),
    input(id="loose", aria-label="Loose"),
    Upload,
    SignUp,
    text(sent) {id: "sent"},
    Held)
app Served
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const UNTOUCHED = "|served|false|true|Small|a|5|memo|ab|";

function script(options: { exportApp?: boolean }): string {
  const compiled = compile(SOURCE, {
    ...options,
    runtimeSpecifier: "",
    bundle: true,
    readRuntimeBundle: nodeRuntimeBundleReader,
  });
  if (compiled.kind !== "ok") throw new Error(compiled.errors.map((e) => e.message).join("\n"));
  return compiled.js;
}

/** Opens the page the server renders, and answers what lets its script arrive, on each visit. */
async function openServed(page: Page): Promise<() => Promise<void>> {
  const module = (await import(
    `data:text/javascript,${encodeURIComponent(script({ exportApp: true }))}`
  )) as { createApp: () => AppShape };
  const { html, snapshot } = await renderToString(module.createApp());
  const seam = JSON.stringify({
    hydrate: true,
    ssrSnapshot: snapshot.slots,
    bootstrapEpisode: snapshot.bootstrap,
    enteredEpisodes: snapshot.entered,
  }).replaceAll("<", "\\u003c");
  let arrive = (): void => {};
  let arrived: Promise<void> | undefined;
  await page.route("http://kumiki.local/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/") {
      arrived = new Promise((resolve) => {
        arrive = resolve;
      });
      await route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><meta charset="utf-8"><title>Served</title><div id="root">${html}</div><script>globalThis.__kumikiMount = ${seam}</script><script type="module" async src="/app.js"></script>`,
      });
    } else if (pathname === "/app.js") {
      await arrived;
      await route.fulfill({ contentType: "text/javascript", body: script({}) });
    } else await route.fulfill({ status: 404, body: "" });
  });
  // The document is not done loading while its script is on the way.
  await page.goto("http://kumiki.local/", { waitUntil: "commit" });
  return async () => {
    const root = await page.locator("#held").elementHandle();
    arrive();
    await page.waitForFunction((el) => !el?.isConnected, root);
  };
}

const held = (page: Page) => page.locator("#held");

test("text typed before the script arrives is kept, and typing goes on where it was", async ({
  page,
}) => {
  const arrive = await openServed(page);
  await page.locator("#draft").click();
  await page.keyboard.type("hello wor");
  await page.keyboard.press("ArrowLeft");
  await arrive();
  await expect(page.locator("#draft")).toBeFocused();
  await expect(held(page)).toHaveText(`hello wor${UNTOUCHED}`);
  await page.keyboard.type("--");
  await expect(page.locator("#draft")).toHaveValue("hello wo--r");
  await expect(held(page)).toHaveText(`hello wo--r${UNTOUCHED}`);
});

test("a select whose value is none of its options is blank before the script arrives and after", async ({
  page,
}) => {
  const plan = page.locator("#plan");
  const shown = () =>
    plan.evaluate((el) => (el as HTMLSelectElement).selectedOptions[0]?.label ?? "");
  const arrive = await openServed(page);
  expect(await shown()).toBe("");
  await arrive();
  expect(await shown()).toBe("");
  await plan.selectOption({ label: "Free" });
  await expect(page.locator("#planned")).toHaveText("plan free");
});

test("the first option of a blank select, chosen before the script arrives, is kept", async ({
  page,
}) => {
  const arrive = await openServed(page);
  await page.locator("#plan").selectOption({ label: "Free" });
  await arrive();
  await expect(page.locator("#planned")).toHaveText("plan free");
});

test("text typed in an editable is kept with its caret", async ({ page }) => {
  const arrive = await openServed(page);
  await page.locator("#memo").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" writ");
  await arrive();
  await page.keyboard.type("ten");
  await expect(page.locator("#memo")).toHaveText("memo written");
  await expect(held(page)).toContainText("|memo written|");
});

test("every other control keeps what the visitor made of it", async ({ page }) => {
  const arrive = await openServed(page);
  await page.locator("#note").fill("served\nand more");
  await page.getByLabel("Agreed").check();
  await page.locator('[data-kumiki-tile="switch"] input').uncheck();
  await page.getByLabel("Large").check();
  await page.locator("#pick").selectOption({ label: "B" });
  await page.locator("#level").fill("7");
  await page.locator("#loose").fill("loose");
  await page
    .locator("#upload")
    .setInputFiles({ name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("a") });
  await arrive();
  await expect(held(page)).toHaveText("|served and more|true|false|Large|b|7|memo|ab|a.txt");
  await expect(page.locator("#note")).toHaveValue("served\nand more");
  await expect(page.getByLabel("Agreed")).toBeChecked();
  await expect(page.locator('[data-kumiki-tile="switch"] input')).not.toBeChecked();
  await expect(page.getByLabel("Large")).toBeChecked();
  await expect(page.getByLabel("Small")).not.toBeChecked();
  await expect(page.locator("#pick")).toHaveValue('"b"');
  await expect(page.locator("#level")).toHaveValue("7");
  await expect(page.locator("#loose")).toHaveValue("loose");
});

test("text the slot refuses is not written to it", async ({ page }) => {
  const arrive = await openServed(page);
  await page.locator("#code").fill("abcdef");
  await arrive();
  await expect(held(page)).toHaveText(UNTOUCHED);
});

test("a page nobody touched starts as it was served", async ({ page }) => {
  const arrive = await openServed(page);
  await arrive();
  await expect(held(page)).toHaveText(UNTOUCHED);
});

test("the lines typed in an editable are kept", async ({ page }) => {
  const arrive = await openServed(page);
  await page.locator("#memo").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("next li");
  await arrive();
  await page.keyboard.type("ne");
  await expect(page.locator("#memo")).toHaveText("memo\nnext line", { useInnerText: true });
});

test("of two radios chosen one after the other, the last is kept", async ({ page }) => {
  const arrive = await openServed(page);
  await page.getByLabel("Large").check();
  await page.getByLabel("Small").check();
  await arrive();
  await expect(held(page)).toHaveText(UNTOUCHED);
  await expect(page.getByLabel("Small")).toBeChecked();
});

test("Enter submits what was typed before the script arrived", async ({ page }) => {
  const arrive = await openServed(page);
  await page.locator("#email").click();
  await page.keyboard.type("me@x.io");
  await arrive();
  await page.keyboard.press("Enter");
  await expect(page.locator("#sent")).toHaveText("sent me@x.io");
});

test("what a browser puts back as the visitor comes back is no entry", async ({ page }) => {
  const arrive = await openServed(page);
  await arrive();
  await page.locator("#draft").fill("left behind");
  await page.getByLabel("Agreed").check();
  await page.goto("http://kumiki.local/elsewhere");
  await page.goBack({ waitUntil: "domcontentloaded" });
  await expect(page.locator("#draft")).toHaveValue("");
  await arrive();
  await expect(held(page)).toHaveText(UNTOUCHED);
  await expect(page.getByLabel("Agreed")).not.toBeChecked();
});
