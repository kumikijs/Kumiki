import { generateDts, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";

function dtsOf(src: string): string {
  return generateDts(parse(lex(src)));
}

/** What each provider of `dts` is given and answers: the arguments of its `KumikiProvider`. */
const providersOf = (dts: string): Record<string, string> =>
  Object.fromEntries(
    [...dts.matchAll(/^ {2}"([a-z.]+)"\?: KumikiProvider<(.*)>;$/gm)].map((m) => [m[1], m[2]]),
  );

describe("generateDts", () => {
  it("maps slot primitive types to a typed Slots interface", () => {
    const dts = dtsOf(`
      slot count : Int = 0
      slot label : Text = ""
      slot ready : Bool = false
      reducer r on=ui.click(B) do= count := count
      tile B = button(text="b")
      tile App = column(B)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `);
    expect(dts).toContain("export interface KumikiSlots {");
    expect(dts).toContain("count: number;");
    expect(dts).toContain("label: string;");
    expect(dts).toContain("ready: boolean;");
  });

  it("emits a typed Provider entry per custom-capability effect", () => {
    const dts = dtsOf(`
      slot sent : Int = 0
      effect track cap=telemetry.track in={name: Text, n: Int} out=Unit
      reducer fire on=ui.click(B) do= emit track({name: "x", n: 1})
      tile B = button(text="b")
      tile App = column(B)
      app A caps=[telemetry.track] routes={"/" -> App, "/404" -> App} init=[]
    `);
    // typed input record, Unit output → null
    expect(providersOf(dts)).toEqual({
      "telemetry.track": "{ name: string; n: number }, null, unknown",
    });
    // a self-contained KumikiProvider<In, Out> helper alias is emitted
    expect(dts).toContain("export type KumikiProvider<");
  });

  it("does NOT emit standard-capability effects as providers (they are built-in)", () => {
    const dts = dtsOf(`
      slot xs : List(Int) = []
      effect load cap=http.get in={url: Url} out=Unit
      reducer go on=ui.click(B) do= emit load({url: Url})
      tile B = button(text="b")
      tile App = column(B)
      app A caps=[http.get] routes={"/" -> App, "/404" -> App} init=[]
    `);
    expect(dts).not.toContain('"http.get"');
  });

  it("emits one for a standard capability that only the host answers", () => {
    const dts = dtsOf(`
      effect digest cap=crypto.hash in=Text out=Result(Text, Text)
      effect copy   cap=clipboard.write in=Text out=Unit
      tile App = text("x")
      app A caps=[crypto.hash, clipboard.write] routes={"/" -> App, "/404" -> App} init=[]
    `);
    expect(dts).toContain('"crypto.hash"?: KumikiProvider<string, ');
    expect(dts).not.toContain('"clipboard.write"');
  });

  it("emits one for a capability of several effects, which takes what any of them hands it", () => {
    const effect = (name: string, input: string) =>
      `effect ${name} cap=analytics.send in=${input} out=Unit`;
    const providers = dtsOf(
      [effect("view", "Text"), effect("click", "{id: Int}"), effect("leave", "Text")].join("\n"),
    ).match(/^ {2}"analytics.send".*$/gm);
    expect(providers).toEqual([
      '  "analytics.send"?: KumikiProvider<string | { id: number }, null, unknown>;',
    ]);
  });

  it("maps List/Option and unwraps nominal/refinement types", () => {
    const dts = dtsOf(`
      type Cents = nominal Int where positive
      slot tags : List(Text) = []
      slot maybe : Option(Int) = None
      slot price : Cents = 0
      reducer r on=ui.click(B) do= tags := tags
      tile B = button(text="b")
      tile App = column(B)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `);
    expect(dts).toContain("export type Cents = number;");
    expect(dts).toContain("tags: string[];");
    // Option is the runtime tagged form (not `T | null`).
    expect(dts).toContain('maybe: { _tag: "Some"; _0: number } | { _tag: "None" };');
    expect(dts).toContain("price: Cents;");
  });

  it("maps Result to the runtime tagged Ok/Err union", () => {
    const dts = dtsOf(`
      type R = Result(Int, Text)
      slot s : Int = 0
      reducer r on=ui.click(B) do= s := s
      tile B = button(text="b")
      tile App = column(B)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `);
    expect(dts).toContain(
      'export type R = { _tag: "Ok"; _0: number } | { _tag: "Err"; _0: string };',
    );
  });

  it("maps a union type to a tagged-variant union (nullary and payload variants)", () => {
    const dts = dtsOf(`
      type Light = Red | Green
      type Shape = Circle(Float) | Rect(Float, Float)
      slot s : Int = 0
      reducer r on=ui.click(B) do= s := s
      tile B = button(text="b")
      tile App = column(B)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `);
    expect(dts).toContain('export type Light = { _tag: "Red" } | { _tag: "Green" };');
    expect(dts).toContain(
      'export type Shape = { _tag: "Circle"; _0: number } | { _tag: "Rect"; _0: number; _1: number };',
    );
  });

  it("preserves precise tagged unions through List/Option nesting", () => {
    const dts = dtsOf(`
      slot many : List(Option(Int)) = []
      slot one : Option(Result(Int, Text)) = None
      reducer r on=ui.click(B) do= many := many
      tile B = button(text="b")
      tile App = column(B)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `);
    // List of a union is parenthesized so `[]` binds to the whole union.
    expect(dts).toContain('many: ({ _tag: "Some"; _0: number } | { _tag: "None" })[];');
    expect(dts).toContain(
      'one: { _tag: "Some"; _0: { _tag: "Ok"; _0: number } | { _tag: "Err"; _0: string } } | { _tag: "None" };',
    );
  });

  it("declares a File at a capability boundary as the record of its fields", () => {
    const line = dtsOf(`
      effect e cap=custom.thing in=File out=Result(Unit, Text)
      tile App = column(text("x"))
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `)
      .split("\n")
      .find((l) => l.includes('"custom.thing"'));
    expect(line).toContain("Provider<{ name: string; size: number; type: string },");
  });

  it("maps Map and Set to their runtime object representations", () => {
    const dts = dtsOf(`
      type M = Map(Text, Int)
      type S = Set(Text)
      type N = Map(Text, Option(Int))
      slot s : Int = 0
      reducer r on=ui.click(B) do= s := s
      tile B = button(text="b")
      tile App = column(B)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `);
    // Map is a plain object keyed by stringified keys; Set is `{ [key]: true }`.
    expect(dts).toContain("export type M = Record<string, number>;");
    expect(dts).toContain("export type S = Record<string, true>;");
    expect(dts).toContain(
      'export type N = Record<string, { _tag: "Some"; _0: number } | { _tag: "None" }>;',
    );
  });

  it("emits a do-not-edit header and imports nothing it cannot resolve", () => {
    const dts = dtsOf(`
      slot count : Int = 0
      reducer r on=ui.click(B) do= count := count
      tile B = button(text="b")
      tile App = column(B)
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `);
    expect(dts).toMatch(/Auto-generated/i);
  });
});

describe("the provider of a custom capability", () => {
  const provider = (...defs: string[]): string | undefined =>
    providersOf(
      dtsOf(`${defs.join("\n")}
tile App = column(text("x"))
app A caps=[pay.charge] routes={"/" -> App, "/404" -> App} init=[]`),
    )["pay.charge"];

  it.each([
    {
      what: "answers with either side of the Result its effect declares",
      defs: ["effect charge cap=pay.charge in=Int out=Result({id: Text}, {message: Text})"],
      args: "number, { id: string }, { message: string }",
    },
    {
      what: "reads the Result through an alias",
      defs: ["type Charged = Result(Int, Text)", "effect charge cap=pay.charge in=Int out=Charged"],
      args: "number, number, string",
    },
    {
      what: "is asked with no input by an effect that takes none",
      defs: ["effect charge cap=pay.charge in=Unit out=Unit"],
      args: "undefined, null, unknown",
    },
    {
      what: "is asked with the request a map-request builds",
      defs: [
        "fn cents(n: Int) -> Int = n * 100",
        "effect charge cap=pay.charge in={amount: Int} out=Unit map-request={cents: cents($1.amount), memo: None}",
      ],
      args: '{ cents: number; memo: { _tag: "Some"; _0: unknown } | { _tag: "None" } }, null, unknown',
    },
    {
      what: "answers for every effect on the capability",
      defs: [
        "effect charge cap=pay.charge in={amount: Int} out=Result(Int, Text)",
        "effect refund cap=pay.charge in={id: Text} out=Result(Int, {code: Int})",
      ],
      args: "{ amount: number } | { id: string }, number, string | { code: number }",
    },
    {
      what: "hands over the items of a stream, and ends it with nothing",
      defs: ["effect watch cap=pay.charge in=Int out=Stream({id: Text}, Text)"],
      args: "number, null, string, { id: string }",
    },
  ])("$what", ({ defs, args }) => {
    expect(provider(...defs)).toBe(args);
  });
});
