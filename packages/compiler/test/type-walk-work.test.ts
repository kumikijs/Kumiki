import { describe, expect, it } from "vitest";
import { assignable, type TypeEnv } from "../src/assignable.ts";
import type { TypeDef, TypeExpr } from "../src/ast.ts";
import { lex } from "../src/lexer.ts";
import { parse } from "../src/parser.ts";
import { scanPositions } from "../src/refinement-positions.ts";
import { summariesOf } from "./helpers/diagnostics.ts";
import { withApp, withRoot } from "./helpers/programs.ts";

/** The types of `src`, and how many times a walk has looked one up by its name. */
function counted(src: string): { env: TypeEnv; lookups: () => number } {
  let lookups = 0;
  class Counting extends Map<string, TypeDef> {
    override get(name: string): TypeDef | undefined {
      lookups += 1;
      return super.get(name);
    }
  }
  const types = new Counting();
  for (const d of parse(lex(src)).defs) if (d.kind === "TypeDef") types.set(d.name, d);
  return { env: { types }, lookups: () => lookups };
}

const named = (name: string): TypeExpr => ({ kind: "TypeRef", name, pos: { line: 1, col: 1 } });

/** `n` records linked in a cycle, each holding a `List` of `links` others. */
const linked = (prefix: string, n: number, links: number): string =>
  Array.from({ length: n }, (_, i) => {
    const fields = Array.from(
      { length: links },
      (_f, j) => `f${j}: List(${prefix}${(i + 1 + 3 * j) % n})`,
    );
    return `type ${prefix}${i} = {id: Int, ${fields.join(", ")}}`;
  }).join("\n");

/** `n` records, each holding the one before it twice. */
const doubling = (prefix: string, n: number): string =>
  Array.from({ length: n }, (_, i) =>
    i === 0
      ? `type ${prefix}0 = {id: Int}`
      : `type ${prefix}${i} = {a: ${prefix}${i - 1}, b: ${prefix}${i - 1}}`,
  ).join("\n");

describe("comparing two types", () => {
  it("looks nothing up for one type as written against itself", () => {
    const { env, lookups } = counted(linked("T", 40, 3));
    expect(assignable(named("T0"), named("T0"), env)).toBe(true);
    expect(lookups()).toBe(0);
  });

  it.each([
    ["linked in a cycle", (p: string) => linked(p, 40, 3), "0"],
    ["each naming the one before it twice", (p: string) => doubling(p, 40), "39"],
  ])("does work that grows with the pairs of records %s", (_, defs, root) => {
    const { env, lookups } = counted(`${defs("A")}\n${defs("B")}`);
    expect(assignable(named(`A${root}`), named(`B${root}`), env)).toBe(true);
    // 40 pairs of records, each of up to 3 fields and a handful of lookups a field.
    expect(lookups()).toBeLessThan(40 * 3 * 20);
  });

  it("still finds the one field that does not fit, at the far end of the records", () => {
    const { env } = counted(
      `${doubling("A", 40)}\n${doubling("B", 40).replace("{id: Int}", "{id: Text}")}`,
    );
    expect(assignable(named("A39"), named("B39"), env)).toBe(false);
  });

  it("does not take a literal's tag for a value of the type it is otherwise read as", () => {
    const src = `type Mine = Some(Int) | Nope
type Both = {a: Mine, b: Mine}
fn f(o: Option(Int)) -> Both = {a: Some(1), b: o}`;
    expect(summariesOf(withRoot('text("x")', src))).toEqual([
      "E0201 Expected Mine but got Option(Int)",
    ]);
  });
});

describe("a generic that applies itself to a growing argument in two places", () => {
  const FAN =
    "type Fan(A) = {v: A, n: Int where positive, kids: List(Fan(List(A))), more: List(Fan(Set(A)))}";
  const tooDeep = (place: string) =>
    `E0803 Refinement inside ${place} is not enforced by the runtime: "Fan" applies itself to a growing argument more than 32 levels deep`;

  it("is walked down to the first place past the limit, and no further", () => {
    const { env, lookups } = counted(FAN);
    const t: TypeExpr = {
      kind: "TypeApp",
      name: "Fan",
      args: [{ kind: "TypePrim", name: "Int", pos: { line: 1, col: 1 } }],
      pos: { line: 1, col: 1 },
    };
    expect(scanPositions(t, env)).toEqual({ carries: true, cut: "Fan" });
    expect(lookups()).toBeLessThan(33 * 40);
  });

  it("is reported on a slot", () => {
    expect(
      summariesOf(withRoot("text(s.length.show)", `${FAN}\nslot s : List(Fan(Int)) = []`)),
    ).toEqual([tooDeep('slot "s"')]);
  });

  it("is reported on a decoder", () => {
    const src = `${FAN}
effect load cap=http.get in=Unit out=Result(Fan(Int), HttpError)
    map-request={url: "/fan", decode: Decoder.Json(Fan(Int))}`;
    const program = withApp(`${src}\ntile App = column(text("x"))`, { caps: "http.get" });
    expect(summariesOf(program)).toEqual([tooDeep("Decoder.Json(Fan(Int))")]);
  });
});
