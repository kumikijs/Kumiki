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
  border-radius: 1px; font-size: 33px; min-height: 50px; width: 90px;
  box-sizing: content-box }
[data-kumiki-variant="ghost"] { background: rgb(0, 255, 0); border-color: rgb(0, 0, 255) }
`;

/**
 * Serves `app` with `head` in the page before it, and `late` as a sheet that comes after it. With
 * `adoptStyles` the document adopts the styles of the app.
 */
async function open(
  page: Page,
  source: string,
  head: string,
  late = "",
  adoptStyles = false,
): Promise<void> {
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
<script>globalThis.__kumikiMount = { adoptStyles: ${adoptStyles} };</script>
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
  for (const [where, head, late, adopted] of [
    ["before the app", RULES, ""],
    ["after the app", "", RULES],
    ["in a layer of its own", `@layer reset, utilities; @layer utilities {${RULES}}`, ""],
    ["before the app, which the document adopts", RULES, "", true],
    [
      "in a layer after that of the app, which the document adopts",
      `@layer kumiki, utilities; @layer utilities {${RULES}}`,
      "",
      true,
    ],
  ] as const) {
    test(`with ${theme}, a class of a sheet ${where} restyles every tile`, async ({ page }) => {
      await open(page, app(named), head, late, adopted);
      for (const id of ["heading", "link", "button", "input", "textarea", "card"]) {
        expect(await styleOf(page, id, Object.keys(MINE)), id).toEqual(MINE);
      }
      expect(await styleOf(page, "spinner", ["width", "border-top-width"])).toEqual({
        width: "90px",
        "border-top-width": "3px",
      });
      expect(await styleOf(page, "popover", ["min-height", "width"])).toEqual({
        "min-height": "50px",
        width: "90px",
      });
      expect(await styleOf(page, "ghost", ["background-color", "border-top-color"])).toMatchObject({
        "background-color": "rgb(0, 255, 0)",
      });
    });

    test(`with ${theme}, a prop wins over a class of a sheet ${where}`, async ({ page }) => {
      await open(page, app(named), head, late, adopted);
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

for (const [name, reset] of [
  ["in a layer", "@layer base { *, ::before, ::after { margin: 0; padding: 0; border: 0 solid } }"],
  ["of every element", "* { margin: 0; padding: 0; border: 0; background: none }"],
  [
    "by name",
    "div, span, button, hr { margin: 0; padding: 0; border: 0; background: transparent }",
  ],
] as const) {
  test(`a spinner is seen on a page with a reset ${name}`, async ({ page }) => {
    await open(page, app(""), reset);
    const spinner = page.locator("#spinner");
    const seen = await spinner.evaluate((el) => {
      el.style.animation = "none";
      el.style.color = "rgb(255, 0, 0)";
      el.style.opacity = "1";
      el.style.fontSize = "80px";
      return getComputedStyle(el).width;
    });
    expect(seen).toBe("100px");
    const shot = `data:image/png;base64,${(await spinner.screenshot()).toString("base64")}`;
    const red = await page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
      pen.drawImage(image, 0, 0);
      const at = (x: number, y: number): boolean => {
        const [, green = 0] = pen.getImageData(x * image.width, y * image.height, 1, 1).data;
        return green < 100;
      };
      return {
        left: at(0.06, 0.5),
        top: at(0.5, 0.06),
        right: at(0.94, 0.5),
        middle: at(0.5, 0.5),
      };
    }, shot);
    expect(red).toEqual({ left: true, top: true, right: false, middle: false });
  });
}

test("a spinner turns while a motion plays, and after it", async ({ page }) => {
  await open(
    page,
    app("").replace(
      "\ntile App = page(",
      `
motion Rise = {keyframes: {from: {translate-y: 8}, to: {translate-y: 0}}, duration: 50}
tile App = page(
    spinner(id="rises", motion="Rise"),`,
    ),
    "",
  );
  const spinner = page.locator("#rises");
  await expect(spinner).toHaveCSS("animation-name", /^kumiki-motion-Rise-\w+, kumiki-spin$/);
  await page.waitForTimeout(100);
  const turned = (): Promise<string> => spinner.evaluate((el) => getComputedStyle(el).rotate);
  const before = await turned();
  await expect.poll(turned).not.toBe(before);
});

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
