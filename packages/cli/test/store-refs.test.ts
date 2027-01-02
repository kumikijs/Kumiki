import { readFileSync } from "node:fs";
import {
  directDeps,
  findReferences,
  listDefs,
  load,
  readOpLog,
  removeDef,
  renameDef,
  viewDef,
} from "@kumikijs/cli";
import { app, regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { APP_A, read, renamed, seed, seedCopy, storeOf } from "./helpers/files.ts";

const COUNTER = app("01-counter");
const TODOMVC = app("02-todomvc");

const qnamesOf = (refs: { qname: string }[]): string[] => refs.map((r) => r.qname).sort();

describe("kumiki store: list / view / refs", () => {
  it("lists every layer todomvc defines", () => {
    const layers = new Set<string>(load(TODOMVC).defs.map((e) => e.layer));
    for (const layer of ["type", "slot", "effect", "reducer", "fn", "tile", "app", "theme"]) {
      expect(layers).toContain(layer);
    }
  });

  it("views a specific slot", () => {
    const text = viewDef(load(TODOMVC), "slot.todos");
    expect(text).toContain("slot todos");
    expect(text).toContain("Map(TodoId, Todo)");
  });

  it("finds references to slot.todos", () => {
    const names = new Set(qnamesOf(findReferences(load(TODOMVC), "slot.todos")));
    for (const reducer of ["addTodo", "toggle", "remove", "clearDone"]) {
      expect(names).toContain(`reducer.${reducer}`);
    }
  });
});

describe("references resolve through the AST, not the source text", () => {
  const AMBIGUOUS = `type ItemId = nominal Text where len-eq(3)
type Item   = {id: ItemId, label: Text}

# a counter whose label says count
slot label : Text = "hi"
slot count : Int  = 0

reducer bump on=ui.click(Btn) do= count := count + 1

tile Btn = button(text="label", onClick=bump)
tile App = column(Btn, text(label))

${APP_A}`;

  it("renames a slot without touching a record field, a comment or a string of the same name", () => {
    const f = seed(AMBIGUOUS);
    renameDef(f, "slot.label", "caption");
    const out = readFileSync(f, "utf8");
    expect(out).toContain("type Item   = {id: ItemId, label: Text}");
    expect(out).toContain("slot caption : Text");
    expect(out).toContain("text(caption)");
    expect(out).toContain("# a counter whose label says count");
    expect(out).toContain('button(text="label"');
  });

  it("finds the theme that another is built on, and renames it there", () => {
    const themes = (base: string): string => `theme ${base} = {spacing: {md: 20}}
theme Dark = ${base} {colors: {bg: "#111111"}}
`;
    const file = seed(themes("Light") + APP_A);
    expect(qnamesOf(findReferences(load(file), "theme.Light"))).toEqual(["theme.Dark"]);
    expect([...directDeps(load(file), "theme.Dark")]).toEqual(["theme.Light"]);
    expect(() => removeDef(file, "theme.Light", false)).toThrow("theme.Dark");
    expect(renamed(file, "theme.Light", "Day")).toBe(themes("Day") + APP_A);
  });

  it("finds a fn in the default of a type's field, and renames it there", () => {
    const f = seed(`type Todo = {id: Int, tag: Text = untagged()}
fn untagged() -> Text = "none"
tile App = text("x")

${APP_A}`);
    expect(qnamesOf(findReferences(load(f), "fn.untagged"))).toEqual(["type.Todo"]);
    renameDef(f, "fn.untagged", "no-tag");
    expect(readFileSync(f, "utf8")).toContain("type Todo = {id: Int, tag: Text = no-tag()}");
  });

  // `badge` is a slot and a tile, `stamp` a fn and a tile: `Shelf` writes them as children, where
  // they are the tiles, and `Notes` reads them where a value belongs.
  const SHARED = regression("tile-name-as-child");
  // The line `qname` is defined on, in the example.
  const lineOf = (qname: string): number => {
    const [layer, name] = qname.split(".");
    const lines = readFileSync(SHARED, "utf8").split("\n");
    return lines.findIndex((line) => line.startsWith(`${layer} ${name} `)) + 1;
  };
  const sites = (f: string, qname: string): string[] =>
    findReferences(load(f), qname).map((r) => `${r.qname}:${r.line}`);

  it.each([
    ["tile.badge", "tile.Shelf"],
    ["slot.badge", "tile.Notes"],
    ["tile.stamp", "tile.Shelf"],
    ["fn.stamp", "tile.Notes"],
  ])("lists %s where the program resolves its name to it", (qname, site) => {
    expect(sites(seedCopy(SHARED), qname)).toEqual([`${site}:${lineOf(site)}`]);
  });

  it("renames the tile at the child and leaves the slot's read alone", () => {
    const out = renamed(seedCopy(SHARED), "tile.badge", "twig");
    expect(out).toContain(`tile twig   = text("badge tile")`);
    expect(out).toContain("tile Shelf = column(plain, twig, stamp)");
    expect(out).toContain(`text("slot: " + badge)`);
  });

  it("renames the slot at the read and leaves the child alone", () => {
    const out = renamed(seedCopy(SHARED), "slot.badge", "greeting");
    expect(out).toContain(`slot greeting : Text       = "the badge slot"`);
    expect(out).toContain("tile Shelf = column(plain, badge, stamp)");
    expect(out).toContain(`text("slot: " + greeting)`);
  });

  it.each([
    ["slot.badge", ["slot.badge", "tile.Notes", "tile.App", "app.TileNameAsChild"]],
    ["tile.badge", ["tile.badge", "tile.Shelf", "tile.App", "app.TileNameAsChild"]],
  ])("cascades the removal of %s through the definitions that resolve to it", (qname, removed) => {
    const out = removeDef(seedCopy(SHARED), qname, true).removed;
    expect([...out].sort()).toEqual([...removed].sort());
  });

  // A slot read alone in an arm is E0128. `divider` is a builtin's name too.
  const READ_IN_ARM = (slot: string): string => `slot ${slot} : Int = 2
slot c : Bool = true
tile App = column(text("a"), when(c, ${slot}))
${APP_A}`;

  it.each(["total", "divider"])("lists the tile that reads slot %s alone in an arm", (slot) => {
    const refs = findReferences(storeOf(READ_IN_ARM(slot)), `slot.${slot}`);
    expect(qnamesOf(refs)).toEqual(["tile.App"]);
  });

  it.each([
    "total",
    "divider",
  ])("renames slot %s an arm reads, leaving that read's E0128 and adding no E0105", (slot) => {
    const file = seed(READ_IN_ARM(slot));
    const { remaining } = renameDef(file, `slot.${slot}`, "sep");
    expect(remaining.map((e) => [e.error.code, e.definition])).toEqual([["E0128", "tile.App"]]);
    expect(read(file)).toBe(READ_IN_ARM("sep"));
  });

  it.each([
    "total",
    "divider",
  ])("removes the tile that reads slot %s alone in an arm with it", (slot) => {
    const { removed } = removeDef(seed(READ_IN_ARM(slot)), `slot.${slot}`, true);
    expect([...removed].sort()).toEqual(["app.A", `slot.${slot}`, "tile.App"]);
  });

  // Where the rename rewrites a read, the new name can already be a program tile's, a builtin's or a
  // binding's, and where the new name is already written, it can come to read the renamed definition.
  const CAPTURE = (extra: string, child: string): string => `${extra}
slot c : Bool = true
tile leaf = text("t")
tile App = column(${child})
${APP_A}`;

  it.each([
    {
      qname: "slot.total",
      to: "leaf",
      extra: "slot total : Int = 2",
      child: "when(c, total)",
      refusal:
        "Cannot rename slot.total to leaf: tile.App reads it at 4:27, where leaf would read tile.leaf instead",
    },
    {
      qname: "slot.total",
      to: "leaf",
      extra: "slot total : Int = 2",
      child: "total",
      refusal:
        "Cannot rename slot.total to leaf: tile.App reads it at 4:19, where leaf would read tile.leaf instead",
    },
    {
      qname: "fn.twice",
      to: "divider",
      extra: "fn twice() -> Int = 2",
      child: "when(c, twice())",
      refusal:
        "Cannot rename fn.twice to divider: tile.App reads it at 4:27, where divider would not read it",
    },
    {
      qname: "slot.total",
      to: "x",
      extra: 'slot total : Text = "a"\nslot xs : List(Text) = []',
      child: "for x in xs text(total)",
      refusal:
        "Cannot rename slot.total to x: tile.App reads it at 5:36, where x would not read it",
    },
    {
      qname: "tile.leaf",
      to: "total",
      extra: "slot total : Int = 2",
      child: "when(c, total)",
      refusal:
        "Cannot rename tile.leaf to total: tile.App names total at 4:27, where it reads slot.total and would read tile.total instead",
    },
    {
      qname: "tile.leaf",
      to: "spinner",
      extra: "",
      child: "leaf()",
      refusal:
        "Cannot rename tile.leaf to spinner: tile.App reads it at 4:19, where spinner would read the builtin spinner instead",
    },
    {
      qname: "tile.leaf",
      to: "spinner",
      extra: "",
      child: "when(c, leaf)",
      refusal:
        "Cannot rename tile.leaf to spinner: tile.App reads it at 4:27, where spinner would read the builtin spinner instead",
    },
  ])("refuses to rename $qname to $to beside column($child) and writes nothing", ({
    qname,
    to,
    extra,
    child,
    refusal,
  }) => {
    const f = seed(CAPTURE(extra, child));
    const before = read(f);
    expect(() => renameDef(f, qname, to)).toThrow(refusal);
    expect(read(f)).toBe(before);
  });

  it("renames a tile to a builtin's name where it is written alone in a container, which still renders it", () => {
    const out = renamed(seed(CAPTURE("", "leaf")), "tile.leaf", "spinner");
    expect(out).toContain('tile spinner = text("t")');
    expect(out).toContain("tile App = column(spinner)");
  });

  it("does not count a definition as a reference to itself", () => {
    const store = load(COUNTER);
    for (const e of listDefs(store)) {
      const q = `${e.layer}.${e.name}`;
      expect(qnamesOf(findReferences(store, q))).not.toContain(q);
    }
  });

  it("reports the edges of a known file exactly, in both directions", () => {
    const store = load(COUNTER);
    expect(directDeps(store, "app.Counter")).toEqual(["tile.App"]);
    expect(directDeps(store, "tile.App")).toEqual([
      "slot.count",
      "tile.DecBtn",
      "tile.IncBtn",
      "tile.ResetBtn",
    ]);
    expect(directDeps(store, "slot.count")).toEqual(["type.N"]);
    expect(directDeps(store, "type.N")).toEqual([]);

    expect(qnamesOf(findReferences(store, "slot.count"))).toEqual([
      "reducer.dec",
      "reducer.inc",
      "reducer.reset",
      "tile.App",
    ]);
    expect(qnamesOf(findReferences(store, "type.N"))).toEqual(["slot.count"]);
    expect(qnamesOf(findReferences(store, "tile.IncBtn"))).toEqual(["reducer.inc", "tile.App"]);
  });

  it("keeps a definition out of its own reference list even when it recurses", () => {
    const f = seed(`slot depth : Int = 0
fn countdown(n: Int) -> Int = if n <= 0 then 0 else countdown(n - 1)
tile Node = column(text(depth.show), Node)
tile App = column(Node, text(countdown(depth).show))

${APP_A}`);
    const store = load(f);
    expect(directDeps(store, "fn.countdown")).toEqual([]);
    expect(directDeps(store, "tile.Node")).toEqual(["slot.depth"]);
    expect(qnamesOf(findReferences(store, "tile.Node"))).toEqual(["tile.App"]);
  });

  it("cascade removal reports every definition it deletes, as one op", () => {
    const f = seedCopy(COUNTER);
    const { removed } = removeDef(f, "slot.count", true);
    expect(removed[0]).toBe("slot.count");
    expect([...removed].sort()).toEqual([
      "app.Counter",
      "reducer.dec",
      "reducer.inc",
      "reducer.reset",
      "slot.count",
      "tile.App",
    ]);
    expect(
      listDefs(load(f))
        .map((e) => `${e.layer}.${e.name}`)
        .sort(),
    ).toEqual(["tile.DecBtn", "tile.IncBtn", "tile.ResetBtn", "type.N"]);
    const log = readOpLog(f);
    expect(log).toHaveLength(1);
    expect(log[0]?.removed).toEqual(removed);
    expect(log[0]?.cascade).toBe(true);
  });
});
