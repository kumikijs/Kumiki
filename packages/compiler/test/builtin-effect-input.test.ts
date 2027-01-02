import { compile } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { typeToString } from "../src/assignable.ts";
import type { TypeExpr } from "../src/ast.ts";
import { BUILTIN_EFFECT_CAPS, BUILTIN_EFFECTS, REDUCER_REF } from "../src/capabilities.ts";
import { STDLIB_TYPES } from "../src/stdlib-types.ts";
import { checkSource, reservedEffectNameMessage } from "./helpers/diagnostics.ts";

const program = (body: string) => `slot n : Int = 0
slot cfg : {path: Text} = {path: "/"}
slot wide : {path: Text, hash: Text} = {path: "/", hash: "h"}
reducer yes on=ui.click(B) do= n := 1
reducer no  on=ui.click(B) do= n := 2
reducer go  on=ui.click(B) do= ${body}
tile B = button(text="go")
tile App = column(B)
app A
    caps   = [nav.push, nav.replace, nav.back, notification.show, log.write]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const diagnostics = (body: string) =>
  checkSource(program(body)).map((e) => `${e.code} ${e.message}`);

describe("a built-in effect's argument count", () => {
  it.each([
    ["navigate-back(1)", `Effect "navigate-back" expects 0 argument(s) but got 1`],
    ["navigate()", `Effect "navigate" expects 1 argument(s) but got 0`],
    [
      `log({level: "info", message: "m", data: {}}, 43)`,
      `Effect "log" expects 1 argument(s) but got 2`,
    ],
    ["toast()", `Effect "toast" expects 1 argument(s) but got 0`],
  ])("emit %s is E0213", (call, message) => {
    expect(diagnostics(`emit ${call}`)).toEqual([`E0213 ${message}`]);
  });
});

describe("a built-in effect's argument type", () => {
  it('emit navigate("/about") is E0202 against the record navigate takes', () => {
    expect(diagnostics(`emit navigate("/about")`)).toEqual([
      "E0202 Expected {path: Text, params: Map(Text, Text), query: Map(Text, Text or List(Text)), external: Bool} but got Text",
    ]);
  });

  it.each([
    [
      `toast("Saved")`,
      "E0202 Expected {kind: Text, text: Text, duration: Option(Duration), dismiss: Text} but got Text",
    ],
    [`scroll-to("top")`, "E0202 Expected {x: Int, y: Int} but got Text"],
    [`toast({kind: "info", text: 42, duration: None})`, "E0202 Expected Text but got Int"],
    [`navigate({path: 1})`, "E0202 Expected Text but got Int"],
    [
      `navigate({path: "https://example.com", external: "yes"})`,
      "E0202 Expected Bool but got Text",
    ],
    [`log(42)`, "E0202 Expected {level: Text, message: Text, data: Map(Text, Text)} but got Int"],
    [`confirm({title: 3, onYes: yes, onNo: no})`, "E0202 Expected Text but got Int"],
    [`confirm({title: "t", message: 3, onYes: yes, onNo: no})`, "E0202 Expected Text but got Int"],
  ])("emit %s", (call, expected) => {
    expect(diagnostics(`emit ${call}`)).toEqual([expected]);
  });

  it("names the whole in= when a value of another record type is passed", () => {
    expect(diagnostics(`emit navigate(wide)`)).toEqual([
      "E0202 Expected {path: Text, params: Map(Text, Text), query: Map(Text, Text or List(Text)), external: Bool} but got {path: Text, hash: Text}",
    ]);
  });

  it.each([
    [`confirm({title: "t", onYes: 42, onNo: no})`, "E0202 Expected ReducerRef but got Int"],
    [`confirm({title: "t", onYes: yes, onNo: n > 0})`, "E0202 Expected ReducerRef but got Bool"],
    // A bare name is resolved as a reducer, and one that is not is E0103 alone.
    [
      `confirm({title: "t", onYes: yes, onNo: n})`,
      `E0103 confirm "onNo" refers to undefined reducer "n"`,
    ],
    [`confirm({title: "t", onYes: yes, onNo: "no"})`, "E0202 Expected ReducerRef but got Text"],
  ])("emit %s: onYes / onNo name a reducer", (call, expected) => {
    expect(diagnostics(`emit ${call}`)).toEqual([expected]);
  });

  it("reports a field navigate does not take", () => {
    expect(diagnostics(`emit navigate({path: "/", hash: "x"})`).map((d) => d.slice(0, 5))).toEqual([
      "E0215",
    ]);
  });
});

describe("the reducers a confirm names, wherever the call is written", () => {
  const written = {
    "an emit": (call: string) => `reducer ask on=ui.click(B) do= emit ${call}\n${app("")}`,
    "an emit whose id is kept": (call: string) =>
      `slot asked : EffectId = EffectId.none\nreducer ask on=ui.click(B) do= asked := emit ${call}\n${app("")}`,
    "an app.init entry": (call: string) => app(call),
    "an expect.effects argument": (call: string) => `${app("")}
reducer ask on=ui.click(B) do= emit confirm({title: "t", onYes: yes, onNo: no})
test t =
    reducer-test ask
        given  = {slots: {}, event: {type: ui.click, target: B}}
        expect = {effects: [${call}]}
`,
  };
  const app = (init: string) => `slot n : Int = 0
reducer yes on=ui.click(B) do= n := 1
reducer no  on=ui.click(B) do= n := 2
reducer Up  on=ui.click(B) do= n := 3
tile B = button(text="go")
tile App = column(B, text(n.show))
app A
    caps   = [notification.show]
    routes = {"/" -> App, "/404" -> App}
    init   = [${init}]
`;
  const report = (source: string) => checkSource(source).map((e) => `${e.code} ${e.message}`);
  const positions = Object.entries(written);

  it.each(positions)("are found in %s", (_, position) => {
    expect(report(position(`confirm({title: "t", onYes: yes, onNo: no})`))).toEqual([]);
  });

  it.each(positions)("are reported in %s where no reducer has the name", (_, position) => {
    expect(report(position(`confirm({title: "t", onYes: yes, onNo: n})`))).toEqual([
      `E0103 confirm "onNo" refers to undefined reducer "n"`,
    ]);
  });

  const branched = {
    "an if": (a: string, b: string) => `confirm(if 1 > 0 then ${a} else ${b})`,
    "a match": (a: string, b: string) =>
      `confirm(match Some(1) with | Some(_) -> ${a} | None -> ${b})`,
    "a let": (a: string, b: string) => `confirm(let t = "t" in if 1 > 0 then ${a} else ${b})`,
  };
  const inBranches = Object.entries(branched).flatMap(([form, call]) =>
    positions.map(([position, program]) => ({ form, position, call, program })),
  );

  it.each(inBranches)("are read in each branch of $form of $position", ({ call, program }) => {
    const named = `{title: "t", onYes: yes, onNo: no}`;
    expect(report(program(call(named, named)))).toEqual([]);
    expect(report(program(call(named, `{title: "t", onYes: n, onNo: no}`)))).toEqual([
      `E0103 confirm "onYes" refers to undefined reducer "n"`,
    ]);
  });

  it.each(positions)("are held to a lower-case name in %s", (_, position) => {
    expect(report(position(`confirm({title: "t", onYes: Up, onNo: no})`))).toEqual([
      expect.stringMatching(/^E020[12] Expected ReducerRef but got /),
    ]);
  });

  it("may be left open by an <any-id> in an expect.effects argument, and by no slot's value", () => {
    const expected = written["an expect.effects argument"];
    expect(report(expected(`confirm({title: "t", onYes: <any-id>, onNo: no})`))).toEqual([]);
    expect(report(expected(`confirm({title: "t", onYes: <slots.n>, onNo: no})`))).toEqual([
      "E0201 Expected ReducerRef but got Int",
    ]);
  });

  it("leave a second argument to the count alone", () => {
    expect(report(written["an emit"](`confirm({title: "t", onYes: yes, onNo: no}, 1)`))).toEqual([
      `E0213 Effect "confirm" expects 1 argument(s) but got 2`,
    ]);
  });
});

describe("a field a built-in does not default is required", () => {
  it.each([
    [`navigate({params: {}, query: {}})`, `"path" of type Text`],
    [`navigate-replace({query: {}})`, `"path" of type Text`],
    [`confirm({message: "m", onYes: yes, onNo: no})`, `"title" of type Text`],
    [`confirm({title: "t", onYes: yes})`, `"onNo" of type ReducerRef`],
    [`toast({kind: "info"})`, `"text" of type Text`],
    [`log({level: "info", message: "m"})`, `"data" of type Map(Text, Text)`],
    [`scroll-to({x: 0})`, `"y" of type Int`],
  ])("emit %s is E0214", (call, field) => {
    expect(diagnostics(`emit ${call}`)).toEqual([`E0214 Record literal is missing field ${field}`]);
  });

  it("holds each branch of an if to the fields it leaves out itself", () => {
    expect(
      diagnostics(`emit navigate(if n > 0 then {path: "/"} else {params: {}, query: {}})`),
    ).toEqual([`E0214 Record literal is missing field "path" of type Text`]);
  });
});

describe("the shapes the built-ins take are still accepted", () => {
  it.each([
    `navigate({path: "/", params: {}, query: {}})`,
    `navigate({path: "/", params: {}})`,
    // `params` and `query` default to `{}` when unspecified.
    `navigate({path: "/"})`,
    `navigate-replace({path: "/", query: {"q": "1"}})`,
    `navigate-replace({path: "/"})`,
    `navigate({path: "https://example.com", external: true})`,
    `navigate-replace({path: "https://example.com", query: {"q": "1"}, external: n > 0})`,
    `navigate(cfg)`,
    `navigate(if n > 0 then {path: "/"} else {path: "/", query: {}})`,
    `navigate(let p = {path: "/"} in p)`,
    `navigate-back()`,
    `scroll-to({x: 0, y: 0})`,
    // An `Option` field may be left out: it reads as `None`.
    `toast({kind: "info", text: "notified"})`,
    `toast({kind: "success", text: "Saved", duration: Some(Duration.s(3))})`,
    `log({level: "error", message: "m", data: {}})`,
    `confirm({title: "Discard?", onYes: yes, onNo: no})`,
    `confirm({title: "Discard?", message: "Unsaved edits.", onYes: yes, onNo: no})`,
  ])("emit %s", (call) => {
    expect(diagnostics(`emit ${call}`)).toEqual([]);
  });
});

describe("a declaration under a standard effect's name", () => {
  const shadowed = `effect navigate cap=nav.push in=Text out=Unit map-request={path: $1}\n`;
  const reserved = `E0234 ${reservedEffectNameMessage("navigate")}`;
  it("takes the declaration's in=", () => {
    expect(diagnostics(`emit navigate("/about")\n${shadowed}`)).toEqual([reserved]);
  });
  it("and reports against it", () => {
    expect(diagnostics(`emit navigate({path: "/about"})\n${shadowed}`)).toEqual([
      "E0202 Expected Text but got {path: Text}",
      reserved,
    ]);
  });
});

describe("the standard effect table", () => {
  it("names no type the checker cannot resolve", () => {
    // `?` is the type of a field that takes any value.
    const known = new Set(["?", ...STDLIB_TYPES.map((t) => t.name)]);
    const refs = (t: TypeExpr): TypeExpr[] =>
      t.kind === "TypeRef"
        ? [t]
        : t.kind === "TypeApp"
          ? t.args.flatMap(refs)
          : t.kind === "TypeRecord"
            ? t.fields.flatMap((f) => refs(f.type))
            : [];
    const unresolved = [...BUILTIN_EFFECTS].flatMap(([name, e]) =>
      refs(e.inType)
        .filter((r) => r !== REDUCER_REF && !(r.kind === "TypeRef" && known.has(r.name)))
        .map((r) => `${name}: ${typeToString(r)}`),
    );
    expect(unresolved).toEqual([]);
  });

  it("derives every capability from the same entries", () => {
    expect([...BUILTIN_EFFECT_CAPS]).toEqual([...BUILTIN_EFFECTS].map(([n, e]) => [n, e.cap]));
  });
});

const buildCodes = (body: string) => {
  const r = compile(program(body), { runtimeSpecifier: "./runtime.js" });
  return r.kind === "ok" ? [] : r.errors.map((e) => e.code);
};

describe("the build agrees with check about a standard effect's argument", () => {
  it.each([
    [`emit navigate("/about")`, ["E0202"]],
    [`emit log(42, 43)`, ["E0213"]],
    [`emit navigate({path: "/about"})`, []],
  ])("%s", (body, codes) => {
    expect(buildCodes(body)).toEqual(codes);
  });
});
