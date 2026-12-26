import { describe, expect, it } from "vitest";
import { codesOf, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";

const program = (effect: string) => `type NoteId = nominal Text
type Draft  = {key: Text, value: Int}
type Named  = {name: Text}
type Nothing = Unit
fn asDraft(name: Text) -> Draft = {key: name, value: 1}
fn asMap(name: Text) -> Map(Text, Text) = {"key": name, "value": "v"}
fn counts(name: Text) -> Map(Text, Int) = {"key": 1, "value": 2}
fn named(name: Text) -> Named = {name: name}
effect store ${effect}
tile B = button(text="b")
app A caps=[storage.write, session.write] routes={"/" -> B, "/404" -> B} init=[]
`;

describe.each(["storage.write", "session.write"])("an effect on %s", (cap) => {
  const diagnostics = (declared: string) =>
    pointedDiagnosticsOf(program(`cap=${cap} out=Result(Unit, Text) ${declared}`));
  const expectOne = (declared: string, why: string, text: string) => {
    const [found, ...rest] = diagnostics(declared);
    expect(rest).toEqual([]);
    expect(found?.code).toBe("E0308");
    expect(found?.message).toBe(
      `effect "store" with cap=${cap} is no write, remove or clear: ${why} — a write is ` +
        "{key: Text, value: T}, a remove is {key: Text}, and a clear is in=Unit with no map-request",
    );
    expect(found?.text.slice(0, text.length)).toBe(text);
  };

  it.each([
    ["a write", "in={key: Text, value: Int}"],
    ["a remove", "in={key: Text}"],
    ["a clear", "in=Unit"],
    ["a clear through an alias", "in=Nothing"],
    ["a write through an alias", "in=Draft"],
    ["a write with fields of its own beside the request's", "in={key: Text, value: Int, by: Text}"],
    ["a write it builds", 'in=Int map-request={key: "n", value: $1}'],
    ["a remove it builds", "in=NoteId map-request={key: $1}"],
    ["one a map literal builds", 'in=Int map-request={"key": "n", "value": $1}'],
    ["one a fn returns", "in=Text map-request=asDraft($1)"],
    ["a Map that may hold it", "in=Map(Text, Text)"],
    ["a Map of a nominal over Text that may hold it", "in=Map(NoteId, NoteId)"],
    ["a Map a fn returns that may hold it", "in=Text map-request=asMap($1)"],
    [
      "a Map a let binds that may hold it",
      'in=Text map-request=let r = {"key": $1, "value": "v"} in r',
    ],
    [
      "a Map of values of two types a let binds",
      'in=Int map-request=let r = {"key": "n", "value": $1} in r',
    ],
    [
      "either, by a condition",
      'in=Int map-request=if $1 > 0 then {key: "n", value: $1} else {key: "n"}',
    ],
  ])("takes %s", (_, declared) => {
    expect(diagnostics(declared)).toEqual([]);
  });

  it.each([
    ["in=Text", 'its input is Text, which has no field "key"', "Text"],
    ["in={k: Text}", 'its input is {k: Text}, which has no field "key"', "{k: Text}"],
    [
      "in=Map(Text, Int)",
      'its input is Map(Text, Int), which has no field "key"',
      "Map(Text, Int)",
    ],
    [
      "in=Map(Int, Text)",
      'its input is Map(Int, Text), which has no field "key"',
      "Map(Int, Text)",
    ],
    ["in=Named", 'its input is Named, which has no field "key"', "Named"],
    ["in={key: Int}", "its key is Int, not Text", "{key: Int}"],
  ])("refuses %s with no map-request", (declared, why, text) => {
    expectOne(declared, why, text);
  });

  it.each([
    ["{value: $1}", 'its map-request names no "key"', "{value: $1}"],
    ["{}", 'its map-request names no "key"', "{}"],
    ["$1", 'its map-request is Text, which has no field "key"', "$1"],
    ["()", 'its map-request is Unit, which has no field "key"', "()"],
    ["named($1)", 'its map-request is Named, which has no field "key"', "named($1)"],
    ["counts($1)", 'its map-request is Map(Text, Int), which has no field "key"', "counts($1)"],
    ["{key: 3, value: $1}", "its key is Int, not Text", "3"],
    ['{"key": 3}', "its key is Int, not Text", "3"],
    [
      'if $1 == "" then {key: "a"} else {value: $1}',
      'its map-request names no "key"',
      "{value: $1}",
    ],
    ["let n = $1.length in {key: n}", "its key is Int, not Text", "n}"],
  ])("refuses map-request=%s", (request, why, text) => {
    expectOne(`in=Text map-request=${request}`, why, text);
  });

  it("leaves a field the request does not have to E0215, which names the ones it has", () => {
    expect(diagnostics("in=Text map-request={k: $1}")).toEqual([
      {
        code: "E0215",
        message: `The ${cap} request has no field "k" — did you mean "key"? (accepted: key, value)`,
        text: "k: $1}",
      },
    ]);
  });

  it.each([
    ["{key: nope}", "E0103"],
    ["{[$1]: 1}", undefined],
    ["{$1: 1}", undefined],
  ])("says nothing of a request it cannot read, %s", (request, code) => {
    const codes = diagnostics(`in=Text map-request=${request}`).map((d) => d.code);
    expect(codes).not.toContain("E0308");
    if (code) expect(codes).toEqual([code]);
  });
});

it("holds no other capability to a storage write's request", () => {
  expect(codesOf(program("cap=storage.read in=Text out=Result(Option(Text), Text)"))).not.toContain(
    "E0308",
  );
});
