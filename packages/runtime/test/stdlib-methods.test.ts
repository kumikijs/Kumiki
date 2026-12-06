import { _stdlib, KumikiPanic } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";

const { Some, None, Ok, Err } = _stdlib;

// Variants of a program's own union, which names neither of them `Some`, `None`, `Ok` or `Err`.
const FAIL = { _tag: "Fail" };
const CIRCLE = { _tag: "Circle", _0: 1 };

describe("stdlib collection methods", () => {
  it("listChunk splits into n-sized chunks; the last may be shorter", () => {
    expect(_stdlib.listChunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(_stdlib.listChunk([], 2)).toEqual([]);
  });

  it("listZip pairs elements up to the shorter length", () => {
    expect(_stdlib.listZip([1, 2, 3], ["a", "b"])).toEqual([
      [1, "a"],
      [2, "b"],
    ]);
  });

  it("mapUpdate applies fn to an existing key and leaves an absent one alone", () => {
    expect(_stdlib.mapUpdate({ a: 1 }, "a", (v) => (v as number) + 1)).toEqual({ a: 2 });
    expect(_stdlib.mapUpdate({ a: 1 }, "b", (v) => (v as number) + 1)).toEqual({ a: 1 });
  });

  it("setAdd / setUnion / setIntersect / setDiff", () => {
    expect(_stdlib.setAdd({}, "x")).toEqual({ x: true });
    expect(_stdlib.setUnion({ a: true }, { b: true })).toEqual({ a: true, b: true });
    expect(_stdlib.setIntersect({ a: true, b: true }, { b: true, c: true })).toEqual({ b: true });
    expect(_stdlib.setDiff({ a: true, b: true }, { b: true })).toEqual({ a: true });
  });

  it.each([
    [Some(1), Some(2), Some(1)],
    [None, Some(2), Some(2)],
    [Ok(1), Ok(2), Ok(1)],
    [Err("e"), Ok(2), Ok(2)],
    [FAIL, Ok(2), Ok(2)],
    [CIRCLE, Some(2), Some(2)],
  ])("or(%j, %j) is %j", (receiver, other, result) => {
    expect(_stdlib.or(receiver, other)).toEqual(result);
  });

  it.each([
    [Some(1), 1],
    [Ok(1), 1],
    [None, 9],
    [Err("e"), 9],
    [FAIL, 9],
    [CIRCLE, 9],
  ])("getOr(%j, 9) is %j", (receiver, result) => {
    expect(_stdlib.getOr(receiver, 9)).toEqual(result);
  });

  it.each([
    [Some(1), Some(2)],
    [Ok(1), Ok(2)],
    [None, None],
    [Err("e"), Err("e")],
    [FAIL, FAIL],
    [CIRCLE, CIRCLE],
  ])("variantMap(%j, +1) is %j", (receiver, result) => {
    expect(_stdlib.variantMap(receiver, (x) => (x as number) + 1)).toEqual(result);
  });

  it.each([
    [Some(1), Some(1)],
    [Some(0), None],
    [None, None],
    [FAIL, FAIL],
    [CIRCLE, CIRCLE],
  ])("variantFilter(%j, > 0) is %j", (receiver, result) => {
    expect(_stdlib.variantFilter(receiver, (x) => (x as number) > 0)).toEqual(result);
  });

  // A `Map(Text, _)` may hold the key "_tag", so the polymorphic `map` / `filter` read an object
  // whose tag names no Option or Result variant as a Map.
  it("mapOver and filter read a Map holding a _tag key as a Map", () => {
    const m = { _tag: "Fail", k: "v" };
    const entry = (x: unknown) => x as [string, string];
    expect(_stdlib.mapOver(m, (x) => `${entry(x)[1]}!`)).toEqual({ _tag: "Fail!", k: "v!" });
    expect(_stdlib.filter(m, (x) => entry(x)[1] === "v")).toEqual({ k: "v" });
  });

  it("mapErr maps the Err payload and passes Ok through", () => {
    expect(_stdlib.mapErr(Err("x"), (e) => `${e}!`)).toEqual(Err("x!"));
    expect(_stdlib.mapErr(Ok(1), (e) => `${e}!`)).toEqual(Ok(1));
  });

  it("diff is the receiver minus the argument for Time and set-difference for Sets", () => {
    expect(_stdlib.diff(10, 3)).toBe(7);
    expect(_stdlib.diff(3, 10)).toBe(-7);
    expect(_stdlib.diff(3, 3)).toBe(0);
    expect(_stdlib.diff({ a: true, b: true }, { b: true })).toEqual({ a: true });
    expect(_stdlib.diff({ b: true }, { a: true, b: true })).toEqual({});
  });
});

describe("stdlib argument-less methods", () => {
  it("listHead / listLast return an Option, None when empty", () => {
    expect(_stdlib.listHead([1, 2, 3])).toEqual(Some(1));
    expect(_stdlib.listLast([1, 2, 3])).toEqual(Some(3));
    expect(_stdlib.listHead([])).toEqual(None);
    expect(_stdlib.listLast([])).toEqual(None);
    expect(_stdlib.listHead(null)).toEqual(None);
  });

  it.each([
    [
      [1, 2, 3],
      [2, 3],
    ],
    [[1], []],
    [[], []],
    [null, []],
  ])("listTail(%j) is %j", (list, tail) => {
    expect(_stdlib.listTail(list)).toEqual(tail);
  });

  it("toList: Option → [v]/[], Set → its keys, a list → a fresh copy", () => {
    expect(_stdlib.toList(Some(7))).toEqual([7]);
    expect(_stdlib.toList(None)).toEqual([]);
    expect(_stdlib.toList({ a: true, b: true })).toEqual(["a", "b"]);
    const src = [1, 2];
    const out = _stdlib.toList(src);
    expect(out).toEqual([1, 2]);
    expect(out).not.toBe(src);
  });

  it("toOption: Ok → Some, Err → None", () => {
    expect(_stdlib.toOption(Ok(5))).toEqual(Some(5));
    expect(_stdlib.toOption(Err("boom"))).toEqual(None);
  });

  it("getErr returns the Err payload and panics on Ok", () => {
    expect(_stdlib.getErr(Err("boom"))).toBe("boom");
    expect(() => _stdlib.getErr(Ok(1))).toThrow(KumikiPanic);
  });

  it("unwrap unwraps Some/Ok, panics on None/Err, and passes a plain value through", () => {
    expect(_stdlib.unwrap(Some(5))).toBe(5);
    expect(_stdlib.unwrap(Ok(7))).toBe(7);
    expect(() => _stdlib.unwrap(None)).toThrow(KumikiPanic);
    expect(() => _stdlib.unwrap(Err("x"))).toThrow(KumikiPanic);
    expect(_stdlib.unwrap(42)).toBe(42);
  });

  it("panic(msg) raises a KumikiPanic carrying the message", () => {
    expect(() => _stdlib.panic("boom")).toThrow(KumikiPanic);
    expect(() => _stdlib.panic("boom")).toThrow("boom");
  });

  // Only an optional sign and decimal digits (and for a Float a fraction and an exponent) read: a
  // fraction is no Int rather than truncated into one, and a number handed in is no text.
  const rows: [fn: "parseIntOpt" | "parseFloatOpt", text: unknown, result: unknown][] = [
    ["parseIntOpt", "42", Some(42)],
    ["parseIntOpt", "+5", Some(5)],
    ["parseIntOpt", "007", Some(7)],
    ["parseIntOpt", "9007199254740991", Some(9007199254740991)],
    ["parseIntOpt", "-9007199254740991", Some(-9007199254740991)],
    ["parseIntOpt", "9007199254740992", None],
    ["parseIntOpt", "3.7", None],
    ["parseIntOpt", "0x10", None],
    ["parseIntOpt", "1e3", None],
    ["parseIntOpt", " 12 ", None],
    ["parseIntOpt", "12\n", None],
    ["parseIntOpt", `1${"0".repeat(400)}`, None],
    ["parseIntOpt", "x", None],
    ["parseIntOpt", "", None],
    ["parseIntOpt", 12, None],
    ["parseFloatOpt", "3.5", Some(3.5)],
    ["parseFloatOpt", "1e3", Some(1000)],
    ["parseFloatOpt", "-1.5e-3", Some(-0.0015)],
    ["parseFloatOpt", "0x10", None],
    ["parseFloatOpt", " 1.5 ", None],
    ["parseFloatOpt", "12\n", None],
    ["parseFloatOpt", ".5", None],
    ["parseFloatOpt", "1.", None],
    ["parseFloatOpt", "Infinity", None],
    ["parseFloatOpt", "1e400", None],
    ["parseFloatOpt", "nope", None],
    ["parseFloatOpt", 1.5, None],
  ];
  const shown = (text: unknown): string =>
    typeof text === "string" && text.length > 24
      ? `${text.slice(0, 4)}… (${text.length} characters)`
      : JSON.stringify(text);
  it.each(
    rows.map(([fn, text, result]) => ({ fn, text, result, shown: shown(text) })),
  )("$fn($shown) is $result", ({ fn, text, result }) => {
    expect(_stdlib[fn](text)).toEqual(result);
  });
});
