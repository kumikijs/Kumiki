import { describe, expect, it } from "vitest";
import { codesOf, summariesOf } from "./helpers/diagnostics.ts";
import { withReducer } from "./helpers/programs.ts";

const RESERVED = [
  ...["type", "slot", "effect", "reducer", "tile", "fn", "app", "test", "nominal", "where"],
  ...["when", "for", "in", "let", "if", "then", "else", "match", "with", "on", "do", "emit"],
  ...["cap", "out", "policy", "retry", "fresh", "self"],
];

const program = (field: string, body: string): string =>
  withReducer(
    `type Rec = {id: Int, ${field}: Text}
type Outer = {rec: Rec, recs: List(Rec)}
slot rec   : Rec   = {id: 1, ${field}: "a"}
slot outer : Outer = {rec: rec0(), recs: []}
slot got   : Text  = ""
fn rec0() -> Rec = {id: 1, ${field}: "a"}`,
    body,
  );

describe("a reserved word names a record field in each place one is written", () => {
  it.each(RESERVED)("%s", (field) => {
    const body = `rec.${field} := "b"
        outer.recs[0].${field} := "c"
        outer.rec := rec.copy(${field}="d", id=2)
        got := rec.${field}`;
    expect(codesOf(program(field, body))).toEqual([]);
  });

  it("with the type the record type gives it", () => {
    expect(refusals(program("type", "rec.type := 1"))).toEqual(["E0201 Expected Text but got Int"]);
    expect(summariesOf(program("type", "rec := rec.copy(type=1)"))).toEqual([
      "E0201 Expected Text but got Int",
    ]);
  });
});

// A word in the type is written again where the record is built and read, and refused there too.
const refusals = (source: string): string[] => [...new Set(summariesOf(source))];

describe("a reserved word that is a whole expression names no field in any of them", () => {
  it.each(["true", "false", "now"])("%s", (word) => {
    const message = `\`${word}\` is a value, not a record field name`;
    expect(refusals(program(word, "got := rec.id.show"))).toEqual([`E0000 ${message}`]);
    expect(refusals(program("a", `rec.${word} := "b"`))).toEqual([`E0000 ${message}`]);
    expect(refusals(program("a", `rec := rec.copy(${word}="b")`))).toEqual([`E0000 ${message}`]);
    expect(refusals(program("a", `rec := rec.copy(id=2, ${word}="b")`))).toEqual([
      `E0000 ${message}`,
    ]);
  });

  it("null, which is no value either", () => {
    const message = "`null` is not a record field name, and not a value — Kumiki has no null";
    expect(refusals(program("null", "got := rec.id.show"))).toEqual([`E0000 ${message}`]);
    expect(refusals(program("a", 'rec.null := "b"'))).toEqual([`E0000 ${message}`]);
  });
});
