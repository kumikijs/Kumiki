// Unreported, a read of a field that is not there would run and panic the render.

import { describe, expect, it } from "vitest";
import { codesOf, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const program = (read: string, ret: string): string =>
  withApp(`type Cfg   = {label: Text, ms: Int, inner: {ok: Bool}}
type Alias = Cfg
type Wrap  = nominal Cfg
type Name  = nominal Text
type Short = Text where len-lt(9)
type Shown = {show: Text}
fn read(s: Shown, c: Cfg, a: Alias, w: Wrap, x: File, xs: List(Cfg), key: Text, name: Name, short: Short, n: Int, b: Bool, o: Option(Text)) -> ${ret} = ${read}
tile App = column(text("x"))`);

const errors = (read: string, ret = "Text") => pointedErrorsOf(program(read, ret));

// `c["name"]` and `c.name` read the same field, so each case is written both ways.
describe("a literal key into a record or a File is the field it names", () => {
  it.each([
    [`c["label"]`, "c.label", "Text"],
    [`c["ms"]`, "c.ms", "Int"],
    [`a["label"]`, "a.label", "Text"],
    [`w["ms"]`, "w.ms", "Int"],
    [`c["inner"]["ok"]`, "c.inner.ok", "Bool"],
    [`xs[0]["ms"]`, "xs[0].ms", "Int"],
    [`x["name"]`, "x.name", "Text"],
    [`x["size"]`, "x.size", "Int"],
    [`x["type"]`, "x.type", "Text"],
    // A field of its own hides the member every value has.
    [`s["show"]`, "s.show", "Text"],
  ])("%s has the type of %s", (keyed, field, type) => {
    const other = type === "Text" ? "Int" : "Text";
    for (const read of [keyed, field]) {
      expect(errors(read, type), read).toEqual([]);
      expect(errors(read, other), read).toEqual([
        { code: "E0201", message: `Expected ${other} but got ${type}`, text: read },
      ]);
    }
  });

  it.each([
    [`c["nope"]`, "c.nope", 'Record type has no field or method ".nope"'],
    [
      `c["Label"]`,
      "c.Label",
      'Record type has no field or method ".Label" — did you mean ".label"?',
    ],
    [
      `c["length"]`,
      "c.length",
      'Record type has no field or method ".length" — it is a member of List / Text',
    ],
    [`w["nope"]`, "w.nope", 'Record type has no field or method ".nope"'],
    [`x["nope"]`, "x.nope", 'Type "File" has no member ".nope"'],
  ])("%s is the E0108 of %s, at the key", (keyed, field, message) => {
    expect(errors(field)).toEqual([{ code: "E0108", message, text: field }]);
    expect(errors(keyed)).toEqual([
      { code: "E0108", message, text: keyed.slice(keyed.indexOf('"')) },
    ]);
  });

  // `show` is a member of every value, and no field of `Cfg` or `File`.
  it.each([
    [`c["show"]`, "c.show", "Record type"],
    [`x["show"]`, "x.show()", 'Type "File"'],
  ])("%s is E0108, where %s is the member", (keyed, member, head) => {
    expect(errors(member)).toEqual([]);
    expect(errors(keyed)).toEqual([
      {
        code: "E0108",
        message: `${head} has no field "show" — it is a member, written ".show", and a key reads a field`,
        text: `"show"]`,
      },
    ]);
  });
});

describe("a key that is no Text names no field of a record", () => {
  it.each([
    ["c[0]", "Int", "0]"],
    ["c[-1]", "Int", "-1]"],
    ["c[0.5]", "Float", "0.5]"],
    ["c[true]", "Bool", "true]"],
    ["c[n]", "Int", "n]"],
    ["c[n + 1]", "Int", "n + 1]"],
    ["c[b]", "Bool", "b]"],
    ["c[o]", "Option(Text)", "o]"],
  ])("%s is E0238, naming %s", (read, type, text) => {
    expect(errors(read)).toEqual([
      {
        code: "E0238",
        message: `Cannot read through an index into "Cfg": a key names a field of a record by its Text, but this key is ${type}`,
        text,
      },
    ]);
  });

  it.each([
    "c[key]",
    "c[name]",
    "c[short]",
    'c["la" + "bel"]',
    'c[{v: key}["v" + ""]]',
  ])("%s names a field only when it runs, so it has no type", (read) => {
    expect(errors(read, "Text")).toEqual([]);
    expect(errors(read, "Int")).toEqual([]);
  });

  it.each(["x[key]", "x[0]"])("%s is E0238, as an index into any other value is", (read) => {
    expect(errors(read)).toEqual([
      {
        code: "E0238",
        message: `Cannot read through an index into "File": an index names a place only in a Map or a List`,
        text: read.slice(2),
      },
    ]);
  });
});

// A bound control and an error tile read their target first, and that read is the one report.
describe("a tile that reads a path", () => {
  const codes = (tile: string) =>
    codesOf(
      withApp(`type Form = {email: Text where email}
slot form : Form = {email: ""}
slot file : Option(File) = None
tile App = when(file.is-some, ${tile})`),
    );

  it.each([
    [`input(bind=form["nope"])`, "E0108"],
    [`input(bind=form[0])`, "E0238"],
    [`input(bind=form["email"])`, "E0602"],
    [`input(bind=file.get["nope"])`, "E0108"],
    [`input(bind=file.get[0])`, "E0238"],
    [`input(bind=file.get["name"])`, "E0602"],
    [`error(field=form["nope"])`, "E0108"],
    [`error(field=form[0])`, "E0238"],
    [`error(field=form["email"])`, "E0230"],
    [`error(field=file.get["nope"])`, "E0108"],
    [`error(field=file.get[0])`, "E0238"],
    [`error(field=file.get["name"])`, "E0230"],
  ])("reports %s once, as %s", (tile, code) => {
    expect(codes(tile)).toEqual([code]);
  });
});
