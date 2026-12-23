import { check, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it, onTestFinished } from "vitest";
import { mountApp } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";

const program = (home: string, own: string): string => `
tile Own = ${own}
tile App = ${home}
app A
  caps   = []
  routes = {"/" -> App, "/404" -> App}
  init   = []`;

/** What a page shows of the control it renders: its markup, and the state markup leaves out. */
async function rendered(home: string, own: string): Promise<string> {
  const { root, handle } = mountApp(await loadSource(program(home, own)));
  onTestFinished(() => {
    handle.dispose();
    root.remove();
  });
  const control = root.querySelector("input, textarea, select, button, progress, details, video");
  const state = ["checked", "value", "max", "min", "step", "open", "multiple", "controls"].map(
    (name) => `${name}=${String(control && Reflect.get(control, name))}`,
  );
  return [root.innerHTML, ...state].join("\n");
}

const codes = (home: string, own: string): string[] =>
  check(parse(lex(program(home, own)))).map((e) => e.code);

type Case = [prop: string, tile: string, good: string, bad: string];

const MERGED: Case[] = [
  ["disabled", "button()", "true", `"true"`],
  ["disabled", "input()", "true", `"true"`],
  ["readonly", "textarea()", "true", `"true"`],
  ["auto-complete", "input()", `"email"`, "true"],
  ["loading", "button()", "true", `"true"`],
  ["level", `heading("h")`, "3", `"3"`],
  ["external", `link("l", to="/x")`, "true", `"true"`],
  ["alt", `image(src="/x.png")`, `"a cat"`, "7"],
];

const OWN_ARGUMENT: Case[] = [
  ["required", "input()", "true", `"true"`],
  ["placeholder", "input()", `"name"`, "true"],
  ["multiple", `input(type="file")`, "true", `"true"`],
  ["value", "check()", "true", `"true"`],
  ["selected", `radio(group="g")`, "true", `"true"`],
  ["options", "select()", `[{label: "A", value: "a"}]`, `"a"`],
  ["min", "slider()", "2", `"2"`],
  ["controls", "video()", "true", `"true"`],
  ["ordered", "list()", "true", `"true"`],
  ["open", "details()", "true", `"true"`],
  ["value", "progress()", "0.5", `"half"`],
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
  });
});
