import { describe, expect, it } from "vitest";
import { checkSource, posOf } from "./helpers/diagnostics.ts";
import { compileOrFail } from "./helpers/module.ts";
import { withRoot } from "./helpers/programs.ts";

/** The fields a `<kind>` tile node carries ahead of its props, as the compiled module writes them. */
function fieldsOf(js: string, kind: string): string {
  const fields = js.match(new RegExp(`kind: "${kind}", written: \\d+, (.*?), props: `))?.[1];
  return fields ?? expect.fail(`no ${kind} node in the compiled module`);
}

describe("a radio's group and a slider's value reach the node", () => {
  it.each([
    [`radio(name="g", value="a")`, `group: "g", value: "a"`],
    [`radio(group="g", name="n", value="a")`, `group: "g", value: "a"`],
    [`radio(value="a") {group: "g"}`, `group: "g", value: "a"`],
    [`radio(value="a") {name: "g"}`, `group: "g", value: "a"`],
  ])("%s emits %s", (tile, fields) => {
    expect(fieldsOf(compileOrFail(withRoot(tile, "")), "radio")).toBe(fields);
  });

  it.each([
    ["slider(value=7, min=0, max=10)", "min: 0, max: 10, value: 7"],
    ["slider(min=0, max=10) {value: 7}", "min: 0, max: 10, value: 7"],
    ["slider(bind=v, value=7, min=0, max=10)", `min: 0, max: 10, bind: "v", value: _live["v"]`],
  ])("%s emits %s", (tile, fields) => {
    expect(fieldsOf(compileOrFail(withRoot(tile, "slot v : Int = 3")), "slider")).toBe(fields);
  });
});

describe("a required radio in no group is reported, as no browser asks for it", () => {
  const warned = (tile: string, defs = "") =>
    checkSource(withRoot(tile, `slot v : Text = ""\n${defs}`))
      .filter((d) => d.code === "W0226")
      .map((d) => [d.kind, d.severity, d.message]);

  it.each([
    [`radio(selected=true, value="a", required=true)`],
    [`radio(selected=true, value="a") {required: true}`],
    [`radio(selected=true, value="a", required=(v == ""))`],
  ])("warns W0226 on %s", (tile) => {
    expect(warned(tile)).toEqual([
      [
        "required-radio-without-group",
        "warning",
        expect.stringContaining(`"required" on radio() is not enforced without group= or bind=`),
      ],
    ]);
  });

  it.each([
    ["in a group", `radio(group="g", bind=v, value="a", required=true)`],
    ["bound, as the radios of one bind are a group", `radio(bind=v, value="a", required=true)`],
    ["in a group written in the block", `radio(bind=v, value="a", required=true) {group: "g"}`],
    ["in a group spelt name", `radio(name="g", bind=v, value="a", required=true)`],
    ["that is not required", `radio(bind=v, value="a", required=false)`],
  ])("says nothing of a radio %s", (_name, tile) => {
    expect(warned(tile)).toEqual([]);
  });

  it("says nothing of an expected radio, which may leave its group out", () => {
    const test = `test drawn = tile-test App given={slots: {}} expect = radio(value="a", required=true)`;
    expect(warned(`radio(group="g", bind=v, value="a", required=true)`, test)).toEqual([]);
  });
});

describe("a second spelling of one value is reported, as it is not read", () => {
  const warned = (tile: string) =>
    checkSource(withRoot(tile, "slot v : Int = 3"))
      .filter((d) => d.code === "W0216" || d.code === "W0217")
      .map((d) => [d.code, d.kind, d.severity, d.message]);

  it.each([
    [`radio(group="g", name="n", value="a")`],
    [`radio(group="g", value="a") {name: "n"}`],
    [`radio(value="a") {group: "g", name: "n"}`],
  ])("warns W0217 on the name beside a group in %s", (tile) => {
    expect(warned(tile)).toEqual([
      [
        "W0217",
        "name-beside-group",
        "warning",
        expect.stringContaining(
          `"name" on radio() is not read beside group= — group= names the set the radio is in. Remove one`,
        ),
      ],
    ]);
  });

  it.each([
    ["slider(bind=v, value=7, min=0, max=10)"],
    ["slider(bind=v, min=0, max=10) {value: 7}"],
    ["slider(value=7, min=0, max=10) {bind: v}"],
  ])("warns W0216 on the value beside a bind in %s", (tile) => {
    expect(warned(tile)).toEqual([
      [
        "W0216",
        "selection-beside-bind",
        "warning",
        expect.stringContaining(
          `"value" on slider() is not read beside bind= — the bound value is what it shows. Remove it`,
        ),
      ],
    ]);
  });

  it.each([
    ["check(bind=flag, value=true) {value: false}"],
    ["switch(bind=flag, value=true) {value: false}"],
    ["slider(bind=v, value=7, min=0, max=10) {value: 8}"],
  ])("warns W0216 at each spelling of the value in %s", (tile) => {
    const src = withRoot(tile, "slot v : Int = 3\nslot flag : Bool = true");
    const at = checkSource(src)
      .filter((d) => d.code === "W0216")
      .map((d) => d.pos);
    expect(at).toEqual([posOf(src, "value="), posOf(src, "value:")]);
  });

  it.each([
    [`radio(name="g", value="a")`],
    [`radio(group="g", value="a")`],
    ["slider(value=7, min=0, max=10)"],
    ["slider(bind=v, min=0, max=10)"],
  ])("says nothing about %s", (tile) => {
    expect(warned(tile)).toEqual([]);
  });
});
