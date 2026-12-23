import { describe, expect, it } from "vitest";
import { summariesOf } from "./helpers/diagnostics.ts";
import { withReducer } from "./helpers/programs.ts";

const TYPES = [
  "type Maybe(T) = Some(T) | None",
  "type Color = Red | Blue(Int)",
  "type Shade = Some(Color) | None",
  "type Pick = Chosen(Color) | Nothing",
  "type Res(T) = Ok(T) | Err(Text)",
  "type Cents = nominal Int where positive",
].join("\n");

type Row = { v: string; held: string; a: string; start: string; rhs: string };

/** Slots `v` (starting at `held`) and `a` (starting at `start`), with `a := rhs`. */
const program = ({ v, held, a, start, rhs }: Row) =>
  withReducer(`${TYPES}\nslot v : ${v} = ${held}\nslot a : ${a} = ${start}`, `a := ${rhs}`);

const BLUE_X = 'v.map(Blue("x"))';
const TEXT_FOR_INT = "E0201 Expected Int but got Text";

describe("a map fragment's answer where a union that reads as a built-in one is on either side", () => {
  // Each row's twin is the reference: the same program with each union written as the built-in type
  // it reads as.
  it.each([
    {
      what: "a union mapped into the same union",
      row: { v: "Maybe(Int)", held: "Some(1)", a: "Maybe(Color)", start: "None", rhs: BLUE_X },
      twin: { v: "Option(Int)", a: "Option(Color)" },
      want: [TEXT_FOR_INT],
    },
    {
      what: "a union mapped into an Option",
      row: { v: "Maybe(Int)", held: "Some(1)", a: "Option(Color)", start: "None", rhs: BLUE_X },
      twin: { v: "Option(Int)", a: "Option(Color)" },
      want: [TEXT_FOR_INT],
    },
    {
      what: "an Option mapped into a union",
      row: { v: "Option(Int)", held: "Some(1)", a: "Maybe(Color)", start: "None", rhs: BLUE_X },
      twin: { v: "Option(Int)", a: "Option(Color)" },
      want: [TEXT_FOR_INT],
    },
    {
      what: "a union mapped into a union that is not generic",
      row: { v: "Maybe(Int)", held: "Some(1)", a: "Shade", start: "None", rhs: BLUE_X },
      twin: { v: "Option(Int)", a: "Option(Color)" },
      want: [TEXT_FOR_INT],
    },
    {
      what: "the union's payload handed on as `$1`",
      row: {
        v: "Maybe(Text)",
        held: 'Some("1")',
        a: "Maybe(Color)",
        start: "None",
        rhs: "v.map(Blue($1))",
      },
      twin: { v: "Option(Text)", a: "Option(Color)" },
      want: [TEXT_FOR_INT],
    },
    {
      what: "a number literal headed for a Float",
      row: {
        v: "Maybe(Int)",
        held: "Some(1)",
        a: "Maybe(Float)",
        start: "None",
        rhs: "v.map(9007199254740993)",
      },
      twin: { v: "Option(Int)", a: "Option(Float)" },
      want: [],
    },
    {
      what: "a number literal headed for a Float, from a union into an Option",
      row: {
        v: "Maybe(Int)",
        held: "Some(1)",
        a: "Option(Float)",
        start: "None",
        rhs: "v.map(9007199254740993)",
      },
      twin: { v: "Option(Int)", a: "Option(Float)" },
      want: [],
    },
    {
      what: "a number literal headed for a Float, from an Option into a union",
      row: {
        v: "Option(Int)",
        held: "Some(1)",
        a: "Maybe(Float)",
        start: "None",
        rhs: "v.map(9007199254740993)",
      },
      twin: { v: "Option(Int)", a: "Option(Float)" },
      want: [],
    },
    {
      what: "a parse that skips the refinement the payload carries",
      row: {
        v: "Maybe(Text)",
        held: 'Some("1")',
        a: "Maybe(Option(Cents))",
        start: "None",
        rhs: "v.map($1.parse-int)",
      },
      twin: { v: "Option(Text)", a: "Option(Option(Cents))" },
      want: [expect.stringMatching(/^E0242 /)],
    },
    {
      what: "a parse that skips the refinement, from a union into an Option",
      row: {
        v: "Maybe(Text)",
        held: 'Some("1")',
        a: "Option(Option(Cents))",
        start: "None",
        rhs: "v.map($1.parse-int)",
      },
      twin: { v: "Option(Text)", a: "Option(Option(Cents))" },
      want: [expect.stringMatching(/^E0242 /)],
    },
    {
      what: "a parse that skips the refinement, from an Option into a union",
      row: {
        v: "Option(Text)",
        held: 'Some("1")',
        a: "Maybe(Option(Cents))",
        start: "None",
        rhs: "v.map($1.parse-int)",
      },
      twin: { v: "Option(Text)", a: "Option(Option(Cents))" },
      want: [expect.stringMatching(/^E0242 /)],
    },
    {
      what: "an answer that is no item",
      row: {
        v: "Maybe(Int)",
        held: "Some(1)",
        a: "Maybe(Text)",
        start: "None",
        rhs: "v.map($1 + 1)",
      },
      twin: { v: "Option(Int)", a: "Option(Text)" },
      want: ["E0201 Expected Text but got Int"],
    },
    {
      what: "a union that reads as a Result mapped into the same union",
      row: { v: "Res(Int)", held: "Ok(1)", a: "Res(Color)", start: 'Err("e")', rhs: BLUE_X },
      twin: { v: "Result(Int, Text)", a: "Result(Color, Text)" },
      want: [TEXT_FOR_INT],
    },
  ])("reads the answer of $what as on its built-in twin", ({ row, twin, want }) => {
    const onTwin = summariesOf(program({ ...row, ...twin }));
    expect(onTwin).toEqual(want);
    expect(summariesOf(program(row))).toEqual(onTwin);
  });

  // Each twin writes a union as the built-in type it reads as, so the row draws what its twin draws,
  // and no reading of the answer.
  it.each([
    {
      what: "a union mapped into a union that does not read as an Option",
      row: { v: "Maybe(Int)", held: "Some(1)", a: "Pick", start: "Nothing", rhs: BLUE_X },
      twin: { v: "Option(Int)" },
    },
    {
      what: "a union mapped into a List",
      row: { v: "Maybe(Int)", held: "Some(1)", a: "List(Color)", start: "[]", rhs: BLUE_X },
      twin: { v: "Option(Int)" },
    },
    {
      what: "a union that reads as a Result mapped into a union that reads as an Option",
      row: { v: "Res(Int)", held: "Ok(1)", a: "Maybe(Color)", start: "None", rhs: BLUE_X },
      twin: { v: "Result(Int, Text)" },
    },
  ])("leaves the answer of $what unread, as on its built-in twin", ({ row, twin }) => {
    const onRow = summariesOf(program(row));
    expect(onRow).not.toContain(TEXT_FOR_INT);
    expect(onRow).toEqual(summariesOf(program({ ...row, ...twin })));
  });
});
