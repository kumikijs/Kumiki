// `fmt` renders whatever it is handed and `file-url` answers `""` for what is no `File`, so an
// argument of the wrong type runs without an error and shows the wrong page.

import { describe, expect, it } from "vitest";
import { pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withApp, withReducer } from "./helpers/programs.ts";

const DEFS = `type Caption = nominal Text
slot n      : Int          = 3
slot t      : Text         = "{0} items"
slot head   : Caption      = "{0}"
slot avatar : Option(File) = None
slot logo   : Text         = "https://example.com/logo.png"
slot id     : EffectId     = EffectId.none
slot res    : Text         = ""`;

const errors = (rhs: string) => pointedErrorsOf(withReducer(DEFS, `res := ${rhs}`));

describe("the argument of a built-in function is held to its type", () => {
  it.each([
    ['fmt(n, "{0} items")', "Expected Text but got Int", 'n, "{0} items")'],
    ["fmt(3)", "Expected Text but got Int", "3)"],
    ["fmt(avatar)", "Expected Text but got Option(File)", "avatar)"],
    ['fmt(if n > 1 then n else "{0}", n)', "Expected Text but got Int", 'n else "{0}", n)'],
    ["file-url(logo)", "Expected File but got Text", "logo)"],
    ["file-url(n)", "Expected File but got Int", "n)"],
    ["file-url(avatar)", "Expected File but got Option(File)", "avatar)"],
    ["Int.parse(n).get-or(0).show", "Expected Text but got Int", "n).get-or(0).show"],
  ])("`%s` is %s", (rhs, message, text) => {
    expect(errors(rhs)).toEqual([{ code: "E0201", message, text }]);
  });

  it.each([
    "fmt(t, n, avatar, [1, 2])",
    "fmt(head, n)",
    'fmt("{0}", n)',
    "file-url(avatar.get)",
    'match avatar with | Some(f) -> file-url(f) | None -> ""',
  ])("accepts `%s`", (rhs) => {
    expect(errors(rhs)).toEqual([]);
  });

  it("reports a handle written as fmt's template as a handle alone", () => {
    expect(errors("fmt(id)")).toEqual([
      {
        code: "E0204",
        message: "fmt(...) cannot render EffectId — it is an opaque handle",
        text: "id)",
      },
    ]);
  });

  it("holds the arguments of a fn declared under the name to its own signature", () => {
    const src = withApp(`${DEFS}
fn file-url(name: Text) -> Text = "https://cdn.example/" + name
tile App = image(src=file-url(logo), alt="logo")`);
    expect(pointedErrorsOf(src)).toEqual([]);
  });
});
