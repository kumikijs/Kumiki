import { describe, expect, it } from "vitest";
import { KumikiPanic } from "../src/core.ts";
import * as _stdlibCore from "../src/stdlib.ts";

describe("keys read back as the declared key type", () => {
  const set = _stdlibCore.setAdd(_stdlibCore.setAdd({}, 7), 8);

  it("Set.to-list answers numbers for a numeric element", () => {
    expect(_stdlibCore.toList(set, "number")).toEqual([7, 8]);
  });

  it("Map.keys answers numbers for a numeric key", () => {
    expect(_stdlibCore.mapKeys({ 1: "a", 2: "b" }, "number")).toEqual([1, 2]);
  });

  it("Map.entries pairs a numeric key with its value", () => {
    expect(_stdlibCore.mapEntries({ 1: "a" }, "number")).toEqual([[1, "a"]]);
  });

  it("answers booleans for a Bool key", () => {
    const flags = _stdlibCore.setAdd(_stdlibCore.setAdd({}, true), false);
    expect(_stdlibCore.toList(flags, "bool")).toEqual([true, false]);
    expect(_stdlibCore.mapKeys({ true: 1 }, "bool")).toEqual([true]);
  });

  it("leaves a Text key a string, including one that looks like a number", () => {
    expect(_stdlibCore.mapKeys({ "7": 1, a: 2 })).toEqual(["7", "a"]);
    expect(_stdlibCore.toList(_stdlibCore.setAdd({}, "7"))).toEqual(["7"]);
  });

  it("Map.filter hands its predicate the restored key and keeps the entry under its stored key", () => {
    const seen: unknown[] = [];
    const pred = (pair: unknown) => {
      const [k] = pair as [unknown, unknown];
      seen.push(k);
      return k === 3;
    };
    expect(_stdlibCore.filter({ 3: "c", 4: "d" }, pred, "number")).toEqual({ 3: "c" });
    expect(seen).toEqual([3, 4]);
  });
});

describe(".size on a receiver only the runtime sees", () => {
  it("is the byte size of a File, not its key count", () => {
    const file = new File(["png"], "a.png", { type: "image/png" });
    const picked = { name: file.name, size: file.size, type: file.type, _file: file };
    expect(_stdlibCore.mapSize(picked)).toBe(3);
  });
});

describe("one key per value", () => {
  const s = _stdlibCore;
  const red = () => ({ _tag: "Red" });

  it("keeps distinct variants and records apart, and equal ones together", () => {
    const set = s.setAdd(s.setAdd({}, red()), { _tag: "Blue" });
    expect(s.setHas(set, red())).toBe(true);
    expect(s.setHas(set, { _tag: "Green" })).toBe(false);
    const m = s.mapInsert(s.mapInsert({}, { x: 0, y: 1 }, "a"), { y: 1, x: 0 }, "b");
    expect(s.mapSize(m)).toBe(1);
    expect(s.mapGet(m, { x: 0, y: 1 })).toBe("b");
    expect(s.index(m, { y: 1, x: 0 })).toBe("b");
  });

  it("removes the entry the other members stored, for any key type", () => {
    expect(s.mapRemove({ 1: "a", 2: "b" }, 1)).toEqual({ 2: "b" });
    expect(s.mapRemove(s.setAdd(s.setAdd({}, true), false), true)).toEqual({ false: true });
    expect(s.mapRemove(s.setAdd(s.setAdd({}, red()), { _tag: "Blue" }), red())).toEqual({
      '{"_tag":"Blue"}': true,
    });
    expect(s.mapRemove({ a: 1, b: 2 }, "a")).toEqual({ b: 2 });
  });

  it("reads a structured key back as the value it was written from", () => {
    const m = s.mapInsert({}, { y: 2, x: 1 }, 7);
    expect(s.mapKeys(m, "value")).toEqual([{ x: 1, y: 2 }]);
    expect(s.mapEntries(m, "value")).toEqual([[{ x: 1, y: 2 }, 7]]);
    expect(s.toList(s.setAdd({}, red()), "value")).toEqual([red()]);
  });

  it("panics, naming the key, on a structured key no member stored", () => {
    expect(() => s.mapKeys({ "[object Object]": 1 }, "value")).toThrow(KumikiPanic);
    expect(() => s.mapEntries({ Red: 1 }, "value")).toThrow(/"Red"/);
    expect(() => s.toList({ "[object Object]": true }, "value")).toThrow(
      /"\[object Object\]" was not stored by a Set or Map member/,
    );
  });
});

// Results are read with Object.keys / Object.entries, which list own keys only, so an own
// "__proto__" entry is told apart from the inherited accessor.
describe.each([
  "constructor",
  "toString",
  "valueOf",
  "hasOwnProperty",
  "__proto__",
])("a key spelled %j, like an Object.prototype member", (k) => {
  const s = _stdlibCore;

  it("is not held by an empty Map or Set", () => {
    expect(s.setHas({}, k)).toBe(false);
    expect(s.mapGet({}, k)).toBeUndefined();
    expect(s.mapGetOr({}, k, 0)).toBe(0);
    expect(Object.entries(s.mapUpdate({}, k, (v) => `${String(v)}!`))).toEqual([]);
    expect(() => s.index({}, k)).toThrow(KumikiPanic);
    expect(Object.keys(s.setToggle({}, k))).toEqual([k]);
    expect(Object.keys(s.setIntersect(s.setAdd({}, k), {}))).toEqual([]);
    expect(Object.keys(s.setDiff(s.setAdd({}, k), {}))).toEqual([k]);
    expect(Object.keys(s.diff(s.setAdd({}, k), {}) as object)).toEqual([k]);
  });

  it("reads back once written, and stays when another key is taken out", () => {
    const m = s.mapInsert(s.mapInsert({}, k, 1), "a", 2);
    expect(s.setHas(m, k)).toBe(true);
    expect(s.mapGet(m, k)).toBe(1);
    expect(s.mapGetOr(m, k, 0)).toBe(1);
    expect(s.index(m, k)).toBe(1);
    expect(Object.entries(s.mapUpdate(m, k, (v) => (v as number) + 1))).toEqual([
      [k, 2],
      ["a", 2],
    ]);
    expect(Object.entries(s.mapRemove(m, "a"))).toEqual([[k, 1]]);
    expect(Object.entries(s.mapRemove(m, k))).toEqual([["a", 2]]);

    const set = s.setAdd(s.setAdd({}, k), "a");
    expect(Object.keys(s.setToggle(set, "a"))).toEqual([k]);
    expect(Object.keys(s.setToggle(set, k))).toEqual(["a"]);
    expect(Object.keys(s.setIntersect(set, set))).toEqual([k, "a"]);
    expect(Object.keys(s.setDiff(set, s.setAdd({}, "a")))).toEqual([k]);
    expect(Object.keys(s.setUnion({}, set))).toEqual([k, "a"]);
  });

  it("is kept by Map.filter and Map.map", () => {
    const m = s.mapInsert(s.mapInsert({}, k, 1), "a", 2);
    expect(Object.entries(s.filter(m, () => true) as object)).toEqual([
      [k, 1],
      ["a", 2],
    ]);
    const plusOne = (pair: unknown) => (pair as [string, number])[1] + 1;
    expect(Object.entries(s.mapOver(m, plusOne) as object)).toEqual([
      [k, 2],
      ["a", 3],
    ]);
  });
});

describe('a "__proto__" entry that holds a record', () => {
  it("leaves the prototype of what remove, filter and map answer alone", () => {
    const s = _stdlibCore;
    const m = s.mapInsert(s.mapInsert({}, "__proto__", { x: 1 }), "a", 2);
    const second = (pair: unknown) => (pair as [string, unknown])[1];
    for (const out of [s.mapRemove(m, "a"), s.filter(m, () => true), s.mapOver(m, second)]) {
      expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
      expect(s.setHas(out, "x")).toBe(false);
    }
  });
});

describe("Set.intersect and Set.diff", () => {
  const s = _stdlibCore;

  // The kept keys are the stored strings, read again through `entryKey`.
  it("keep a variant or record element as the element written", () => {
    const red = { _tag: "Red" };
    const at = { _tag: "At", _0: { x: 1, y: 2 } };
    const set = s.setAdd(s.setAdd(s.setAdd({}, red), at), { _tag: "Blue" });
    const kept = s.setIntersect(set, s.setAdd(s.setAdd({}, at), red));
    expect(Object.keys(kept)).toEqual(Object.keys(s.setAdd(s.setAdd({}, red), at)));
    expect(s.setHas(kept, { _0: { y: 2, x: 1 }, _tag: "At" })).toBe(true);
    const rest = s.setDiff(set, s.setAdd({}, { _tag: "Blue" }));
    expect(Object.keys(rest)).toEqual(Object.keys(kept));
  });
});

describe("Map.remove and Set.toggle", () => {
  it("leave the receiver as it was", () => {
    const s = _stdlibCore;
    const m = s.mapInsert(s.mapInsert({}, "__proto__", 1), "a", 2);
    s.mapRemove(m, "a");
    s.mapRemove(m, "__proto__");
    expect(Object.entries(m)).toEqual([
      ["__proto__", 1],
      ["a", 2],
    ]);
    const set = s.setAdd(s.setAdd({}, "__proto__"), "a");
    s.setToggle(set, "a");
    s.setToggle(set, "b");
    expect(Object.keys(set)).toEqual(["__proto__", "a"]);
  });
});

describe("an index read", () => {
  it("reads the element of a List at the index", () => {
    expect(_stdlibCore.index([10, 20, 30], 1)).toBe(20);
  });

  it("panics for an index past the end or a negative one", () => {
    expect(() => _stdlibCore.index([10, 20, 30], 7)).toThrow(KumikiPanic);
    expect(() => _stdlibCore.index([10, 20, 30], 7)).toThrow(
      "Index 7 is out of range for a List of length 3",
    );
    expect(() => _stdlibCore.index([10, 20, 30], -1)).toThrow(KumikiPanic);
  });

  it("reads a Map entry by key, a numeric key included", () => {
    expect(_stdlibCore.index({ a: 1 }, "a")).toBe(1);
    expect(_stdlibCore.index({ 5: "x" }, 5)).toBe("x");
  });

  it("panics for a key the Map does not hold, showing the Map", () => {
    expect(() => _stdlibCore.index({ a: 1 }, "zz")).toThrow(KumikiPanic);
    expect(() => _stdlibCore.index({ a: 1 }, "zz")).toThrow('Key "zz" is not in {"a":1}');
    expect(() => _stdlibCore.index({ 5: "x" }, 6)).toThrow('Key 6 is not in {"5":"x"}');
  });

  it("shows a record key and a union key in their entry encoding", () => {
    expect(() => _stdlibCore.index({}, { y: 2, x: 1 })).toThrow('Key {"x":1,"y":2} is not in {}');
    expect(() => _stdlibCore.index({}, { _tag: "Red" })).toThrow('Key {"_tag":"Red"} is not in {}');
  });

  it("does not read an Object.prototype member as an entry", () => {
    expect(() => _stdlibCore.index({}, "toString")).toThrow(KumikiPanic);
  });

  // The checker refuses these reads where it knows the receiver's type; where it cannot decide
  // it, the read still runs, and the panic shows what the index hit.
  it.each([
    ["a Map holding the key _tag", { _tag: 1 }, "zz", 'Key "zz" is not in {"_tag":1}'],
    ["a record", { a: "x" }, "zz", 'Key "zz" is not in {"a":"x"}'],
    ["an Option", { _tag: "Some", _0: 1 }, 0, 'Key 0 is not in {"_tag":"Some","_0":1}'],
    ["a union value", { _tag: "Z" }, "k", 'Key "k" is not in {"_tag":"Z"}'],
    ["an Int", 5, 0, "Index 0 reaches no List or Map, but 5"],
    ["a Text", "abc", 0, 'Index 0 reaches no List or Map, but "abc"'],
    ["no value", undefined, 0, "Index 0 reaches no List or Map, but undefined"],
  ])("panics naming the receiver when it is %s", (_what, recv, key, message) => {
    expect(() => _stdlibCore.index(recv, key)).toThrow(KumikiPanic);
    expect(() => _stdlibCore.index(recv, key)).toThrow(message);
  });
});

describe("mapOver on a Map", () => {
  it("hands the fragment one [key, value] argument, the key restored to its kind", () => {
    const calls: unknown[][] = [];
    const out = _stdlibCore.mapOver(
      { 3: "c", 4: "d" },
      (...args: unknown[]) => {
        calls.push(args);
        const [, v] = args[0] as [unknown, unknown];
        return `${String(v)}!`;
      },
      "number",
    );
    expect(calls).toEqual([[[3, "c"]], [[4, "d"]]]);
    expect(out).toEqual({ 3: "c!", 4: "d!" });
  });

  it("hands a two-element structured key whole, inside the pair", () => {
    const calls: unknown[][] = [];
    const out = _stdlibCore.mapOver(
      { "[1,2]": "a" },
      (...args: unknown[]) => {
        calls.push(args);
        return `${String((args[0] as [unknown, unknown])[1])}!`;
      },
      "value",
    );
    expect(calls).toEqual([[[[1, 2], "a"]]]);
    expect(out).toEqual({ "[1,2]": "a!" });
  });

  it('maps a Map that has a "_tag" key instead of returning it unchanged', () => {
    const out = _stdlibCore.mapOver(
      { _tag: "label", a: "x" },
      (pair) => `${String((pair as [unknown, unknown])[1])}!`,
    );
    expect(out).toEqual({ _tag: "label!", a: "x!" });
  });
});

describe("filter on an Option", () => {
  it("keeps a Some whose value passes the predicate", () => {
    const kept = _stdlibCore.filter(_stdlibCore.Some(3), (x) => (x as number) > 2);
    expect(kept).toEqual({ _tag: "Some", _0: 3 });
  });

  it("turns a Some whose value fails the predicate into None", () => {
    const dropped = _stdlibCore.filter(_stdlibCore.Some(3), (x) => (x as number) > 5);
    expect(dropped).toEqual({ _tag: "None" });
    expect(_stdlibCore.variantIs(dropped, "None")).toBe(true);
  });

  it("calls the predicate with the Option's value, not with its fields", () => {
    const seen: unknown[][] = [];
    _stdlibCore.filter(_stdlibCore.Some(3), (...args) => {
      seen.push(args);
      return true;
    });
    expect(seen).toEqual([[3]]);
  });

  it("leaves a None a None without calling the predicate", () => {
    let calls = 0;
    const out = _stdlibCore.filter(_stdlibCore.None, () => {
      calls++;
      return true;
    });
    expect(out).toEqual({ _tag: "None" });
    expect(calls).toBe(0);
  });

  it("still filters a Map entry-wise", () => {
    const pred = (pair: unknown) => (pair as [string, number])[1] > 1;
    expect(_stdlibCore.filter({ a: 1, b: 2 }, pred)).toEqual({ b: 2 });
  });
});

// A Map and a Set are objects keyed by their entries, and a variant an object with a `_tag`
// field, so a Map or Set holding the key "_tag" has the shape of a variant.
describe('a Text-keyed Map or Set holding the key "_tag"', () => {
  const s = _stdlibCore;
  const key = (pair: unknown) => (pair as [unknown, unknown])[0];

  it("Set.to-list answers every member", () => {
    expect(s.toList(s.setOf(["_tag"]), "text")).toEqual(["_tag"]);
    expect(s.toList(s.setOf(["_tag", "_0"]), "text")).toEqual(["_tag", "_0"]);
  });

  it("Set.filter keeps the members its predicate keeps", () => {
    expect(s.filter(s.setOf(["_tag", "a"]), (pair) => key(pair) === "_tag", "text")).toEqual({
      _tag: true,
    });
  });

  describe.each(["Some", "None", "Ok", "Err"])('whose "_tag" entry holds %j', (tag) => {
    const m = { _tag: tag, _0: "x", a: "b" };

    it("Map.filter keeps the entries its predicate keeps", () => {
      expect(s.filter(m, () => false, "text")).toEqual({});
      expect(s.filter(m, (pair) => key(pair) !== "a", "text")).toEqual({ _tag: tag, _0: "x" });
    });

    it("Map.map maps every entry, handed as its [key, value] pair", () => {
      const out = s.mapOver(m, (pair) => (pair as [string, string]).join("="), "text");
      expect(out).toEqual({ _tag: `_tag=${tag}`, _0: "_0=x", a: "a=b" });
    });
  });
});

// Only a Map's or Set's key reader is handed a key kind; without one (an Option, a Result, or a
// receiver of undecided type) the value's shape is all there is to go on.
describe("a receiver handed no key kind", () => {
  const s = _stdlibCore;

  it("reads an object with a variant's tag as that variant", () => {
    expect(s.toList({ _tag: "Some", _0: "x" })).toEqual(["x"]);
    expect(s.filter({ _tag: "Some", _0: 1 }, () => false)).toEqual(s.None);
    expect(s.mapOver({ _tag: "Ok", _0: 1 }, (x) => (x as number) + 1)).toEqual(s.Ok(2));
  });

  it("reads any other object as a Map", () => {
    expect(s.toList({ a: true })).toEqual(["a"]);
    expect(s.filter({ a: 1, b: 2 }, (pair) => (pair as [string, number])[1] > 1)).toEqual({ b: 2 });
  });
});
