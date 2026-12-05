import { describe, expect, it } from "vitest";
import { pointedCodesOf, soleMessageOf, summariesOf } from "./helpers/diagnostics.ts";
import { withReducer, withRoot } from "./helpers/programs.ts";

const DEFS = `type Cents = nominal Int where positive
type Pct   = nominal Float where between(0.0, 100.0)
type Pos   = Int where positive
type Small = Int where positive where between(1, 99)
type Plain = nominal Int
type Under51  = Int where between(1, 50)
type Under100 = Int where between(1, 99)
slot t  : Text           = "-5"
slot p  : Option(Cents)  = None
slot oi : Option(Int)    = None`;

const inReducer = (body: string, defs = ""): string => withReducer(`${DEFS}\n${defs}`, body);

// Each reading lands where an `Option` of a refined type is declared, and reads its text by a type
// that does not carry that refinement: reported at the reading, and nowhere else.
const SKIPPING: [where: string, src: string, text: string][] = [
  ["a parse-int written to the slot", inReducer("p := t.parse-int"), "t.parse-int"],
  ["parse-int called with parentheses", inReducer("p := t.parse-int()"), "t.parse-int()"],
  ["Int.parse", inReducer("p := Int.parse(t)"), "Int.parse(t)"],
  [
    "a parse-float into a refined Float",
    inReducer("f := t.parse-float", "slot f : Option(Pct) = None"),
    "t.parse-float",
  ],
  [
    "Float.parse into a refined Float",
    inReducer("f := Float.parse(t)", "slot f : Option(Pct) = None"),
    "Float.parse(t)",
  ],
  [
    "Text.parse into a standard-library refined nominal",
    inReducer("e := Text.parse(t)", "slot e : Option(Email) = None"),
    "Text.parse(t)",
  ],
  [
    "a reading that carries one of the two refinements",
    inReducer("s := Pos.parse(t)", "slot s : Option(Small) = None"),
    "Pos.parse(t)",
  ],
  [
    "a reading whose refinement has the same predicate with other arguments",
    inReducer("s := Under51.parse(t)", "slot s : Option(Under100) = None"),
    "Under51.parse(t)",
  ],
  [
    "a slot whose type is an alias of the Option",
    inReducer("n := t.parse-int", "type MaybeCents = Option(Cents)\nslot n : MaybeCents = None"),
    "t.parse-int",
  ],
  [
    "a slot whose type is a generic alias of Option",
    inReducer("m := t.parse-int", "type Maybe(T) = Option(T)\nslot m : Maybe(Cents) = None"),
    "t.parse-int",
  ],
  [
    "a slot's initial value",
    withRoot(`text("x")`, `${DEFS}\nslot q : Option(Cents) = "5".parse-int`),
    `"5".parse-int`,
  ],
  ["an if branch", inReducer(`p := if t == "" then None else t.parse-int`), "t.parse-int"],
  [
    "a match arm",
    inReducer("p := match oi with | Some(_) -> None | None -> t.parse-int"),
    "t.parse-int",
  ],
  ["a let body", inReducer("p := let s = t.trim in s.parse-int"), "s.parse-int"],
  [
    "a record field",
    inReducer(
      "rec := {amount: t.parse-int}",
      "slot rec : {amount: Option(Cents)} = {amount: None}",
    ),
    "t.parse-int}",
  ],
  [
    "a list item",
    inReducer("ps := [t.parse-int]", "slot ps : List(Option(Cents)) = []"),
    "t.parse-int]",
  ],
  [
    "a variant's payload",
    inReducer("pp := Some(t.parse-int)", "slot pp : Option(Option(Cents)) = None"),
    "t.parse-int)",
  ],
  [
    "a fn's result",
    withRoot(`text("x")`, `${DEFS}\nfn read(s: Text) -> Option(Cents) = s.parse-int`),
    "s.parse-int",
  ],
  [
    "a refinement written inside the slot's type",
    inReducer("an := t.parse-int", "slot an : Option(Int where positive) = None"),
    "t.parse-int",
  ],
];

// Each reading either holds its text to every refinement the place it lands requires, or lands
// where none is required; and a value that is already an `Option(Int)` is no reading at all.
const ACCEPTED: [what: string, src: string][] = [
  ["the slot's own type's parse", inReducer("p := Cents.parse(t)")],
  ["a reading by a type carrying the same refinement", inReducer("p := Pos.parse(t)")],
  ["parse-int into an Option(Int)", inReducer("oi := t.parse-int")],
  [
    "parse-int into a nominal with no refinement",
    inReducer("pl := t.parse-int", "slot pl : Option(Plain) = None"),
  ],
  ["an Option(Int) that is not a reading", inReducer("p := oi")],
  ["a reading mapped to another Option(Int)", inReducer("p := t.parse-int.map($1 + 1)")],
  [
    "a record's field named parse-int",
    inReducer("p := r.parse-int", "slot r : {parse-int: Option(Int)} = {parse-int: None}"),
  ],
];

describe("E0242: a parse that skips a refinement of the Option it lands in", () => {
  it.each(SKIPPING)("is reported at the reading in %s", (_where, src, text) => {
    expect(pointedCodesOf(src)).toEqual([{ code: "E0242", text }]);
  });

  it.each(ACCEPTED)("is not reported for %s", (_what, src) => {
    expect(summariesOf(src)).toEqual([]);
  });

  it("leaves a reading whose type the Option refuses outright to E0201 alone", () => {
    expect(pointedCodesOf(inReducer("p := t.parse-float"))).toEqual([
      { code: "E0201", text: "t.parse-float" },
    ]);
  });

  it("names the reading's type, the refinement it skips, and the type's own parse", () => {
    expect(soleMessageOf("E0242", inReducer("p := t.parse-int"))).toBe(
      "This parse reads its text as Int, but an Option(Cents) is required here, and Int does not " +
        'carry the refinement "positive" of Cents, so it can answer Some for text that Cents refuses, ' +
        "and that write is rejected. Read it with Cents.parse, which answers None for that text",
    );
  });

  it("names the first refinement the reading's type does not carry", () => {
    expect(
      soleMessageOf("E0242", inReducer("s := Pos.parse(t)", "slot s : Option(Small) = None")),
    ).toContain('does not carry the refinement "between(1, 99)" of Small');
  });

  it.each([
    ["a where", "Int where positive where between(1, 99)"],
    ["a nominal", "nominal Int where positive"],
  ])("shows the type as written when %s is written inside it", (_what, written) => {
    expect(
      soleMessageOf("E0242", inReducer("an := t.parse-int", `slot an : Option(${written}) = None`)),
    ).toContain(`but an Option(${written}) is required here`);
  });

  it("asks for a type to be declared when the refined type has no name to parse with", () => {
    expect(
      soleMessageOf(
        "E0242",
        inReducer("an := t.parse-int", "slot an : Option(Int where positive) = None"),
      ),
    ).toBe(
      "This parse reads its text as Int, but an Option(Int where positive) is required here, and " +
        'Int does not carry the refinement "positive" of Int where positive, so it can answer Some ' +
        "for text that type refuses, and that write is rejected. Declare the type with `type` and " +
        "read it with that name's parse, which answers None for that text",
    );
  });
});
