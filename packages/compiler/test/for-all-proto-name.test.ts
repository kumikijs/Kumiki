import type { TestResult } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { compileOrFail, importModule, LOADABLE } from "./helpers/module.ts";

/**
 * A record type `R` with a field `__proto__`, and one property-test over `forAll` whose invariant
 * is `invariant`.
 */
const program = (forAll: string, invariant: string): string => `type R = {__proto__: Int, n: Int}
slot n : Int = 0
reducer keep on=ui.click(Keep) do= n := n
tile Keep = button(text="Keep")
tile App = column(Keep)
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
test t =
    property-test
        for-all   = ${forAll}
        given     = {slots: {}, event: {type: ui.click, target: Keep}}
        invariant = ${invariant}
        count     = 20
`;

/** What the compiled property-test reports. */
async function run(forAll: string, invariant: string): Promise<TestResult | undefined> {
  const mod = await importModule<{ default: { _tests: { run: () => TestResult }[] } }>(
    compileOrFail(program(forAll, invariant), { ...LOADABLE, includeTests: true }),
    "for-all-proto",
  );
  return mod.default._tests[0]?.run();
}

describe("a for-all binder or record field named __proto__ is generated", () => {
  // Every Int is one or the other; a binder or field that read anything else would not be.
  it.each<[string, string, string]>([
    ["a binder", "{__proto__: Int}", "__proto__ >= 0 || __proto__ < 0"],
    ["a record field", "{x: R}", "x.__proto__ >= 0 || x.__proto__ < 0"],
  ])("hands the invariant %s", async (_, forAll, invariant) => {
    expect(await run(forAll, invariant)).toMatchObject({ pass: true, cases: 20 });
  });

  // A Map is an object, which an assignment to "__proto__" would make the prototype.
  it.each<[string, string, string]>([
    ["an Int binder", "{__proto__: Int}", '{"__proto__":0}'],
    ["a Map binder", "{__proto__: Map(Text, Int)}", '{"__proto__":{}}'],
    ["a record field", "{x: R}", '{"x":{"__proto__":0,"n":0}}'],
  ])("reports %s in the counterexample", async (_, forAll, counterexample) => {
    expect(await run(forAll, "false")).toMatchObject({
      pass: false,
      actual: `counterexample (case 1/20): ${counterexample}`,
    });
  });
});
