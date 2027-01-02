import { BUILTIN_PROP_ROWS, type BuiltinPropType } from "@kumikijs/compiler";
import { type AppShape, mount, renderToString } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { click, withRoot } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";

/** The arguments a tile is drawn with, by name, a content one that is no prop first. */
const ARGS: Record<string, readonly string[]> = {
  text: ['"t"'],
  heading: ['"t"'],
  code: ['"t"'],
  markdown: ['"t"'],
  label: ['"t"'],
  link: ['"t"', 'to="/{id}"'],
  editable: ["bind=draft"],
  button: ['text="t"'],
  select: ['options=[{label: "One", value: "one"}, {label: "Two", value: "two"}]'],
  image: ['src="/a.png"'],
  video: ['src="/a.mp4"'],
  icon: ['name="check"'],
  error: ["field=strict"],
  tooltip: ['text("t")'],
  overlay: ['text("t")', 'text("u")'],
  details: ['summary="s"'],
  slider: ["value=50"],
  "table-cell": ['text("t")'],
};

/** What a prop is written as, where the value its type stands for would not show that it is read. */
const VALUES: Record<string, string> = {
  direction: '"horizontal"',
  orientation: '"vertical"',
  placement: '"top"',
  side: '"right"',
  open: "false",
  focus: '{color: "red"}',
  checked: '{color: "red"}',
  options: '[{label: "Three", value: "three"}]',
  width: "10",
  height: "10",
  cols: "2",
  rows: "2",
  gap: "12",
  "gap-x": "12",
  "gap-y": "12",
  colspan: "2",
  rowspan: "2",
  "max-height": "120",
  "button.type": '"submit"',
  "details.open": "true",
  "error.field": "unbound",
  "error.when": '"always"',
  "image.loading": '"lazy"',
  "input.accept": '"image/*", type="file"',
  "input.multiple": 'true, type="file"',
  "input.type": '"email"',
  "overlay.align": '"top"',
  "toast.kind": '"warn"',
  "link.prefetch": "flip",
  "link.prefetch-args": '{"id": "1"}',
  "link.params": '{"id": "1"}',
  "link.query": '{"page": "2"}',
  "progress.value": "0.5",
  "select.value": '"two"',
  "skeleton.kind": '"circle"',
  "slider.max": "50",
  "slider.value": "10",
};

const BY_TYPE: Record<BuiltinPropType, string> = {
  Bool: "true",
  ResponsiveBool: "true",
  Text: '"x"',
  ResponsiveText: '"center"',
  TextMap: '{"x": "1"}',
  KeyedTexts: '{"x": ["1", "2"]}',
  Float: "2",
  Tracks: "2",
  Options: "[]",
  Style: '{color: "red"}',
  Element: '"section"',
};

/** The props that change nothing that is drawn: a prefetch runs a reducer as the link is seen. */
const NOT_DRAWN = new Set(["link.prefetch", "link.prefetch-args"]);

/** What the client adds by itself: the blocks of a state, and the focus a control takes. */
const NOT_SERVED = new Set(["focus", "checked", "auto-focus"]);

/** The content where it is positional alone, so that `text=` is an error. */
const LEFT_OUT = new Set(["text.text", "heading.text", "code.text", "markdown.text"]);

type Row = { props: readonly string[]; type?: BuiltinPropType; tiles: readonly string[] };
const ROWS: readonly Row[] = BUILTIN_PROP_ROWS;

const PROPS = ROWS.flatMap(({ props, type, tiles }) =>
  tiles.flatMap((tile) =>
    props
      .filter((prop) => !LEFT_OUT.has(`${tile}.${prop}`))
      .map((prop) => {
        const value = VALUES[`${tile}.${prop}`] ?? VALUES[prop] ?? BY_TYPE[type ?? "Text"];
        return [tile, prop, value] as const;
      }),
  ),
);
const isDrawn = ([tile, prop]: (typeof PROPS)[number]) => !NOT_DRAWN.has(`${tile}.${prop}`);

/**
 * `tile` drawn with its arguments, and with `prop` too while `told`. What `prop` stands in for is not
 * written beside it: the argument of its name, and the content where it is the `text`.
 */
function source(tile: string, prop: string, value: string, on: boolean): string {
  const given = ARGS[tile] ?? [];
  const beside = given.filter((arg) => {
    const name = /^([a-z-]+)=/.exec(arg)?.[1];
    return name !== prop && !(prop === "text" && (name === undefined || name === "bind"));
  });
  return `
slot draft : Text = "d"
slot strict : Text where email = "o"
slot unbound : Text where nonempty = ""
slot told : Bool = ${on}
reducer flip on=ui.click(Flip) do= told := not told
tile Flip = button(text="flip")
tile Drawn = if told then ${tile}(${[...beside, `${prop}=${value}`].join(", ")})
             else ${tile}(${given.join(", ")})
tile App = box(Flip, input(bind=strict), Drawn)
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
}

const PROPERTIES = ["value", "checked", "selected", "multiple", "open", "controls", "autoplay"];

/**
 * What is on screen: each element with its attributes and the state a control holds beside them, the
 * text, and the title and what else the document says of itself. The order of the attributes and of a style's declarations says
 * nothing, nor does an emptied `style`.
 */
function shown(root: HTMLElement): string {
  const drawn = [...root.querySelectorAll("*")].map((el) => {
    const attrs = [...el.attributes]
      .filter(({ name, value }) => name !== "style" || value !== "")
      .map(({ name, value }) =>
        name === "style" ? `style=${value.split(/; ?/).sort().join(";")}` : `${name}=${value}`,
      )
      .sort();
    const state = PROPERTIES.map((name) => (el as unknown as Record<string, unknown>)[name]);
    return [el.tagName, ...attrs, ...state.map(String)].join(" ");
  });
  const said = [...document.head.querySelectorAll("meta, link")].map((el) => el.outerHTML);
  return [...drawn, root.textContent, document.title, ...said].join("\n");
}

/** What a mount of `app` shows as it comes up, and after each of `flips` clicks. */
function mounted(app: AppShape, flips: number): Promise<string[]> {
  return withRoot(async (root) => {
    document.head.replaceChildren();
    const { dispose } = mount(app, root, { router: "memory", document: true });
    const drawn = [shown(root)];
    for (let i = 0; i < flips; i++) {
      click(root, "flip");
      drawn.push(shown(root));
    }
    dispose();
    return drawn;
  });
}

async function served(app: AppShape): Promise<string> {
  const { html, title, head } = await renderToString(app);
  return [html, title, head].join("\n");
}

describe("a prop the compiler takes on a builtin", () => {
  it.each(PROPS.filter(isDrawn))("%s: %s changes what is drawn", async (tile, prop, value) => {
    const off = await loadSource(source(tile, prop, value, false));
    const on = await loadSource(source(tile, prop, value, true));
    if (!NOT_SERVED.has(prop)) {
      expect(await served(on), "served").not.toBe(await served(off));
    }
    const [without, later, again] = await mounted(off, 2);
    const [written] = await mounted(on, 0);
    expect(written, "mounted").not.toBe(without);
    expect(later, "written later").toBe(written);
    expect(again, "taken away again").toBe(without);
  });

  it.each(
    PROPS.filter((row) => !isDrawn(row)),
  )("%s: %s is not drawn", async (tile, prop, value) => {
    const off = await loadSource(source(tile, prop, value, false));
    const [without, written] = await mounted(off, 1);
    expect(written).toBe(without);
  });
});
