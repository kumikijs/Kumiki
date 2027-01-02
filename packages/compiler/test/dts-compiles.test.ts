import { generateDts, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it, vi } from "vitest";
import { writeTmpFile } from "./helpers/module.ts";
import { scratchRoot } from "./helpers/scratch.ts";
import { tscErrors } from "./helpers/tsc.ts";

vi.setConfig({ testTimeout: 30_000 });

const TMP_ROOT = scratchRoot(import.meta.url);

const dtsOf = (src: string): string => generateDts(parse(lex(src)));

/** Type-check one generated module in isolation; returns formatted diagnostics. */
const tscDiagnostics = (source: string): string[] =>
  tscErrors(writeTmpFile(TMP_ROOT, "dts", "gen.ts", source));

const APP_TAIL = `
  tile App = column(text("x"))
  app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;

describe("generateDts output compiles", () => {
  it("quotes a slot name TypeScript cannot take bare", () => {
    const gen = dtsOf(`slot my-slot : Text = ""${APP_TAIL}`);
    expect(gen).toContain('"my-slot": string;');
    expect(tscDiagnostics(gen)).toEqual([]);
  });

  it("leaves an identifier slot name bare", () => {
    expect(dtsOf(`slot count : Int = 0${APP_TAIL}`)).toContain("count: number;");
  });

  it("names its own helpers apart from user types called Provider/Slots/Providers", () => {
    const gen = dtsOf(`
      type Provider = { a: Int }
      type Slots = { b: Int }
      type Providers = { c: Int }
      slot s : Provider = {a: 1}
      ${APP_TAIL}
    `);
    expect(gen).toContain("export type KumikiProvider<In, Ok, Err, Item = never> = (");
    expect(gen).toContain("export interface KumikiSlots {");
    expect(gen).toContain("export type KumikiProviders = {");
    expect(gen).toContain("export type Provider = { a: number };");
    expect(tscDiagnostics(gen)).toEqual([]);
  });

  it("declares a type whose Kumiki name is not a TypeScript identifier, and names it the same way everywhere", () => {
    const gen = dtsOf(`
      type my-type = { a: Int }
      slot s : my-type = {a: 1}
      ${APP_TAIL}
    `);
    expect(gen).toContain("export type my_type = { a: number };");
    expect(gen).toContain("s: my_type;");
    expect(tscDiagnostics(gen)).toEqual([]);
  });

  it("keeps two type names that lower to the same identifier apart", () => {
    const gen = dtsOf(`
      type my-type = { a: Int }
      type my_type = { b: Int }
      slot s : my-type = {a: 1}
      slot t : my_type = {b: 2}
      ${APP_TAIL}
    `);
    expect(tscDiagnostics(gen)).toEqual([]);
    const sType = /\bs: (\w+);/.exec(gen)?.[1];
    const tType = /\bt: (\w+);/.exec(gen)?.[1];
    expect(sType).toBeDefined();
    expect(tType).toBeDefined();
    expect(sType).not.toBe(tType);
  });

  it("emits a generic alias with its parameters", () => {
    const gen = dtsOf(`
      type Box(T) = { x: T }
      slot s : Box(Int) = {x: 1}
      ${APP_TAIL}
    `);
    expect(gen).toContain("export type Box<T> = { x: T };");
    expect(gen).toContain("s: Box<number>;");
    expect(tscDiagnostics(gen)).toEqual([]);
  });

  it("keeps two type parameters that lower to the same identifier apart", () => {
    const gen = dtsOf(`
      type Box(a-b, a_b) = { x: a-b, y: a_b }
      slot s : Box(Int, Text) = {x: 1, y: ""}
      ${APP_TAIL}
    `);
    expect(tscDiagnostics(gen)).toEqual([]);
    const params = /export type Box<([^>]*)>/.exec(gen)?.[1]?.split(", ");
    expect(params).toHaveLength(2);
    expect(params?.[0]).not.toBe(params?.[1]);
  });

  it("does not let a type parameter capture a type declared beside it", () => {
    const gen = dtsOf(`
      type f_oo = { a: Int }
      type Box(f-oo) = { x: f-oo, y: f_oo }
      slot s : Box(Int) = {x: 1, y: {a: 1}}
      ${APP_TAIL}
    `);
    expect(tscDiagnostics(gen)).toEqual([]);
    const box = /export type Box<(\w+)> = \{ x: (\w+); y: (\w+) \};/.exec(gen);
    expect(box).not.toBeNull();
    const [, param, x, y] = box as RegExpExecArray;
    expect(x).toBe(param);
    expect(y).not.toBe(param);
    expect(gen).toContain(`export type ${y} = { a: number };`);
  });

  it("keeps a parameter that shadows a declared type meaning the parameter", () => {
    const gen = dtsOf(`
      type T = { a: Int }
      type Box(T) = { x: T }
      slot s : Box(Int) = {x: 1}
      ${APP_TAIL}
    `);
    expect(tscDiagnostics(gen)).toEqual([]);
    const box = /export type Box<(\w+)> = \{ x: (\w+) \};/.exec(gen);
    expect(box).not.toBeNull();
    const [, param, x] = box as RegExpExecArray;
    expect(x).toBe(param);
    expect(gen).toContain("export type T = { a: number };");
    expect(param).not.toBe("T");
  });

  it("does not declare a type under a name TypeScript reserves", () => {
    const reserved = [
      "any",
      "unknown",
      "never",
      "number",
      "bigint",
      "boolean",
      "string",
      "symbol",
      "object",
      "undefined",
      "void",
    ];
    const gen = dtsOf(`
      ${reserved.map((r) => `type ${r} = { a: Int }`).join("\n")}
      ${reserved.map((r, i) => `slot s${i} : ${r} = {a: 1}`).join("\n")}
      ${APP_TAIL}
    `);
    for (const r of reserved) expect(gen).not.toContain(`export type ${r} =`);
    expect(tscDiagnostics(gen)).toEqual([]);
  });

  it("keeps its own helper name when a user type claims it", () => {
    const gen = dtsOf(`
      type KumikiSlots = { a: Int }
      slot s : KumikiSlots = {a: 1}
      ${APP_TAIL}
    `);
    expect(tscDiagnostics(gen)).toEqual([]);
    expect(gen).toContain("export interface KumikiSlots {");
    expect(gen).not.toContain("export type KumikiSlots =");
  });

  it("types a custom-capability provider with the renamed helper", () => {
    const gen = dtsOf(`
      effect track cap=telemetry.track in={name: Text} out=Unit
      reducer fire on=ui.click(B) do= emit track({name: "x"})
      tile B = button(text="b")
      tile App = column(B)
      app A caps=[telemetry.track] routes={"/" -> App, "/404" -> App} init=[]
    `);
    expect(gen).toContain('"telemetry.track"?: KumikiProvider<{ name: string }, null, unknown>;');
    expect(tscDiagnostics(gen)).toEqual([]);
  });

  it("compiles everything the other cases exercise at once", () => {
    const gen = dtsOf(`
      type Provider = { a: Int }
      type Slots = { b: Int }
      type my-type = { c: Int }
      type KumikiProviders = { d: Int }
      slot my-slot : my-type = {c: 1}
      slot p : Provider = {a: 1}
      slot q : Slots = {b: 1}
      slot r : KumikiProviders = {d: 1}
      effect track cap=telemetry.track in=my-type out=Provider
      reducer fire on=ui.click(B) do= emit track({c: 1})
      tile B = button(text="b")
      tile App = column(B)
      app A caps=[telemetry.track] routes={"/" -> App, "/404" -> App} init=[]
    `);
    expect(tscDiagnostics(gen)).toEqual([]);
  });
});

describe("the standard library's Route", () => {
  it("carries every field the router produces", () => {
    const gen = dtsOf(`slot r : Route = {path: "/", pattern: "/", params: {}, query: {}, hash: None}
      tile App = column(text(r.path))
      app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
    `);
    expect(gen).toContain("path: string");
    expect(gen).toContain("pattern: string");
    expect(gen).toContain('hash: { _tag: "Some"; _0: string } | { _tag: "None" }');
    expect(tscDiagnostics(gen)).toEqual([]);
  });
});

describe("the provider of a stream", () => {
  const gen = dtsOf(`
    effect watch cap=presence.watch in={room: Text} out=Stream({id: Text}, {message: Text})
    tile App = column(text("x"))
    app A caps=[presence.watch] routes={"/" -> App, "/404" -> App} init=[]
  `);
  const handing = (item: string): string => `${gen}
export const providers: KumikiProviders = {
  "presence.watch": async ({ room }, _caps, signal, item) => {
    item(${item});
    return signal.aborted ? { kind: "err", value: { message: room } } : { kind: "ok", value: null };
  },
};
`;

  it("is given what hands over an item", () => {
    expect(tscDiagnostics(handing("{ id: room }"))).toEqual([]);
  });

  it("is refused an item of another type", () => {
    expect(tscDiagnostics(handing("room"))).toEqual([
      expect.stringContaining("is not assignable to parameter of type '{ id: string; }'"),
    ]);
  });
});

describe("the standard library's Decoder", () => {
  // What `.gen.ts` hands a host: a provider is given these as a request's `decode`.
  const gen = dtsOf(`slot d : Decoder = Decoder.Text${APP_TAIL}`);
  const holding = (value: string): string =>
    `${gen}\nexport const held: KumikiSlots["d"] = ${value};\n`;

  it.each([
    ["a sentinel a decoder lowers to", '"text"'],
    [
      "the check a Decoder.Json(T) lowers to",
      '(v) => (v === null ? { kind: "err", value: { kind: "between", args: [0, 599], path: [] } } : { kind: "ok", value: v })',
    ],
  ])("takes %s", (_what, value) => {
    expect(tscDiagnostics(holding(value))).toEqual([]);
  });

  it("refuses a check that answers nothing for a value it takes", () => {
    const diagnostics = tscDiagnostics(holding("(v) => undefined"));
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toContain("is not assignable");
  });

  it("refuses a text no decoder lowers to", () => {
    const diagnostics = tscDiagnostics(holding('"TEXT"'));
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toContain(`Type '"TEXT"' is not assignable`);
  });
});
