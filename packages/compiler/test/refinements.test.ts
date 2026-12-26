import { check, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import type { Refinement, RefinementPred, SlotDef } from "../src/ast.ts";
import { refinementHolds, refinementProblem, refinementToJs } from "../src/refinements.ts";
import {
  checkSource,
  codesOf,
  intBoundWithPointMessage,
  pointedCodesOf,
  pointedErrorsOf,
} from "./helpers/diagnostics.ts";

const NO_POS = { line: 0, col: 0 };
const refinement = (pred: RefinementPred, args: (number | string)[] = []): Refinement => ({
  kind: "Refinement",
  pred,
  args,
  pos: NO_POS,
});

/** The predicate a slot of this refinement would be given, as a callable. */
function predicate(pred: RefinementPred, args: (number | string)[] = []): (v: unknown) => boolean {
  const js = refinementToJs(refinement(pred, args));
  if (js === undefined) throw new Error(`"${pred}" lowers to nothing`);
  return new Function(`return (${js});`)() as (v: unknown) => boolean;
}

const TAIL = `tile B = button(text="b")
tile App = column(B)
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;
const codes = (src: string): string[] => codesOf(`${src}\n${TAIL}`);
/** The errors of `defs` under {@link TAIL}, each pointing at the text it was reported at. */
const pointed = (defs: string) => pointedErrorsOf(`${defs}\n${TAIL}`);
/** As {@link pointed}, each error as its code and that text. */
const reported = (defs: string) => pointedCodesOf(`${defs}\n${TAIL}`);
/** The range E0217's message names. */
const SAFE = "-9007199254740991 through 9007199254740991";

/** A well-formed argument list per predicate, for the sweeps below. */
const ARGS_FOR: Record<RefinementPred, (number | string)[]> = {
  between: [0, 3],
  nonempty: [],
  "len-eq": [3],
  "len-lt": [3],
  "len-gt": [3],
  positive: [],
  negative: [],
  email: [],
  url: [],
  uuid: [],
  regex: ["[a-z]+"],
  "one-of": ["sm", "md"],
};
const PREDS = Object.keys(ARGS_FOR) as RefinementPred[];

/** What only an AST built by hand holds: a predicate the language does not register. */
const UNREGISTERED = { ...refinement("positive"), pred: "cube-free" } as unknown as Refinement;

describe("the registered predicates", () => {
  it("lowers every one of them to a check", () => {
    const unlowered = PREDS.filter((p) => refinementToJs(refinement(p, ARGS_FOR[p])) === undefined);
    expect(unlowered).toEqual([]);
  });
});

describe("what each predicate accepts and refuses", () => {
  const cases: [RefinementPred, (number | string)[], unknown[], unknown[]][] = [
    ["between", [0, 3], [0, 1.5, 3], [-1, 4, "2", null]],
    ["nonempty", [], ["a", " "], ["", 1, null]],
    ["len-eq", [3], ["abc"], ["ab", "abcd", 3]],
    ["len-lt", [3], ["", "ab"], ["abc", "abcd"]],
    ["len-gt", [3], ["abcd"], ["abc", ""]],
    ["positive", [], [1, 0.5, 1e9], [0, -1, "1", null]],
    ["negative", [], [-1, -0.5], [0, 1, "-1", null]],
    [
      "email",
      [],
      ["ada@example.com", "a.b+c@sub.example.co.jp"],
      ["", "not-an-email", "ada@example", "ada @example.com", "a@b@c.com", 1],
    ],
    [
      "url",
      [],
      ["https://kumiki.dev", "http://localhost:3000/p?q=1#f"],
      ["kumiki.dev", "https://", "javascript:alert(1)", "", 1],
    ],
    [
      "uuid",
      [],
      ["3f2504e0-4f89-11d3-9a0c-0305e82c3301", "3F2504E0-4F89-11D3-9A0C-0305E82C3301"],
      ["nope", "3f2504e0-4f89-11d3-9a0c-0305e82c330", "3f2504e04f8911d39a0c0305e82c3301", 1],
    ],
    ["regex", ["[a-z]+"], ["abc"], ["abc1", "", "ABC", 1]],
    ["regex", ["b"], ["b"], ["abc"]],
    ["one-of", ["sm", "md", "lg"], ["sm", "lg"], ["xl", "", 1, null]],
    ["one-of", [1, 2], [1, 2], [3, "1", null]],
  ];

  for (const [pred, args, accepted, refused] of cases) {
    const label = args.length > 0 ? `${pred}(${args.join(", ")})` : pred;
    it(`${label} accepts what it should`, () => {
      const p = predicate(pred, args);
      expect(accepted.filter((v) => !p(v))).toEqual([]);
    });
    it(`${label} refuses what it should`, () => {
      const p = predicate(pred, args);
      expect(refused.filter((v) => p(v))).toEqual([]);
    });
    // The generator filters a `one-of` with the compile-time answer, so it must be the runtime's.
    it(`${label} answers a literal at compile time as its check does`, () => {
      const p = predicate(pred, args);
      const literals = [...accepted, ...refused].filter(
        (v): v is number | string => typeof v === "number" || typeof v === "string",
      );
      const r = refinement(pred, args);
      expect(literals.filter((v) => refinementHolds(r, v) !== p(v))).toEqual([]);
    });
  }

  it("refuses a value of the wrong shape rather than throwing", () => {
    for (const pred of PREDS) {
      const p = predicate(pred, ARGS_FOR[pred]);
      for (const v of [undefined, null, {}, [], Number.NaN]) {
        expect(p(v), `${pred} on ${String(v)}`).toBe(false);
      }
    }
  });
});

// The stdlib's refined types are built by the compiler, so no text says how a count was written.
describe("a count in a refinement the compiler builds itself", () => {
  it.each([
    ["a whole number", 3, undefined],
    ["a fraction", 2.5, "refinement-args-invalid"],
  ])("is judged by its value alone when it is %s", (_, n, kind) => {
    expect(refinementProblem(refinement("len-eq", [n]))?.kind).toBe(kind);
  });
});

describe("a predicate with no lowering is a diagnostic, not a pass", () => {
  it("lowers an unknown predicate to nothing at all", () => {
    expect(refinementToJs(UNREGISTERED)).toBeUndefined();
  });

  it("describes it as unimplemented", () => {
    expect(refinementProblem(UNREGISTERED)?.kind).toBe("unimplemented-refinement");
  });

  it("reports E0803 when the checker meets one", () => {
    const program = parse(lex(`slot n : Int where positive = 1\n${TAIL}`));
    const slot = program.defs.find((d): d is SlotDef => d.kind === "SlotDef");
    if (slot?.type.kind !== "TypeRefinement") throw new Error("expected a refined slot");
    slot.type.refinement = UNREGISTERED;
    expect(check(program).map((e) => [e.code, e.kind])).toContainEqual([
      "E0803",
      "unimplemented-refinement",
    ]);
  });
});

describe("arguments a predicate cannot be built from are reported", () => {
  const bad: [string, string][] = [
    ["between with one bound", `slot n : Int where between(0) = 1`],
    ["between with a text bound", `slot n : Int where between(0, "x") = 1`],
    ["between with three", `slot n : Int where between(0, 1, 2) = 1`],
    ["an empty range", `slot n : Int where between(5, 1) = 1`],
    ["a fractional length", `slot s : Text where len-eq(2.5) = "ab"`],
    ["a negative length", `slot s : Text where len-gt(-1) = "ab"`],
    ["a length that is text", `slot s : Text where len-lt("3") = "ab"`],
    ["a pattern that is a number", `slot s : Text where regex(3) = "a"`],
    ["a pattern that does not compile", `slot s : Text where regex("(") = "a"`],
    ["a pattern that escapes the anchors", `slot s : Text where regex("a)|(b") = "a"`],
    [
      "a pattern whose parentheses close the anchor group",
      `slot s : Text where regex("a)(b") = "a"`,
    ],
    ["one-of with nothing to choose from", `slot s : Text where one-of() = "a"`],
    ["an argument to a predicate that takes none", `slot s : Text where nonempty(1) = "a"`],
  ];

  for (const [label, src] of bad) {
    it(`reports ${label}`, () => {
      expect(codes(src)).toContain("E0804");
    });
  }

  it("emits the messages errors.md documents", () => {
    const messageFor = (src: string): string =>
      checkSource(`${src}\n${TAIL}`)
        .filter((e) => e.code === "E0804")
        .map((e) => e.message)
        .join("");
    expect(messageFor(`slot n : Int where between(0) = 1`)).toBe(
      'Refinement "between" takes 2 argument(s) but got 1',
    );
    expect(messageFor(`slot n : Int where between(0, "x") = 1`)).toBe(
      'Refinement "between" takes a number but argument 2 is "x"',
    );
    expect(messageFor(`slot s : Text where one-of() = "a"`)).toBe(
      'Refinement "one-of" needs at least 1 value(s) but got 0',
    );
    expect(messageFor(`slot n : Int where between(5, 1) = 1`)).toBe(
      "Refinement between(5, 1) has a lower bound above its upper bound, so no value satisfies it",
    );
    expect(messageFor(`slot s : Text where regex("(") = "a"`)).toMatch(
      /^Refinement regex\("\("\) is not a pattern: /,
    );
  });

  it("pairs E0804 with its kind", () => {
    const errors = checkSource(`slot n : Int where between(0) = 1\n${TAIL}`);
    expect(errors.map((e) => [e.code, e.kind])).toContainEqual([
      "E0804",
      "refinement-args-invalid",
    ]);
  });

  const good = [
    `slot n : Int where between(0, 3) = 1`,
    `slot n : Int where between(-40, -1) = -1`,
    `slot n : Float where between(0.0, 1.0) = 0.5`,
    `slot s : Text where len-eq(0) = ""`,
    `slot s : Text where nonempty = "a"`,
    `slot s : Text where regex("[a-z]+(-[a-z]+)*") = "a-b"`,
    `slot s : Text where one-of("sm") = "sm"`,
    `slot n : Int where one-of(1, 2, 3) = 1`,
    `type Score = nominal Int where positive\nslot s : Score = 1`,
  ];

  for (const src of good) {
    it(`accepts ${src.split("\n").slice(-1)[0]}`, () => {
      expect(codes(src)).not.toContain("E0804");
    });
  }
});

describe("a predicate over a base type it cannot test is reported", () => {
  /** Every diagnostic, as `code line:col`, for the program and the shared tail. */
  const diagnostics = (src: string): string[] =>
    checkSource(`${src}\n${TAIL}`).map((e) => `${e.code} ${e.pos.line}:${e.pos.col}`);

  const bad: [string, string, string][] = [
    // One row per predicate family and base: the text family over a number…
    ["nonempty over Int", `slot n : Int where nonempty = 1`, "1:20"],
    ["len-eq over Int", `slot n : Int where len-eq(2) = 1`, "1:20"],
    ["len-lt over Float", `slot n : Float where len-lt(2) = 1.0`, "1:22"],
    ["len-gt over Time", `slot n : Time where len-gt(2) = now`, "1:21"],
    ["email over Int", `slot n : Int where email = 1`, "1:20"],
    ["url over Bool", `slot b : Bool where url = true`, "1:21"],
    ["uuid over Int", `slot n : Int where uuid = 1`, "1:20"],
    ["regex over Int", `slot n : Int where regex("[0-9]+") = 1`, "1:20"],
    // …and the numeric family over text.
    ["between over Text", `slot s : Text where between(0, 3) = "a"`, "1:21"],
    ["positive over Text", `slot s : Text where positive = "ada"`, "1:21"],
    ["negative over Text", `slot s : Text where negative = "a"`, "1:21"],
    // A structural type is not a base either predicate tests.
    ["nonempty over a record", `slot r : {a: Text} where nonempty = {a: "x"}`, "1:26"],
    ["positive over a list", `slot l : List(Int) where positive = []`, "1:26"],
    ["nonempty over a union", `type Sz = Sm | Md\nslot u : Sz where nonempty = Sm`, "2:19"],
    [
      "positive under a nominal over Text",
      `type Handle = nominal Text\nslot h : Handle where positive = "a"`,
      "2:23",
    ],
    [
      "nonempty over an alias of Int",
      `type Count = Int where between(0, 9)\nslot c : Count where nonempty = 1`,
      "2:22",
    ],
    [
      "a second where over the wrong base",
      `slot s : Text where nonempty where positive = "a"`,
      "1:36",
    ],
    [
      "a predicate folded onto a nominal",
      `type Id = nominal Int where uuid\nslot i : Id = 1`,
      "1:29",
    ],
    // A refinement is judged wherever a type is written, not only on a slot.
    ["a record field", `slot r : {a: Text where positive} = {a: "x"}`, "1:25"],
    ["a union payload", `type U = Idle | Got(Text where positive)\nslot u : U = Idle`, "1:32"],
    ["a fn parameter", `fn f(x: Text where positive) -> Int = 1`, "1:20"],
    ["a tile's in=", `tile T in=Text where positive = text($1)`, "1:22"],
    [
      "a generic applied over the wrong base",
      `type NonEmpty(T) = T where nonempty\nslot n : NonEmpty(Int) = 1`,
      "2:10",
    ],
    [
      "a generic applied through an alias",
      `type NonEmpty(T) = T where nonempty\ntype N = NonEmpty(Int)\nslot n : N = 1`,
      "2:10",
    ],
    [
      "a nominal generic applied over the wrong base",
      `type W(T) = nominal T where positive\nslot w : W(Text) = "a"`,
      "2:10",
    ],
    [
      "a generic whose body applies another generic",
      `type NonEmpty(T) = T where nonempty\ntype W(T) = NonEmpty(T)\nslot w : W(Int) = 1`,
      "3:10",
    ],
    [
      "a generic whose refinement is on a record field",
      `type Box(T) = {v: T where positive}\nslot b : Box(Text) = {v: "a"}`,
      "2:10",
    ],
    [
      "a generic applied inside a container in another generic",
      `type NonEmpty(T) = T where nonempty\ntype L(T) = List(NonEmpty(T))\nslot l : L(Int) = []`,
      "3:10",
    ],
    [
      "a generic applied inside a fn parameter",
      `type NonEmpty(T) = T where nonempty\nfn f(x: NonEmpty(Int)) -> Int = 1`,
      "2:9",
    ],
    ["one-of numbers over Text", `slot s : Text where one-of(1, 2) = "a"`, "1:21"],
    ["one-of text over Int", `slot n : Int where one-of("1") = 1`, "1:20"],
    [
      "one-of with one choice of the wrong type",
      `slot s : Text where one-of("a", 1) = "a"`,
      "1:21",
    ],
    ["one-of over Bool", `slot b : Bool where one-of("x") = true`, "1:21"],
    [
      "one-of over a nominal Text",
      `type Size = nominal Text\nslot s : Size where one-of(1) = "a"`,
      "2:21",
    ],
    [
      "one-of applied through a generic",
      `type Pick(T) = T where one-of("a", "b")\nslot p : Pick(Int) = 1`,
      "2:10",
    ],
  ];

  for (const [label, src, at] of bad) {
    it(`reports ${label}`, () => {
      expect(diagnostics(src)).toEqual([`E0804 ${at}`]);
    });
  }

  it("reports each application of a nested generic", () => {
    expect(
      diagnostics(`type NonEmpty(T) = T where nonempty\nslot n : NonEmpty(NonEmpty(Int)) = 1`),
    ).toEqual(["E0804 2:10", "E0804 2:19"]);
  });

  it("reports a problem no argument brings once, where it is written", () => {
    expect(
      diagnostics(`type P2(A, B) = B where nonempty\ntype W(T) = P2(T, Int)\nslot w : W(Text) = 1`),
    ).toEqual(["E0804 2:13"]);
  });

  it("reports every refinement of a chain at its own position", () => {
    expect(diagnostics(`slot s : Text where positive where negative = "a"`)).toEqual([
      "E0804 1:36",
      "E0804 1:21",
    ]);
  });

  it("leaves a cycle to E0009", () => {
    expect(diagnostics(`type A = B where positive\ntype B = A\nslot a : A = 1`)).toEqual([
      "E0009 1:10",
    ]);
    expect(
      diagnostics(`type NonEmpty(T) = T where nonempty\ntype A = NonEmpty(A)\nslot a : A = "x"`),
    ).toEqual(["E0009 2:19"]);
  });

  it("leaves an undefined type application to E0117", () => {
    const codes = checkSource(`slot x : Foo(Int) where nonempty = 1\n${TAIL}`).map((e) => e.code);
    expect(codes).toEqual(["E0117"]);
  });

  it("names what the predicate tests and the base it was written over", () => {
    const messageFor = (src: string): string =>
      checkSource(`${src}\n${TAIL}`)
        .filter((e) => e.code === "E0804")
        .map((e) => e.message)
        .join("");
    expect(messageFor(`slot s : Text where positive = "a"`)).toBe(
      'Refinement "positive" tests a number but is written over Text, so no value satisfies it',
    );
    expect(messageFor(`slot n : Int where nonempty = 1`)).toBe(
      'Refinement "nonempty" tests text but is written over Int, so no value satisfies it',
    );
    expect(messageFor(`slot b : Bool where one-of("x") = true`)).toBe(
      'Refinement "one-of" tests text or a number but is written over Bool, so no value satisfies it',
    );
    expect(messageFor(`slot s : Text where one-of("a", 1) = "a"`)).toBe(
      'Refinement "one-of" lists 1 (argument 2) but is written over Text, so no value equals it',
    );
    expect(messageFor(`type NonEmpty(T) = T where nonempty\nslot n : NonEmpty(Int) = 1`)).toBe(
      'Refinement "nonempty" tests text but NonEmpty(Int) applies it over Int, so no value satisfies it',
    );
    expect(messageFor(`type Pick(T) = T where one-of("a", "b")\nslot p : Pick(Int) = 1`)).toBe(
      'Refinement "one-of" lists "a" (argument 1) but Pick(Int) applies it over Int, so no value equals it',
    );
  });

  it("reports len-lt(0)", () => {
    const errors = checkSource(`slot s : Text where len-lt(0) = ""\n${TAIL}`);
    expect(errors.map((e) => [e.code, e.message])).toEqual([
      ["E0804", "Refinement len-lt(0) is shorter than every text, so no value satisfies it"],
    ]);
  });

  // Each of these is a valid program, so nothing at all is reported.
  const good = [
    `type Handle = nominal Text\nslot h : Handle where nonempty = "a"`,
    `type Cents = nominal Int\nslot c : Cents where between(0, 9) = 1`,
    `slot t : Time where positive = now`,
    `slot f : Float where negative = -1.0`,
    `slot t : Time where one-of(0, 1000) = now`,
    `slot n : Int where one-of(1, 2) = 1`,
    `slot f : Float where one-of(0.5, 1) = 0.5`,
    `type Size = nominal Text\nslot s : Size where one-of("sm", "md") = "sm"`,
    // A parameter says nothing about the base until the generic is applied.
    `type NonEmpty(T) = T where nonempty\nslot s : NonEmpty(Text) = "a"`,
    `type NonEmpty(T) = T where nonempty\ntype N = NonEmpty(Text)\nslot s : N = "a"`,
    `type NonEmpty(T) = T where nonempty\nslot s : NonEmpty(NonEmpty(Text)) = "a"`,
    `type W(T) = nominal T where positive\nslot w : W(Int) = 1`,
    `type Box(T) = {v: T where positive}\nslot b : Box(Float) = {v: 1.5}`,
    `type Pick(T) = T where one-of(1, 2)\nslot p : Pick(Int) = 1`,
    // …nor inside another generic's body, where the argument is itself a parameter.
    `type NonEmpty(T) = T where nonempty\ntype W(U) = NonEmpty(U)\nslot w : W(Text) = "a"`,
    // A parameter spelled like a top-level type is still the parameter.
    `type Cents = Int\ntype Wrap(Cents) = Cents where nonempty\nslot s : Wrap(Text) = "a"`,
    `slot s : Text where len-lt(1) = ""`,
  ];

  for (const src of good) {
    it(`accepts ${src.split("\n").slice(-1)[0]}`, () => {
      expect(diagnostics(src)).toEqual([]);
    });
  }
});

// A refinement's check is built from the number each literal argument was read as, so one past the
// safe range would test a bound other than the one written.
describe("a number argument past the safe range where an Int is meant", () => {
  const BIG = "9007199254740993";

  it.each([
    [
      "a bound that was rounded",
      `type T = Int where between(0, ${BIG})`,
      `Int literal ${BIG} is outside the safe range ${SAFE} and was rounded to 9007199254740992`,
      `${BIG})`,
    ],
    [
      "a signed bound that was rounded, with its sign",
      `type T = Int where between(-${BIG}, 0)`,
      `Int literal -${BIG} is outside the safe range ${SAFE} and was rounded to -9007199254740992`,
      `-${BIG}, 0)`,
    ],
    [
      "a bound held exactly",
      `type T = Int where between(0, 9007199254740992)`,
      `Int literal 9007199254740992 is outside the safe range ${SAFE}: it is held exactly, but an integer next to it is not`,
      "9007199254740992)",
    ],
  ])("reports %s at the literal, naming it as written", (_, defs, message, text) => {
    expect(pointed(defs)).toEqual([{ code: "E0217", message, text }]);
  });

  it.each([
    ["one-of's literal", `type T = Int where one-of(1, ${BIG})`, `${BIG})`],
    ["a nominal Int's bound", `type T = nominal Int where between(0, ${BIG})`, `${BIG})`],
    ["an alias of Int's bound", `type N = Int\ntype T = N where between(0, ${BIG})`, `${BIG})`],
    ["a slot's own refinement", `slot t : Int where between(0, ${BIG}) = 1`, `${BIG}) = 1`],
    ["len-eq's count, a whole number", `type T = Text where len-eq(${BIG})`, `${BIG})`],
    ["len-lt's count, a whole number", `type T = Text where len-lt(${BIG})`, `${BIG})`],
    ["len-gt's count, a whole number", `type T = Text where len-gt(${BIG})`, `${BIG})`],
    // A count is a whole number over any base, so a parameter's does not wait for an application.
    ["a count over a type parameter", `type R(T) = T where len-eq(${BIG})`, `${BIG})`],
    // Over a parameter a bound is judged where the generic is applied, and reported at the literal.
    [
      "a generic's bound applied over Int",
      `type R(T) = T where between(0, ${BIG})\nslot s : R(Int) = 1`,
      `${BIG})`,
    ],
    [
      "a generic's literal applied over an alias of Int",
      `type N = Int\ntype R(T) = T where one-of(1, ${BIG})\nslot s : R(N) = 1`,
      `${BIG})`,
    ],
    [
      "a generic's bound applied over Int through another generic",
      `type R(T) = T where between(0, ${BIG})\ntype S(U) = R(U)\nslot s : S(Int) = 1`,
      `${BIG})`,
    ],
    [
      "a generic's bound applied over Int more than once",
      `type R(T) = T where between(0, ${BIG})\nslot a : R(Int) = 1\nslot b : R(Int) = 2`,
      `${BIG})`,
    ],
    [
      "a generic's bound over Int whatever it is applied over",
      `type R(T) = {v: T, n: Int where between(0, ${BIG})}\nslot r : R(Int) = {v: 1, n: 1}`,
      `${BIG})}`,
    ],
  ])("reports %s, once, at the literal", (_, defs, text) => {
    expect(reported(defs)).toEqual([{ code: "E0217", text }]);
  });

  it("reports each argument past the bound on its own", () => {
    expect(reported(`type T = Int where between(-${BIG}, ${BIG})`)).toEqual([
      { code: "E0217", text: `-${BIG}, ${BIG})` },
      { code: "E0217", text: `${BIG})` },
    ]);
  });

  it.each([
    `type T = Int where between(-9007199254740991, 9007199254740991)`,
    `type T = Int where one-of(-9007199254740991, 0)`,
    // Over a Float a bound is a Float, which holds an approximation by nature, as a Float slot does.
    `type T = Float where between(0, ${BIG})`,
    `type T = Float where one-of(0.5, ${BIG})`,
    `type T = Time where between(0, ${BIG})`,
    // A parameter's base is decided where the generic is applied, and these apply it over no Int.
    `type R(T) = T where between(0, ${BIG})`,
    `type R(T) = T where between(0, ${BIG})\nslot s : R(Float) = 1.0`,
  ])("accepts %s", (defs) => {
    expect(reported(defs)).toEqual([]);
  });

  // A refinement E0804 reports is wrong whatever its literals are read as, and that message names
  // the literal as written, so the literal is not reported again.
  it.each([
    [
      "a bound over Text",
      `type T = Text where between(0, ${BIG})`,
      'Refinement "between" tests a number but is written over Text, so no value satisfies it',
    ],
    [
      "a count over Int",
      `type T = Int where len-eq(${BIG})`,
      'Refinement "len-eq" tests text but is written over Int, so no value satisfies it',
    ],
    [
      "a negative count",
      `type T = Text where len-eq(-${BIG})`,
      `Refinement "len-eq" takes a whole number of characters, zero or more but argument 1 is -${BIG}`,
    ],
    [
      "bounds the wrong way round",
      `type T = Int where between(9007199254740995, ${BIG})`,
      `Refinement between(9007199254740995, ${BIG}) has a lower bound above its upper bound, so no value satisfies it`,
    ],
    [
      "a number one-of lists over Text",
      `type T = Text where one-of("a", ${BIG})`,
      `Refinement "one-of" lists ${BIG} (argument 2) but is written over Text, so no value equals it`,
    ],
    [
      "a generic's bound applied over Text",
      `type R(T) = T where between(0, ${BIG})\nslot s : R(Text) = "a"`,
      'Refinement "between" tests a number but R(Text) applies it over Text, so no value satisfies it',
    ],
  ])("reports %s as E0804 alone, naming the literal as written", (_, defs, message) => {
    expect(pointed(defs).map(({ code, message }) => ({ code, message }))).toEqual([
      { code: "E0804", message },
    ]);
  });
});

// A bound over an `Int` stands for an `Int`, and a literal is one by how it is written: one written
// with a point is a `Float` whatever number it is read as, and one with none too large for a double
// is read as Infinity, which no bound can be built from.
describe("a number argument over an Int is judged as an Int literal is, as written", () => {
  const HUGE = "9".repeat(310);
  /** A property-test whose `for-all` type is `W`, declared before anything it reaches. */
  const FOR_ALL_W = `test p = property-test
  for-all   = {x: W}
  given     = {slots: {}, event: {type: ui.click, target: B}}
  invariant = true`;

  it.each([
    [
      "a bound written with a point",
      `type T = Int where between(0, 0.5)`,
      2,
      "between",
      "0.5",
      "0.5)",
    ],
    [
      "a signed bound written with a point",
      `type T = Int where between(-0.5, 3)`,
      1,
      "between",
      "-0.5",
      "-0.5, 3)",
    ],
    [
      "a whole number written with a point",
      `type T = Int where between(0, 1.0)`,
      2,
      "between",
      "1.0",
      "1.0)",
    ],
    [
      "a bound written with a point and read as a whole number",
      `type T = Int where between(0, 0.99999999999999999)`,
      2,
      "between",
      "0.99999999999999999",
      "0.99999999999999999)",
    ],
    [
      "a bound written with a point past the safe range",
      `type T = Int where between(0, 9007199254740993.5)`,
      2,
      "between",
      "9007199254740993.5",
      "9007199254740993.5)",
    ],
    [
      "a literal one-of lists with a point",
      `type T = Int where one-of(1, 2.5)`,
      2,
      "one-of",
      "2.5",
      "2.5)",
    ],
    [
      "a bound written with a point over an alias of Int",
      `type N = Int\ntype T = N where between(0, 0.5)`,
      2,
      "between",
      "0.5",
      "0.5)",
    ],
    [
      "a bound written with a point over a nominal Int",
      `type T = nominal Int where between(0, 0.5)`,
      2,
      "between",
      "0.5",
      "0.5)",
    ],
    [
      "a bound written with a point over a refined alias of Int",
      `type P = Int where positive\ntype T = P where between(0, 0.5)`,
      2,
      "between",
      "0.5",
      "0.5)",
    ],
    [
      "a bound written with a point after another refinement of Int",
      `type T = Int where positive where between(0, 0.5)`,
      2,
      "between",
      "0.5",
      "0.5)",
    ],
    [
      "a slot's own bound written with a point",
      `slot s : Int where between(0, 0.5) = 0`,
      2,
      "between",
      "0.5",
      "0.5) = 0",
    ],
    [
      "a fn parameter's bound written with a point",
      `fn f(x: Int where between(0, 0.5)) -> Int = x`,
      2,
      "between",
      "0.5",
      "0.5)) -> Int = x",
    ],
  ])("reports %s as E0201 at the literal, naming it as written", (_, defs, i, pred, raw, text) => {
    expect(pointed(defs)).toEqual([
      { code: "E0201", message: intBoundWithPointMessage(i, pred, raw), text },
    ]);
  });

  it.each([
    ["Int", `type R(T) = T where between(0, 0.5)\nslot s : R(Int) = 1`],
    ["HttpStatus", `type R(T) = T where between(0, 0.5)\nslot s : R(HttpStatus) = 200`],
  ])("reports a generic's bound written with a point where it is applied over %s", (arg, defs) => {
    expect(pointed(defs)).toEqual([
      {
        code: "E0201",
        message: intBoundWithPointMessage(2, "between", "0.5", `R(${arg}) applies it over Int`),
        text: "0.5)",
      },
    ]);
  });

  it.each([
    [
      "a bound too large for a double",
      `type T = Int where between(0, ${HUGE})`,
      `Int literal ${HUGE} is outside the safe range ${SAFE} and was rounded to Infinity`,
      `${HUGE})`,
    ],
    [
      "a signed bound too large for a double",
      `type T = Int where between(-${HUGE}, 0)`,
      `Int literal -${HUGE} is outside the safe range ${SAFE} and was rounded to -Infinity`,
      `-${HUGE}, 0)`,
    ],
  ])("reports %s as E0217 at the literal, naming it as written", (_, defs, message, text) => {
    expect(pointed(defs)).toEqual([{ code: "E0217", message, text }]);
  });

  it.each([
    [
      "one-of's literal too large for a double",
      `type T = Int where one-of(1, ${HUGE})`,
      "E0217",
      `${HUGE})`,
    ],
    [
      "a generic's bound too large for a double applied over Int",
      `type R(T) = T where between(0, ${HUGE})\nslot s : R(Int) = 1`,
      "E0217",
      `${HUGE})`,
    ],
    [
      "a generic's bound written with a point applied over an alias of Int",
      `type N = Int\ntype R(T) = T where one-of(1, 2.5)\nslot s : R(N) = 1`,
      "E0201",
      "2.5)",
    ],
    [
      "a generic's bound written with a point applied over Int through another generic",
      `type R(T) = T where between(0, 0.5)\ntype S(U) = R(U)\nslot s : S(Int) = 1`,
      "E0201",
      "0.5)",
    ],
    [
      "a generic's bound written with a point applied over Int more than once",
      `type R(T) = T where between(0, 0.5)\nslot a : R(Int) = 1\nslot b : R(Int) = 2`,
      "E0201",
      "0.5)",
    ],
    [
      "a generic's bound over Int written with a point, the generic applied over Int",
      `type R(T) = {v: T, n: Int where between(0, 0.5)}\nslot r : R(Int) = {v: 1, n: 1}`,
      "E0201",
      "0.5)}",
    ],
    [
      "a generic's bound over Int written with a point, the generic applied over Text",
      `type R(T) = {v: T, n: Int where between(0, 0.5)}\nslot r : R(Text) = {v: "a", n: 1}`,
      "E0201",
      "0.5)}",
    ],
    // A property-test's `for-all` type is looked through for a broken definition before the
    // definitions it reaches are checked, and that look reports nothing of its own.
    [
      "a generic's bound written with a point, a property-test reaching its application first",
      `${FOR_ALL_W}\ntype R(T) = T where between(0, 0.5)\ntype W = R(Int)`,
      "E0201",
      "0.5)",
    ],
    [
      "a generic's bound past the safe range, a property-test reaching its application first",
      `${FOR_ALL_W}\ntype R(T) = T where between(0, 9007199254740993)\ntype W = R(Int)`,
      "E0217",
      "9007199254740993)",
    ],
    [
      "a generic's bound written with a point, a property-test reaching one of its applications first",
      `${FOR_ALL_W}\ntype R(T) = T where between(0, 0.5)\ntype W = R(Int)\nslot s : R(Int) = 0`,
      "E0201",
      "0.5)",
    ],
  ])("reports %s, once, at the literal", (_, defs, code, text) => {
    expect(reported(defs)).toEqual([{ code, text }]);
  });

  it("reports each argument written with a point on its own, and none of them as rounded", () => {
    expect(reported(`type T = Int where between(-0.5, 9007199254740993.5)`)).toEqual([
      { code: "E0201", text: "-0.5, 9007199254740993.5)" },
      { code: "E0201", text: "9007199254740993.5)" },
    ]);
  });

  it.each([
    ["written over Int", `type T = Int where between(0.5, ${HUGE})`],
    ["applied over Int", `type R(T) = T where between(0.5, ${HUGE})\nslot s : R(Int) = 1`],
  ])("reports each argument of one refinement by how it is written, %s", (_, defs) => {
    expect(reported(defs)).toEqual([
      { code: "E0201", text: `0.5, ${HUGE})` },
      { code: "E0217", text: `${HUGE})` },
    ]);
  });

  it.each([
    // Over a Float or a Time a bound may be written with a point.
    `type T = Float where between(0, 0.5)`,
    `type T = Float where one-of(0.5, 1.5)`,
    `type T = Time where between(0, 0.5)`,
    // A parameter's base is decided where the generic is applied, and these apply it over no Int.
    `type R(T) = T where between(0, 0.5)`,
    `type R(T) = T where between(0, 0.5)\nslot s : R(Float) = 1.0`,
  ])("accepts %s", (defs) => {
    expect(reported(defs)).toEqual([]);
  });

  // A refinement E0804 reports is wrong whatever its literals are, and that message names each
  // literal as written, so the literal is not reported again.
  it.each([
    [
      "a bound over Text",
      `type T = Text where between(0, 0.5)`,
      'Refinement "between" tests a number but is written over Text, so no value satisfies it',
    ],
    [
      "bounds the wrong way round",
      `type T = Int where between(3, 0.5)`,
      "Refinement between(3, 0.5) has a lower bound above its upper bound, so no value satisfies it",
    ],
    [
      "a generic's bounds the wrong way round applied over Int",
      `type R(T) = T where between(3, 0.5)\nslot s : R(Int) = 1`,
      "Refinement between(3, 0.5) has a lower bound above its upper bound, so no value satisfies it",
    ],
    [
      "a generic's bound applied over Text",
      `type R(T) = T where between(0, 0.5)\nslot s : R(Text) = "a"`,
      'Refinement "between" tests a number but R(Text) applies it over Text, so no value satisfies it',
    ],
  ])("reports %s as E0804 alone", (_, defs, message) => {
    expect(pointed(defs).map(({ code, message }) => ({ code, message }))).toEqual([
      { code: "E0804", message },
    ]);
  });
});
