import { describe, expect, it } from "vitest";
import { errorsOf } from "./helpers/diagnostics.ts";
import { withButtonApp, withReducer } from "./helpers/programs.ts";

const summaries = (source: string): string[] =>
  errorsOf(source).map((e) => `${e.code} ${e.message}`);

/** What the message says of a variant `name`, whose value the author meant to hold. */
const hint = (name: string): string =>
  `: "${name}" in this union is a variant with no payload, not the type ${name} — to hold a value of that type, give the variant a payload, as in Of${name}(${name})`;

const TODO = "type Todo = {title: Text}\n";

describe("a value of a type that one of the declared union's variants is spelt like", () => {
  it.each([
    {
      where: "beside one bare tag",
      defs: "slot t : Time | Unset = now",
      error: `Expected Time | Unset but got Time${hint("Time")}, or use Option(Time)`,
    },
    {
      where: "beside another type's name",
      defs: "slot s : Int | Text = 3",
      error: `Expected Int | Text but got Int${hint("Int")}`,
    },
    {
      where: "in a declared union of more tags",
      defs: "type SortBy = Name | Time | Size\nslot s : SortBy = now",
      error: `Expected SortBy but got Time${hint("Time")}`,
    },
    {
      where: "an Int where the variant is spelt Float",
      defs: "slot n : Float | Unset = 3",
      error: `Expected Float | Unset but got Int${hint("Float")}, or use Option(Float)`,
    },
    {
      where: "an Int where Float comes first and Int after it",
      defs: "slot n : Float | Int = 3",
      error: `Expected Float | Int but got Int${hint("Int")}`,
    },
    {
      where: "a record of the program's own type",
      defs: `${TODO}slot t : Todo | Nothing = {title: "milk"}`,
      error: `Expected Todo | Nothing but got {title: Text}${hint("Todo")}, or use Option(Todo)`,
    },
  ])("is told the variant is not the type, $where", ({ defs, error }) => {
    expect(summaries(withButtonApp(defs))).toEqual([`E0201 ${error}`]);
  });

  it("is told so where a reducer writes it and where an emit hands it", () => {
    expect(summaries(withReducer("slot t : Time | Unset = Unset", "t := now"))).toEqual([
      `E0201 Expected Time | Unset but got Time${hint("Time")}, or use Option(Time)`,
    ]);
    const effect = "effect note cap=log.write in=Time | Unset out=Result(Unit, Text)";
    expect(summaries(withReducer(effect, "emit note(now)", { caps: "log.write" }))).toEqual([
      `E0202 Expected Time | Unset but got Time${hint("Time")}, or use Option(Time)`,
    ]);
  });

  it.each([
    {
      value: "of another type",
      defs: 'slot t : Time | Unset = "noon"',
      error: "Expected Time | Unset but got Text",
    },
    {
      value: "the variant's payload would hold",
      defs: "slot t : At(Time) | Unset = now",
      error: "Expected At(Time) | Unset but got Time",
    },
    {
      value: "of a type the variant is not spelt like",
      defs: "type Stamp = Time\nslot t : When | Unset = now",
      error: "Expected When | Unset but got Time",
    },
  ])("is not told so of a value $value", ({ defs, error }) => {
    expect(summaries(withButtonApp(defs))).toEqual([`E0201 ${error}`]);
  });

  it("reports nothing of the variant written as itself", () => {
    const defs = "type SortBy = Name | Time | Size\nslot s : SortBy = Time";
    expect(summaries(withButtonApp(defs))).toEqual([]);
  });
});
