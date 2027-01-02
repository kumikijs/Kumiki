import { readFileSync } from "node:fs";
import {
  addDef,
  describeEdit,
  editDef,
  findReferences,
  load,
  mentionsOf,
  type PlacedError,
  patchApply,
  patchRevert,
  planFix,
  removeDef,
  removeDefs,
  renameDef,
  replaceDef,
  viewDef,
  viewedErrors,
  viewHash,
  viewWithDeps,
} from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { applyFixPlan } from "../src/fix.ts";
import { lockDef } from "../src/mutate.ts";
import { loadSource } from "../src/store.ts";
import { APP_A, seed, seedFiles } from "./helpers/files.ts";

const ADD = "reducer add on=ui.click(Add) do= { count := count + step(1); items = [] }";

/** `reducer.add` and `type.Item` do not parse; `tile.App` names a slot there is none of. */
const SOURCE = `type Item = { id Int, name: Text }

slot count : Int = 0
slot items : List(Item) = []

fn step(n: Int) -> Int = n

${ADD}

tile Add = button(text="Add")
tile App = column(Add, text(count.show), text(total))
${APP_A}`;

const text = (file: string): string => readFileSync(file, "utf8");

const said = (errors: readonly PlacedError[]): string[] =>
  errors.map(({ error, definition }) => `${error.code} in ${definition}`);

const BEFORE = ["E0000 in type.Item", "E0000 in reducer.add", "E0103 in tile.App"];

describe("the definitions of a program where some do not parse", () => {
  const store = loadSource(SOURCE);

  it("are all there, in the order of the source, those with their error", () => {
    expect(
      store.entries.map(({ layer, name, range, error }) => [
        `${layer}.${name}`,
        range.startLine,
        ...(error === undefined ? [] : [`${error.pos.line}:${error.pos.col}`]),
      ]),
    ).toEqual([
      ["type.Item", 1, "1:18"],
      ["slot.count", 3],
      ["slot.items", 4],
      ["fn.step", 6],
      ["reducer.add", 8, "8:68"],
      ["tile.Add", 10],
      ["tile.App", 11],
      ["app.A", 12],
    ]);
  });

  it("have their text shown, and the syntax errors of it", () => {
    expect(viewDef(store, "reducer.add")).toBe(ADD);
    expect(viewedErrors(store, "reducer.add", false)).toMatchObject([
      { code: "E0000", pos: { line: 8, col: 68 } },
    ]);
    expect(viewedErrors(store, "fn.step", true)).toEqual([]);
  });

  it("are shown after the ones that their words name", () => {
    expect(viewWithDeps(store, "reducer.add")?.split("\n\n")).toEqual([
      "fn step(n: Int) -> Int = n",
      "slot count : Int = 0",
      "type Item = { id Int, name: Text }",
      "slot items : List(Item) = []",
      'tile Add = button(text="Add")',
      ADD,
    ]);
    expect(viewedErrors(store, "reducer.add", true)).toHaveLength(2);
  });

  it("are referred to like the others, and may refer to them", () => {
    expect(findReferences(store, "type.Item")).toMatchObject([{ qname: "slot.items", line: 4 }]);
    expect(findReferences(store, "fn.step")).toEqual([]);
    expect(mentionsOf(store, "fn.step")).toEqual([
      { label: "reducer.add", qname: "reducer.add", line: 8 },
    ]);
    expect(mentionsOf(store, "tile.App")).toEqual([]);
  });

  it("may refer to a motion or a reducer that a text of theirs is the name of", () => {
    const naming = (body: string) =>
      loadSource(`slot load : Int = 0
reducer load-more on=app.start do= load := 1
motion Spin = {duration: 1s}
tile Row = ${body}`);
    const closed = naming('link(text="load", to="/", prefetch="load-more" {motion: "Spin"}');
    expect(mentionsOf(closed, "motion.Spin")).toMatchObject([{ qname: "tile.Row", line: 4 }]);
    expect(mentionsOf(closed, "reducer.load-more")).toHaveLength(1);
    expect(mentionsOf(closed, "slot.load")).toEqual([]);
    const unclosed = naming('box(text("a")) {motion: "Spin}');
    expect(mentionsOf(unclosed, "motion.Spin")).toHaveLength(1);
    expect(mentionsOf(unclosed, "reducer.load-more")).toEqual([]);
  });

  it("have a hash, which follows their text", () => {
    const respelled = loadSource(SOURCE.replace("items = []", "items  =  []"));
    const changed = loadSource(SOURCE.replace("items = []", "items = [1]"));
    const hash = viewHash(store, "reducer.add");
    expect(viewHash(respelled, "reducer.add")).toBe(hash);
    expect(viewHash(changed, "reducer.add")).not.toBe(hash);
  });

  it("have their place in their file, in a program of several", () => {
    const dir = seedFiles({
      "a.kumiki": "slot a : Int = 0\n",
      "b/c.kumiki": "\n\nslot c : Int = a +\n",
      "d.kumiki": `tile App = text(a.show)\n${APP_A}`,
    });
    expect(mentionsOf(load(dir), "slot.a")).toEqual([
      { label: "slot.c", qname: "slot.c", file: "b/c.kumiki", line: 3 },
    ]);
  });
});

describe("a definition that does not parse", () => {
  it("is written again by replace, and the other errors stay", () => {
    const file = seed(SOURCE);
    const report = replaceDef(file, "type.Item", "{ id: Int, name: Text }");
    expect(text(file)).toBe(SOURCE.replace("id Int", "id: Int"));
    expect(said(report.remaining)).toEqual(BEFORE.slice(1));
  });

  it("is written again by an edit of the part that is wrong", () => {
    const file = seed(SOURCE);
    const report = editDef(file, "reducer.add", { find: "items =", replace: "items :=" });
    expect(text(file)).toBe(SOURCE.replace("items = []", "items := []"));
    expect(said(report.remaining)).toEqual(["E0000 in type.Item", "E0103 in tile.App"]);
  });

  it("has to parse once it is written", () => {
    const file = seed(SOURCE);
    expect(() => replaceDef(file, "type.Item", "{ id: Int, name Text }")).toThrow(
      /new: E0000 at 1:29 in type\.Item/,
    );
    expect(() => editDef(file, "type.Item", { find: "id Int", replace: "id: (Int" })).toThrow(
      /new: E0000 .* in type\.Item/,
    );
    expect(text(file)).toBe(SOURCE);
  });

  it("is held to its own types as it is written", () => {
    const file = seed(SOURCE);
    expect(() => replaceDef(file, "type.Item", "{ id: Int, name: Txt }")).toThrow(
      /new: E0117 at 1:30 in type\.Item/,
    );
    expect(text(file)).toBe(SOURCE);
  });

  it("may show errors in the definitions that use it, which are listed and not refused", () => {
    const file = seed(
      `type Item = { id Int }
slot first : Item = { id: "x" }
tile App = text(first.id.show)
${APP_A}`,
    );
    const report = replaceDef(file, "type.Item", "{ id: Int }");
    expect(text(file)).toContain("type Item = { id: Int }");
    expect(said(report.remaining)).toEqual(["E0201 in slot.first"]);
    expect(describeEdit(report)).toMatch(
      /^replaced type\.Item .*\n {2}already there: E0201 at 2:27 in slot\.first: /,
    );
  });

  it("does not hide an error that the same write adds to another definition", () => {
    const file = seed(
      `type Item = { id Int }
slot n : Int = 0
tile App = text(n.show)
${APP_A}`,
    );
    const ops = [
      { op: "replace", layer: "type", name: "Item", body: "{ id: Int }" },
      { op: "replace", layer: "slot", name: "n", body: 'Int = "0"' },
    ];
    expect(() => patchApply(file, ops)).toThrow(/new: E0201 at 2:16 in slot\.n/);
  });

  describe("as a bundle writes it again", () => {
    const STEPS = `slot count : Int = 0
slot step : Int = 1
reducer add on=ui.click(Add) do= count = count + 1
tile Add = button(text="Add")
tile App = column(Add, text((count + step).show))
${APP_A}`;
    const REPAIR = {
      op: "replace",
      layer: "reducer",
      name: "add",
      body: "on=ui.click(Add) do= count := count + 1",
    };

    it("does not hide what another op of it breaks", () => {
      const file = seed(STEPS);
      const remove = { op: "remove", layer: "slot", name: "step" };
      expect(() => patchApply(file, [REPAIR, remove])).toThrow(
        /would add 1 error[\s\S]*new: E0103 at 4:\d+ in tile\.App: .*"step".* \[op 2 \(remove slot\.step\)\]/,
      );
      expect(text(file)).toBe(STEPS);
    });

    it("shows what it held back, under the names that other ops give", () => {
      const file = seed(STEPS.replace("column(Add,", 'column(button(text="a", onClick=ad), Add,'));
      const rename = { op: "rename", layer: "slot", name: "step", newName: "by" };
      const report = patchApply(file, [REPAIR, rename]);
      expect(said(report.remaining)).toEqual(["E0102 in tile.App"]);
    });

    it("is not taken out while the others name it", () => {
      const source = STEPS.replace("column(Add,", 'column(button(text="a", onClick=add), Add,');
      const file = seed(source);
      const remove = { op: "remove", layer: "reducer", name: "add" };
      expect(() => patchApply(file, [remove])).toThrow(/new: E0102 .* in tile\.App/);
      expect(text(file)).toBe(source);
    });
  });

  it("is taken out by remove, when nothing refers to it", () => {
    const file = seed(SOURCE);
    removeDef(file, "reducer.add", false);
    expect(text(file)).toBe(SOURCE.replace(`${ADD}\n`, ""));
    expect(() => removeDef(file, "type.Item", false)).toThrow(
      "Cannot remove type.Item: 1 references (slot.items:4)",
    );
  });

  it("does not come back by a revert, which would add its error", () => {
    const file = seed(SOURCE);
    const { opId } = removeDef(file, "reducer.add", false);
    const without = text(file);
    expect(() => patchRevert(file, opId)).toThrow(/new: E0000 at 8:68 in reducer\.add/);
    expect(text(file)).toBe(without);
  });

  it("is not renamed, and no other gets its name", () => {
    const file = seed(SOURCE);
    expect(() => renameDef(file, "type.Item", "Entry")).toThrow(
      /^Cannot rename type\.Item: it does not parse \(E0000 at 1:18\): .*Write it again with replace/,
    );
    expect(() => addDef(file, "type", "Item", "{ id: Int }")).toThrow(
      /^add rejected: type\.Item is in the program and does not parse .*Write it again with replace/,
    );
    expect(text(file)).toBe(SOURCE);
  });

  it("is held to its lock", () => {
    const file = seed(SOURCE);
    lockDef(file, "agent:other", "type.*");
    expect(() => replaceDef(file, "type.Item", "{ id: Int, name: Text }")).toThrow(
      "lock violation: type.Item is locked by agent:other",
    );
  });
});

describe("a tile or a type that does not parse, and its header", () => {
  const broken = (header: string): string => seed(`${header} column(text("a")\n`);

  it("keeps none where it has none", () => {
    const file = broken("tile Row =");
    replaceDef(file, "tile.Row", 'text("a")');
    expect(text(file)).toBe('tile Row = text("a")\n');
  });

  it("has to have it said where it may have one", () => {
    const file = broken("tile Row in=Int =");
    expect(() => replaceDef(file, "tile.Row", "text($1.show)")).toThrow(
      'replace rejected: tile.Row does not parse, so its clauses cannot be kept; start the body with them and their "=", or with "=" for none',
    );
    replaceDef(file, "tile.Row", "in=Int = text($1.show)");
    expect(text(file)).toBe("tile Row in=Int = text($1.show)\n");
  });
});

describe("while a definition does not parse", () => {
  it.each([
    ["renamed", (file: string) => renameDef(file, "slot.count", "n"), "slot.count"],
    ["removed", (file: string) => removeDef(file, "fn.step", false), "fn.step"],
    ["removed with its dependents", (file: string) => removeDef(file, "fn.step", true), "fn.step"],
  ])("another that it has the name of is not %s", (_, edit, qname) => {
    const file = seed(SOURCE);
    expect(() => edit(file)).toThrow(
      `${qname}: it may be referred to in what does not parse (reducer.add:8). Write that again with replace first`,
    );
    expect(text(file)).toBe(SOURCE);
  });

  it("the two are removed together", () => {
    const file = seed(SOURCE);
    removeDefs(file, ["fn.step", "reducer.add"], false);
    expect(said(replaceDef(file, "slot.count", "Int = 1").remaining)).toEqual([
      "E0000 in type.Item",
      "E0103 in tile.App",
    ]);
  });

  it("the others are edited, and its error is left as it is", () => {
    const file = seed(SOURCE);
    expect(said(replaceDef(file, "slot.count", "Int = 1").remaining)).toEqual(BEFORE);
    expect(said(addDef(file, "slot", "total", 'Text = "0"').remaining)).toEqual(BEFORE.slice(0, 2));
    expect(said(renameDef(file, "slot.total", "sum").remaining)).toEqual(BEFORE.slice(0, 2));
  });

  describe("that is cut short, and is told of where the next one starts", () => {
    const CUT = `slot count : Int = 0
reducer add on=ui.click(Add) do= count := count +
slot step : Int = 1
tile Add = button(text="Add")
tile App = column(Add, text(count.show))
${APP_A}`;

    it("what follows it is taken out or written", () => {
      const file = seed(CUT);
      expect(said(removeDef(file, "slot.step", false).remaining)).toEqual(["E0000 in reducer.add"]);
      const last = seed(
        `${CUT.replace(/reducer add.*\n/, "")}reducer add on=ui.click(Add) do= count := count +\n`,
      );
      expect(said(addDef(last, "slot", "other", "Int = 5").remaining)).toEqual([
        "E0000 in reducer.add",
      ]);
    });

    it("it is not written again as unfinished", () => {
      const file = seed(CUT);
      expect(() =>
        editDef(file, "reducer.add", { find: "count +", replace: "count + 2 +" }),
      ).toThrow(/new: E0000 .* in reducer\.add/);
      expect(text(file)).toBe(CUT);
    });
  });

  it("no write adds an error to another", () => {
    const file = seed(SOURCE);
    expect(() => replaceDef(file, "slot.count", "Int = nope")).toThrow(
      /new: E0103 at 3:20 in slot\.count/,
    );
    expect(text(file)).toBe(SOURCE);
  });

  it("fix repairs what it can of the others", () => {
    const file = seed(SOURCE.replace("count.show", "cont.show"));
    expect(planFix(file, undefined).patches.map((p) => p.code)).toEqual(["E0103"]);
    const result = applyFixPlan(file, undefined);
    expect(text(file)).toBe(SOURCE);
    expect(result.remaining.map((d) => d.code)).toEqual(["E0000", "E0000", "E0103"]);
  });

  it("fix adds a capability to an app beside it", () => {
    const file = seed(`slot n : Int = = 0
effect save cap=storage.write in=Int out=Result(Unit, Text) map-request={key: "n", value: $1}
tile App = text("a")
app A caps=[] routes={"/" -> App, "/*" -> App} init=[save(1)]
slot caps-of : Int = (
`);
    applyFixPlan(file, "E0301");
    expect(text(file)).toContain("app A caps=[storage.write] routes");
  });
});
