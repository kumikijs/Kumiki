import { check, codegen, compile, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import {
  checkSource,
  codesOf,
  pointedErrorsOf,
  summariesOf,
  textAt,
} from "./helpers/diagnostics.ts";
import { compileOrFail, loweredOf } from "./helpers/module.ts";
import { withApp, withRoot } from "./helpers/programs.ts";

/** The reducer body under test, wrapped in the smallest program that parses. */
const withBody = (decls: string, body: string): string =>
  withApp(`${decls}
reducer act on=ui.click(Btn)
    do= ${body}
tile Btn = button(text="go")
tile App = column(Btn)`);

describe("a member is not an assignable lvalue", () => {
  it("rejects a shortcut on a scalar, naming the member and the receiver", () => {
    const errs = checkSource(withBody(`slot name : Text = "abc"`, `name.length := 9`));
    const e = errs.find((x) => x.code === "E0602");
    expect(e).toBeDefined();
    expect(e?.kind).toBe("unassignable-member");
    expect(e?.message).toContain(".length");
    expect(e?.message).toContain("Text");
  });

  it("rejects a shortcut on a container", () => {
    const errs = checkSource(withBody(`slot maybe : Option(Text) = None`, `maybe.is-some := 0`));
    expect(errs.map((x) => x.code)).toContain("E0602");
    expect(errs.find((x) => x.code === "E0602")?.message).toContain(".is-some");
  });

  it.each([
    [`slot xs : List(Int) = []`, `xs.length := 0`, ".length"],
    [`slot xs : List(Int) = []`, `xs.head := 1`, ".head"],
    [`slot s : Text = ""`, `s.upper := "X"`, ".upper"],
    [`slot n : Int = 0`, `n.abs := 1`, ".abs"],
    [`slot m : Map(Text, Int) = {}`, `m.keys := []`, ".keys"],
    [`slot st : Set(Int) = []`, `st.size := 0`, ".size"],
  ])("%s / %s", (decls, body, member) => {
    const errs = checkSource(withBody(decls, body));
    expect(errs.map((x) => x.code)).toContain("E0602");
    expect(errs.find((x) => x.code === "E0602")?.message).toContain(member);
  });

  it("rejects .show on a record, the one member every value has", () => {
    const errs = checkSource(
      withBody(`type Rec = { title: Text }\nslot rec : Rec = { title: "" }`, `rec.show := "x"`),
    );
    expect(errs.map((x) => x.code)).toContain("E0602");
    expect(errs.find((x) => x.code === "E0602")?.message).toContain(".show");
  });

  it.each([
    [`slot m : Map(Text, Int) = {}`, `m.get := 1`],
    [`slot xs : List(Int) = []`, `xs.get := 1`],
  ])("rejects .get on %s, which does not unwrap", (decls, body) => {
    expect(codesOf(withBody(decls, body))).toContain("E0602");
  });
});

describe("what stays legal", () => {
  it("accepts .get on an Option", () => {
    const errs = checkSource(
      withBody(`slot draft : Option({title: Text}) = None`, `draft.get.title := "x"`),
    );
    expect(errs).toEqual([]);
  });

  it("accepts .get on a Result", () => {
    const errs = checkSource(
      withBody(`slot r : Result({title: Text}, Text) = Err("no")`, `r.get.title := "x"`),
    );
    expect(errs).toEqual([]);
  });

  it.each(["length", "size", "get", "head", "keys"])("accepts a record field named %s", (field) => {
    const errs = checkSource(
      withBody(
        `type Rec = { ${field}: Int }\nslot rec : Rec = { ${field}: 0 }`,
        `rec.${field} := 1`,
      ),
    );
    expect(errs).toEqual([]);
  });

  it("accepts a File's structural field, through the unwrap", () => {
    const errs = checkSource(withBody(`slot f : Option(File) = None`, `f.get.name := "x"`));
    expect(errs).toEqual([]);
  });

  it("accepts a plain field and an index", () => {
    const errs = checkSource(
      withBody(
        `type Rec = { title: Text }\nslot rows : List(Rec) = []\nslot rec : Rec = { title: "" }`,
        `rec.title := "x"\n        rows[0].title := "y"`,
      ),
    );
    expect(errs).toEqual([]);
  });
});

const UNION = `type U = A(Int) | Z\nslot u : U = Z`;
const FILTER = `type Filter = All | Active | Done\nslot filter : Filter = All`;
const PAYLOAD = `type P = A({x: Int}) | Z\nslot p : P = Z`;
const MYSTERY = `type W = A(Mystery) | Z\nslot w : W = Z`;
const GET_FIELD = `type P = Some({get: Int}) | None\nslot p : P = None`;
const E0108_UNION = (written: string, field: string): string =>
  `Type "${written}" has no member ".${field}" — a union has no fields; read a variant's payload with a match`;
const E0602_UNION = (written: string, member: string): string =>
  `Cannot assign through ".${member}": "${written}" is a union, and a union has no fields — write it whole, as the variant it now holds`;

describe("a field step on a union", () => {
  // Neither `A`, whose payload is a positional Int, nor `Z`, which has none, has a field `a`. And
  // `p.x` steps into the variant `p` holds, not into the record `A` carries.
  it.each([
    [`u.a := "x"`, UNION, "U", "a"],
    [`u.a["k"] := "x"`, UNION, "U", "a"],
    [`u.a[0] := "x"`, UNION, "U", "a"],
    [`p.x["k"] := "x"`, PAYLOAD, "P", "x"],
    [`p.x[0] := "x"`, PAYLOAD, "P", "x"],
    [`p.x.y := 1`, `type P = A({x: {y: Int}}) | Z\nslot p : P = Z`, "P", "x"],
  ])("is E0108 at the field, and alone, in %s", (body, decls, written, field) => {
    expect(pointedErrorsOf(withBody(decls, body))).toEqual([
      {
        code: "E0108",
        message: E0108_UNION(written, field),
        text: body.slice(body.indexOf(field)),
      },
    ]);
  });

  it("is E0108 on the read side too, and nothing after it is judged", () => {
    expect(summariesOf(withBody(`${UNION}\nslot n : Int = 0`, `n := u.a`))).toEqual([
      `E0108 ${E0108_UNION("U", "a")}`,
    ]);
    expect(codesOf(withRoot(`text(u.a.b.show + u.a[0])`, UNION))).toEqual(["E0108", "E0108"]);
  });

  // However the union is reached, the step names it as the program writes it, and a write resolves
  // its base on a path of its own.
  it.each([
    ["an alias", `${UNION}\ntype V = U\nslot v : V = Z`, `v.a`, "V"],
    ["a record field", `${UNION}\ntype D = {u: U}\nslot d : D = {u: Z}`, `d.u.a`, "U"],
    [
      "a record field, a field the payload declares",
      `${PAYLOAD}\ntype D = {p: P}\nslot d : D = {p: Z}`,
      `d.p.x`,
      "P",
    ],
    ["a List element", `${UNION}\nslot us : List(U) = []`, `us[0].a`, "U"],
    ["an Option's payload", `${UNION}\nslot ou : Option(U) = None`, `ou.get.a`, "U"],
    ["a union written inline", `slot w : A(Int) | Z = Z`, `w.a`, "A(Int) | Z"],
    [
      "a generic union",
      `type Box(T) = Full(T) | Empty\nslot b : Box(Int) = Empty`,
      `b.v`,
      "Box(Int)",
    ],
  ])("is E0108 on %s, on either side", (_how, decls, access, written) => {
    const field = access.slice(access.lastIndexOf(".") + 1);
    const error = { code: "E0108", message: E0108_UNION(written, field) };
    expect(pointedErrorsOf(withRoot(`text(${access}.show)`, decls))).toEqual([
      { ...error, text: `${access}.show))` },
    ]);
    expect(pointedErrorsOf(withBody(decls, `${access} := 1`))).toEqual([
      { ...error, text: `${field} := 1` },
    ]);
  });

  it.each([
    ["a bound control's target, which it reads first", UNION, `input(bind=u.a)`],
    ["a bound control's target, a field the payload declares", PAYLOAD, `input(bind=p.x)`],
    ["an error's field, a field the payload declares", PAYLOAD, `error(field=p.x)`],
  ])("is E0108 at %s", (_where, decls, child) => {
    expect(codesOf(withRoot(child, decls))).toEqual(["E0108"]);
  });

  // The step reads the variant the value holds, never its payload, so a field the payload declares
  // answers it no more than one it lacks: `p.x` would read `undefined`, and `p.x := 1` would add a key.
  it.each([
    ["a record payload's field", PAYLOAD, `p.x`, "P"],
    [
      "a named record payload's field",
      `type R = {x: Int}\ntype P = A(R) | Z\nslot p : P = Z`,
      `p.x`,
      "P",
    ],
    [
      "a field of a variant's second payload",
      `type P = Z | A(Int, {x: Int})\nslot p : P = Z`,
      `p.x`,
      "P",
    ],
    ["the File's field in FormValue", `slot fv : FormValue = TextV("")`, `fv.name`, "FormValue"],
    [
      "a name no payload declares",
      `type R = {x: Int}\ntype P = A(R) | Z\nslot p : P = Z`,
      `p.y`,
      "P",
    ],
    [
      "a misspelt field of FormValue's File",
      `slot fv : FormValue = TextV("")`,
      `fv.nmae`,
      "FormValue",
    ],
    [
      "a field of a union payload's payload",
      `type Q = B({x: Int}) | Y\ntype P = A(Q) | Z\nslot p : P = Z`,
      `p.x`,
      "P",
    ],
    ["a union that holds itself", `type T = Node(T) | Leaf\nslot t : T = Leaf`, `t.a`, "T"],
  ])("is E0108 for %s, on either side", (_what, decls, access, written) => {
    const message = `E0108 ${E0108_UNION(written, access.slice(access.indexOf(".") + 1))}`;
    expect(summariesOf(withRoot(`text(${access}.show)`, decls))).toEqual([message]);
    expect(summariesOf(withBody(decls, `${access} := 1`))).toEqual([message]);
  });

  // The step never reaches a payload, so one whose type name resolves to nothing changes nothing.
  it.each([
    ["read", withRoot(`text(w.a.show)`, MYSTERY)],
    ["written", withBody(MYSTERY, `w.a := 1`)],
  ])("is E0108 beside the E0117 of a payload whose type name resolves to nothing, %s", (_side, src) => {
    expect(codesOf(src)).toEqual(["E0117", "E0108"]);
  });
});

const GENERIC = `type Foo(T) = A(T) | B\nslot x : Foo(Int) = B`;
const OUTCOME = `type Outcome = Ok(Int) | Fail\nslot o : Outcome = Fail`;
const MAYBE = `type Maybe = Some(Int) | Nothing\nslot m : Maybe = Nothing`;
const OTHER = `type O = Some(Int) | Other(Int)\nslot o : O = Other(5)`;
const PICK = `type Pick = Some(Int) | None\nslot pick : Pick = None`;
const REPLY = `type Reply = Ok(Int) | Err(Text)\nslot r : Reply = Err("e")`;
const MIXED = `type Mixed = Some(Int) | Ok(Int)\nslot mx : Mixed = Ok(1)`;
const LIST_AND_MAP = `slot xs : List(Int) = []\nslot mm : Map(Text, Int) = {}`;
const E0108_UNION_MEMBER = (written: string, member: string, owners: string): string =>
  `${E0108_UNION(written, member)} — it is a member of ${owners}`;

describe("a member read on a union", () => {
  // The runtime reads a member off the variant object, so another receiver's member reads it as
  // that receiver's value: `x.filter(1)` reads it as a Map's entries, and `.get` on a variant that
  // is no tag of an `Option` or a `Result` hands the variant itself back.
  it.each([
    [`x.filter(1)`, GENERIC, "Foo(Int)", "filter", "Map / Set / List / Option"],
    [`x.keys`, GENERIC, "Foo(Int)", "keys", "Map"],
    [`x.map(1)`, GENERIC, "Foo(Int)", "map", "Map / List / Option / Result"],
    [`u.length`, UNION, "U", "length", "List / Text"],
    [`u.is-ok`, UNION, "U", "is-ok", "Result"],
    [`u.get-or(0)`, UNION, "U", "get-or", "Map / Option / Result"],
    [`u.get`, UNION, "U", "get", "Map / List / Option / Result"],
    [`filter.length`, FILTER, "Filter", "length", "List / Text"],
    [`o.is-some`, OUTCOME, "Outcome", "is-some", "Option"],
    [`m.is-ok`, MAYBE, "Maybe", "is-ok", "Result"],
    [`p.length`, `type P = A({length: Int}) | Z\nslot p : P = Z`, "P", "length", "List / Text"],
    [`fv.size`, `slot fv : FormValue = TextV("")`, "FormValue", "size", "Map / Set"],
    [`o.is-err`, OUTCOME, "Outcome", "is-err", "Result"],
    [`m.is-none`, MAYBE, "Maybe", "is-none", "Option"],
    [`r.is-some`, REPLY, "Reply", "is-some", "Option"],
    [`mx.is-none`, MIXED, "Mixed", "is-none", "Option"],
    [`mx.is-err`, MIXED, "Mixed", "is-err", "Result"],
    [`o.get`, OUTCOME, "Outcome", "get", "Map / List / Option / Result"],
    [`o.get-or(0)`, OUTCOME, "Outcome", "get-or", "Map / Option / Result"],
    [`m.to-list`, MAYBE, "Maybe", "to-list", "Set / Option"],
    [`o.get`, OTHER, "O", "get", "Map / List / Option / Result"],
    [`o.get-or(0)`, OTHER, "O", "get-or", "Map / Option / Result"],
    [`o.filter($1 > 0)`, OTHER, "O", "filter", "Map / Set / List / Option"],
    [
      `x.filter(1)`,
      `type Foo(T) = Some(T) | B\nslot x : Foo(Int) = B`,
      "Foo(Int)",
      "filter",
      "Map / Set / List / Option",
    ],
    [`mx.get`, MIXED, "Mixed", "get", "Map / List / Option / Result"],
    [`r.filter($1 > 0)`, REPLY, "Reply", "filter", "Map / Set / List / Option"],
    [
      `b.get`,
      `type Bare = Some | None\nslot b : Bare = None`,
      "Bare",
      "get",
      "Map / List / Option / Result",
    ],
    [
      `t.get`,
      `type Two = Some(Int, Int) | None\nslot t : Two = None`,
      "Two",
      "get",
      "Map / List / Option / Result",
    ],
    [
      `n.get`,
      `type Odd = Some(Int) | None(Int)\nslot n : Odd = Some(1)`,
      "Odd",
      "get",
      "Map / List / Option / Result",
    ],
    [`f.get-err`, `type Fault = Ok(Int) | Err\nslot f : Fault = Err`, "Fault", "get-err", "Result"],
  ])("is E0108 in %s", (access, decls, written, member, owners) => {
    expect(summariesOf(withRoot(`text(${access}.show)`, decls))).toEqual([
      `E0108 ${E0108_UNION_MEMBER(written, member, owners)}`,
    ]);
  });

  it("is E0108 where a fn hands the read back as its result", () => {
    const src = withRoot(
      `text(n.show)`,
      `type Foo(T) = A(T) | B\nfn f(x: Foo(Int)) -> Int = x.filter(1)\nslot n : Int = f(A(1))`,
    );
    expect(summariesOf(src)).toEqual([
      `E0108 ${E0108_UNION_MEMBER("Foo(Int)", "filter", "Map / Set / List / Option")}`,
    ]);
  });

  // `show` reads any value, and an `is-` member tests the variant's tag alone, so a union that
  // names the tag has it.
  it.each([
    ["show, on a union that names no such variant", UNION, `text(u.show)`],
    ["show, on a generic union", GENERIC, `text(x.show)`],
    ["is-ok, on a union that names Ok", OUTCOME, `text(o.is-ok.show)`],
    [
      "is-ok, on a union that names Ok last",
      `type Wait = Pending | Ok(Int)\nslot w : Wait = Pending`,
      `text(w.is-ok.show)`,
    ],
    [
      "is-err, on a union that names only Err",
      `type Failure = Err(Text) | Pending\nslot f : Failure = Pending`,
      `text(f.is-err.show)`,
    ],
    ["is-some, on a union that names Some", MAYBE, `text(m.is-some.show)`],
    [
      "is-none, on a union that names only None",
      `type Slot = None | Taken(Int)\nslot s : Slot = None`,
      `text(s.is-none.show)`,
    ],
    [
      "is-some and is-ok, on a union that names Some and Ok",
      MIXED,
      `text(mx.is-some.show + mx.is-ok.show)`,
    ],
    ["filter on a List", LIST_AND_MAP, `text(xs.filter($1 > 0).length.show)`],
    ["keys on a Map", LIST_AND_MAP, `text(mm.keys.length.show)`],
    ["map on a List", LIST_AND_MAP, `text(xs.map($1 + 1).length.show)`],
  ])("says nothing about the read of %s", (_what, decls, child) => {
    expect(checkSource(withRoot(child, decls))).toEqual([]);
  });

  // A member that reads a payload reads it off `_0` once the tag is `Some` or `Ok`, so a union
  // has it only when every variant is one of that receiver's tags, with a payload where the tag
  // has one.
  it.each([
    [PICK, `pick.get`],
    [PICK, `pick.get-or(0)`],
    [PICK, `pick.map($1 + 1)`],
    [PICK, `pick.filter($1 > 0)`],
    [PICK, `pick.flat-map(Some($1))`],
    [PICK, `pick.or(Some(1))`],
    [PICK, `pick.to-list`],
    [PICK, `pick.is-none`],
    [`type Last = None | Some(Int)\nslot l : Last = None`, `l.get-or(0)`],
    [REPLY, `r.get`],
    [REPLY, `r.get-or(0)`],
    [REPLY, `r.get-err`],
    [REPLY, `r.map($1 + 1)`],
    [REPLY, `r.map-err($1)`],
    [REPLY, `r.flat-map(Ok($1))`],
    [REPLY, `r.or(Ok(1))`],
    [REPLY, `r.to-option`],
    [REPLY, `r.is-err`],
    [`type Gen(T) = Ok(T) | Err(Text)\nslot g : Gen(Int) = Ok(1)`, `g.get-or(0)`],
  ])("says nothing about the read, on `%s`, of `%s`", (decls, access) => {
    expect(checkSource(withRoot(`text(${access}.show)`, decls))).toEqual([]);
  });

  // The result is typed as the `Option` or `Result` the union reads as would type it, and an `is-`
  // member is a `Bool` on any union that has it.
  it.each([
    [PICK, `fn f(p: Pick) -> Text = p.get`, "Text", "Int"],
    [PICK, `fn f(p: Pick) -> Text = p.get-or(0)`, "Text", "Int"],
    [PICK, `fn f(p: Pick) -> Int = p.to-list`, "Int", "List(Int)"],
    [PICK, `fn f(p: Pick) -> Int = p.filter($1 > 0)`, "Int", "Pick"],
    [REPLY, `fn f(r: Reply) -> Int = r.or(Ok(1))`, "Int", "Reply"],
    [REPLY, `fn f(r: Reply) -> Int = r.get-err`, "Int", "Text"],
    [REPLY, `fn f(r: Reply) -> Int = r.to-option`, "Int", "Option(Int)"],
    [OUTCOME, `fn f(o: Outcome) -> Text = o.is-ok`, "Text", "Bool"],
    [
      `type Health = Ok | Degraded | Down\nslot h : Health = Ok`,
      `fn f(h: Health) -> Text = h.is-ok`,
      "Text",
      "Bool",
    ],
  ])("types the read, on `%s`, in `%s`", (decls, fn, declared, read) => {
    expect(summariesOf(withRoot(`text("x")`, `${decls}\n${fn}`))).toEqual([
      `E0201 Expected ${declared} but got ${read}`,
    ]);
  });

  // `filter` and `or` hand back the receiver, or a value of its type.
  it.each([
    [PICK, `pick := pick.filter($1 > 0)`],
    [PICK, `pick := pick.or(Some(1))`],
    [REPLY, `r := r.or(Ok(1))`],
  ])("writes a read that hands back the union to the union, on `%s`: `%s`", (decls, body) => {
    expect(checkSource(withBody(decls, body))).toEqual([]);
  });

  // A member that takes an argument is a call on a union as on the receiver it reads as.
  it.each([
    [PICK, `pick`],
    [REPLY, `r`],
    [`slot res : Result(Int, Text) = Err("e")`, `res`],
  ])("is E0213 without its argument, on `%s`", (decls, name) => {
    expect(summariesOf(withRoot(`text(${name}.get-or.show)`, decls))).toEqual([
      `E0213 Method ".get-or" expects 1 argument(s) but got 0`,
    ]);
  });

  it.each([
    ["a member the union has none of", UNION, `input(bind=u.length)`],
    ["a payload reader on a union with another variant", OTHER, `input(bind=o.get)`],
  ])("is E0108 alone in a bound control's target, for %s", (_what, decls, child) => {
    expect(codesOf(withRoot(child, decls))).toEqual(["E0108"]);
  });
});

// A member is never a step of a path but `.get`, and a union has no fields: the write would add a
// key to the variant the value holds.
describe("a member step written on a union", () => {
  it.each([
    [`u.show := 1`, UNION, "U", "show"],
    [`u.show["k"] := "x"`, UNION, "U", "show"],
    [`u.show[0] := "x"`, UNION, "U", "show"],
    [`u.show.x := 1`, UNION, "U", "show"],
    [`o.is-ok := true`, OUTCOME, "Outcome", "is-ok"],
    [`m.is-some := true`, MAYBE, "Maybe", "is-some"],
    [`pick.to-list := []`, PICK, "Pick", "to-list"],
  ])("is E0602 at the member, and alone, in %s", (body, decls, written, member) => {
    expect(pointedErrorsOf(withBody(decls, body))).toEqual([
      {
        code: "E0602",
        message: E0602_UNION(written, member),
        text: body.slice(body.indexOf(member)),
      },
    ]);
  });

  it.each([
    ["an alias", `${UNION}\ntype V = U\nslot v : V = Z`, `v.show := 1`, "V", "show"],
    ["a union whose variants carry nothing", FILTER, `filter.show := 1`, "Filter", "show"],
    ["a union written inline", `slot w : A(Int) | Z = Z`, `w.show := 1`, "A(Int) | Z", "show"],
    [
      "a union whose payload declares the member's name as a field",
      `type P = Ok({is-ok: Bool}) | Z\nslot p : P = Z`,
      `p.is-ok := true`,
      "P",
      "is-ok",
    ],
    ["a stdlib union", `slot fv : FormValue = TextV("")`, `fv.show := 1`, "FormValue", "show"],
  ])("names the union as the program writes it, through %s", (_how, decls, body, written, member) => {
    expect(summariesOf(withBody(decls, body))).toEqual([`E0602 ${E0602_UNION(written, member)}`]);
  });

  // A name the union has no member for names nothing to write through either.
  it.each([
    [`u.length := 1`, UNION, "U", "length", "List / Text"],
    [`u.is-ok := true`, UNION, "U", "is-ok", "Result"],
    [`u.get := 1`, UNION, "U", "get", "Map / List / Option / Result"],
    [`x.keys := []`, GENERIC, "Foo(Int)", "keys", "Map"],
    [`o.is-some := true`, OUTCOME, "Outcome", "is-some", "Option"],
    [
      `p.length := 1`,
      `type P = A({length: Int}) | Z\nslot p : P = Z`,
      "P",
      "length",
      "List / Text",
    ],
    [`fv.size := 1`, `slot fv : FormValue = TextV("")`, "FormValue", "size", "Map / Set"],
    [`m.is-none := true`, MAYBE, "Maybe", "is-none", "Option"],
    [`o.get := 9`, OTHER, "O", "get", "Map / List / Option / Result"],
    [`o.get := 1`, OUTCOME, "Outcome", "get", "Map / List / Option / Result"],
    [`m.get := 1`, MAYBE, "Maybe", "get", "Map / List / Option / Result"],
  ])("is E0108 at the member, and alone, in %s", (body, decls, written, member, owners) => {
    expect(pointedErrorsOf(withBody(decls, body))).toEqual([
      {
        code: "E0108",
        message: E0108_UNION_MEMBER(written, member, owners),
        text: body.slice(body.indexOf(member)),
      },
    ]);
  });

  // `.get` unwraps `Some` and `Ok` by their tags, so it is a step on a union whose every variant is
  // a tag of an `Option` or a `Result`. A payload that declares `get` as a field changes neither
  // side: the step reads the variant, never its payload.
  it.each([
    ["written on a union of Some and None", withBody(PICK, `pick.get := 1`)],
    ["written on a union of Ok and Err", withBody(REPLY, `r.get := 1`)],
    ["written on a payload that declares get", withBody(GET_FIELD, `p.get := {get: 1}`)],
    ["read on a payload that declares get", withRoot(`text(p.get.show)`, GET_FIELD)],
  ])("says nothing about .get %s", (_side, src) => {
    expect(checkSource(src)).toEqual([]);
  });

  it("is E0602 beside the E0117 of a payload whose type name resolves to nothing", () => {
    expect(codesOf(withBody(MYSTERY, `w.show := 1`))).toEqual(["E0117", "E0602"]);
  });
});

describe("the write side answers the read side's question too", () => {
  it("reports an unknown member on a known receiver as E0108", () => {
    const errs = checkSource(withBody(`slot name : Text = "abc"`, `name.frist := 9`));
    expect(errs.map((x) => x.code)).toContain("E0108");
  });

  it("still reports an unknown member on a record as E0108", () => {
    const errs = checkSource(
      withBody(`type Rec = { title: Text }\nslot rec : Rec = { title: "" }`, `rec.nope := 1`),
    );
    expect(errs.map((x) => x.code)).toContain("E0108");
  });

  it("reports a member of a number on a non-numeric receiver as E0108, not E0602", () => {
    const errs = checkSource(withBody(`slot s : Text = ""`, `s.abs := 1`));
    expect(errs.map((x) => x.code)).toEqual(["E0108"]);
    expect(errs[0]?.message).toContain("Int / Float");
  });

  it.each([
    [`slot s : Text = ""`, `s.abs`, "E0108"],
    [`slot s : Text = ""`, `s.frist`, "E0108"],
    [`slot xs : List(Int) = []`, `xs.nope`, "E0108"],
    [`type Rec = { title: Text }\nslot rec : Rec = { title: "" }`, `rec.nope`, "E0108"],
  ])("%s / %s reads and writes to the same code", (decls, access, code) => {
    const write = codesOf(withBody(decls, `${access} := 1`));
    const read = codesOf(withBody(`${decls}\nslot sink : Int = 0`, `sink := ${access}`));
    expect(write).toContain(code);
    expect(read).toContain(code);
    expect(write.filter((c) => c === code)).toEqual(read.filter((c) => c === code));
  });
});

// However the Set is reached, the step into it is the same step, on either side of `:=`, and both
// messages name the receiver's type as the program writes it.
const SET_REACHED: [how: string, decls: string, step: string, written: string][] = [
  [
    "a record field",
    `type Doc = { tags: Set(Text) }\nslot doc : Doc = { tags: [] }`,
    `doc.tags["a"]`,
    "Set(Text)",
  ],
  ["an alias", `type Tags = Set(Text)\nslot tags : Tags = []`, `tags["a"]`, "Tags"],
  ["a nominal type", `type Tags = nominal Set(Text)\nslot tags : Tags = []`, `tags["a"]`, "Tags"],
  ["an element of a List", `slot sets : List(Set(Int)) = []`, `sets[0][1]`, "Set(Int)"],
  ["a value of a Map", `slot byKey : Map(Text, Set(Int)) = {}`, `byKey["a"][1]`, "Set(Int)"],
  ["the payload of an Option", `slot maybe : Option(Set(Int)) = None`, `maybe.get[1]`, "Set(Int)"],
];

const E0602_SET = (written: string): string =>
  `Cannot assign through an index into "${written}": a Set has members, not places — use .add / .remove / .toggle`;
const E0232 = (written: string): string =>
  `Cannot read through an index into "${written}": a Set has members, not places — use .has`;

/** A tile that shows `expr`, the smallest program that reads it. */
const shown = (decls: string, expr: string): string =>
  withRoot(`text("v: " + ${expr}.show)`, decls);

/** The source text from the key of the last index in `step` to the end of its line in `shown`. */
const fromLastKey = (step: string): string => `${step.slice(step.lastIndexOf("[") + 1)}.show))`;

describe("an index step into a Set", () => {
  it("is E0602, naming the Set and the members that change it", () => {
    const errs = checkSource(withBody(`slot tags : Set(Int) = []`, `tags[7] := 8`));
    const e = errs.find((x) => x.code === "E0602");
    expect(e?.kind).toBe("unassignable-member");
    expect(e?.message).toBe(E0602_SET("Set(Int)"));
  });

  it("is reported once, with no type mismatch on the right-hand side behind it", () => {
    const errs = checkSource(withBody(`slot tags : Set(Int) = []`, `tags[7] := "not an Int"`));
    expect(errs.map((x) => x.code)).toEqual(["E0602"]);
  });

  // The right-hand side is not checked past a step that names no place, so any value will do.
  it.each(SET_REACHED)("is E0602 where the Set is %s", (_how, decls, step, written) => {
    const errs = checkSource(withBody(decls, `${step} := 1`));
    expect(errs.map((e) => [e.code, e.message])).toEqual([["E0602", E0602_SET(written)]]);
  });
});

describe("an index read into a Set", () => {
  it("is E0232, naming the Set and pointing at .has", () => {
    const errs = checkSource(shown(`slot s : Set(Int) = [5]`, `s[5]`));
    expect(errs.map((x) => [x.code, x.kind, x.message])).toEqual([
      ["E0232", "index-into-set", E0232("Set(Int)")],
    ]);
  });

  // The key says which index it is when the Set is reached through another.
  it.each(SET_REACHED)("is E0232 at the key where the Set is %s", (_how, decls, step, written) => {
    expect(pointedErrorsOf(shown(decls, step))).toEqual([
      { code: "E0232", message: E0232(written), text: fromLastKey(step) },
    ]);
  });

  // A bound control reads its target before it writes one.
  it.each([
    ["an input", `input(bind=tags["a"])`],
    ["a check", `check(bind=tags["a"])`],
  ])("is E0232 at the target of %s", (_how, control) => {
    const src = withApp(`slot tags : Set(Text) = []\ntile App = column(${control})`);
    expect(codesOf(src)).toEqual(["E0232"]);
  });

  it("stays silent on a receiver whose type name resolves to nothing", () => {
    const codes = codesOf(shown(`slot s : Sett(Int) = []`, `s[1]`));
    expect(codes).toContain("E0117");
    expect(codes).not.toContain("E0232");
  });
});

const E0238 = (written: string): string =>
  `Cannot read through an index into "${written}": an index names a place only in a Map or a List`;

// The receivers the step on the left of `:=` refuses with E0602, a Set and a record aside.
const NO_PLACES_REACHED: [what: string, decls: string, step: string, written: string][] = [
  ["an Int", `slot n : Int = 5`, `n[0]`, "Int"],
  ["a Float", `slot x : Float = 0.5`, `x[0]`, "Float"],
  ["a Text", `slot t : Text = "abc"`, `t[0]`, "Text"],
  ["a Bool", `slot b : Bool = false`, `b[0]`, "Bool"],
  ["an Option", `slot o : Option(Int) = Some(1)`, `o[0]`, "Option(Int)"],
  ["a Result", `slot res : Result(Int, Text) = Ok(1)`, `res[0]`, "Result(Int, Text)"],
  ["a Tuple", `slot p : Tuple(Int, Int) = (1, 2)`, `p[0]`, "Tuple(Int, Int)"],
  ["a union", `type Filter = All | Done\nslot f : Filter = All`, `f[0]`, "Filter"],
  ["an alias of Int", `type Count = Int\nslot c : Count = 0`, `c[0]`, "Count"],
  ["a nominal Int", `type Id = nominal Int\nslot id : Id = 0`, `id[0]`, "Id"],
  ["a List's Int element", `slot xs : List(Int) = [1, 2, 3]`, `xs[0][0]`, "Int"],
  ["a Map's Text value", `slot m : Map(Text, Text) = {}`, `m["k"][0]`, "Text"],
  ["an Option's payload", `slot o : Option(Int) = Some(1)`, `o.get[0]`, "Int"],
  ["a record's Int field", `type R = { a: Int }\nslot r : R = { a: 1 }`, `r.a[0]`, "Int"],
];

describe("an index read into a receiver with no places", () => {
  it("is E0238, naming the receiver as the program writes it", () => {
    const errs = checkSource(shown(`slot word : Text = "abc"`, `word[0]`));
    expect(errs.map((x) => [x.code, x.kind, x.message])).toEqual([
      ["E0238", "unindexable-read", E0238("Text")],
    ]);
  });

  it.each(NO_PLACES_REACHED)("is E0238 at the key on %s", (_what, decls, step, written) => {
    expect(pointedErrorsOf(shown(decls, step))).toEqual([
      { code: "E0238", message: E0238(written), text: fromLastKey(step) },
    ]);
  });

  // The read has no type, so nothing after it is judged against one.
  it.each([
    ["shown as a value builtin's content", `slot word : Text = "abc"`, `text(word[0])`],
    ["an operand of +", `slot n : Int = 5`, `text((n[0] + 1).show)`],
    [
      "an operand of + read off an Option",
      `slot o : Option(Int) = Some(1)`,
      `text((o[0] + 1).show)`,
    ],
    ["the receiver of a member", `slot n : Int = 5`, `text(n[0].foo.show)`],
  ])("is reported once as %s", (_how, decls, child) => {
    expect(codesOf(withRoot(child, decls))).toEqual(["E0238"]);
  });

  it("stays silent on a receiver whose type name resolves to nothing", () => {
    expect(codesOf(shown(`slot u : Mystery = 0`, `u[0]`))).toEqual(["E0117"]);
  });
});

// The read has no type, so a position that expects one, and a step after it, add nothing.
describe.each([
  {
    code: "E0232",
    into: "a Set",
    decl: `slot s : Set(Int) = [5]`,
    read: `s[5]`,
    param: `Set(Int)`,
    arg: `[5]`,
  },
  { code: "E0238", into: "an Int", decl: `slot s : Int = 5`, read: `s[0]`, param: `Int`, arg: `5` },
  {
    code: "E0238",
    into: "a record by a key that is no Text",
    decl: `slot s : {a: Int} = {a: 1}`,
    read: `s[0]`,
    param: `{a: Int}`,
    arg: `{a: 1}`,
  },
  {
    code: "E0108",
    into: "a record by a key that names no field",
    decl: `slot s : {a: Int} = {a: 1}`,
    read: `s["nope"]`,
    param: `{a: Int}`,
    arg: `{a: 1}`,
  },
])("an index read into $into is $code alone", ({ code, decl, read, param, arg }) => {
  it.each([
    ["a Text", `slot t : Text = ""`, `t := ${read}`],
    ["a Bool", `slot b : Bool = false`, `b := ${read}`],
    ["an if condition", `slot k : Int = 0`, `if ${read} then k := 1`],
  ])("where %s is expected", (_how, other, body) => {
    expect(codesOf(withBody(`${decl}\n${other}`, body))).toEqual([code]);
  });

  it("as a fn body checked against its declared result", () => {
    const src = withApp(
      `fn f(s: ${param}) -> Bool = ${read}\ntile App = column(text(f(${arg}).show))`,
    );
    expect(codesOf(src)).toEqual([code]);
  });

  it("with a step after it", () => {
    expect(codesOf(shown(decl, `${read}.foo`))).toEqual([code]);
  });
});

describe("a membership read and the other index reads stay legal", () => {
  it.each([
    ["Set.has", `slot s : Set(Int) = [5]`, `s.has(5)`],
    ["Set.has through .get", `slot maybe : Option(Set(Int)) = None`, `maybe.get.has(1)`],
    ["a List index", `slot xs : List(Int) = [1]`, `xs[0]`],
    ["a Map index", `slot m : Map(Text, Int) = {"a": 1}`, `m["a"]`],
    ["a Map keyed by a Set", `slot s : Set(Int) = []\nslot m : Map(Set(Int), Int) = {}`, `m[s]`],
    // language.md: a literal key reads the field it names, a computed one a value of no type.
    ["a record through a literal key", `type R = { a: Int }\nslot r : R = { a: 1 }`, `r["a"]`],
    [
      "a record through an alias, by a literal key",
      `type R = { a: Int }\ntype R2 = R\nslot r : R2 = { a: 1 }`,
      `r["a"]`,
    ],
    [
      "a nominal record, by a literal key",
      `type N = nominal { a: Int }\nslot r : N = { a: 1 }`,
      `r["a"]`,
    ],
    [
      "a record through a computed key",
      `type R = { a: Int }\nslot r : R = { a: 1 }\nslot k : Text = "a"`,
      `r[k]`,
    ],
  ])("accepts %s", (_how, decls, expr) => {
    expect(checkSource(shown(decls, expr))).toEqual([]);
  });

  // `{}` is the empty Map and the empty Set alike, so a fold it starts has an
  // accumulator of no known type, and a false error there is worse than silence.
  it.each([
    ["the accumulator of a fold from {}", `slot xs : List(Int) = [1]`, `xs.fold({}, $1[$2])`],
  ])("says nothing about an index into %s", (_how, decls, expr) => {
    expect(checkSource(shown(decls, expr))).toEqual([]);
  });
});

describe("an index step into a receiver with no places", () => {
  it.each([
    ["an Int", `slot n : Int = 5`, `n[0] := 7`, "Int"],
    ["a Text", `slot t : Text = "abc"`, `t[0] := "z"`, "Text"],
    ["a Bool", `slot b : Bool = false`, `b[0] := true`, "Bool"],
    ["an Option", `slot o : Option(Int) = Some(1)`, `o[0] := 5`, "Option(Int)"],
    ["a Result", `slot res : Result(Int, Text) = Ok(1)`, `res[0] := 5`, "Result(Int, Text)"],
    ["a Tuple", `slot p : Tuple(Int, Int) = (1, 2)`, `p[0] := 3`, "Tuple(Int, Int)"],
    ["a union", `type Filter = All | Done\nslot f : Filter = All`, `f[0] := Done`, "Filter"],
    ["a record", `type R = { a: Int }\nslot r : R = { a: 1 }`, `r[0] := 2`, "R"],
    ["an alias of Int", `type Count = Int\nslot c : Count = 0`, `c[0] := 1`, "Count"],
    ["a List's Int element", `slot xs : List(Int) = [1, 2, 3]`, `xs[0][0] := 9`, "Int"],
    ["a Map's Text value", `slot m : Map(Text, Text) = {}`, `m["k"][0] := "v"`, "Text"],
    ["an Option's payload", `slot o : Option(Int) = Some(1)`, `o.get[0] := 5`, "Int"],
  ])("is E0602 on %s, at the step and alone", (_what, decls, body, name) => {
    const src = withBody(decls, body);
    const errs = checkSource(src);
    expect(errs.map((e) => e.code)).toEqual(["E0602"]);
    expect(errs[0]?.kind).toBe("unassignable-member");
    expect(errs[0]?.message).toBe(
      `Cannot assign through an index into "${name}": an index names a place only in a Map or a List`,
    );
    expect(textAt(src, defined(errs[0], "an E0602").pos)).toBe(body.slice(body.lastIndexOf("[")));
  });

  it("is E0602 on a record, and a key that names one of its fields gets that field's step", () => {
    const decls = `type R = { a: Int }\nslot r : R = { a: 1 }`;
    const errs = checkSource(withBody(decls, `r["a"] := "oops"`));
    expect(errs.map((e) => e.code)).toEqual(["E0602"]);
    expect(errs[0]?.message).toBe(
      `Cannot assign through an index into "R": an index names a place only in a Map or a List — write the field step ".a"`,
    );
    expect(codesOf(withBody(decls, `r.a := "oops"`))).toEqual(["E0201"]);
  });

  // The hint is read off the record the type stands for, and the message names the type as written.
  it.each([
    [
      "a generic record",
      `type Box(T) = { v: T }\nslot b : Box(Int) = { v: 1 }`,
      `b["v"] := 2`,
      "Box(Int)",
      ".v",
    ],
    [
      "an alias of a record",
      `type R = { a: Int }\ntype S = R\nslot s : S = { a: 1 }`,
      `s["a"] := 2`,
      "S",
      ".a",
    ],
    [
      "a nominal record",
      `type N = nominal { a: Int }\nslot n : N = { a: 1 }`,
      `n["a"] := 2`,
      "N",
      ".a",
    ],
    [
      "a record reached through a path",
      `type R = { a: Int }\nslot m : Map(Text, R) = {}`,
      `m["k"]["a"] := 2`,
      "R",
      ".a",
    ],
    ["a File", `slot f : Option(File) = None`, `f.get["name"] := "x"`, "File", ".name"],
  ])("names the field step on %s", (_what, decls, body, name, field) => {
    const errs = checkSource(withBody(decls, body));
    expect(errs.map((e) => e.code)).toEqual(["E0602"]);
    expect(errs[0]?.message).toBe(
      `Cannot assign through an index into "${name}": an index names a place only in a Map or a List — write the field step "${field}"`,
    );
  });

  it.each([
    ["a key that is no field of the record", `r["b"] := 2`],
    ["a key that is not written as a literal", `r[k] := 2`],
  ])("names no field step for %s", (_what, body) => {
    const decls = `type R = { a: Int }\nslot r : R = { a: 1 }\nslot k : Text = "a"`;
    const errs = checkSource(withBody(decls, body));
    expect(errs.map((e) => e.code)).toEqual(["E0602"]);
    expect(errs[0]?.message).not.toContain("field step");
  });

  it("reports the first step that names no place, not every step after it", () => {
    const body = `n[0][1] := 7`;
    const src = withBody(`slot n : Int = 5`, body);
    const errs = checkSource(src);
    expect(errs.map((e) => e.code)).toEqual(["E0602"]);
    expect(errs[0]?.message).toContain('into "Int"');
    expect(textAt(src, defined(errs[0], "an E0602").pos)).toBe(body.slice(body.indexOf("[")));
  });

  it.each([
    ["a name that resolves to nothing", `slot u : Mystery = 0`, `u[0] := 1`],
    [
      "an applied name that resolves to nothing",
      `type Dict(V) = Map(Text, V)\nslot d : Dcit(Int) = {}`,
      `d["k"] := 1`,
    ],
  ])("stays silent on a receiver whose type is not known: %s", (_what, decls, body) => {
    expect(codesOf(withBody(decls, body))).toEqual(["E0117"]);
  });
});

describe("an index step into a List or a Map stays legal", () => {
  it("accepts a List index write of the element type", () => {
    expect(checkSource(withBody(`slot xs : List(Int) = [1, 2, 3]`, `xs[0] := 7`))).toEqual([]);
  });

  it("checks the right-hand side of a List index write against the element type", () => {
    expect(codesOf(withBody(`slot xs : List(Int) = [1, 2, 3]`, `xs[0] := "x"`))).toContain("E0201");
  });

  it("accepts a Map index write of the value type", () => {
    expect(checkSource(withBody(`slot m : Map(Text, Int) = {}`, `m["a"] := 1`))).toEqual([]);
  });

  // A Map or a List the program names some other way is still a Map or a List, and the
  // right-hand side is still checked against its element or value type.
  it.each([
    ["an alias of a Map", `type Inv = Map(Text, Int)\nslot t : Inv = {}`, `t["a"]`, `1`, `"x"`],
    ["a nominal Map", `type Inv = nominal Map(Text, Int)\nslot t : Inv = {}`, `t["a"]`, `1`, `"x"`],
    ["a nominal List", `type Ids = nominal List(Int)\nslot t : Ids = [1]`, `t[0]`, `2`, `"x"`],
    [
      "a generic alias of a List",
      `type Box(T) = List(T)\nslot t : Box(Int) = [1]`,
      `t[0]`,
      `2`,
      `"x"`,
    ],
    [
      "a generic alias of a Map",
      `type Tbl(K, V) = Map(K, V)\nslot t : Tbl(Text, Int) = {}`,
      `t["a"]`,
      `1`,
      `"x"`,
    ],
    ["the stdlib FormData", `slot t : FormData = {}`, `t["a"]`, `TextV("x")`, `1`],
  ])("writes through %s", (_what, decls, place, good, bad) => {
    expect(codesOf(withBody(decls, `${place} := ${good}`))).toEqual([]);
    expect(codesOf(withBody(decls, `${place} := ${bad}`))).toEqual(["E0201"]);
  });
});

describe("a List index is an Int", () => {
  const list = `slot xs : List(Int) = [1, 2, 3]\nslot picked : Int = 0`;

  it.each([
    ["Text", `slot k : Text = "0"`],
    ["Float", `slot k : Float = 0.5`],
  ])("reports a %s index on the left of := as E0201", (name, decl) => {
    const errs = checkSource(withBody(`${list}\n${decl}`, `xs[k] := 7`));
    expect(errs.map((x) => x.code)).toEqual(["E0201"]);
    expect(errs[0]?.message).toBe(`Expected Int but got ${name}`);
  });

  it.each([
    ["Text", `slot k : Text = "0"`],
    ["Float", `slot k : Float = 0.5`],
  ])("reports a %s index on the right of := as E0201", (name, decl) => {
    const errs = checkSource(withBody(`${list}\n${decl}`, `picked := xs[k]`));
    expect(errs.map((x) => x.code)).toEqual(["E0201"]);
    expect(errs[0]?.message).toBe(`Expected Int but got ${name}`);
  });

  it("reports a whole number spelled as text", () => {
    expect(codesOf(withBody(list, `xs["0"] := 7`))).toEqual(["E0201"]);
  });

  it("reports the index of a List reached through a field", () => {
    const decls = `type Row = { n: Int }\nslot rows : List(Row) = []\nslot k : Text = "0"`;
    expect(codesOf(withBody(decls, `rows[k].n := 7`))).toEqual(["E0201"]);
  });

  it.each([
    ["an Int slot", `slot k : Int = 0`, `xs[k] := 7`],
    ["arithmetic on an Int", `slot k : Int = 0`, `xs[k + 1] := 7`],
    ["a refinement of Int", `type Idx = Int where between(0, 2)\nslot k : Idx = 0`, `xs[k] := 7`],
    ["a negative literal", ``, `xs[-1] := 7`],
  ])("accepts %s", (_how, decl, body) => {
    expect(codesOf(withBody(`${list}\n${decl}`, body))).toEqual([]);
  });

  it("leaves a Map's key to the Map", () => {
    expect(codesOf(withBody(`slot m : Map(Text, Int) = {}`, `m["a"] := 1`))).toEqual([]);
  });
});

describe("the index of List.get is an Int", () => {
  const list = `slot xs : List(Int) = [1, 2, 3]\nslot got : Option(Int) = None`;

  it("reports a Text index in a tile, at the index", () => {
    const src = withApp(
      `slot xs : List(Int) = [1, 2, 3]\ntile App = column(text("g: " + xs.get("0").get-or(-1).show))`,
    );
    expect(pointedErrorsOf(src)).toEqual([
      { code: "E0201", message: "Expected Int but got Text", text: `"0").get-or(-1).show))` },
    ]);
  });

  it.each([
    ["Text", `slot k : Text = "0"`],
    ["Float", `slot k : Float = 0.5`],
  ])("reports a %s index as E0201", (name, decl) => {
    const errs = checkSource(withBody(`${list}\n${decl}`, `got := xs.get(k)`));
    expect(errs.map((x) => x.code)).toEqual(["E0201"]);
    expect(errs[0]?.message).toBe(`Expected Int but got ${name}`);
  });

  it("reports a fractional literal", () => {
    const errs = checkSource(withBody(list, `got := xs.get(0.5)`));
    expect(errs.map((x) => `${x.code} ${x.message}`)).toEqual(["E0201 Expected Int but got Float"]);
  });

  it("holds a List(Float) to an Int index, not to its element type", () => {
    const floats = `slot fs : List(Float) = [1.5, 2.5]\nslot f : Option(Float) = None`;
    expect(codesOf(withBody(floats, `f := fs.get(0)`))).toEqual([]);
    expect(codesOf(withBody(floats, `f := fs.get(1.5)`))).toEqual(["E0201"]);
  });

  it.each([
    ["an alias", `type Nums = List(Int)\nslot ns : Nums = []`, `got := ns.get("0")`],
    ["a nominal type", `type Nums = nominal List(Int)\nslot ns : Nums = []`, `got := ns.get("0")`],
    [
      "a record field",
      `type Doc = { ns: List(Int) }\nslot doc : Doc = { ns: [] }`,
      `got := doc.ns.get("0")`,
    ],
    ["a fn's declared result", `fn nums() -> List(Int) = [1]`, `got := nums().get("0")`],
    [
      "an element of a List",
      `slot xss : List(List(Int)) = [[1]]`,
      `got := xss.get(0).get-or([]).get("0")`,
    ],
  ])("reports the index of a List reached through %s", (_how, decls, body) => {
    expect(codesOf(withBody(`${list}\n${decls}`, body))).toEqual(["E0201"]);
  });

  it("reports the outer index of a nested read, and not the inner one", () => {
    const decls = `${list}\nslot xss : List(List(Int)) = [[1]]`;
    expect(pointedErrorsOf(withBody(decls, `got := xss.get("0").get-or([]).get(0)`))).toEqual([
      { code: "E0201", message: "Expected Int but got Text", text: `"0").get-or([]).get(0)` },
    ]);
  });

  it("reports a fragment's element that is no Int, at the positional", () => {
    const decls = `${list}\nslot ts : List(Text) = []\nslot r : List(Option(Int)) = []`;
    expect(pointedErrorsOf(withBody(decls, `r := ts.map(xs.get($1))`))).toEqual([
      { code: "E0201", message: "Expected Int but got Text", text: "$1))" },
    ]);
  });

  it.each([
    ["a literal", ``, `got := xs.get(0)`],
    ["a negative literal", ``, `got := xs.get(-1)`],
    ["an Int slot", `slot k : Int = 0`, `got := xs.get(k)`],
    ["arithmetic on an Int", `slot k : Int = 0`, `got := xs.get(k + 1)`],
    ["an Int member", `slot name : Text = "ab"`, `got := xs.get(name.length)`],
    [
      "a refinement of Int",
      `type Idx = Int where between(0, 2)\nslot k : Idx = 0`,
      `got := xs.get(k)`,
    ],
    ["an Int fragment's element", ``, `got := xs.map(xs.get($1)).head.get-or(None)`],
    ["a nested read", `slot xss : List(List(Int)) = [[1]]`, `got := xss.get(0).get-or([]).get(0)`],
  ])("accepts %s", (_how, decl, body) => {
    expect(codesOf(withBody(`${list}\n${decl}`, body))).toEqual([]);
  });

  // A call with fewer arguments than the reading takes has none read against it, as for every
  // member; one with more still has its first read as the index, as `Map.get` reads its key.
  it.each([
    ["xs.get()", ``, `got := xs.get()`, ["E0213"]],
    [`xs.get("0", 1)`, ``, `got := xs.get("0", 1)`, ["E0213", "E0201"]],
    [`m.get()`, `slot m : Map(Text, Int) = {}`, `got := m.get()`, ["E0213"]],
    [`m.get(1, 2)`, `slot m : Map(Text, Int) = {}`, `got := m.get(1, 2)`, ["E0213", "E0201"]],
    [
      `o.get("0") on an Option(List(Int))`,
      `slot o : Option(List(Int)) = None\nslot l : List(Int) = []`,
      `l := o.get("0")`,
      ["E0213"],
    ],
  ])("reads the arguments of %s as Map.get and List.get both do", (_call, decl, body, want) => {
    expect(codesOf(withBody(`${list}\n${decl}`, body))).toEqual(want);
  });

  it("leaves a Map's key to the Map", () => {
    const decls = `${list}\nslot m : Map(Text, Int) = {}`;
    expect(codesOf(withBody(decls, `got := m.get("a")`))).toEqual([]);
  });

  it.each([
    ["Text", `slot k : Text = "0"`, ["E0201"]],
    ["Float", `slot k : Float = 0.5`, ["E0201"]],
    ["Option(Int)", `slot k : Option(Int) = None`, ["E0201"]],
    ["Int", `slot k : Int = 0`, []],
    ["a nominal Int", `type Idx = nominal Int\nslot k : Idx = 0`, []],
    ["a refinement of Int", `type Idx = Int where between(0, 2)\nslot k : Idx = 0`, []],
  ])("reads xs[k], xs[k] := v and xs.get(k) alike where k is %s", (_name, decl, want) => {
    const decls = `${list}\nslot picked : Int = 0\n${decl}`;
    expect(codesOf(withBody(decls, `picked := xs[k]`))).toEqual(want);
    expect(codesOf(withBody(decls, `xs[k] := 7`))).toEqual(want);
    expect(codesOf(withBody(decls, `got := xs.get(k)`))).toEqual(want);
  });
});

describe("the bounds of List.slice and the size of List.chunk are Ints", () => {
  const list = `slot xs : List(Int) = [1, 2, 3, 4]
slot part : List(Int) = []
slot parts : List(List(Int)) = []`;

  it("reports a Text argument in a tile, at the argument", () => {
    const src = withApp(
      `slot xs : List(Int) = [1, 2, 3, 4]\ntile App = column(text(xs.slice("1", 2).length.show), text(xs.chunk("2").length.show))`,
    );
    expect(pointedErrorsOf(src)).toEqual([
      {
        code: "E0201",
        message: "Expected Int but got Text",
        text: `"1", 2).length.show), text(xs.chunk("2").length.show))`,
      },
      { code: "E0201", message: "Expected Int but got Text", text: `"2").length.show))` },
    ]);
  });

  const positions = [
    ["the start of slice", `part := xs.slice(k, 2)`],
    ["the end of slice", `part := xs.slice(0, k)`],
    ["the start of a one-argument slice", `part := xs.slice(k)`],
    ["the size of chunk", `parts := xs.chunk(k)`],
  ] as const;
  const mismatches = [
    ["Text", `slot k : Text = "1"`],
    ["Float", `slot k : Float = 1.5`],
  ] as const;

  it.each(
    positions.flatMap(([where, body]) =>
      mismatches.map(([name, decl]) => [where, name, decl, body]),
    ),
  )("reports %s given a %s, at the argument", (_where, name, decl, body) => {
    const src = withBody(`${list}\n${decl}`, body);
    const errs = checkSource(src);
    expect(errs.map((x) => `${x.code} ${x.message}`)).toEqual([
      `E0201 Expected Int but got ${name}`,
    ]);
    expect(errs.map((x) => textAt(src, x.pos))).toEqual([expect.stringMatching(/^k[,)]/)]);
  });

  it.each([
    ["the start of slice", `part := xs.slice(0.5, 2)`],
    ["the end of slice", `part := xs.slice(0, 2.5)`],
    ["the size of chunk", `parts := xs.chunk(2.5)`],
  ])("reports a fractional literal as %s", (_where, body) => {
    const errs = checkSource(withBody(list, body));
    expect(errs.map((x) => `${x.code} ${x.message}`)).toEqual(["E0201 Expected Int but got Float"]);
  });

  // `/` is a `Float` even between two `Int`s, so a halved length needs its `.floor`.
  it.each([
    ["the end of slice", `part := xs.slice(0, xs.length / 2)`, "xs.length / 2)"],
    ["the size of chunk", `parts := xs.chunk(xs.length / 2)`, "xs.length / 2)"],
  ])("reports a division as %s", (_where, body, text) => {
    expect(pointedErrorsOf(withBody(list, body))).toEqual([
      { code: "E0201", message: "Expected Int but got Float", text },
    ]);
  });

  // A fragment's `$1` is typed through its own bindings, apart from the slots and fields above.
  it.each([
    [
      "a fragment's Text element as the start of slice",
      `part := ts.map(xs.slice($1, 4).length)`,
      "$1, 4).length)",
    ],
    [
      "a fragment's Text element as the size of chunk",
      `part := ts.map(xs.chunk($1).length)`,
      "$1).length)",
    ],
    [
      "a Text start of slice on a fragment's element",
      `parts := xss.map($1.slice("0", 1))`,
      `"0", 1))`,
    ],
    [
      "a Text size of chunk on a fragment's element",
      `part := xss.map($1.chunk("2").length)`,
      `"2").length)`,
    ],
  ])("reports %s, at the argument", (_where, body, text) => {
    const decls = `${list}\nslot ts : List(Text) = []\nslot xss : List(List(Int)) = []`;
    expect(pointedErrorsOf(withBody(decls, body))).toEqual([
      { code: "E0201", message: "Expected Int but got Text", text },
    ]);
  });

  it("reports each bound of one slice on its own", () => {
    const src = withBody(list, `part := xs.slice("1", 0.5)`);
    const errs = checkSource(src);
    expect(errs.map((x) => `${x.code} ${x.message} at ${textAt(src, x.pos)}`)).toEqual([
      `E0201 Expected Int but got Text at "1", 0.5)`,
      "E0201 Expected Int but got Float at 0.5)",
    ]);
  });

  it("reports a Text parameter in a fn body", () => {
    const src = withApp(`fn pieces(xs: List(Int), n: Text) -> List(List(Int)) = xs.chunk(n)
tile App = column(text("x"))`);
    expect(checkSource(src).map((x) => `${x.code} ${x.message}`)).toEqual([
      "E0201 Expected Int but got Text",
    ]);
  });

  it("holds a List(Float) to Int bounds, not to its element type", () => {
    const floats = `slot fs : List(Float) = [1.5, 2.5]\nslot fpart : List(Float) = []`;
    expect(codesOf(withBody(floats, `fpart := fs.slice(0, 1)`))).toEqual([]);
    expect(codesOf(withBody(floats, `fpart := fs.slice(0.5, 1)`))).toEqual(["E0201"]);
  });

  it.each([
    ["an alias", `type Nums = List(Int)\nslot ns : Nums = []`, `part := ns.slice("0", 1)`],
    [
      "a nominal type",
      `type Nums = nominal List(Int)\nslot ns : Nums = []`,
      `parts := ns.chunk("1")`,
    ],
    [
      "a record field",
      `type Doc = { ns: List(Int) }\nslot doc : Doc = { ns: [] }`,
      `part := doc.ns.slice(0, "1")`,
    ],
  ])("reports an argument on a List reached through %s", (_how, decls, body) => {
    expect(codesOf(withBody(`${list}\n${decls}`, body))).toEqual(["E0201"]);
  });

  it.each([
    ["literals", ``, `part := xs.slice(1, 3)`],
    ["negative literals", ``, `part := xs.slice(-2, -1)`],
    ["a one-argument slice", ``, `part := xs.slice(1)`],
    ["a literal size", ``, `parts := xs.chunk(2)`],
    ["Int slots", `slot k : Int = 1`, `part := xs.slice(k, k + 1)`],
    ["an Int expression", ``, `part := xs.slice(0, xs.length - 1)`],
    ["an Int slot as the size", `slot k : Int = 2`, `parts := xs.chunk(k * 2)`],
    [
      "a refinement of Int",
      `type Idx = Int where between(0, 3)\nslot k : Idx = 1`,
      `parts := xs.chunk(k)`,
    ],
    ["a nominal Int", `type Idx = nominal Int\nslot k : Idx = 1`, `part := xs.slice(k, k)`],
    ["an Int fragment's element", ``, `part := xs.map(xs.slice($1, 4).length)`],
    [
      "Int bounds on a fragment's element",
      `slot xss : List(List(Int)) = []`,
      `parts := xss.map($1.slice(0, 1))`,
    ],
    [
      "an Int size on a fragment's element",
      `slot xss : List(List(Int)) = []`,
      `part := xss.map($1.chunk(2).length)`,
    ],
    ["a floored division", ``, `part := xs.slice(0, (xs.length / 2).floor)`],
    ["a floored division as the size", ``, `parts := xs.chunk((xs.length / 2).floor)`],
  ])("accepts %s", (_how, decl, body) => {
    expect(codesOf(withBody(`${list}\n${decl}`, body))).toEqual([]);
  });

  it.each([
    ["Text", `slot k : Text = "0"`, ["E0201"]],
    ["Float", `slot k : Float = 0.5`, ["E0201"]],
    ["Option(Int)", `slot k : Option(Int) = None`, ["E0201"]],
    ["Int", `slot k : Int = 0`, []],
    ["a nominal Int", `type Idx = nominal Int\nslot k : Idx = 0`, []],
    ["a refinement of Int", `type Idx = Int where between(0, 2)\nslot k : Idx = 0`, []],
  ])("reads xs[k], the bounds of slice and the size of chunk alike where k is %s", (_n, decl, want) => {
    const decls = `${list}\nslot picked : Int = 0\n${decl}`;
    expect(codesOf(withBody(decls, `picked := xs[k]`))).toEqual(want);
    expect(codesOf(withBody(decls, `part := xs.slice(k, 2)`))).toEqual(want);
    expect(codesOf(withBody(decls, `part := xs.slice(0, k)`))).toEqual(want);
    expect(codesOf(withBody(decls, `part := xs.slice(k)`))).toEqual(want);
    expect(codesOf(withBody(decls, `parts := xs.chunk(k)`))).toEqual(want);
  });
});

describe("a Map index is its key type", () => {
  const ids = `type TodoId = nominal Text
type PostId = nominal Text
type Todo = { done: Bool }
slot notes : Map(TodoId, Text) = {}
slot todos : Map(TodoId, Todo) = {}
slot todo : TodoId = "t1"
slot post : PostId = "p1"
slot shown : Text = ""
slot n : Int = 0`;

  it.each([
    ["a read", ``, `shown := notes[post]`, "Expected TodoId but got PostId"],
    ["a write", ``, `notes[post] := "x"`, "Expected TodoId but got PostId"],
    ["a write through the entry", ``, `todos[post].done := true`, "Expected TodoId but got PostId"],
    [
      "a read of a Text key",
      `slot mt : Map(Text, Int) = {}`,
      `n := mt[1]`,
      "Expected Text but got Int",
    ],
    [
      "a write of an Int key",
      `slot mi : Map(Int, Text) = {}`,
      `mi["a"] := "x"`,
      "Expected Int but got Text",
    ],
    [
      "a Map declared through an alias",
      `type Notes = Map(TodoId, Text)\nslot al : Notes = {}`,
      `al[post] := "x"`,
      "Expected TodoId but got PostId",
    ],
    [
      "the inner Map of a nested index",
      `slot mm : Map(TodoId, Map(PostId, Int)) = {}`,
      `n := mm[todo][todo]`,
      "Expected PostId but got TodoId",
    ],
    [
      "a nominal where one declared over it is the key",
      `type Deep = nominal TodoId\nslot md : Map(Deep, Int) = {}`,
      `n := md[todo]`,
      "Expected Deep but got TodoId",
    ],
  ])("reports %s as E0201 naming the key type", (_what, decls, body, message) => {
    const errs = checkSource(withBody(`${ids}\n${decls}`, body));
    expect(errs.map((x) => x.code)).toEqual(["E0201"]);
    expect(errs[0]?.message).toBe(message);
  });

  it.each([
    ["a key of the key type", ``, `shown := notes[todo]`],
    ["a Text literal into a nominal over Text", ``, `notes["t2"] := "x"`],
    ["a Text into a nominal over Text", `slot t : Text = ""`, `shown := notes[t]`],
    ["a nominal into its base", `slot mt : Map(Text, Int) = {}`, `n := mt[todo]`],
    [
      "a nominal declared over the key type",
      `type Deep = nominal TodoId\nslot deep : Deep = "d"`,
      `todos[deep].done := true`,
    ],
    ["an Int into a Float key", `slot mf : Map(Float, Int) = {}`, `n := mf[1]`],
    [
      "a variant of a union key",
      `type Status = Open | Closed\nslot ms : Map(Status, Int) = {}`,
      `ms[Open] := 1`,
    ],
    [
      "a record literal key",
      `type Key = { a: Int }\nslot mr : Map(Key, Int) = {}`,
      `n := mr[{a: 1}]`,
    ],
    ["a tuple literal key", `slot mp : Map(Tuple(Int, Text), Int) = {}`, `n := mp[(1, "a")]`],
    ["an Option key", `slot mo : Map(Option(Int), Int) = {}`, `n := mo[Some(1)] + mo[None]`],
    ["a key the checker cannot decide", ``, `notes[$el.key] := $el.text`],
  ])("accepts %s", (_what, decls, body) => {
    expect(codesOf(withBody(`${ids}\n${decls}`, body))).toEqual([]);
  });
});

describe("the build agrees with check about a member write", () => {
  it("refuses to emit one", () => {
    const r = compile(withBody(`slot name : Text = "abc"`, `name.length := 9`), {
      runtimeSpecifier: "./runtime.js",
    });
    expect(r.kind === "fail" && r.errors.map((e) => e.code)).toEqual(["E0602"]);
  });

  it.each([
    ["a record", `type R = { a: Int }\nslot r : R = { a: 1 }`, `r["a"] := "oops"`],
    ["an Int", `slot n : Int = 5`, `n[0] := 7`],
    ["a List's Int element", `slot xs : List(Int) = [1]`, `xs[0][0] := 9`],
  ])("refuses to emit an index write into %s", (_what, decls, body) => {
    const r = compile(withBody(decls, body), { runtimeSpecifier: "./runtime.js" });
    expect(r.kind === "fail" && r.errors.map((e) => e.code)).toEqual(["E0602"]);
  });

  it("emits a write to a record field named like a member as a plain key", () => {
    const js = compileOrFail(
      withBody(
        `type Ruler = { length: Int, get: Text }\nslot ruler : Ruler = {length: 0, get: "held"}`,
        `ruler.length := 1\n        ruler.get := "taken"`,
      ),
    );
    expect(js).toContain('"length"');
    expect(js).toContain('"get"');
    expect(js).not.toContain('{"get":true}');
  });

  it("emits the unwrap, then a File's structural field as a key", () => {
    const js = compileOrFail(withBody(`slot f : Option(File) = None`, `f.get.name := "x"`));
    expect(js).toContain('[{"get":true}, "name"]');
  });

  it("emits the unwrap for .get on an Option", () => {
    const js = compileOrFail(
      withBody(`slot draft : Option({title: Text}) = None`, `draft.get.title := "x"`),
    );
    expect(js).toContain('{"get":true}');
  });
});

describe("assignment through .get is an unwrap, not a field named get", () => {
  const source = (decl: string) => `slot draft : ${decl}
reducer edit on=app.start do= draft.get.title := "b"
tile App = column(text("x"))
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

  function buildChecked(src: string): string {
    const program = parse(lex(src));
    check(program);
    return codegen(program, { runtimeSpecifier: "./runtime.js" }).js;
  }

  it("lowers the segment as an unwrap when the receiver is an Option", () => {
    expect(buildChecked(source("Option({title: Text}) = None"))).toContain(
      '[{"get":true}, "title"]',
    );
  });

  it("lowers it as a field when the receiver is a record that has one", () => {
    expect(buildChecked(source('{get: {title: Text}} = {get: {title: "a"}}'))).toContain(
      '["get", "title"]',
    );
  });

  it("checks the value being written against the payload's field type", () => {
    const src = `slot draft : Option({title: Text}) = None
reducer bad on=app.start do= draft.get.title := 3
tile App = column(text("x"))
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
    const errors = checkSource(src);
    expect(errors.map((e) => e.code)).toEqual(["E0201"]);
    expect(errors[0]?.message).toBe("Expected Text but got Int");
  });

  it("reports a member the record does not have, as the read side does", () => {
    const src = `slot rec : {title: Text} = {title: "a"}
reducer bad on=app.start do= rec.get.title := "x"
tile App = column(text(rec.title))
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
    const errors = checkSource(src);
    expect(errors.map((e) => e.code)).toEqual(["E0108"]);
    expect(errors[0]?.message).toBe(
      'Record type has no field or method ".get" — it is a member of Map / List / Option / Result',
    );
  });

  it("keeps the name-based reading when codegen runs without check", () => {
    expect(loweredOf(source('{get: {title: Text}} = {get: {title: "a"}}'))).toContain(
      '[{"get":true}, "title"]',
    );
  });
});
