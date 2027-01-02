import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { threadId } from "node:worker_threads";
import {
  addDef,
  describeEdit,
  type EditReport,
  editDef,
  findReferences,
  listDefs,
  load,
  patchApplyFile,
  patchRevert,
  readOpLog,
  removeDef,
  removeDefs,
  renameDef,
  replaceDef,
  viewDef,
} from "@kumikijs/cli";
import { check } from "@kumikijs/compiler";
import { app } from "@kumikijs/examples";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addDefs } from "../src/mutate/verbs.ts";
import { writeLockPath } from "../src/write-lock.ts";
import { NO_PROGRAM, renamed, seed, seedCopy } from "./helpers/files.ts";
import { lastOp } from "./helpers/op-log.ts";

const COUNTER = app("01-counter");
const TODOMVC = app("02-todomvc");

describe("kumiki mutate: add / replace / rename / remove", () => {
  let path: string;
  beforeEach(() => {
    path = seedCopy(TODOMVC);
  });

  it("adds a new slot at the end of the file, validates and logs it", () => {
    addDef(path, "slot", "lastSync", "Option(Time) = None");
    const store = load(path);
    expect(viewDef(store, "slot.lastSync")).toContain("slot lastSync : Option(Time) = None");
    expect(readOpLog(path)).toMatchObject([{ op: "add", name: "lastSync" }]);
  });

  it.each([
    ["introduces a typecheck error", "tile", "Broken", "column(Nonexistent)", /Validation failed/],
    ["would duplicate an existing definition", "slot", "draft", 'Text = ""', /E0007/],
  ] as const)("rolls back an add that %s", (_, layer, name, body, message) => {
    const before = readFileSync(path, "utf8");
    expect(() => addDef(path, layer, name, body)).toThrowError(message);
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  it("refuses a rename onto an existing name in the same layer", () => {
    const before = readFileSync(path, "utf8");
    expect(() => renameDef(path, "slot.draft", "todos")).toThrowError(/already exists/);
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  it("allows a rename onto a name taken in a different layer", () => {
    renameDef(path, "slot.draft", "matchFilter");
    const store = load(path);
    expect(store.byQName.has("slot.matchFilter")).toBe(true);
    expect(store.byQName.has("fn.matchFilter")).toBe(true);
  });

  it("refuses a rename of an effect onto a standard effect's name", () => {
    const before = readFileSync(path, "utf8");
    expect(() => renameDef(path, "effect.saveTodos", "log")).toThrowError(/E0234/);
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  it("renames an effect declared under a standard effect's name together with every use", () => {
    const file = seed(`slot got : Text = ""
effect log cap=http.get in=Text out=Result(Text, HttpError)
    map-request={url: "/api/" + $1, decode: Decoder.Text}
reducer go     on=ui.click(B)    do= emit log("x")
reducer done   on=log.ok($r, _)  do= got := $r
reducer failed on=log.err($e, _) do= got := $e.message
tile B = button(text="b", onClick=go)
app A caps=[http.get] routes={"/" -> B, "/404" -> B} init=[log("x")]
`);
    const after = renamed(file, "effect.log", "logRequest");
    expect(after.match(/\blog\b/g)).toBeNull();
    expect(check(load(file).program)).toEqual([]);
  });

  it.each([
    ["audit", "Audit"],
    ["Audit", "AuditLog"],
  ])("renames effect.%s to %s together with the app.init entry that calls it", (from, to) => {
    const file = seed(`slot got : Text = ""
effect ${from} cap=storage.read in=Text out=Result(Option(Text), Text) map-request={key: $1}
reducer stored on=${from}.ok($v, _) do= got := $v.get-or("")
tile App = column(text(got))
app A caps=[storage.read] routes={"/" -> App, "/404" -> App} init=[${from}("k")]
`);
    const after = renamed(file, `effect.${from}`, to);
    expect(after).toContain(`init=[${to}("k")]`);
    expect(after.match(new RegExp(`\\b${from}\\b`, "g"))).toBeNull();
    expect(check(load(file).program)).toEqual([]);
  });

  it("rename updates the def and every reference", () => {
    renameDef(path, "slot.draft", "newTodoText");
    const store = load(path);
    expect(store.byQName.has("slot.draft")).toBe(false);
    expect(findReferences(store, "slot.newTodoText").length).toBeGreaterThan(0);
  });

  it("remove without --cascade fails on referenced slot", () => {
    expect(() => removeDef(path, "slot.todos", false)).toThrowError(/Cannot remove .* references/);
  });

  it("remove --cascade is rejected and the file restored when validation fails", () => {
    expect(() => removeDef(path, "slot.filter", true)).toThrowError(/remove rejected/);
    expect(load(path).byQName.has("slot.filter")).toBe(true);
  });

  it("replace swaps the body and validates", () => {
    replaceDef(path, "slot.draft", 'Text = ""');
    const body = viewDef(load(path), "slot.draft");
    expect(body).toContain('Text = ""');
    expect(body).not.toContain("where len-lt");
  });
});

describe.each(NO_PROGRAM)("every mutator, given a path that %s", (_what, no) => {
  /** Each mutator, given the path and an op log beside it. */
  const WRITES: Array<[string, (path: string, ops: string) => unknown]> = [
    ["addDef", (p) => addDef(p, "slot", "x", "N = 1")],
    ["replaceDef", (p) => replaceDef(p, "slot.draft", 'Text = ""')],
    ["removeDef", (p) => removeDef(p, "slot.draft", false)],
    ["renameDef", (p) => renameDef(p, "slot.draft", "text")],
    ["editDef", (p) => editDef(p, "slot.draft", { find: '""', replace: '"x"' })],
    ["patchApplyFile", (p, ops) => patchApplyFile(p, ops)],
    ["patchRevert", (p) => patchRevert(p, "op_0000000000AAAAAAAAAAAAAAAA")],
  ];

  const refusing = no.free
    ? WRITES.filter(([name]) => name !== "addDef" && name !== "patchApplyFile")
    : WRITES;

  it.each(refusing)("%s refuses it, naming it and writing nothing beside it", (_name, write) => {
    const dir = dirname(seedCopy(TODOMVC));
    const ops = join(dir, "ops.jsonl");
    writeFileSync(
      ops,
      `${JSON.stringify({ op: "add", layer: "slot", name: "x", body: "N = 1" })}\n`,
    );
    const path = join(dir, no.name);
    no.make(path);
    const before = readdirSync(dir).sort();
    expect(() => write(path, ops)).toThrowError(no.refusal(path));
    expect(readdirSync(dir).sort()).toEqual(before);
  });
});

describe("editDef: partial edits", () => {
  let path: string;
  beforeEach(() => {
    path = seedCopy(TODOMVC);
    addDef(path, "slot", "counter", "Int = 0");
  });

  it("applies a find/replace patch and logs an edit op", () => {
    const id = editDef(path, "slot.counter", { find: "= 0", replace: "= 5" }).opId;
    expect(viewDef(load(path), "slot.counter")).toContain("= 5");
    expect(readOpLog(path).find((e) => e["op-id"] === id)).toMatchObject({
      op: "edit",
      layer: "slot",
      name: "counter",
    });
  });

  it("applies per-line body patches", () => {
    editDef(path, "slot.counter", { "body:1": "replace '0' -> '7'" });
    expect(viewDef(load(path), "slot.counter")).toContain("= 7");
  });

  it.each([
    ["whose find pattern is absent", { find: "ZZZ", replace: "AAA" }, /not present/],
    ["that is empty", {}, /edit rejected/],
    ["that breaks validation", { find: "Int = 0", replace: "Int = ???" }, /edit rejected/],
  ])("rejects an edit %s and leaves the file alone", (_, patch, message) => {
    const before = readFileSync(path, "utf8");
    expect(() => editDef(path, "slot.counter", patch)).toThrowError(message);
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  it("treats $-sequences in the replacement as literal text", () => {
    addDef(path, "slot", "label", 'Text = "hi"');
    editDef(path, "slot.label", { find: '"hi"', replace: '"$& $$ $`"' });
    expect(viewDef(load(path), "slot.label")).toContain('"$& $$ $`"');
  });

  it("records the post-edit body so depends-on is populated for edit ops", () => {
    addDef(path, "slot", "lastFilter", "Filter = All");
    const id = editDef(path, "slot.lastFilter", { find: "= All", replace: "= Active" }).opId;
    const entry = readOpLog(path).find((e) => e["op-id"] === id);
    expect(entry?.body).toContain("= Active");
    expect(entry?.["depends-on"].some((d) => d.startsWith("type:Filter@h:"))).toBe(true);
  });
});

describe("describeEdit: the report an edit gives of itself", () => {
  it("puts the requested definitions on the headline and the rest under it", () => {
    const out = describeEdit({
      op: "remove",
      qname: "slot.count",
      opId: "op_0001",
      remaining: [],
      removed: ["slot.count", "slot.step", "app.Counter", "tile.App"],
      cascaded: ["app.Counter", "tile.App"],
    });
    expect(out.split("\n")).toEqual([
      "removed slot.count, slot.step  (op_0001)",
      "  cascaded app.Counter",
      "  cascaded tile.App",
    ]);
  });

  it.each([
    [
      {
        op: "remove",
        qname: "app.Counter",
        opId: "op_0",
        remaining: [],
        removed: ["app.Counter"],
        cascaded: [],
      },
      "removed app.Counter  (op_0)",
    ],
    [{ op: "add", qname: "slot.step", opId: "op_1", remaining: [] }, "added slot.step  (op_1)"],
    [
      { op: "replace", qname: "slot.step", opId: "op_2", remaining: [], dropped: [] },
      "replaced slot.step  (op_2)",
    ],
    [
      { op: "edit", qname: "reducer.inc", opId: "op_3", remaining: [] },
      "edited reducer.inc  (op_3)",
    ],
    [
      { op: "rename", qname: "slot.step", newName: "stride", opId: "op_4", remaining: [] },
      "renamed slot.step -> stride  (op_4)",
    ],
  ] satisfies [EditReport, string][])("reports %o on one line", (report, line) => {
    expect(describeEdit(report)).toBe(line);
  });

  it.each<{ verb: string; run: (file: string) => EditReport; report: Record<string, unknown> }>([
    {
      verb: "addDef",
      run: (file) => addDef(file, "slot", "step", "Int = 1"),
      report: { op: "add", qname: "slot.step" },
    },
    {
      verb: "replaceDef",
      run: (file) => replaceDef(file, "slot.count", "Int = 1"),
      report: { op: "replace", qname: "slot.count", dropped: [] },
    },
    {
      verb: "editDef",
      run: (file) => editDef(file, "slot.count", { find: "= 0", replace: "= 1" }),
      report: { op: "edit", qname: "slot.count" },
    },
    {
      verb: "renameDef",
      run: (file) => renameDef(file, "slot.count", "total"),
      report: { op: "rename", qname: "slot.count", newName: "total" },
    },
    {
      verb: "renameDef to the name it has",
      run: (file) => renameDef(file, "slot.count", "count"),
      report: { op: "rename", qname: "slot.count", newName: "count" },
    },
    {
      verb: "removeDef",
      run: (file) => removeDef(file, "app.Counter", false),
      report: { op: "remove", qname: "app.Counter", removed: ["app.Counter"], cascaded: [] },
    },
  ])("$verb returns the report of the op it logged", ({ run, report }) => {
    const file = seedCopy(COUNTER);
    const returned = run(file);
    expect(returned).toEqual({ ...report, opId: lastOp(file)["op-id"], remaining: [] });
  });

  it("reports a real cascade off what removeDef returned", () => {
    const out = describeEdit(removeDef(seedCopy(COUNTER), "slot.count", true));
    expect(out.split("\n").slice(1)).toEqual([
      "  cascaded app.Counter",
      "  cascaded reducer.dec",
      "  cascaded reducer.inc",
      "  cascaded reducer.reset",
      "  cascaded tile.App",
    ]);
  });
});

describe("parallel op merge", () => {
  it("converges regardless of op order: add slot + rename existing slot", () => {
    const aFirst = seedCopy(TODOMVC);
    const bFirst = seedCopy(TODOMVC);
    addDef(aFirst, "slot", "lastSync", "Option(Time) = None");
    renameDef(aFirst, "slot.draft", "newDraft");
    renameDef(bFirst, "slot.draft", "newDraft");
    addDef(bFirst, "slot", "lastSync", "Option(Time) = None");

    const names = (path: string) =>
      new Set(listDefs(load(path)).map((e) => `${e.layer}.${e.name}`));
    expect(names(aFirst)).toEqual(names(bFirst));
    expect(names(aFirst)).toContain("slot.newDraft");
    expect(names(aFirst)).toContain("slot.lastSync");
    expect(check(load(aFirst).program)).toEqual([]);
    expect(check(load(bFirst).program)).toEqual([]);
  });
});

describe("a write verb called outside any write lock", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["addDefs", (path: string) => addDefs(path, [{ layer: "slot", name: "extra", body: "N = 0" }])],
    ["removeDefs", (path: string) => removeDefs(path, ["tile.ResetBtn"], false)],
  ] as const)("%s takes the write lock itself, so it waits on a writer holding it", (_, verb) => {
    vi.stubEnv("KUMIKI_WRITE_LOCK_WAIT_MS", "200");
    const path = seedCopy(COUNTER);
    const before = readFileSync(path, "utf8");
    const holder = JSON.stringify({ pid: process.pid, host: hostname(), threadId: threadId + 1 });
    writeFileSync(writeLockPath(path), holder);
    expect(() => verb(path)).toThrow(`is being written by kumiki process ${process.pid}`);
    expect(readFileSync(path, "utf8")).toBe(before);
  });
});
