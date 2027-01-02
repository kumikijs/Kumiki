import { runOnPage } from "@kumikijs/e2e";
import { expect, type Page, test } from "@playwright/test";

const TILES = `
type Draft = {name: Text where len-gt(3)}
slot draft  : Draft = {name: "ab"}
slot pick   : Text = "b"
slot agreed : Bool = true
slot look   : Text = "First"
slot up     : Bool = false
reducer change on=ui.click(Change) do= look := "Second"
reducer send   on=ui.submit(Send)  do= pick := "a"
reducer show   on=ui.click(Show)   do= up := true
tile Show = button(text="show the surfaces", id="show")
tile Change = button(text="change the theme", id="change")
tile Send = form(input(bind=draft.name, aria-label="a name"), error(field=draft.name),
                 button(text="send", type="submit", id="send"))
tile App = page(
    Change, Show, Send,
    heading("a heading"), text("a text"), markdown("a *paragraph*"), code("let x = 1"),
    link(text="a link", to="/", id="link"), label("a label"),
    button(text="a ghost", variant="ghost"), button(text="waiting", loading=true),
    input(type="text", placeholder="a hint", aria-label="empty", id="hinted"),
    input(type="search", bind=pick, aria-label="search"),
    textarea(bind=pick, aria-label="notes"),
    select(options=[{label: "A", value: "a"}, {label: "B", value: "b"}], bind=pick, aria-label="one of"),
    check(bind=agreed, label="agreed"), switch(bind=agreed, aria-label="on"),
    editable(bind=pick, aria-label="editable"),
    card(heading("in a card"), text("card text"), link(text="card link", to="/")),
    fieldset(text("field"), legend="a legend"),
    details(text("more"), summary="a summary", open=true),
    list(list-item(text("an item"))),
    table(table-body(table-row(table-cell(text("a cell"))))),
    toast(text="a toast"),
    skeleton(id="skeleton"),
    modal(text("modal text"), link(text="modal link", to="/"), open=up, title="A modal", id="modal"),
    drawer(text("drawer text"), open=up, title="A drawer", id="drawer"),
    popover(text("popover text"), open=up, title="A popover", id="popover"))
`;

const app = (first: string, second: string): string => `
theme First  = {colors: ${first}}
theme Second = {colors: ${second}}
${TILES}
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
    theme  = look
`;

const DARK = '{bg: "#0a0a0a", fg: "#ffffff"}';
const LIGHT = '{bg: "#ffffff", fg: "#111111"}';

type Text = { of: string; contrast: number };

/** The contrast of each text on the page with what is painted behind it, the lowest first. */
const contrasts = (page: Page): Promise<Text[]> =>
  page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const paint = canvas.getContext("2d", { willReadFrequently: true })!;
    const over = (layers: { color: string; alpha: number }[]): number[] => {
      paint.globalAlpha = 1;
      paint.fillStyle = "#fff";
      paint.fillRect(0, 0, 1, 1);
      for (const { color, alpha } of layers) {
        paint.globalAlpha = alpha;
        paint.fillStyle = color;
        paint.fillRect(0, 0, 1, 1);
      }
      return [...paint.getImageData(0, 0, 1, 1).data];
    };
    const luminance = (rgb: number[]): number => {
      const [r = 0, g = 0, b = 0] = rgb.map((byte) => {
        const part = byte / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const behind = (el: Element): { color: string; alpha: number }[] => {
      const layers: { color: string; alpha: number }[] = [];
      for (let at: Element | null = el; at; at = at.parentElement) {
        layers.unshift({ color: getComputedStyle(at).backgroundColor, alpha: 1 });
      }
      return layers;
    };
    const found: Text[] = [];
    const measure = (el: Element, of: string, pseudo?: string): void => {
      const { color, opacity } = getComputedStyle(el, pseudo);
      const under = behind(el);
      const [a, b] = [
        luminance(over([...under, { color, alpha: Number(opacity) }])),
        luminance(over(under)),
      ];
      found.push({ of, contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) });
    };
    for (const el of document.querySelectorAll("#root *, dialog, dialog *")) {
      if (el.closest(":disabled")) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue?.trim());
      const name = `${el.closest("[data-kumiki-tile]")?.getAttribute("data-kumiki-tile")}: ${el.textContent}`;
      if (own || el.matches("input:not([type=checkbox]), textarea, select")) measure(el, name);
      if (el.matches("[placeholder]")) measure(el, `${name} placeholder`, "::placeholder");
    }
    return found.sort((a, b) => a.contrast - b.contrast);
  });

async function open(page: Page, first: string, second: string): Promise<void> {
  const report = await runOnPage(page, app(first, second), {
    steps: [
      { do: { click: "#send" }, expect: { noErrors: true } },
      { do: { click: "#show" }, expect: { noErrors: true, visible: ["modal text"] } },
    ],
  });
  expect(report.ok, JSON.stringify(report)).toBe(true);
}

const background = (page: Page, selector: string): Promise<string> =>
  page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor);

for (const [name, colors] of [
  ["a dark theme of a background and a text color", DARK],
  ["a dark theme with a surface", '{bg: "#0a0a0a", fg: "#ffffff", surface: "#2a2a2a"}'],
  ["a light theme of a background and a text color", LIGHT],
  ["a light theme with a surface", '{bg: "#ffffff", fg: "#111111", surface: "#e8e8e8"}'],
  ["a theme of middling colors", '{bg: "#767676", fg: "#ffffff"}'],
  ["a light theme of a grey text", '{bg: "#ffffff", fg: "#475569"}'],
  ["a theme whose colors are functions", '{bg: "oklch(0.2 0 0)", fg: "oklch(1 0 0)"}'],
] as const) {
  test(`every builtin's text reads on what is behind it, under ${name}`, async ({ page }) => {
    await open(page, colors, LIGHT);
    const all = await contrasts(page);
    expect(all.length).toBeGreaterThan(35);
    expect(all.filter(({ contrast }) => contrast < 4.5)).toEqual([]);
  });
}

const IN_A_BOX = /^(button|input|textarea|select|modal|drawer|popover):/;

for (const [name, colors] of [
  ["only a dark background", '{bg: "#0a0a0a"}'],
  ["only a light text", '{fg: "#ffffff"}'],
  ["only a dark surface", '{surface: "#0a0a0a"}'],
  ["a gradient and a light text", '{bg: "linear-gradient(#000, #222)", fg: "#ffffff"}'],
] as const) {
  test(`what has a background of its own is legible under a theme of ${name}`, async ({ page }) => {
    await open(page, colors, LIGHT);
    const boxed = (await contrasts(page)).filter(({ of }) => IN_A_BOX.test(of));
    expect(boxed.length).toBeGreaterThan(12);
    expect(boxed.filter(({ contrast }) => contrast < 4.5)).toEqual([]);
  });
}

for (const [name, colors] of [
  ["the page's background is transparent", '{bg: "transparent", fg: "#111111"}'],
  ["the page's background is a gradient", '{bg: "linear-gradient(#fff, #eee)", fg: "#111111"}'],
  ["the surface is glass", '{bg: "#0a0a0a", fg: "#ffffff", surface: "rgb(255 255 255 / 0.1)"}'],
  ["the surface is a gradient", '{bg: "#fff", fg: "#111", surface: "linear-gradient(#fff, #eee)"}'],
] as const) {
  test(`nothing shows through the panel of a surface where ${name}`, async ({ page }) => {
    await open(page, colors, LIGHT);
    for (const selector of ["#modal", "#drawer", "#popover"]) {
      expect(await background(page, selector), selector).toMatch(/^rgb\(/);
    }
  });
}

test("the browser draws its own part of a control for the theme it is under", async ({ page }) => {
  await open(page, LIGHT, DARK);
  const drawn = (selector: string): Promise<string> =>
    page.locator(selector).evaluate((el) => getComputedStyle(el).colorScheme);
  expect(await drawn("#hinted")).toBe("light");
  await page.locator("#change").dispatchEvent("click");
  await expect.poll(() => drawn("#hinted")).toBe("dark");
  expect(await drawn("body")).toBe("dark");
});

test("the panel of each surface, a select and a skeleton follow a switch of the theme", async ({
  page,
}) => {
  await open(page, LIGHT, DARK);
  const painted = ["#modal", "#drawer", "#popover", "select"];
  const skeleton = await background(page, "#skeleton");
  for (const selector of painted) {
    expect(await background(page, selector), selector).toBe("rgb(255, 255, 255)");
  }
  await page.locator("#change").dispatchEvent("click");
  for (const selector of painted) {
    await expect.poll(() => background(page, selector), selector).toBe("rgb(10, 10, 10)");
  }
  expect(await background(page, "#skeleton")).not.toBe(skeleton);
  expect((await contrasts(page)).filter(({ contrast }) => contrast < 4.5)).toEqual([]);
});
