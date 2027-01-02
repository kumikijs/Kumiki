import { readFileSync } from "node:fs";
import { applyFixPlan, planFixesExplained } from "@kumikijs/cli";
import { check } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { APP_A, seed, storeOf } from "./helpers/files.ts";
import { readMarks } from "./helpers/marks.ts";

const program = (defs: string): string => `type Color = Red | Blue(Int)
slot c : Color = Blue(5)
slot o : Option(Int) = None
slot n : Int = 0
slot m : Int = 0
${defs}
tile App = column(text(n.show))
${APP_A}`;

const reducer = (body: string) => program(`reducer go on=app.start do=\n${body}`);
const fn = (body: string) => program(`fn f(o: Option(Int), c: Color) -> Int = ${body}`);

describe("the repair of an arm that a match in the arm above took", () => {
  it.each([
    [
      "statements, in braces",
      "E0209",
      reducer(`  match o with
  | Some(k) -> «|{ »match c with
     | Red     -> n := k
     | Blue(b) -> n := b«| }»  # the last
  | None -> n := 9`),
    ],
    [
      "statements that another precedes",
      "E0209",
      reducer(
        "  match o with | Some(k) -> m := 1; «|{ »match c with | Red -> n := k | Blue(_) -> ()«| }» | None -> n := 9",
      ),
    ],
    [
      "a slot write's value, in parentheses",
      "E0209",
      fn(
        'match o with | Some(k) -> 1 + «|(»match c with | Red -> k | Blue(b) -> "abc".length + b«|)» | None -> 9',
      ),
    ],
    [
      "a match over a value of no union",
      "E0208",
      fn("match o with | Some(k) -> «|(»match k with | other -> other«|)» | None -> 9"),
    ],
    [
      "the match that ends the arm, which ends in a match of its own",
      "E0208",
      fn(
        "match o with | Some(k) -> «|(»match c with | Blue(b) -> b | Red -> match (k, k) with | (a, b) -> a«|)» | None -> 9",
      ),
    ],
    [
      "one that already matches every value",
      "W0219",
      reducer(`  match c with
  | Red -> «|{ »match o with
     | Some(k) -> n := k
     | None    -> n := 0«| }»
  | _ -> n := 9`),
    ],
  ])("closes off %s", (_, code, marked) => {
    const { source, repaired } = readMarks(marked);
    const file = seed(source);
    expect(applyFixPlan(file, code).remaining).toEqual([]);
    expect(readFileSync(file, "utf8")).toBe(repaired);
    expect(check(storeOf(repaired).program)).toEqual([]);
  });

  it("is left to the author for a match of tiles, which no bracket closes off", () => {
    const store = storeOf(
      program(
        'tile T = match o with | Some(k) -> match c with | Red -> text("r") | Blue(_) -> text("b") | None -> text("n")',
      ),
    );
    const { patches, skipped } = planFixesExplained(store, check(store.program));
    expect(patches).toEqual([]);
    expect(skipped.map((s) => [s.code, s.reason])).toEqual([["E0209", "match-of-tiles"]]);
  });
});
