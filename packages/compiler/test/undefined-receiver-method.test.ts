import { check, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { checkSource } from "./helpers/diagnostics.ts";
import { withRoot } from "./helpers/programs.ts";

const reported = (expr: string): string[] =>
  checkSource(withRoot(`text(${expr})`, "slot xs : List(Int) = [1]\nfn untyped(x: Int) = x.frob()"))
    .filter((d) => d.pos.line === 3)
    .map((d) => `${d.code} ${d.message}`);

const undefinedName = (name: string): string => `E0103 Reference to undefined name "${name}"`;
const unimplemented = (method: string): string =>
  `E0801 Method ".${method}" is not implemented by the runtime`;

describe("a method the runtime lacks", () => {
  it.each([
    ["math.xyz(1).show", undefinedName("math")],
    ["math.pi.xyz(1).show", undefinedName("math")],
    ["math[0].xyz(1).show", undefinedName("math")],
    ["math.xyz(1).abc(2).show", undefinedName("math")],
    ["mth(1).xyz(1).show", 'E0116 Call to undefined function "mth"'],
    ["Foo.bar.xyz(1).show", 'E0116 Reference to undefined qualifier "Foo" in "Foo.bar"'],
    ["Zork(1).xyz(1).show", 'E0116 Reference to undefined variant "Zork" — did you mean "Form"?'],
    ["Zork[0].xyz(1).show", 'E0116 Reference to undefined variant "Zork" — did you mean "Form"?'],
    ['Nope.parse("a").xyz(1).show', 'E0117 Reference to undefined type "Nope"'],
  ])("is not reported in %s, whose first name is undefined", (expr, only) => {
    expect(reported(expr)).toEqual([only]);
  });

  it("is reported beside the undefined name to a caller that asks for what follows from it", () => {
    const source = withRoot("text(math.xyz(1).show)", "");
    const e0801 = check(parse(lex(source)), { followOns: true }).filter((d) => d.code === "E0801");
    expect(e0801.map((d) => [d.message, d.followsFrom])).toEqual([
      ['Method ".xyz" is not implemented by the runtime', "E0103"],
    ]);
  });

  it.each([
    { expr: "xs.xyz(1).show", also: [] },
    { expr: "untyped(1).xyz(1).show", also: [] },
    { expr: "xs.xyz(nope).show", also: [undefinedName("nope")] },
    { expr: "xs[nope].xyz(1).show", also: [undefinedName("nope")] },
    { expr: "untyped(nope).xyz(1).show", also: [undefinedName("nope")] },
    { expr: "(nope + 1).xyz(1).show", also: [undefinedName("nope")] },
  ])("is reported in $expr, whose receiver resolves", ({ expr, also }) => {
    expect(reported(expr)).toEqual([unimplemented("xyz"), ...also]);
  });
});
