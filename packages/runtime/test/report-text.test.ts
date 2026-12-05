import { _stdlib, reportText } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";

const bytes = (...b: number[]) => new Uint8Array(b);

describe("reportText", () => {
  it.each<[string, unknown, string]>([
    ["a Bytes as its base64 text", bytes(168), '"qA=="'],
    ["no bytes as empty text", bytes(), '""'],
    ["bytes that are not UTF-8 text", bytes(255, 0, 128), '"/wCA"'],
    ["Infinity as Infinity", Number.POSITIVE_INFINITY, "Infinity"],
    ["-Infinity as -Infinity", Number.NEGATIVE_INFINITY, "-Infinity"],
    ["NaN as NaN", Number.NaN, "NaN"],
    ["a negative zero as 0, as .show writes it", -0, "0"],
    [
      "each of them inside a record",
      { blob: bytes(1, 2), ratio: Number.POSITIVE_INFINITY },
      '{"blob":"AQI=","ratio":Infinity}',
    ],
    ["each of them inside a list", [bytes(168), Number.NaN], '["qA==",NaN]'],
    ["a Bytes inside an Option", { _tag: "Some", _0: bytes(168) }, '{"_tag":"Some","_0":"qA=="}'],
    ["a Bytes as a Map's value", { a: { b: bytes(168) } }, '{"a":{"b":"qA=="}}'],
    [
      "any other value as its JSON",
      { s: 'say "hi"', n: [1, 2.5], b: true, u: null },
      '{"s":"say \\"hi\\"","n":[1,2.5],"b":true,"u":null}',
    ],
    ["a field holding nothing left out, as JSON leaves it", { a: undefined, b: 1 }, '{"b":1}'],
    ["an element holding nothing as null, as JSON writes it", [undefined, 1], "[null,1]"],
  ])("writes %s", (_case, value, text) => {
    expect(reportText(value)).toBe(text);
  });
});

describe("a reducer-test's report", () => {
  type Input = Parameters<typeof _stdlib.runReducerTest>[0];
  const run = (expected: Record<string, unknown>, actual: Record<string, unknown>) =>
    _stdlib.runReducerTest({
      name: "t",
      target: "r",
      slotMetas: {},
      givenSlots: {},
      result: { slots: actual, emits: [] },
      panic: null,
      expect: { kind: "state", slots: expected, effects: [] } satisfies Input["expect"],
    });

  it.each<[string, Record<string, unknown>, Record<string, unknown>, string, string]>([
    [
      "a Bytes slot as its base64 text",
      { blob: bytes(168) },
      { blob: bytes(1, 2) },
      'slots={"blob":"qA=="} effects=[]',
      'slots={"blob":"AQI="} effects=[]',
    ],
    [
      "a non-finite Float slot as .show writes it",
      { ratio: Number.POSITIVE_INFINITY },
      { ratio: Number.NaN },
      'slots={"ratio":Infinity} effects=[]',
      'slots={"ratio":NaN} effects=[]',
    ],
  ])("writes %s", (_case, expected, actual, expectedLine, actualLine) => {
    const r = run(expected, actual);
    expect(r).toMatchObject({ pass: false, expected: expectedLine, actual: actualLine });
  });

  it("keeps the values themselves at the point they diverge", () => {
    const r = run({ blob: bytes(168) }, { blob: bytes(1, 2) });
    expect(r.diffAt).toBe("slots.blob");
    expect(r.leaf).toEqual({ expected: bytes(168), actual: bytes(1, 2) });
  });
});
