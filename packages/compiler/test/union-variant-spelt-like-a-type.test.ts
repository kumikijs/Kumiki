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
    {
      where: "a value declared as a type of the standard library",
      defs: "fn sender(from: Email) -> Email | Phone = from",
      error: `Expected Email | Phone but got Email${hint("Email")}, or use Option(Email)`,
    },
    {
      where: "a Text where the variant is spelt like the program's own nominal",
      defs: 'type UserId = nominal Text\nslot who : UserId | Nobody = "u1"',
      error: `Expected UserId | Nobody but got Text${hint("UserId")}, or use Option(UserId)`,
    },
    {
      where: "an empty Map",
      defs: "type Stock = Map(Text, Int)\nslot s : Stock | Nothing = {}",
      error: `Expected Stock | Nothing but got {}, an empty Map, Set or record${hint("Stock")}, or use Option(Stock)`,
    },
  ])("is told the variant is not the type, $where", ({ defs, error }) => {
    expect(summaries(withButtonApp(defs))).toEqual([`E0201 ${error}`]);
  });

  it("is told so of a tag of the union the variant is spelt like", () => {
    const defs = "type Status = Active | Inactive\nslot s : Status | Nothing = Active";
    expect(summaries(withButtonApp(defs))).toEqual([
      `E0216 Variant "Active" is not a member of type "Status | Nothing"${hint("Status")}, or use Option(Status)`,
    ]);
  });

  it.each([
    { union: "Email | Phone", tag: "Phone" },
    { union: "Email | Phone", tag: "Email" },
    { union: "Text | Number", tag: "Number" },
    { union: "Active | Inactive", tag: "Active" },
  ])('is told "$tag" is written without quotes in $union', ({ union, tag }) => {
    expect(summaries(withButtonApp(`slot s : ${union} = "${tag}"`))).toEqual([
      `E0201 Expected ${union} but got Text: the variant "${tag}" is written without quotes`,
    ]);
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
    {
      value: "of a type the library's nominal is only made over",
      defs: 'slot by : Email | Phone = "a@b.c"',
      error: "Expected Email | Phone but got Text",
    },
    {
      value: "written {} beside a variant whose type holds none",
      defs: "slot n : Int | Unset = {}",
      error: "Expected Int | Unset but got {}, an empty Map, Set or record",
    },
    {
      value: "written as a tag that carries a payload",
      defs: 'slot by : Mail(Text) | Phone = "Mail"',
      error: "Expected Mail(Text) | Phone but got Text",
    },
  ])("is not told so of a value $value", ({ defs, error }) => {
    expect(summaries(withButtonApp(defs))).toEqual([`E0201 ${error}`]);
  });

  it("reports nothing of the variant written as itself", () => {
    const defs = "type SortBy = Name | Time | Size\nslot s : SortBy = Time";
    expect(summaries(withButtonApp(defs))).toEqual([]);
  });
});
