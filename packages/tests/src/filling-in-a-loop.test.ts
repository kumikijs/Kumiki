import { compile } from "@kumikijs/compiler";
import { type AppShape, createEpisodeLogger, type EpisodeLogEntry } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { click, mountSourceWithErrors } from "./helpers/dom.ts";
import { withApp } from "./helpers/source.ts";

const DEFS = `type ItemId = nominal Text where nonempty
type Item = {id: ItemId, kind: Text}
type Short = Text where len-lt(2)
type Shelf = {by: Map(Text, Int), n: Int}
slot items  : List(Item)            = []
slot byId   : Map(ItemId, Item)     = {}
slot ids    : Set(ItemId)           = []
slot kinds  : Map(Text, List(Item)) = {}
slot listed : List(Item)            = []
slot names  : List(Text)            = ["a", "bb", "c"]
slot m      : Map(Text, Int)        = {"z": 0}
slot kept   : Map(Text, Int)        = {}
slot all    : List(Map(Text, Int))  = []
slot g      : Map(Text, List(Text)) = {}
slot rows   : List(List(Text))      = []
slot s      : Set(Text)             = []
slot shelf  : Shelf                 = {by: {}, n: 0}
slot shelves : List(Shelf)          = []
slot small  : Map(Short, Int)       = {"z": 0}
slot few    : Set(Short)            = ["z"]
slot sums   : List(Int where between(0, 3)) = [0]
slot brief  : Map(Text, List(Short)) = {}
slot bad    : List(Text)            = ["too long"]
effect store
    cap         = storage.write
    in          = Map(Text, Int)
    out         = Result(Unit, Text)
    map-request = {key: "k", value: $1}
fn put(held: Map(ItemId, Item), x: Item) -> Map(ItemId, Item) = held.insert(x.id, x)`;

/** A program whose `go` reducer, on its one button, runs `body`. */
const program = (body: string): string =>
  withApp(
    `${DEFS}
reducer go on=ui.click(Go) do= ${body}
tile Go = button(text="go")`,
    "Go",
  ).replace("caps   = []", "caps   = [storage.write]");

describe("filling a collection of 10,000 entries in one run", () => {
  const SIZE = 10_000;
  const entries = Array.from({ length: SIZE }, (_, i) => ({
    id: `00000000-0000-7000-8000-${String(i).padStart(12, "0")}`,
    kind: `kind-${i % 20}`,
  }));

  // Copying the collection at every write takes seconds here, and writing into one copy some
  // milliseconds, so the bound is wide of both.
  it.each([
    ["an indexed write to a Map", "for x in items { byId[x.id] := x }", "byId", SIZE],
    ["insert", "for x in items { byId := byId.insert(x.id, x) }", "byId", SIZE],
    [
      "insert in a branch",
      'for x in items { byId := if x.kind == "" then byId else byId.insert(x.id, x) }',
      "byId",
      SIZE,
    ],
    [
      "insert under a let",
      "for x in items { byId := let id = x.id in byId.insert(id, x) }",
      "byId",
      SIZE,
    ],
    ["add and remove", 'for x in items { ids := ids.add(x.id).remove("z") }', "ids", SIZE],
    ["a fold with insert", "byId := items.fold({}, $1.insert($2.id, $2))", "byId", SIZE],
    ["a fold with a fn that inserts", "byId := items.fold({}, put)", "byId", SIZE],
    ["to-map", "byId := items.to-map($1.id)", "byId", SIZE],
    ["add to a Set", "for x in items { ids := ids.add(x.id) }", "ids", SIZE],
    ["to-set", "ids := items.map($1.id).to-set", "ids", SIZE],
    ["push to a List", "for x in items { listed := listed.push(x) }", "listed", SIZE],
    [
      "push to the Lists in a Map",
      "for x in items { kinds[x.kind] := kinds.get-or(x.kind, []).push(x) }",
      "kinds",
      20,
    ],
    ["group-by", "kinds := items.group-by($1.kind)", "kinds", 20],
    [
      "writing only what is not there yet",
      "for x in items.concat(items) { if not byId.has(x.id) then byId[x.id] := x }",
      "byId",
      SIZE,
    ],
  ])("takes well under a second by %s", async (_how, body, slot, size) => {
    const { app, root, errors } = await mountSourceWithErrors(program(body));
    Object.assign(app.live ?? {}, { items: entries });
    const start = performance.now();
    click(root, "go");
    expect(performance.now() - start).toBeLessThan(1_000);
    expect(errors).toEqual([]);
    expect(Object.keys(app.live?.[slot] as object)).toHaveLength(size);
  });
});

it("a loop whose first write is refused ends as soon as one that commits", async () => {
  const { app, root, errors } = await mountSourceWithErrors(
    program("for x in items { byId[x.id] := x }"),
  );
  const items = Array.from({ length: 10_000 }, (_, i) => ({ id: i ? `item-${i}` : "", kind: "" }));
  Object.assign(app.live ?? {}, { items });
  const start = performance.now();
  click(root, "go");
  expect(performance.now() - start).toBeLessThan(1_000);
  expect(errors).toHaveLength(1);
  expect(app.live?.byId).toEqual({});
});

/** What `go` answers over the initial slots: the slots it writes, and the arguments it emits. */
async function run(body: string): Promise<{ slots: Record<string, unknown>; emitted: unknown[] }> {
  const { app } = await mountSourceWithErrors(program(body));
  const { slots = {}, emits = [] } = goOf(app).apply(app.live ?? {}, {});
  return { slots, emitted: emits.map((e) => e.args[0]) };
}

const goOf = (app: AppShape) => {
  const go = app.reducers.find((r) => r.name === "go");
  if (!go) throw new Error("the program has no reducer go");
  return go;
};

describe("a value read before a later write in the loop stays as it was read", () => {
  const steps = [{ z: 0 }, { z: 0, a: 1 }, { z: 0, a: 1, bb: 1 }];

  it.each([
    [
      "held in a let",
      "for x in names { let before = m\n m[x] := 1\n all := all.push(before) }",
      { all: steps },
    ],
    ["held in another slot", "for x in names { kept := m\n m[x] := 1 }", { kept: steps[2] }],
    [
      "pushed as it is written to",
      "for x in names { all := all.push(m)\n m := m.insert(x, 1) }",
      { all: steps },
    ],
    [
      "an entry of the Map that is written to",
      'for x in names { g["k"] := g.get-or("k", []).push(x)\n rows := rows.push(g["k"]) }',
      { rows: [["a"], ["a", "bb"], ["a", "bb", "c"]] },
    ],
    [
      "a record that holds it",
      "for x in names { shelf.by[x] := 1\n shelves := shelves.push(shelf)\n shelf.n := shelf.n + 1 }",
      {
        shelves: [
          { by: { a: 1 }, n: 0 },
          { by: { a: 1, bb: 1 }, n: 1 },
          { by: { a: 1, bb: 1, c: 1 }, n: 2 },
        ],
      },
    ],
    [
      "taken out of an Option",
      "for x in names { all := all.push(m)\n let last = all.last.get\n all[0] := {}\n all[0][x] := 1\n kept := last }",
      { kept: { z: 0 }, all: [{ c: 1 }, { z: 0 }, { z: 0 }] },
    ],
    [
      "in what a match binds",
      'for x in names { g["a"] := g.get-or("a", []).push(x)\n match g.get("a") with | Some(v) -> rows := rows.push(v) | None -> rows := [] }',
      { rows: [["a"], ["a", "bb"], ["a", "bb", "c"]] },
    ],
    [
      "the argument of the update itself",
      "for x in names { s := s.add(s.size.show) }",
      { s: { 0: true, 1: true, 2: true } },
    ],
    [
      "in the argument of a second update",
      'for x in names { m := m.insert(x, m.size).insert(x + "!", m.size) }',
      { m: { z: 0, a: 1, "a!": 1, bb: 3, "bb!": 3, c: 5, "c!": 5 } },
    ],
    [
      "the accumulator of a fold",
      "all := names.fold([{}], $1.push($1.last.get-or({}).insert($2, $1.length)))",
      { all: [{}, { a: 1 }, { a: 1, bb: 2 }, { a: 1, bb: 2, c: 3 }] },
    ],
    [
      "where a fold starts",
      "m := names.fold(m, $1.insert($2, 1))\n kept := names.fold(m, $1.remove($2))",
      { m: { z: 0, a: 1, bb: 1, c: 1 }, kept: { z: 0 } },
    ],
  ])("%s", async (_where, body, expected) => {
    expect((await run(body)).slots).toMatchObject(expected);
  });

  it("the argument of an emit", async () => {
    const { emitted } = await run("for x in names { emit store(m)\n m[x] := 1 }");
    expect(emitted).toEqual(steps);
  });

  it("an episode in the log", async () => {
    const kept: EpisodeLogEntry[] = [];
    const episodeLogger = createEpisodeLogger({ onEpisode: (ep) => kept.push(ep) });
    const body = "for x in names { m[x] := m.get-or(x, 0) + 1 }";
    const { app, root } = await mountSourceWithErrors(program(body), { episodeLogger });
    click(root, "go");
    const first = JSON.stringify(kept);
    click(root, "go");
    expect(app.live?.m).toEqual({ z: 0, a: 2, bb: 2, c: 2 });
    expect(JSON.stringify(kept.slice(0, JSON.parse(first).length))).toBe(first);
  });
});

describe("a write in a loop that its slot refuses", () => {
  it.each([
    ["a key of a Map", "for x in names { small[x] := 1 }", "small", '{"z":0,"a":1,"bb":1}'],
    [
      "a key it inserts",
      "for x in names { small := small.insert(x, 1) }",
      "small",
      '{"z":0,"a":1,"bb":1}',
    ],
    [
      "a member of a Set",
      "for x in names { few := few.add(x) }",
      "few",
      '{"z":true,"a":true,"bb":true}',
    ],
    [
      "an entry it takes out again",
      'for x in names { few := if few.has("bb") then few.remove("bb") else few.add(x) }',
      "few",
      '{"z":true,"a":true,"bb":true}',
    ],
    [
      "an element of a List",
      "for x in names { sums := sums.push(sums.length * 2) }",
      "sums",
      "[0,2,4]",
    ],
    [
      "an element it writes over",
      "for x in names { sums := sums.push(0)\n sums[0] := sums[0] + x.length * 2 }",
      "sums",
      "[6,0,0]",
    ],
    [
      "an element of a List that comes in as a default",
      'for x in ["a", "b"] { brief[x] := brief.get-or(x, if x == "b" then bad else []).push("c")\n }\n brief := {}',
      "brief",
      '{"a":["c"],"b":["too long","c"]}',
    ],
    [
      "a member of a Set that starts from a []",
      'for x in ["a", "bb"] { few := (if x == "a" then [] else few).add(x) }',
      "few",
      '{"a":true,"bb":true}',
    ],
  ])("leaves every slot as it was and names the value refused, for %s", async (_what, body, slot, value) => {
    const { app, root, errors } = await mountSourceWithErrors(program(`${body}\n m["w"] := 1`));
    const before = JSON.stringify(app.live);
    click(root, "go");
    expect(JSON.stringify(app.live)).toBe(before);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(`slot "${slot}" cannot hold ${value} (`);
  });
});

it("a fn that a fold steps by is written out once, however many folds name it", () => {
  const LEVELS = 12;
  const steps = Array.from({ length: LEVELS }, (_, i) => {
    const deeper = `acc.insert("${i}", [x].fold({}, step${i + 1}).size)`;
    return `fn step${i}(acc: Map(Text, Int), x: Int) -> Map(Text, Int) =
    if x > 0 then ${deeper} else ${deeper}`;
  });
  const sizeFrom = (first: number): number => {
    const source = withApp(
      `${steps.join("\n")}
fn step${LEVELS}(acc: Map(Text, Int), x: Int) -> Map(Text, Int) = acc.insert("end", x)
slot m : Map(Text, Int) = {}
reducer go on=ui.click(Go) do= m := [1].fold({}, step${first})
tile Go = button(text="go")`,
      "Go",
    );
    const built = compile(source, { runtimeSpecifier: "@kumikijs/runtime" });
    if (built.kind !== "ok") throw new Error(JSON.stringify(built.errors));
    return built.js.length;
  };
  expect(sizeFrom(0)).toBeLessThan(sizeFrom(LEVELS) + LEVELS * 1_000);
});
