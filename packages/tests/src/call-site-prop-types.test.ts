import { check, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { find, withMounted } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

const program = (home: string, own: string): string =>
  withApp(`tile Own = ${own}\ntile App = ${home}`);

const STATE = ["checked", "value", "max", "min", "step", "open", "multiple", "controls"];

/** What a page shows of the control it renders: its markup, and the state markup leaves out. */
async function rendered(home: string, own: string): Promise<string> {
  return withMounted(await loadSource(program(home, own)), async (root) => {
    const control = root.querySelector("input, textarea, select, button, progress, details, video");
    const state = STATE.map((name) => `${name}=${String(control && Reflect.get(control, name))}`);
    return [root.innerHTML, ...state].join("\n");
  });
}

const codesOf = (src: string): string[] => check(parse(lex(src))).map((e) => e.code);
const codes = (home: string, own: string): string[] => codesOf(program(home, own));

type Case = [prop: string, tile: string, good: string, bad: string];

/** Each of `props` on each of `tiles`, with a value of its type and one of another. */
const each = (props: string[], tiles: string[], good: string, bad: string): Case[] =>
  props.flatMap((prop) => tiles.map((tile): Case => [prop, tile, good, bad]));

const IMAGE = `image(src="/x.png")`;
const RADIO = `radio(group="g")`;
const INPUTS = [
  "button()",
  "input()",
  "textarea()",
  "check()",
  RADIO,
  "select()",
  "slider()",
  "switch()",
  "editable()",
];

const CONTAINERS = ["page()", "region()", "row()", "column()", "stack()"].concat([
  "grid()",
  "box()",
  "card()",
  "panel()",
  "scroll()",
]);

const inputsBut = (...left: string[]): string[] => INPUTS.filter((tile) => !left.includes(tile));

const MERGED: Case[] = [
  ...each(["disabled"], INPUTS, "true", `"true"`),
  ...each(["readonly"], inputsBut("button()", "select()"), "true", `"true"`),
  ...each(["auto-focus"], INPUTS, "true", `"true"`),
  ...each(["required"], inputsBut("button()", "slider()", "editable()"), "true", `"true"`),
  ...each(["auto-complete"], [...inputsBut("button()", "editable()"), "form()"], `"email"`, "true"),
  ["novalidate", "form()", "true", `"true"`],
  ["loading", "button()", "true", `"true"`],
  ["loading", IMAGE, `"lazy"`, "true"],
  ["level", `heading("h")`, "3", `"3"`],
  ...each(["as"], CONTAINERS, `"nav"`, "true"),
  ["external", `link("l", to="/x")`, "true", `"true"`],
  ["alt", IMAGE, `"a cat"`, "7"],
];

const OWN_ARGUMENT: Case[] = [
  ...each(["placeholder"], ["input()", "textarea()", "select()"], `"name"`, "true"),
  ["multiple", `input(type="file")`, "true", `"true"`],
  ...each(["min", "max"], [`input(type="number")`], "7", "true"),
  ["pattern", "input()", `"[0-9]+"`, "true"],
  ...each(["value"], ["check()", "switch()"], "true", `"true"`),
  ["selected", RADIO, "true", `"true"`],
  ["options", "select()", `[{label: "A", value: "a"}]`, `"a"`],
  ...each(["value", "min", "max", "step"], ["slider()"], "7", `"7"`),
  ...each(["controls", "autoplay"], ["video()"], "true", `"true"`),
  ["ordered", "list()", "true", `"true"`],
  ...each(["open"], ["modal()", "drawer()", "popover()"], "false", `"false"`),
  ["open", "details()", "true", `"true"`],
  ...each(["value", "max"], ["progress()"], "0.5", `"half"`),
];

/** The rest of the table: the kind renders nothing for the prop, wherever it is written. */
const UNREAD: Case[] = [
  ...each(["required"], ["button()", "slider()", "editable()"], "true", `"true"`),
  ...each(["placeholder"], inputsBut("input()", "textarea()", "select()"), `"name"`, "true"),
  ...each(["readonly"], ["button()", "select()"], "true", `"true"`),
  ...each(["auto-complete"], ["button()", "editable()"], `"off"`, "true"),
];

/** The builtin's own call with the prop written on it. */
const withProp = (tile: string, prop: string, value: string): string =>
  `${tile} {${prop}: ${value}}`;

describe("a prop on a user tile is checked where it reaches the element its root renders", () => {
  it.each(
    MERGED,
  )("%s on %s renders as on the builtin, and is held to its type", async (prop, tile, good, bad) => {
    const direct = await rendered("Own", withProp(tile, prop, good));
    expect(direct).not.toBe(await rendered("Own", tile));
    expect(await rendered(`Own {${prop}: ${good}}`, tile)).toBe(direct);
    expect(codes(`Own {${prop}: ${bad}}`, tile)).toEqual(["E0201"]);
    expect(codes(`Own(${prop}=${bad})`, tile)).toEqual(["E0201"]);
    expect(codes(`Own {${prop}: ${good}}`, tile)).toEqual([]);
  });

  it.each(
    OWN_ARGUMENT,
  )("%s on %s leaves the element as it was, and takes any value", async (prop, tile, good, bad) => {
    const bare = await rendered("Own", tile);
    expect(await rendered("Own", withProp(tile, prop, good))).not.toBe(bare);
    expect(await rendered(`Own {${prop}: ${good}}`, tile)).toBe(bare);
    expect(codes(`Own {${prop}: ${bad}}`, tile)).toEqual([]);
    expect(codes(`Own(${prop}=${bad})`, tile)).toEqual([]);
  });

  it.each(UNREAD)("%s on %s renders nothing on either call", async (prop, tile, good) => {
    const bare = await rendered("Own", tile);
    expect(await rendered("Own", withProp(tile, prop, good))).toBe(bare);
    expect(await rendered(`Own {${prop}: ${good}}`, tile)).toBe(bare);
  });
});

describe("a prop on a tile whose root calls one that falls back", () => {
  const fallingBack = (home: string): string =>
    withApp(`slot boom : Option(Text) = None
tile Retry = button(text="Retry") {id: "retry"}
tile Inner error-boundary=Retry = text(boom.get)
tile Outer = Inner
tile App = ${home}`);

  const retryDisabled = async (home: string): Promise<boolean> =>
    withMounted(
      await loadSource(fallingBack(home)),
      async (root) => find<HTMLButtonElement>(root, "#retry").disabled,
    );

  it("lands on the fallback at that root, and is held to its type", async () => {
    expect(await retryDisabled("Outer(disabled=true)")).toBe(true);
    expect(codesOf(fallingBack(`Outer(disabled="true")`))).toEqual(["E0201"]);
  });

  it("leaves the fallback of the tile it is written on as it was, and takes any value", async () => {
    expect(await retryDisabled("Inner(disabled=true)")).toBe(false);
    expect(codesOf(fallingBack(`Inner(disabled="true")`))).toEqual([]);
  });
});
