import { describe, expect, it } from "vitest";
import { BUILTIN_TILES } from "../src/builtins.ts";
import { codesOf, pointedErrorsOf, summariesOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const source = (home: string): string =>
  withApp(`slot email : Text = "a@b"
slot flag  : Bool = true
tile EmailField = input(type="email")
tile Row in=Text = text($1)
tile App = ${home}`);

const CONTROLS = ["input", "textarea", "select", "slider", "check", "switch", "radio", "editable"];

const onBuiltin = (tile: string): string =>
  `E0243 "bind" on ${tile}() is dropped: only input, textarea, select, slider, check, switch, radio and editable write to a slot. Remove it, or bind one of those (see docs/spec/forms.md)`;

const onUserTile = (tile: string): string =>
  `E0243 "bind" on ${tile}() is dropped: a call does not pass it on to the control the tile renders. Write it on the control in the body of ${tile} (see docs/spec/forms.md)`;

describe("a bind= on a call that lowers none", () => {
  it.each(
    [...BUILTIN_TILES].filter((tile) => !CONTROLS.includes(tile)),
  )("is E0243 on %s, in either spelling", (tile) => {
    expect(summariesOf(source(`column(${tile}(bind=email))`))).toContain(onBuiltin(tile));
    expect(summariesOf(source(`column(${tile}() {bind: email})`))).toContain(onBuiltin(tile));
  });

  it.each(CONTROLS)("is not reported on %s", (tile) => {
    expect(codesOf(source(`column(${tile}(bind=email))`))).not.toContain("E0243");
  });

  it.each([
    ["a named argument", "column(EmailField(bind=email))", "bind=email))"],
    ["a block entry", "column(EmailField {bind: email})", "bind: email})"],
    ["beside the tile's input", `column(Row("x", bind=email))`, "bind=email))"],
    ["the tile's root", "EmailField(bind=email)", "bind=email)"],
  ])("is E0243 on a program's tile: %s", (_what, home, at) => {
    const tile = home.includes("Row") ? "Row" : "EmailField";
    expect(pointedErrorsOf(source(home)).map((e) => [`${e.code} ${e.message}`, e.text])).toEqual([
      [onUserTile(tile), at],
    ]);
  });

  it("reports each spelling where a call writes both", () => {
    expect(codesOf(source(`column(text("x", bind=email) {bind: email})`))).toEqual([
      "E0243",
      "E0243",
    ]);
  });

  it("is the only report at a target that names nothing, or that is a tile", () => {
    expect(codesOf(source(`column(text("x", bind=nope))`))).toEqual(["E0243"]);
    expect(codesOf(source(`column(EmailField(bind=when(flag, text("x"))))`))).toEqual(["E0243"]);
  });

  it("leaves a tile nothing defines to its own error", () => {
    expect(codesOf(source("column(EmailFeild(bind=email))"))).toEqual(["E0105"]);
  });
});
