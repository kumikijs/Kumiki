import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader } from "@kumikijs/compiler/node";
import { expect, type Page, test } from "@playwright/test";

const TILES = `
tile App = page(
    heading("title", class="mine", id="heading"),
    link(text="somewhere", to="/", class="mine", id="link"),
    button(text="mine", class="mine", id="button"),
    button(text="ghost", variant="ghost", id="ghost"),
    input(type="text", aria-label="name", class="mine", id="input"),
    textarea(aria-label="notes", class="mine", id="textarea"),
    card(text("in a card"), class="mine", id="card"),
    card(text("in a card with props"), class="mine", id="propped", pad="sm", radius="sm"),
    spinner(class="mine", id="spinner"),
    box(text("under"), popover(text("over"), open=true, placement="bottom", class="mine", id="popover")))
`;

const app = (theme: string): string => `
theme Look = {colors: {bg: "#ffffff", fg: "#111111", surface: "#f0f0f0", primary: "#0000ff"}}
${TILES}
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
    ${theme}
`;

const RULES = `
.mine { background: rgb(255, 0, 0); color: rgb(0, 0, 255); padding: 20px; margin: 7px; border: 3px solid;
  border-radius: 1px; font-size: 33px; top: 5px; width: 90px;
  box-sizing: content-box }
[data-kumiki-variant="ghost"] { background: rgb(0, 255, 0); border-color: rgb(0, 0, 255) }
`;

/** Serves `app` with `head` in the page before it, and `late` as a sheet that comes after it. */
async function open(page: Page, source: string, head: string, late = ""): Promise<void> {
  const built = compile(source, {
    runtimeSpecifier: "",
    bundle: true,
    readRuntimeBundle: nodeRuntimeBundleReader,
  });
  if (built.kind !== "ok") throw new Error(JSON.stringify(built.errors));
  const js = built.js.replace(/<\/script/gi, "<\\/script");
  await page.route("http://kumiki.local/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><head><style>${head}</style></head><div id="root"></div>
<script type="module">${js}</script>`,
    }),
  );
  await page.goto("http://kumiki.local/");
  await expect(page.locator("#card")).toBeVisible();
  if (late) await page.addStyleTag({ content: late });
}

const styleOf = (page: Page, id: string, properties: string[]): Promise<Record<string, string>> =>
  page.locator(`#${id}`).evaluate((el, names) => {
    const computed = getComputedStyle(el);
    return Object.fromEntries(names.map((name) => [name, computed.getPropertyValue(name)]));
  }, properties);

const MINE = {
  "background-color": "rgb(255, 0, 0)",
  color: "rgb(0, 0, 255)",
  "padding-top": "20px",
  "margin-bottom": "7px",
  "border-top-width": "3px",
  "border-top-left-radius": "1px",
  "font-size": "33px",
  "box-sizing": "content-box",
};

for (const [theme, named] of [
  ["a theme", "theme = Look"],
  ["no theme", ""],
] as const) {
  for (const [where, head, late] of [
    ["before the app", RULES, ""],
    ["after the app", "", RULES],
    ["in a layer of its own", `@layer reset, utilities; @layer utilities {${RULES}}`, ""],
  ] as const) {
    test(`with ${theme}, a class of a sheet ${where} restyles every tile`, async ({ page }) => {
      await open(page, app(named), head, late);
      for (const id of ["heading", "link", "button", "input", "textarea", "card"]) {
        expect(await styleOf(page, id, Object.keys(MINE)), id).toEqual(MINE);
      }
      expect(await styleOf(page, "spinner", ["width", "border-top-width"])).toEqual({
        width: "90px",
        "border-top-width": "3px",
      });
      expect(await styleOf(page, "popover", ["top", "width"])).toEqual({
        top: "5px",
        width: "90px",
      });
      expect(await styleOf(page, "ghost", ["background-color", "border-top-color"])).toMatchObject({
        "background-color": "rgb(0, 255, 0)",
      });
    });

    test(`with ${theme}, a prop wins over a class of a sheet ${where}`, async ({ page }) => {
      await open(page, app(named), head, late);
      expect(
        await styleOf(page, "propped", ["padding-top", "border-top-left-radius", "color"]),
      ).toEqual({
        "padding-top": "8px",
        "border-top-left-radius": "4px",
        color: "rgb(0, 0, 255)",
      });
    });
  }
}

test("a page that says nothing gets the theme over the defaults", async ({ page }) => {
  await open(page, app("theme = Look"), "");
  expect(await styleOf(page, "card", ["background-color", "padding-top", "margin-bottom"])).toEqual(
    {
      "background-color": "rgb(240, 240, 240)",
      "padding-top": "16px",
      "margin-bottom": "12px",
    },
  );
  expect(await styleOf(page, "button", ["background-color", "color", "padding-left"])).toEqual({
    "background-color": "rgb(240, 240, 240)",
    color: "rgb(17, 17, 17)",
    "padding-left": "12px",
  });
  expect(await styleOf(page, "link", ["color"])).toEqual({ color: "rgb(0, 0, 255)" });
});
