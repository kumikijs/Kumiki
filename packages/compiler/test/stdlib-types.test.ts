import { check, generateDts, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { BUILTIN_TYPE_CONSTRUCTORS, STDLIB_TYPES } from "../src/stdlib-types.ts";
import { codesOf, messagesOf } from "./helpers/diagnostics.ts";
import { appliedName } from "./helpers/programs.ts";

const TAIL = `tile App = column(text("x"))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;

describe("every stdlib type resolves in the checker", () => {
  for (const t of STDLIB_TYPES) {
    it(`resolves "${t.name}"`, () => {
      expect(codesOf(`slot v : ${appliedName(t)} = 1\n${TAIL}`)).not.toContain("E0117");
    });
  }

  it("reports a name that is not one of them", () => {
    expect(codesOf(`slot v : HttpErrror = 1\n${TAIL}`)).toEqual(["E0117"]);
  });
});

// The checker judges a refinement where a program writes it, so one a definition here is given is
// judged only when a program declares the definition itself.
describe("every stdlib type is one a program could declare", () => {
  it.each(STDLIB_TYPES)("checks the definition of $name clean", (t) => {
    const program = parse(lex(TAIL));
    program.defs.push({ ...t, name: `Own${t.name}` });
    expect(check(program)).toEqual([]);
  });
});

describe("every stdlib type generates a real TypeScript type", () => {
  const providerLine = (src: string): string | undefined =>
    generateDts(parse(lex(src)))
      .split("\n")
      .find((l) => l.includes('"custom.thing"'));

  for (const t of STDLIB_TYPES) {
    it(`maps "${t.name}" with no unknown anywhere in it`, () => {
      const line =
        providerLine(`effect e cap=custom.thing in=${appliedName(t)} out=Result(Unit, Text)
${TAIL}`);
      expect(line, `no provider line for ${t.name}`).toBeDefined();
      expect(line, `${t.name} generated an unknown`).not.toContain("unknown");
    });
  }

  const NESTED_JSON = '{ _tag: "Json"; _0: { _tag: "Json"; _0: Note } | { _tag: "Form"';

  it.each([
    ["HttpBody(Note)", '{ _tag: "Json"; _0: Note } | { _tag: "Form"'],
    ["IndexRange(Text)", 'lower: { _tag: "Some"; _0: string } | { _tag: "None" };'],
    ["HttpBody(HttpBody(Note))", NESTED_JSON],
  ])("maps %s with its argument in place of the parameter", (applied, shape) => {
    const line = providerLine(`type Note = {id: Text}
effect e cap=custom.thing in=${applied} out=Result(Unit, Text)
${TAIL}`);
    expect(line).toContain(shape);
  });

  it("keeps a program generic's parameter where it applies a standard-library one", () => {
    const dts = generateDts(
      parse(
        lex(`type Req(T) = {body: HttpBody(T)}
effect e cap=custom.thing in=Req(Int) out=Result(Unit, Text)
${TAIL}`),
      ),
    );
    expect(dts).toContain('export type Req<T> = { body: { _tag: "Json"; _0: T } | { _tag: "Form"');
  });

  it("quotes a field name TypeScript cannot take bare", () => {
    const line = providerLine(`effect e cap=custom.thing in=PanicInfo out=Result(Unit, Text)
${TAIL}`);
    expect(line).toContain('"episode-id": {');
    expect(line).not.toMatch(/[^"]episode-id:/);
  });

  it("names a user generic's parameters instead of erasing them", () => {
    const src = `type Box(T) = {v: T}
effect e cap=custom.thing in=Box(Int) out=Result(Unit, Text)
${TAIL}`;
    const dts = generateDts(parse(lex(src)));
    expect(dts).toContain("export type Box<T> = { v: T };");
    expect(dts).toContain("Provider<Box<number>,");
  });
});

describe("the built-in type constructors", () => {
  for (const [name, arity] of BUILTIN_TYPE_CONSTRUCTORS) {
    if (arity === null) continue;
    it(`accepts "${name}" with ${arity} argument(s) and reports any other count`, () => {
      const args = Array.from({ length: arity }, () => "Int").join(", ");
      // An `out=` is the one place every constructor is written in.
      const out = (type: string) =>
        codesOf(`effect e cap=http.get in=Text out=${type} map-request={url: $1}\n${TAIL}`);
      expect(out(`${name}(${args})`)).not.toContain("E0210");
      expect(out(`${name}(${args}, Int)`)).toContain("E0210");
    });
  }

  it.each(["Int, Int", "Int, Text, Bool", "Int, Int, Int, Int"])("accepts Tuple(%s)", (args) => {
    expect(codesOf(`slot v : Tuple(${args}) = 1\n${TAIL}`)).not.toContain("E0210");
  });

  it.each([
    ["Tuple", 0],
    ["Tuple(Int)", 1],
    ["Tuple(List(Int))", 1],
  ])("reports %s, a tuple no literal writes and no pattern reads", (type, given) => {
    const source = `effect load cap=storage.read in=Text out=Result(Option(Int), Text) map-request={key: $1, decode: Decoder.Json(${type})}\n${TAIL}`;
    expect(messagesOf(source)).toEqual([
      `Type "Tuple" expects at least 2 type arguments but got ${given}`,
    ]);
    expect(messagesOf(`fn f(v: ${type}) -> Int = 1\n${TAIL}`)).toEqual([
      `Type "Tuple" expects at least 2 type arguments but got ${given}`,
    ]);
  });

  it("reports a constructor that is not one of them", () => {
    expect(codesOf(`slot v : Lst(Int) = 1\n${TAIL}`)).toEqual(["E0117"]);
  });
});

describe("a stdlib type named in a program", () => {
  it("is checked against the built-in definition when the program declares nothing", () => {
    expect(codesOf(`slot r : Route = 1\n${TAIL}`)).toEqual(["E0201"]);
  });
});
