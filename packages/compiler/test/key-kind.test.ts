import { check, compile, type Expr, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { withButtonApp } from "./helpers/programs.ts";

/** An initial value a slot of `type` accepts, so the case checks clean. */
const emptyOf = (type: string): string =>
  type.startsWith("Option") ? "None" : type.startsWith("Map") ? "{}" : "[]";

const READERS = new Set(["to-list", "keys", "entries", "filter", "map"]);
type Reader = Extract<Expr, { kind: "FieldAccess" } | { kind: "MethodCall" }>;

/** Every reader node in the checked program, a receiver before a fragment argument. */
function readersOf(defs: string): Reader[] {
  const program = parse(lex(withButtonApp(defs)));
  const errors = check(program).filter((e) => e.severity !== "warning");
  if (errors.length > 0) throw new Error(errors.map((e) => `${e.code} ${e.message}`).join("\n"));
  const found: Reader[] = [];
  const visit = (v: unknown): void => {
    if (Array.isArray(v)) {
      for (const item of v) visit(item);
      return;
    }
    if (!v || typeof v !== "object") return;
    const n = v as Record<string, unknown>;
    const name = n.kind === "FieldAccess" ? n.field : n.kind === "MethodCall" ? n.method : null;
    if (typeof name === "string" && READERS.has(name)) found.push(n as Reader);
    for (const child of Object.values(n)) visit(child);
  };
  visit(program);
  return found;
}

function kindOf(decls: string, resType: string, rhs: string): string | undefined {
  const last = readersOf(`${decls}
slot res : ${resType} = ${emptyOf(resType)}
reducer act on=ui.click(B)
    do= res := ${rhs}`).at(-1);
  if (!last) throw new Error(`no reader in ${rhs}`);
  return last.keyKind;
}

describe("a reader of a numeric key records number", () => {
  it.each([
    ["Set(Int)", "st.to-list", "List(Int)"],
    ["Set(Int)", "st.to-list()", "List(Int)"],
    ["Set(Float)", "st.to-list", "List(Float)"],
    ["Set(Time)", "st.to-list", "List(Time)"],
  ])("%s / %s", (setType, rhs, resType) => {
    expect(kindOf(`slot st : ${setType} = {}`, resType, rhs)).toBe("number");
  });

  it.each([
    ["m.keys", "List(Int)"],
    ["m.keys()", "List(Int)"],
    ["m.entries", "List(Tuple(Int, Text))"],
  ])("Map(Int, Text) / %s", (rhs, resType) => {
    expect(kindOf(`slot m : Map(Int, Text) = {}`, resType, rhs)).toBe("number");
  });

  it.each([
    ["xs.to-map($1).keys", "List(Int)"],
    ["xs.group-by($1).keys", "List(Int)"],
    ["xs.to-set.to-list", "List(Int)"],
  ])("a List(Int) / %s", (rhs, resType) => {
    expect(kindOf("slot xs : List(Int) = []", resType, rhs)).toBe("number");
  });

  // A Set's `filter` hands its predicate each element as an `[element, true]` entry.
  it.each([
    ["Set(Int)", "st.filter($1 > 1)"],
    ["Set(Time)", 'st.filter($1.format("yyyy") == "2026")'],
  ])("%s / %s", (setType, rhs) => {
    expect(kindOf(`slot st : ${setType} = {}`, setType, rhs)).toBe("number");
  });

  it("follows a nominal over Int", () => {
    const decls = `type TaskId = nominal Int\nslot st : Set(TaskId) = {}`;
    expect(kindOf(decls, "List(TaskId)", "st.to-list")).toBe("number");
  });

  it("follows a where over Int", () => {
    const decls = `type Small = Int where between(0, 9)\nslot st : Set(Small) = {}`;
    expect(kindOf(decls, "List(Small)", "st.to-list")).toBe("number");
  });
});

describe("a reader of a Bool key records bool", () => {
  it("Set(Bool) / st.to-list", () => {
    expect(kindOf(`slot st : Set(Bool) = {}`, "List(Bool)", "st.to-list")).toBe("bool");
  });

  it("Map(Bool, Int) / m.entries", () => {
    const decls = `slot m : Map(Bool, Int) = {}`;
    expect(kindOf(decls, "List(Tuple(Bool, Int))", "m.entries")).toBe("bool");
  });
});

describe("a reader of a structured key records value", () => {
  it.each([
    ["type Color = Red | Green", "Set(Color)", "st.to-list", "List(Color)"],
    ["type Pt = {x: Int, y: Int}", "Set(Pt)", "st.to-list", "List(Pt)"],
    ["type Color = Red | Green", "Map(Color, Int)", "st.keys", "List(Color)"],
    ["type Pt = {x: Int, y: Int}", "Map(Pt, Int)", "st.entries", "List(Tuple(Pt, Int))"],
    ["type Unused = {u: Int}", "Set(Tuple(Int, Int))", "st.to-list", "List(Tuple(Int, Int))"],
    ["type Unused = {u: Int}", "Set(Option(Int))", "st.to-list", "List(Option(Int))"],
  ])("%s / %s / %s", (decl, containerType, rhs, resType) => {
    expect(kindOf(`${decl}\nslot st : ${containerType} = {}`, resType, rhs)).toBe("value");
  });
});

// A Map's or Set's key reader always carries a kind, so filter / map / to-list, which an Option
// has too, read it as keyed whatever keys it holds.
describe("a reader of a Text key records text", () => {
  it.each([
    ["Map(Text, Int)", "m.keys", "List(Text)"],
    ["Map(Text, Int)", "m.entries", "List(Tuple(Text, Int))"],
    ["Map(Text, Text)", 'm.filter($2 == "a")', "Map(Text, Text)"],
    ["Map(Text, Text)", 'm.map($2 + "!")', "Map(Text, Text)"],
    ["Set(Text)", "m.to-list", "List(Text)"],
    ["Set(Text)", "m.to-list()", "List(Text)"],
    ["Set(Text)", 'm.filter($1 != "")', "Set(Text)"],
  ])("%s / %s", (containerType, rhs, resType) => {
    expect(kindOf(`slot m : ${containerType} = {}`, resType, rhs)).toBe("text");
  });

  it("Set(TodoId) with TodoId = nominal Text", () => {
    const decls = `type TodoId = nominal Text\nslot st : Set(TodoId) = {}`;
    expect(kindOf(decls, "List(TodoId)", "st.to-list")).toBe("text");
  });

  // Read back as the string it is stored under, as a Text key is.
  it("Set(Bytes) / st.to-list", () => {
    expect(kindOf(`slot st : Set(Bytes) = {}`, "List(Bytes)", "st.to-list")).toBe("text");
  });
});

// An Option's `filter`, `map` and `to-list` share their names and helpers, and it has no key.
describe("an Option records nothing", () => {
  it.each([
    ["o.to-list", "List(Int)"],
    ["o.filter($1 > 1)", "Option(Int)"],
    ["o.map($1 + 1)", "Option(Int)"],
  ])("Option(Int) / %s", (rhs, resType) => {
    expect(kindOf(`slot o : Option(Int) = None`, resType, rhs)).toBeUndefined();
  });
});

describe("the receiver's type is followed wherever it comes from", () => {
  it("a let binding", () => {
    const decls = `slot st : Set(Int) = {}`;
    expect(kindOf(decls, "List(Int)", "let s = st.add(1) in s.to-list")).toBe("number");
  });

  it("a record field", () => {
    const decls = `type R = {ids: Set(Int)}\nslot r : R = {ids: {}}`;
    expect(kindOf(decls, "List(Int)", "r.ids.to-list")).toBe("number");
  });

  it("a fn parameter", () => {
    const readers = readersOf(`fn ids(s: Set(Int)) -> List(Int) = s.to-list`);
    expect(readers.map((r) => r.keyKind)).toEqual(["number"]);
  });

  it("the element $1 of a List", () => {
    const decls = `type R = {ids: Set(Int)}\nslot rs : List(R) = []`;
    expect(kindOf(decls, "List(List(Int))", "rs.map($1.ids.to-list)")).toBe("number");
  });

  it("the value $2 of a Map's .entries", () => {
    const decls = `slot m : Map(Text, Set(Int)) = {}`;
    expect(kindOf(decls, "List(List(Int))", "m.entries.map($2.to-list)")).toBe("number");
  });

  it("the value $1 of an Option", () => {
    const decls = `type R = {ids: Set(Int)}\nslot o : Option(R) = None`;
    expect(kindOf(decls, "Option(List(Int))", "o.map($1.ids.to-list)")).toBe("number");
  });

  it.each([
    ["a fold", "xs.fold(st, $1.add($2)).to-list"],
    ["a filter of a fold", "xs.fold(st, $1.add($2)).filter($1 > 2).to-list"],
    ["a fold whose fragment writes a Set literal", "xs.fold(st, $1.union([$2])).to-list"],
    ["a Map's map", "m.map($2.show).keys"],
    ["a fn with no `->`", "grow(st, 1).to-list"],
  ])("the result of %s", (_, rhs) => {
    const decls = `slot xs : List(Int) = [1]
slot st : Set(Int) = {}
slot m : Map(Int, Int) = {}
fn grow(s: Set(Int), x: Int) = s.add(x)`;
    expect(kindOf(decls, "List(Int)", rhs)).toBe("number");
  });

  it("the slots a property-test invariant reads through run-reducer", () => {
    const readers = readersOf(`slot st : Set(Int) = {}
reducer add on=ui.click(B)
    do= st := st.add(7)
test adds-seven =
    property-test
        for-all   = {n: Int}
        given     = {slots: {st: {}}, event: {type: ui.click, target: B}}
        invariant = run-reducer(add).slots.st.to-list.contains(7)`);
    expect(readers.map((r) => r.keyKind)).toEqual(["number"]);
  });
});

describe("the state run-reducer answers", () => {
  const withInvariant = (invariant: string) =>
    check(
      parse(
        lex(
          withButtonApp(`slot st : Set(Int) = {}
reducer add on=ui.click(B)
    do= st := st.add(7)
test t =
    property-test
        for-all   = {n: Int}
        given     = {slots: {st: {}}, event: {type: ui.click, target: B}}
        invariant = ${invariant}`),
        ),
      ),
    ).map((e) => `${e.code} ${e.message}`);

  it("reports a slot the program does not declare", () => {
    expect(withInvariant("run-reducer(add).slots.stt.size == 1")).toEqual([
      'E0108 Record type has no field or method ".stt" — did you mean ".st"?',
    ]);
  });

  it("carries the runtime's route slot", () => {
    expect(withInvariant('run-reducer(add).slots.route.path == ""')).toEqual([]);
  });
});

describe("Map.filter is a key reader too", () => {
  it("records the key's kind, since its predicate is handed each key as $1", () => {
    const decls = `slot m : Map(Int, Text) = {}`;
    expect(kindOf(decls, "Map(Int, Text)", "m.filter($1 == 3)")).toBe("number");
  });

  it("records nothing on a List, whose predicate is handed elements", () => {
    const decls = `slot xs : List(Int) = []`;
    expect(kindOf(decls, "List(Int)", "xs.filter($1 == 3)")).toBeUndefined();
  });
});

describe("Map.map is a key reader too", () => {
  it("records the key's kind, since its expression is handed each key as $1", () => {
    const decls = `slot m : Map(Int, Int) = {}`;
    expect(kindOf(decls, "Map(Int, Int)", "m.map($1 * 10)")).toBe("number");
  });

  it("records nothing on a List, whose expression is handed elements", () => {
    const decls = `slot xs : List(Int) = []`;
    expect(kindOf(decls, "List(Int)", "xs.map($1 * 10)")).toBeUndefined();
  });
});

describe("the recorded kind reaches the emitted call", () => {
  /** The emitted module for one reducer that writes `rhs` into `res`. */
  function jsFor(decls: string, resType: string, rhs: string): string {
    const src = withButtonApp(`${decls}
slot res : ${resType} = ${emptyOf(resType)}
reducer act on=ui.click(B)
    do= res := ${rhs}`);
    const r = compile(src, { runtimeSpecifier: "./runtime.js" });
    if (r.kind !== "ok") throw new Error(r.errors.map((e) => `${e.code} ${e.message}`).join("\n"));
    return r.js;
  }

  it.each([
    ["toList", "slot st : Set(Int) = {}", "List(Int)", "st.to-list", "number"],
    ["mapKeys", "slot m : Map(Int, Text) = {}", "List(Int)", "m.keys", "number"],
    [
      "mapKeys",
      `type G(T) = Leaf(T) | Node(G(List(T)))
type H(T) = Leaf(T) | Node(H(List(T)))
type A = {m: Map(Int, Int), g: G(Int)}
type B = {m: Map(Int, Int), g: H(Int)}
slot a : A = {m: {}, g: Leaf(1)}
slot b : B = {m: {}, g: Leaf(1)}
slot which : Bool = true`,
      "List(Int)",
      "(if which then a else b).m.keys",
      "number",
    ],
    ["mapEntries", "slot m : Map(Int, Text) = {}", "List(Tuple(Int, Text))", "m.entries", "number"],
    ["filter", "slot m : Map(Int, Text) = {}", "Map(Int, Text)", "m.filter($1 == 3)", "number"],
    ["mapOver", "slot m : Map(Int, Int) = {}", "Map(Int, Int)", "m.map($1 * 10)", "number"],
    ["toList", "slot st : Set(Text) = {}", "List(Text)", "st.to-list", "text"],
    ["filter", "slot st : Set(Text) = {}", "Set(Text)", 'st.filter($1 != "")', "text"],
    ["filter", "slot m : Map(Text, Text) = {}", "Map(Text, Text)", 'm.filter($2 == "a")', "text"],
    ["mapOver", "slot m : Map(Text, Text) = {}", "Map(Text, Text)", 'm.map($2 + "!")', "text"],
  ])("_s.%s / %s", (helper, decls, resType, rhs, kind) => {
    // The helper's last argument, however the receiver and the fragment lower.
    expect(jsFor(decls, resType, rhs)).toMatch(new RegExp(`_s\\.${helper}\\(.*, "${kind}"\\)`));
  });
});
