import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader } from "@kumikijs/compiler/node";
import { type AppShape, renderToString } from "@kumikijs/runtime";
import { expect, type Page, test } from "@playwright/test";

type Look = { light: string; dark: string; turn: number };

const RED: Look = { light: "rgb(250, 200, 200)", dark: "rgb(90, 0, 0)", turn: 90 };
const BLUE: Look = { light: "rgb(200, 200, 250)", dark: "rgb(0, 0, 90)", turn: 270 };

/** Names its themes and its motion as every other such app does. */
const themed = ({ light, dark, turn }: Look): string => `
theme Light = {colors: {bg: "#ffffff", fg: "#222222", surface: "${light}"}, radius: {md: "${turn / 10}px"}}
theme Dark  = {colors: {bg: "${dark}", fg: "#ffffff", surface: "${dark}"}, radius: {md: "1px"}}
motion Spin = {keyframes: {from: {rotate: 0}, to: {rotate: ${turn}}}, duration: "slow", iteration: "infinite"}
slot themeName : Text = "Light"
reducer dark on=ui.click(Dark) do= themeName := "Dark"
tile Dark = button(text="Dark", onClick=dark, hover={bg: "surface"})
tile App = page(card(text("card"), id="card"), box(text("turning"), id="spin", motion="Spin"), Dark)
app A
    caps   = []
    routes = {"/" -> App}
    init   = []
    theme  = themeName
`;

const PLAIN = `
tile App = page(card(text("card"), id="card"), button(text="plain"))
app A
    caps   = []
    routes = {"/" -> App}
    init   = []
`;

function build(source: string, exportApp = false): string {
  const built = compile(source, {
    runtimeSpecifier: "",
    bundle: true,
    exportApp,
    readRuntimeBundle: nodeRuntimeBundleReader,
  });
  if (built.kind !== "ok") throw new Error(JSON.stringify(built.errors));
  return built.js.replaceAll(/<\/script/gi, "<\\/script");
}

type Mounting = { [app: string]: { mount: () => void; dispose: () => void } };
declare const apps: Mounting;

/** Where the apps of a page are, each in the element that has its name for an id. */
const PLACES = {
  "the document": (names: string[]) => names.map((name) => `<div id="${name}"></div>`).join(""),
  "one shadow root": (names: string[]) =>
    `<div><template shadowrootmode="open">${PLACES["the document"](names)}</template></div>`,
};

/**
 * Serves `body` with `sources` ready to be mounted, each a build of its own with its own copy of
 * the runtime.
 */
async function serve(page: Page, body: string, sources: Record<string, string>): Promise<void> {
  const scripts = Object.entries(sources).map(([name, source]) => {
    const mounts = build(source).replace(
      'mount(App, document.getElementById("root"), ',
      "const mountApp = (options) => mount(App, target, options); void (",
    );
    return `<script type="module">
const target = document.getElementById("${name}") ?? shadow.getElementById("${name}");
${mounts}
let open;
(globalThis.apps ??= {})["${name}"] = {
  mount: () => {
    const styleRoot = target.getRootNode();
    open = mountApp({ router: "memory", ...(styleRoot === document ? {} : { styleRoot }) });
  },
  dispose: () => open.dispose(),
};
</script>`;
  });
  await page.route("http://kumiki.local/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><body>${body}
<script>const shadow = document.querySelector("body > div").shadowRoot;</script>
${scripts.join("\n")}</body>`,
    }),
  );
  await page.goto("http://kumiki.local/");
  await expect.poll(() => page.evaluate(() => Object.keys(apps).length)).toBe(scripts.length);
}

const mount = (page: Page, name: string) => page.evaluate((app) => apps[app]?.mount(), name);
const dispose = (page: Page, name: string) => page.evaluate((app) => apps[app]?.dispose(), name);
const goDark = (page: Page, name: string) => page.locator(`#${name} button`).press("Enter");

/** How each element of the app is styled, and the animations that run in it, each since when. */
const lookOf = (page: Page, name: string) =>
  page.locator(`#${name}`).evaluate((root) => ({
    styles: [root, ...root.querySelectorAll("*")].map((el) => {
      const style = getComputedStyle(el);
      return ["background-color", "color", "border", "border-radius", "padding", "font", "opacity"]
        .map((property) => style.getPropertyValue(property))
        .join(" | ");
    }),
    running: root.getAnimations({ subtree: true }).map(({ playState, startTime, effect }) => ({
      playState,
      startTime,
      to: (effect as KeyframeEffect).getKeyframes().at(-1)?.transform,
    })),
  }));

const surfaceOf = (page: Page, name: string) =>
  page.locator(`#${name} #card`).evaluate((el) => getComputedStyle(el).backgroundColor);

for (const [where, place] of Object.entries(PLACES)) {
  test(`two apps in ${where} keep their themes and their motions apart`, async ({ page }) => {
    await serve(page, place(["a", "b"]), { a: themed(RED), b: themed(BLUE) });
    await mount(page, "a");
    await expect.poll(async () => (await lookOf(page, "a")).running[0]?.startTime).toBeTruthy();
    const alone = await lookOf(page, "a");
    expect(alone.running).toEqual([expect.objectContaining({ to: `rotate(${RED.turn}deg)` })]);

    await mount(page, "b");
    expect(await lookOf(page, "a")).toEqual(alone);
    expect((await lookOf(page, "b")).running).toHaveLength(1);
    expect((await lookOf(page, "b")).running[0]?.to).toBe(`rotate(${BLUE.turn}deg)`);
    expect([await surfaceOf(page, "a"), await surfaceOf(page, "b")]).toEqual([
      RED.light,
      BLUE.light,
    ]);

    await goDark(page, "a");
    await goDark(page, "b");
    expect([await surfaceOf(page, "a"), await surfaceOf(page, "b")]).toEqual([RED.dark, BLUE.dark]);
    await expect(page.locator("#b")).toHaveCSS("background-color", BLUE.dark);
    for (const name of ["a", "b"]) {
      expect((await lookOf(page, name)).running, name).toHaveLength(1);
    }

    const beside = await lookOf(page, "b");
    await dispose(page, "a");
    expect(await lookOf(page, "b")).toEqual(beside);
    await dispose(page, "b");
    const left = await page.evaluate(() =>
      [document, document.querySelector("body > div")?.shadowRoot].map(
        (root) => root?.querySelectorAll("style").length ?? 0,
      ),
    );
    expect(left).toEqual([0, 0]);
  });
}

test("a custom element shows the background of the app in it, and no more than it would by itself", async ({
  page,
}) => {
  await serve(
    page,
    `<div id="a"></div><my-widget id="b" hidden></my-widget><tab-panel id="c"></tab-panel>`,
    { a: themed(RED), b: themed(BLUE), c: themed(BLUE) },
  );
  await page.evaluate(() => {
    customElements.define(
      "tab-panel",
      class extends HTMLElement {
        constructor() {
          super();
          this.attachShadow({ mode: "open" }).innerHTML =
            "<style>:host { display: none } :host([active]) { display: flex }</style><slot></slot>";
        }
      },
    );
  });
  for (const name of ["a", "b", "c"]) await mount(page, name);
  const [widget, panel] = [page.locator("#b"), page.locator("#c")];
  await expect(widget).toBeHidden();
  await expect(panel).toBeHidden();
  await widget.evaluate((el) => el.removeAttribute("hidden"));
  await expect(widget).toHaveCSS("display", "block");
  await panel.evaluate((el) => el.setAttribute("active", ""));
  await expect(panel).toHaveCSS("display", "flex");
});

test("an app without a theme has the browser's look inside one with a theme", async ({ page }) => {
  await serve(page, PLACES["the document"](["plain", "a", "inner"]), {
    plain: PLAIN,
    a: themed(RED),
    inner: PLAIN,
  });
  await mount(page, "plain");
  const own = await lookOf(page, "plain");
  await mount(page, "a");
  await page.evaluate(() => {
    const inner = document.getElementById("inner") as HTMLElement;
    document.querySelector("#a #card")?.append(inner);
  });
  await mount(page, "inner");
  const button = (name: string) =>
    page
      .locator(`#${name} button`)
      .last()
      .evaluate((el) => {
        const { backgroundColor, border, borderRadius, padding } = getComputedStyle(el);
        return [backgroundColor, border, borderRadius, padding];
      });
  expect(await button("inner")).toEqual(await button("plain"));
  expect(await surfaceOf(page, "inner")).toBe("rgba(0, 0, 0, 0)");
  expect(await lookOf(page, "plain")).toEqual(own);
});

test("two apps served in one page each have their own theme until they are mounted", async ({
  page,
}) => {
  const served = async (look: Look): Promise<string> => {
    const module = `data:text/javascript,${encodeURIComponent(build(themed(look), true))}`;
    const { createApp } = (await import(module)) as { createApp: () => AppShape };
    return (await renderToString(createApp())).html;
  };
  const body = `<div id="a">${await served(RED)}</div><div id="b">${await served(BLUE)}</div>`;
  await serve(page, body, { a: themed(RED), b: themed(BLUE) });
  expect([await surfaceOf(page, "a"), await surfaceOf(page, "b")]).toEqual([RED.light, BLUE.light]);
});
