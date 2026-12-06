import { compile } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { checkSource, codesOf, soleMessageOf } from "./helpers/diagnostics.ts";
import { withApp, withRoot } from "./helpers/programs.ts";

describe('forms — input(type="file") bind=', () => {
  it("reports bind= on a file input (E0205)", () => {
    const src = `
      slot avatar : Option(File) = None
      tile AvatarPicker = input(type="file", bind=avatar, accept="image/*")
      tile App = column(AvatarPicker)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(
      errors.some(
        (e) =>
          e.code === "E0205" &&
          e.kind === "bind-on-file-input" &&
          e.message.includes("avatar") &&
          e.message.includes("$event.files.head"),
      ),
    ).toBe(true);
  });

  const defs = [
    "type F = {name: Text}",
    "slot avatar : Option(File) = None",
    'slot form : F = {name: "n"}',
    "slot forms : List(F) = []",
    "slot picked : Option(F) = None",
    "slot size : Int = 0",
    "slot flag : Bool = false",
  ].join("\n");

  it.each([
    ["a slot", "avatar", "bind=avatar"],
    ["a text literal", '"avatar"', 'bind="avatar"'],
    ["a boolean literal", "true", "bind=true"],
    ["a unit literal", "()", "bind=()"],
    ["a negative number", "-1", "bind=-1"],
    ["a negated name", "!flag", "bind=!flag"],
    ["a variant with no payload", "None", "bind=None"],
    ["a variant with a payload", "Some(1)", "bind=Some(…)"],
    ["a field path", "form.name", "bind=form.name"],
    ["an index path", "forms[0].name", "bind=forms[0].name"],
    ["an index path keyed by a name", "forms[size].name", "bind=forms[size].name"],
    ["an index path at a negative index", "forms[-1].name", "bind=forms[-1].name"],
    ["an unwrap step", "picked.get.name", "bind=picked.get.name"],
    ["a call step", "form.name.trim()", "bind=form.name.trim()"],
    ["a call step with arguments", "forms.at(0)", "bind=forms.at(…)"],
    ["a computed value", "1 + 2", "bind=…"],
  ])("names %s as it is written (E0205)", (_, target, named) => {
    const src = withRoot(`input(type="file", bind=${target})`, defs);
    expect(soleMessageOf("E0205", src)).toContain(`does not support ${named};`);
  });

  it("accepts a file input that uses ui.change instead of bind=", () => {
    const src = `
      slot avatar : Option(File) = None
      tile AvatarPicker = input(type="file", accept="image/*")
      reducer pickFile on=ui.change(AvatarPicker) do= avatar := $event.files.head
      tile App = column(AvatarPicker)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    expect(checkSource(src)).toEqual([]);
  });

  it("does not flag bind= on a non-file input", () => {
    const src = `
      slot draft : Text = ""
      tile In = input(type="text", bind=draft)
      tile App = column(In)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    expect(checkSource(src)).toEqual([]);
  });
});

describe("forms — accept/multiple gated to file inputs (E0206)", () => {
  it("flags accept on a text input (E0206)", () => {
    const src = `
      tile Picker = input(type="text", accept="image/*")
      tile App = column(Picker)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(
      errors.some(
        (e) =>
          e.code === "E0206" &&
          e.kind === "file-only-prop" &&
          e.message.includes("accept") &&
          e.message.includes(`type="file"`),
      ),
    ).toBe(true);
  });

  it("flags accept when type is omitted (defaults to text)", () => {
    const src = `
      tile Picker = input(accept="image/*")
      tile App = column(Picker)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(
      errors.some(
        (e) => e.code === "E0206" && e.kind === "file-only-prop" && e.message.includes("accept"),
      ),
    ).toBe(true);
  });

  it("flags multiple on a text input (E0206)", () => {
    const src = `
      tile Picker = input(type="text", multiple=true)
      tile App = column(Picker)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    expect(
      errors.some(
        (e) => e.code === "E0206" && e.kind === "file-only-prop" && e.message.includes("multiple"),
      ),
    ).toBe(true);
  });

  it("flags both accept and multiple independently on a text input", () => {
    const src = `
      tile Picker = input(type="text", accept="image/*", multiple=true)
      tile App = column(Picker)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    const errors = checkSource(src);
    const codes = errors.filter((e) => e.code === "E0206");
    expect(codes.length).toBe(2);
    expect(codes.some((e) => e.message.includes("accept"))).toBe(true);
    expect(codes.some((e) => e.message.includes("multiple"))).toBe(true);
  });

  const picker = (input: string): string[] =>
    codesOf(
      withApp(
        `slot avatar : Option(File) = None\ntile Picker = ${input}\ntile App = column(Picker)`,
      ),
    );

  it.each([
    ['input(accept="image/*") {type: "file"}', []],
    ['input(type="file") {multiple: true}', []],
    ['input() {accept: "image/*", multiple: true}', ["E0206", "E0206"]],
  ])("reads type, accept and multiple from the {…} block in %s", (input, codes) => {
    expect(picker(input)).toEqual(codes);
  });

  it.each([
    'input(type="file") {bind: avatar}',
    'input(bind=avatar) {type: "file"}',
  ])("reads bind and type from the {…} block in %s (E0205)", (input) => {
    expect(picker(input)).toContain("E0205");
  });

  it("does not flag accept/multiple on a file input", () => {
    const src = `
      slot avatar : Option(File) = None
      tile Picker = input(type="file", accept="image/*", multiple=true)
      reducer pickFile on=ui.change(Picker) do= avatar := $event.files.head
      tile App = column(Picker)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `;
    expect(checkSource(src)).toEqual([]);
  });
});

describe("the fields of a File", () => {
  const source = (read: string) => `
    slot picked : Option(File) = None
    slot shown  : Text = ""
    tile Picker = input(type="file", accept="image/*")
    reducer pick on=ui.change(Picker) do= picked := $event.files.head
    reducer show on=ui.click(Show) do= shown := ${read}
    tile Show = button(text="show")
    tile App = column(Picker, Show)
    app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
  `;

  it.each([
    ["size", "picked.get.size.show"],
    ["name", "picked.get.name"],
    ["type", "picked.get.type"],
  ])("reads .%s as the field, not a container member", (field, read) => {
    const result = compile(source(read), { runtimeSpecifier: "./runtime.js" });
    expect(result.kind === "fail" ? result.errors : []).toEqual([]);
    if (result.kind !== "ok") return;
    expect(result.js).toContain(`["${field}"]`);
    expect(result.js).not.toContain("_s.mapSize");
  });
});

describe("the type of a File's fields", () => {
  const reading = (result: string, read: string) =>
    codesOf(withRoot(`text("x")`, `fn get(f: File) -> ${result} = f.${read}`));

  it.each([
    ["name", "Text"],
    ["size", "Int"],
    ["type", "Text"],
  ])("reads .%s as %s", (field, type) => {
    expect(reading(type, field)).toEqual([]);
    expect(reading("Bool", field)).toEqual(["E0201"]);
  });

  it.each([
    ["content", "Bytes"],
    ["constructor", "Text"],
  ])("reports .%s as no field of File", (field, type) => {
    expect(reading(type, field)).toEqual(["E0108"]);
  });
});
