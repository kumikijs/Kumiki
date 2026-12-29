import { feature } from "@kumikijs/examples";
import { renderToString } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished } from "vitest";
import { find, freshRoot, mountFeature, mountSource, resizeWindow, styled } from "./helpers/dom.ts";
import { loadApp, loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

const NARROW = "158-responsive-breakpoints";

/** A grid with a `cols` map, under a theme that declares only `breakpoints`. */
const themed = (breakpoints: string, cols: string): string => `
theme T = {
    breakpoints: { ${breakpoints} }
}
tile App = column(grid(text("a"), text("b"), text("c"), text("d")) {cols: ${cols}, id: "it"})
app Resp
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
    theme  = T
`;

/** The property `css` of `selector` under `root`, in a window of each of `widths` in turn. */
const across = (root: ParentNode, selector: string, css: string, widths: number[]): string[] =>
  widths.map((width) => {
    resizeWindow(width);
    return styled(root, selector, css);
  });

const columns = async (source: string, widths: number[]): Promise<string[]> =>
  across((await mountSource(source)).root, "#it", "grid-template-columns", widths);

const repeat = (...counts: number[]): string[] => counts.map((n) => `repeat(${n}, 1fr)`);

/** What a server sends for an app, in the document, with no script of the app run. */
async function sent(html: string): Promise<HTMLElement> {
  const page = freshRoot();
  onTestFinished(() => page.remove());
  page.innerHTML = html;
  return page;
}

describe("a mounted app follows the window, with no render", () => {
  it("at the default breakpoints", async () => {
    const source = withApp(
      `tile App = grid(text("a")) {cols: {base: 1, sm: 2, md: 3, lg: 4, xl: 6}, id: "it"}`,
    );
    expect(await columns(source, [639, 640, 768, 1024, 1280, 300])).toEqual(
      repeat(1, 2, 3, 4, 6, 1),
    );
  });

  it("at those of its theme, a key it adds among them", async () => {
    const { root } = await mountFeature(NARROW);
    expect(across(root, "#tracks", "grid-template-columns", [499, 500, 900, 1800])).toEqual(
      repeat(1, 2, 4, 6),
    );
    expect(across(root, "#tracks", "grid-template-rows", [899, 900])).toEqual(["auto", "80px"]);
    expect(across(root, "#spaced", "gap", [499, 500])).toEqual(["8px", "24px"]);
  });

  it.each([
    { what: "a key it leaves out", md: '"500px"', at: 1100, cols: 4 },
    { what: "a bare number, which is px", md: "500", at: 600, cols: 3 },
    { what: "a width in rem among those in px", md: '"48rem"', at: 800, cols: 3 },
    { what: "a width in em among those in px", md: '"50em"', at: 799, cols: 2 },
    {
      what: "a width in rem that is past a wider one in px, as the reader's font is larger",
      font: "24px",
      md: '"48rem"',
      at: 1100,
      cols: 4,
    },
    { what: "what is no width", md: '{ x: "1px" }', at: 1100, cols: 4 },
  ])("at $what", async ({ font = "", md, at, cols }) => {
    document.documentElement.style.fontSize = font;
    onTestFinished(() => {
      document.documentElement.style.fontSize = "";
    });
    const source = themed(`md: ${md}`, "{base: 1, sm: 2, md: 3, lg: 4}");
    expect(await columns(source, [at])).toEqual(repeat(cols));
  });

  it("at those of the theme it switches to", async () => {
    const { root } = await mountSource(`
theme Early = { breakpoints: { md: "300px" } }
theme Late = { breakpoints: { md: "900px" } }
slot look : Text = "Early"
tile Switch = button(text="switch")
reducer turn on=ui.click(Switch) do= look := "Late"
tile App = column(Switch, grid(text("a")) {cols: {base: 1, md: 2}, id: "it"})
app Resp
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
    theme  = look
`);
    const at600 = () => across(root, "#it", "grid-template-columns", [600]);
    expect(at600()).toEqual(repeat(2));
    find(root, "button").click();
    expect(at600()).toEqual(repeat(1));
  });

  it("in the block of a state, which wins over what the tile has there", async () => {
    const { root } = await mountSource(
      withApp(`slot agreed : Bool = true
tile App = check(bind=agreed, label="Agree")
    {pad: {base: "sm", md: "md"}, checked: {pad: {md: "xl"}}, id: "it"}`),
    );
    expect(across(root, "[data-kumiki-tile=check]", "padding", [400, 800])).toEqual([
      "8px",
      "40px",
    ]);
  });

  it("over a class, as a prop of one value does", async () => {
    const sheet = document.createElement("style");
    sheet.textContent = ".wide { gap: 99px }";
    document.head.append(sheet);
    onTestFinished(() => sheet.remove());
    const { root } = await mountSource(
      withApp(`tile App = row(text("a")) {class: "wide", gap: {base: "sm", md: "lg"}, id: "it"}`),
    );
    expect(across(root, "#it", "gap", [400, 800])).toEqual(["8px", "24px"]);
  });

  it("under a longhand of a prop with one value, and a `style` entry", async () => {
    const { root } = await mountSource(
      withApp(`tile App = row(text("a"))
    {pad: {base: "sm", md: "lg"}, pad-x: "xl", style: {"padding-top": "1px"}, id: "it"}`),
    );
    expect(across(root, "#it", "padding", [400, 800])).toEqual(["1px 40px 8px", "1px 40px 24px"]);
  });
});

describe("a tile whose renderer writes a style of its own", () => {
  it.each([
    ["a fieldset", 'fieldset(text("a")) {pad: {md: "lg"}, id: "it"}', "padding", ["0px", "24px"]],
    [
      "a modal",
      'modal(text("a"), open=true, title="t") {align: {md: "end"}, id: "it"}',
      "align-items",
      ["safe center", "flex-end"],
    ],
  ])("has it where a map has no value: %s", async (_, tile, css, expected) => {
    const source = withApp(`tile App = column(${tile})`);
    expect(across((await mountSource(source)).root, "#it", css, [400, 800])).toEqual(expected);
    const { html } = await renderToString(await loadSource(source));
    expect(across(await sent(html), "#it", css, [400, 800])).toEqual(expected);
  });
});

describe("the rules of the page", () => {
  it("stay as many as they are while the values of a tile change", async () => {
    const { root } = await mountSource(
      withApp(`slot n : Int = 1
tile More = button(text="more")
reducer more on=ui.click(More) do= n := n + 1
tile App = column(
    More,
    row(text("a")) {w: n, pad: {base: n.show + "px", md: "lg"}, hidden: n > 9, id: "it"})`),
    );
    const count = () =>
      Array.from(document.styleSheets).reduce((sum, { cssRules }) => sum + cssRules.length, 0);
    const before = count();
    for (let i = 0; i < 8; i++) find(root, "button").click();
    expect(across(root, "#it", "padding", [400, 800])).toEqual(["9px", "24px"]);
    expect(styled(root, "#it", "width")).toBe("9px");
    expect(count()).toBe(before);
  });
});

describe("a tile that changes between a map and one value", () => {
  it("has the style of what it is given last, and the display it is drawn with", async () => {
    const { root } = await mountSource(
      withApp(`slot step : Int = 0
tile Next = button(text="next")
reducer next on=ui.click(Next) do= step := step + 1
fn gapAt(step: Int) = if step == 1 then {base: "md", md: "xl"} else "sm"
tile App = column(
    Next,
    row(text("a")) {gap: gapAt(step), hidden: step == 2, id: "it"})`),
    );
    const now = () => [
      ...across(root, "#it", "gap", [400, 800]),
      styled(root, "#it", "display"),
      find(root, "#it").hasAttribute("data-kumiki-style"),
    ];
    const next = () => find(root, "button").click();
    expect(now()).toEqual(["8px", "8px", "flex", false]);
    next();
    expect(now()).toEqual(["16px", "40px", "flex", true]);
    next();
    expect(now()).toEqual(["8px", "8px", "none", true]);
    next();
    expect(now()).toEqual(["8px", "8px", "flex", false]);
  });
});

describe("`hidden`", () => {
  const SHOWN_FROM_MD = withApp(
    `tile App = column(
    row(text("menu")) {hidden: {base: true, md: false}, id: "wide"},
    row(text("bar")) {hidden: {md: true}, id: "narrow"},
    row(text("never")) {hidden: true, id: "never"},
    row(text("always")) {hidden: false, id: "always"})`,
  );
  const EXPECTED = {
    wide: ["none", "flex"],
    narrow: ["flex", "none"],
    never: ["none", "none"],
    always: ["flex", "flex"],
  };
  const displays = (root: ParentNode) =>
    Object.fromEntries(
      Object.keys(EXPECTED).map((id) => [id, across(root, `#${id}`, "display", [400, 800])]),
    );

  it("shows a tile at some widths and not at others", async () => {
    expect(displays((await mountSource(SHOWN_FROM_MD)).root)).toEqual(EXPECTED);
  });

  it("does on a page from the server, before its script runs", async () => {
    const { html } = await renderToString(await loadSource(SHOWN_FROM_MD));
    expect(displays(await sent(html))).toEqual(EXPECTED);
  });

  it("takes away the layer that an overlay lays the tile in, which would cover the first child", async () => {
    const source = withApp(
      `tile App = overlay(text("under"), box(text("busy")) {hidden: {base: true, md: false}})`,
    );
    const layer = "[data-kumiki-tile=overlay-layer]";
    const expected = ["none", "flex"];
    const { root } = await mountSource(source);
    expect(across(root, layer, "display", [400, 800])).toEqual(expected);
    const { html } = await renderToString(await loadSource(source));
    expect(across(await sent(html), layer, "display", [400, 800])).toEqual(expected);
  });

  it("leaves a modal, which its `open` shows, as it is", async () => {
    const { root } = await mountSource(
      withApp(`tile Sheet = modal(text("a"), open=true, title="t")
tile App = column(Sheet {hidden: true})`),
    );
    expect(styled(root, "[data-kumiki-tile=modal]", "display")).toBe("flex");
  });
});

describe("a page from the server", () => {
  it("is laid out for its width before its script runs", async () => {
    const { html } = await renderToString(await loadApp(feature(NARROW)));
    const page = await sent(html);
    expect(across(page, "#tracks", "grid-template-columns", [499, 500, 900, 1800])).toEqual(
      repeat(1, 2, 4, 6),
    );
  });

  it("has nothing in its rules but the values of its style", async () => {
    const { html } = await renderToString(
      await loadSource(
        withApp(`slot tone : Text = "red } * { color: blue"
tile App = column(
    text("a") {color: {base: tone, md: "green"}, id: "it"},
    text("</style><i>") {bg: {base: "</style><i>", md: "green"}})`),
      ),
    );
    const page = await sent(html);
    expect(page.querySelector("i")).toBeNull();
    expect(html).not.toContain("color: blue");
    expect(across(page, "#it", "color", [800])).toEqual(["green"]);
  });
});
