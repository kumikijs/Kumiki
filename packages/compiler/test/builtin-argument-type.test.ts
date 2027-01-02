// `fmt` renders whatever it is handed as its template, and `file-url` answers `""` for a Text or a
// number, so an argument of the wrong type runs without an error and shows the wrong page.

import { describe, expect, it } from "vitest";
import {
  BUILTIN_CALLS,
  builtinParam,
  QUALIFIED_BUILTIN_CALLS,
  TYPE_MEMBER_CALLS,
} from "../src/builtin-calls.ts";
import { pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withApp, withReducer } from "./helpers/programs.ts";

const DEFS = `type Caption = nominal Text
type Label   = Text
type Photo   = File
type Scan    = nominal File
slot n      : Int              = 3
slot t      : Text             = "{0} items"
slot head   : Caption          = "{0}"
slot label  : Label            = "{0}"
slot avatar : Option(File)     = None
slot photo  : Option(Photo)    = None
slot scan   : Option(Scan)     = None
slot logo   : Text             = "https://example.com/logo.png"
slot id     : EffectId         = EffectId.none
slot last   : Option(EffectId) = None
slot due    : Time             = now
slot res    : Text             = ""`;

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
    ["due.plus(Duration.h(t)).show", "Expected Float but got Text", "t)).show"],
    ["Duration.days(avatar).show", "Expected Float but got Option(File)", "avatar).show"],
    ["Bytes.from-text(n).show", "Expected Text but got Int", "n).show"],
    ["Bytes.from-base64(n).show", "Expected Text but got Int", "n).show"],
    ["Bytes.from-bytes(t).show", "Expected List(Int) but got Text", "t).show"],
    ['Bytes.from-bytes([1, "a"]).show', "Expected Int but got Text", '"a"]).show'],
    ["if n > 1 then panic(n) else t", "Expected Text but got Int", "n) else t"],
  ])("`%s` is %s", (rhs, message, text) => {
    expect(errors(rhs)).toEqual([{ code: "E0201", message, text }]);
  });

  it.each([
    "fmt(t, n, avatar, [1, 2])",
    "fmt(head, n)",
    "fmt(label, n)",
    'fmt("{0}", n)',
    "file-url(avatar.get)",
    "file-url(photo.get)",
    "file-url(scan.get)",
    'match avatar with | Some(f) -> file-url(f) | None -> ""',
    "Duration.h(n).show + Duration.s(0.5).show",
    "Bytes.from-bytes([104, n]).show + Bytes.from-text(head).show",
  ])("accepts `%s`", (rhs) => {
    expect(errors(rhs)).toEqual([]);
  });

  it("refuses it in a tile's prop", () => {
    const src = withApp(`${DEFS}\ntile App = image(src=file-url(logo), alt="logo")`);
    expect(pointedErrorsOf(src)).toEqual([
      { code: "E0201", message: "Expected File but got Text", text: 'logo), alt="logo")' },
    ]);
  });

  it("reports a handle held inside fmt's template as the type it is held in", () => {
    expect(errors("fmt(last)")).toEqual([
      { code: "E0201", message: "Expected Text but got Option(EffectId)", text: "last)" },
    ]);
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

describe("every parameter of the built-in functions", () => {
  const WRONG = "{wrong: true}";
  const typed = [...BUILTIN_CALLS, ...QUALIFIED_BUILTIN_CALLS, ...TYPE_MEMBER_CALLS].flatMap(
    ([name, builtin]) =>
      builtin.params.flatMap((param, at) => {
        const callee = TYPE_MEMBER_CALLS.has(name) ? `Text.${name}` : name;
        return param === "any" || param === "decoded type"
          ? []
          : [{ callee, args: builtin.params.map((_, i) => (i === at ? WRONG : "1")).join(", ") }];
      }),
  );

  it.each(typed)("$callee($args) is E0201 at the argument that is of no type it takes", ({
    callee,
    args,
  }) => {
    expect(errors(`let made = ${callee}(${args}) in ""`)).toEqual([
      expect.objectContaining({ code: "E0201", text: expect.stringMatching(/^\{wrong: true\}/) }),
    ]);
  });

  it("takes any value in fmt past its template, and in show", () => {
    expect(errors(`fmt("{0}{1}", ${WRONG}, None) + Text.show(${WRONG})`)).toEqual([]);
    const fmt = BUILTIN_CALLS.get("fmt");
    expect(fmt && builtinParam(fmt, 7)).toBe("any");
  });
});
