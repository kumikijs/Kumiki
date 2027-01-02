import { compile } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { codesOf, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const DEFS = `type Problem = {code: Int, fields: Map(Text, List(Text))}
type Price   = nominal Float where positive
type Items   = List(Problem)
type Ticket  = {id: EffectId}
type Box(T)  = {v: T}
slot b : Bool = false
`;

const reading = (fn: string) => withApp(`${DEFS}${fn}\ntile App = text("x")`);
const of = (fn: string) => pointedDiagnosticsOf(reading(fn));

describe("T.from-json(text)", () => {
  it.each(["Problem", "Price", "Items", "Int", "Text", "Time"])("answers a Result of %s", (t) => {
    expect(of(`fn read(s: Text) -> Result(${t}, Text) = ${t}.from-json(s)`)).toEqual([]);
  });

  it("is typed as what it reads, so a field the type does not have is refused", () => {
    const read = (body: string) =>
      of(
        `fn read(s: Text) -> Int = match Problem.from-json(s) with\n  | Ok(p)  -> ${body}\n  | Err(_) -> 0`,
      );
    expect(read("p.code")).toEqual([]);
    expect(read("p.cod")).toEqual([
      {
        code: "E0108",
        message: 'Record type has no field or method ".cod" — did you mean ".code"?',
        text: "p.cod",
      },
    ]);
  });

  it.each([
    ["Problem.from-json(1)", "E0201"],
    ["Problem.from-json()", "E0213"],
    ["Problm.from-json(s)", "E0117"],
    ["Box.from-json(s)", "E0124"],
    ["Ticket.from-json(s)", "E0204"],
  ])("refuses %s as %s", (call, code) => {
    const fn = `fn read(s: Text) -> Bool = ${call}.is-ok`;
    expect(codesOf(reading(fn))).toEqual([code]);
  });

  it("brings the reader into a build only where it is called", () => {
    const js = (fn: string): string => {
      const result = compile(reading(fn), { runtimeModulesDir: "./rt", runtimeSpecifier: "rt" });
      if (result.kind !== "ok") throw new Error(result.errors.map((e) => e.message).join());
      return result.js;
    };
    const called = js("fn read(s: Text) -> Bool = Int.from-json(s).is-ok");
    expect(called).toContain('import { readJson } from "./rt/effects-decode.js"');
    expect(js("fn read(s: Text) -> Text = s")).not.toContain("effects-decode");
  });
});
