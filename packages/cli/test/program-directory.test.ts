import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { threadId } from "node:worker_threads";
import {
  addDef,
  applyFixPlan,
  editDef,
  findReferences,
  listDefs,
  load,
  lockDef,
  patchApplyFile,
  patchRevert,
  readOpLog,
  removeDef,
  removeDefs,
  renameDef,
  replaceDef,
  requireSourceFile,
  runFixFromTest,
  unlockDef,
  viewDef,
  viewHash,
} from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN, spawnCli, spawns, waitFor } from "./helpers/cli.ts";
import { read, readFiles, seed, seedFiles } from "./helpers/files.ts";

const APP = `app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const FILES = {
  "app.kumiki": APP,
  "count/slots.kumiki": "# How many\nslot n : Int = 0\n\nslot step : Int = 1\n",
  "count/tiles.kumiki":
    'tile Go  = button(text="go")\ntile App = column(text(n), Go)\n\nreducer go on=ui.click(Go) do= n := n + step\n',
};

const program = (files: Record<string, string> = {}): string => seedFiles({ ...FILES, ...files });

/** What the files of `dir` hold once `write` has run, less the ones it left as `FILES` has them. */
function changedBy(dir: string, write: () => unknown): Record<string, string | undefined> {
  const before = readFiles(dir);
  write();
  const after = readFiles(dir);
  const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return Object.fromEntries(
    paths.filter((p) => before[p] !== after[p]).map((p) => [p, after[p]] as const),
  );
}

/** Runs `write`, which must throw, and gives its message; nothing in or beside `dir` may change. */
function refusal(dir: string, write: () => unknown): string {
  const before = { files: readFiles(dir), beside: readdirSync(dirname(dir)).sort() };
  let message: string | undefined;
  try {
    write();
  } catch (e) {
    message = (e as Error).message;
  }
  expect({ files: readFiles(dir), beside: readdirSync(dirname(dir)).sort() }).toEqual(before);
  if (message === undefined) throw new Error("the write went through");
  return message;
}

describe("reading a program in several files", () => {
  it("lists the definitions of every file, each at its lines there", SPAWN, () => {
    expect(runCli(["list", program()]).stdout.trimEnd().split("\n")).toEqual([
      "app      A  (app.kumiki:1-4)",
      "slot     n  (count/slots.kumiki:2-2)",
      "slot     step  (count/slots.kumiki:4-4)",
      "tile     Go  (count/tiles.kumiki:1-1)",
      "tile     App  (count/tiles.kumiki:2-2)",
      "reducer  go  (count/tiles.kumiki:4-4)",
    ]);
  });

  it("says which line of which file refers to a definition", SPAWN, () => {
    const dir = program();
    expect(findReferences(load(dir), "slot.n")).toEqual([
      { qname: "tile.App", layer: "tile", name: "App", file: "count/tiles.kumiki", line: 2 },
      { qname: "reducer.go", layer: "reducer", name: "go", file: "count/tiles.kumiki", line: 4 },
    ]);
    expect(runCli(["refs", `${dir}/`, "slot.step"]).stdout).toBe(
      `reducer.go  ${dir}/count/tiles.kumiki:4\n`,
    );
  });

  it("reports a diagnostic at its line of its file", spawns(2), () => {
    const dir = program({ "count/slots.kumiki": "slot n : Int = 0\nslot step : Int = nope\n" });
    const place = "count/slots.kumiki:2:19";
    expect(runCli(["check", dir])).toMatchObject({
      stderr: expect.stringContaining(`error E0103 undef-ref at ${place}: `),
      code: 1,
    });
    expect(runCli(["fix", dir]).stderr).toContain(` at ${place}: `);
  });

  it("gives a definition the hash it has in a program of one file", () => {
    const one = seed(Object.values(FILES).join("\n"));
    expect(viewHash(load(program()), "reducer.go")).toBe(viewHash(load(one), "reducer.go"));
  });
});

describe("adding to a program in several files", () => {
  it("writes the definition to the end of the file it is given", () => {
    const dir = program();
    const file = "count/slots.kumiki";
    expect(changedBy(dir, () => addDef(dir, "slot", "max", "Int = 9", { file }))).toEqual({
      [file]: `${FILES[file]}\nslot max : Int = 9\n`,
    });
    expect(readOpLog(dir)).toMatchObject([{ op: "add", layer: "slot", name: "max", file }]);
  });

  it.each([
    ["in a directory of the program", "count/more.kumiki", "count/more.kumiki"],
    ["in one of its own", "deep/er/more.kumiki", "deep/er/more.kumiki"],
    ["spelled with steps that lead nowhere", "./count/../more.kumiki", "more.kumiki"],
  ])("creates a file %s", (_what, file, path) => {
    const dir = program();
    expect(changedBy(dir, () => addDef(dir, "slot", "max", "Int = 9", { file }))).toEqual({
      [path]: "slot max : Int = 9\n",
    });
    expect(readOpLog(dir)).toMatchObject([{ file: path }]);
  });

  it("starts a program in an empty directory", () => {
    const dir = seedFiles({});
    mkdirSync(dir);
    addDef(dir, "slot", "n", "Int = 0", { file: "slots.kumiki" });
    expect(readFiles(dir)).toEqual({ "slots.kumiki": "slot n : Int = 0\n" });
  });

  it("names the program's files when it is given none", SPAWN, () => {
    const dir = program();
    expect(runCli(["add", dir, "slot", "max", "Int", "=", "9"])).toMatchObject({
      stderr: `Error: add rejected: ${dir} is a program in several files, so name the \`file\` the definition goes to (app.kumiki, count/slots.kumiki, count/tiles.kumiki), or a new one; nothing was written\n`,
      code: 1,
    });
  });

  it("takes the file as an option", SPAWN, () => {
    const dir = program();
    const argv = ["add", dir, "slot", "max", "Int", "=", "9", "--file", "max.kumiki"];
    expect(runCli(argv)).toMatchObject({ stderr: "", code: 0 });
    expect(readFiles(dir)["max.kumiki"]).toBe("slot max : Int = 9\n");
  });

  it.each([
    ["above the program's directory", "../other.kumiki"],
    ["out of it by a longer way", "count/../../other.kumiki"],
    ["from the root of the disk", "/tmp/other.kumiki"],
    ["that is no .kumiki file", "count/more.txt"],
    ["of a hidden file", "count/.more.kumiki"],
    ["in a hidden directory", ".count/more.kumiki"],
  ])("refuses a path %s", (_what, file) => {
    const dir = program();
    expect(refusal(dir, () => addDef(dir, "slot", "max", "Int = 9", { file }))).toContain(
      `"${file}" is no file of the program`,
    );
  });

  it.each<[string, (at: string) => void]>([
    ["a directory", (at) => mkdirSync(at)],
    ["a link to nothing", (at) => symlinkSync(join(at, "../gone"), at, "junction")],
  ])("leaves %s at the path of a new file as it is", (_what, make) => {
    const dir = program();
    const file = "more.kumiki";
    make(join(dir, file));
    expect(refusal(dir, () => addDef(dir, "slot", "max", "Int = 9", { file }))).toContain(
      `${join(dir, file)} is there already`,
    );
  });

  it("refuses a file for a program that is one", () => {
    const one = seed(APP.replaceAll("App", "Page").concat('tile Page = text("x")\n'));
    expect(() => addDef(one, "slot", "n", "Int = 0", { file: "slots.kumiki" })).toThrowError(
      `add rejected: ${one} is a program in one file, so it has no "slots.kumiki" to add to`,
    );
  });
});

describe("editing a program in several files", () => {
  it("rewrites only the file the definition is in", () => {
    const dir = program();
    const inode = (path: string): number => statSync(join(dir, path)).ino;
    const others = ["app.kumiki", "count/tiles.kumiki"];
    const before = others.map(inode);
    expect(changedBy(dir, () => replaceDef(dir, "slot.step", "Int = 2"))).toEqual({
      "count/slots.kumiki": FILES["count/slots.kumiki"].replace("Int = 1", "Int = 2"),
    });
    expect(others.map(inode)).toEqual(before);
  });

  it("renames a definition in each file that names it", () => {
    const dir = program();
    expect(changedBy(dir, () => renameDef(dir, "slot.n", "count"))).toEqual({
      "count/slots.kumiki": FILES["count/slots.kumiki"].replace("slot n", "slot count"),
      "count/tiles.kumiki": FILES["count/tiles.kumiki"]
        .replace("text(n)", "text(count)")
        .replace("n := n + step", "count := count + step"),
    });
  });

  it("keeps the line breaks each file is written with", () => {
    const crlf = FILES["count/tiles.kumiki"].replaceAll("\n", "\r\n");
    const dir = program({ "count/tiles.kumiki": crlf });
    editDef(dir, "tile.App", { find: "text(n), Go", replace: "\n    text(n),\n    Go" });
    addDef(dir, "tile", "Two", "row(\n    Go,\n    Go)", { file: "count/tiles.kumiki" });
    addDef(dir, "tile", "Three", "row(\n    Go)", { file: "count/slots.kumiki" });
    const { "count/tiles.kumiki": tiles = "", "count/slots.kumiki": slots } = readFiles(dir);
    expect(tiles.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    expect(tiles).toContain("tile App = column(\r\n    text(n),\r\n    Go)\r\n");
    expect(slots).not.toContain("\r");
  });

  it("removes a definition that ends its file, and leaves the next file as it is", () => {
    const dir = program({ "count/a.kumiki": "slot max : Int = 9" });
    expect(changedBy(dir, () => removeDef(dir, "slot.max", false))).toEqual({
      "count/a.kumiki": "",
    });
    expect(viewDef(load(dir), "slot.n")).toBe("slot n : Int = 0");
  });

  it("says which files hold what keeps a definition from going", () => {
    const dir = program();
    expect(refusal(dir, () => removeDef(dir, "slot.n", false))).toBe(
      "Cannot remove slot.n: 2 references (tile.App:count/tiles.kumiki:2, reducer.go:count/tiles.kumiki:4). Name what refers to it in the same remove, or re-run with --cascade.",
    );
  });

  it("lists what refers to any of several definitions in the order of the files", () => {
    const dir = program({ "totals.kumiki": "tile Total = text(n)\n" });
    expect(refusal(dir, () => removeDefs(dir, ["slot.n", "tile.App"], false))).toContain(
      "3 references (app.A:app.kumiki:3, reducer.go:count/tiles.kumiki:4, tile.Total:totals.kumiki:1)",
    );
  });

  it("writes no file when the program would not check", () => {
    const dir = program();
    expect(refusal(dir, () => replaceDef(dir, "slot.n", 'Int = ""'))).toMatch(
      /^replace rejected: Validation failed: .*\n {2}new: E0201 at count\/slots\.kumiki:\d+:\d+ in slot\.n: /,
    );
  });

  it.each([
    ["in one it has", (dir: string) => replaceDef(dir, "slot.n", "Int = 0\n\u001Cx.kumiki\n")],
    [
      "in one it adds",
      (dir: string) =>
        addDef(dir, "slot", "max", "Int = 0\n\u001Cx.kumiki\n", { file: "count/slots.kumiki" }),
    ],
  ])("refuses a body that would open another file, %s", (_what, write) => {
    const dir = program();
    expect(refusal(dir, () => write(dir))).toContain(
      "count/slots.kumiki holds the control character U+001C",
    );
  });

  it("puts back the files it wrote when a later one cannot be written", () => {
    const dir = program();
    // Where the write of the second of the two files goes before it takes the file's place.
    const tmp = `count/tiles.kumiki.kumiki-write-${process.pid}-${threadId}.tmp`;
    mkdirSync(join(dir, tmp));
    expect(refusal(dir, () => renameDef(dir, "slot.n", "count"))).toContain("EISDIR");
  });
});

describe("a write to one file of a program in several", () => {
  const FILE = "count/slots.kumiki";
  const ops = (): string => seed('{"op":"remove","layer":"slot","name":"step"}\n', "ops.jsonl");

  it.each<[string, (path: string) => unknown]>([
    ["add", (path) => addDef(path, "slot", "max", "Int = 9")],
    ["replace", (path) => replaceDef(path, "slot.n", "Int = 1")],
    ["edit", (path) => editDef(path, "slot.n", { find: "0", replace: "1" })],
    ["rename", (path) => renameDef(path, "slot.n", "total")],
    ["remove", (path) => removeDef(path, "slot.n", false)],
    ["patch apply", (path) => patchApplyFile(path, ops())],
    ["patch revert", (path) => patchRevert(path, "op-1")],
    ["lock", (path) => lockDef(path, "agent-1", "slot.n")],
    ["unlock", (path) => unlockDef(path, "agent-1")],
  ])("is refused by %s, which names the program", (_verb, write) => {
    const dir = program();
    expect(refusal(dir, () => write(join(dir, FILE)))).toBe(
      `"${join(dir, FILE)}" is one file of the program "${dir}": name that directory in its place`,
    );
    expect(readdirSync(join(dir, "count")).sort()).toEqual(["slots.kumiki", "tiles.kumiki"]);
  });

  it("is refused by fix", () => {
    const dir = program({ [FILE]: `${FILES[FILE]}\nreducer up on=app.start do= n := n + stepp\n` });
    const result = applyFixPlan(join(dir, FILE), undefined);
    expect(result).toMatchObject({ applied: 0, writeError: expect.stringContaining(dir) });
    expect(readFiles(dir)[FILE]).toContain("stepp");
  });

  it("is made when the directory is a project, which its package.json says", () => {
    const dir = program();
    writeFileSync(join(dir, "package.json"), "{}");
    renameDef(join(dir, FILE), "slot.step", "stride");
    expect(readFiles(dir)[FILE]).toContain("slot stride");
  });
});

describe("one file of a program in several, given to a command", () => {
  const FILE = "count/slots.kumiki";
  const scenario = (): string => seed('{"steps": []}', "s.json");
  const named = (file: string, dir: string): string =>
    `"${file}" is one file of the program "${dir}": name that directory in its place\n`;

  it.each<[string, (file: string) => string[]]>([
    ["check", (f) => ["check", f]],
    ["build", (f) => ["build", f, join(dirname(f), "out")]],
    ["dev", (f) => ["dev", f, "--port", "0"]],
    ["test", (f) => ["test", f]],
    ["smoke", (f) => ["smoke", f]],
    ["run", (f) => ["run", f, scenario()]],
    ["replay", (f) => ["replay", f, "--from-log", seed("", "log.jsonl")]],
    ["list", (f) => ["list", f]],
    ["view", (f) => ["view", f, "slot.n"]],
    ["refs", (f) => ["refs", f, "slot.n"]],
    ["fix", (f) => ["fix", f]],
    ["add", (f) => ["add", f, "slot", "max", "Int = 9"]],
  ])("is refused by %s, which names the program", SPAWN, (_verb, args) => {
    const dir = program();
    const file = join(dir, FILE);
    expect(runCli(args(file))).toMatchObject({ code: 1, stdout: "", stderr: named(file, dir) });
    expect(readFiles(dir)).toEqual(FILES);
  });

  const whole = (name: string): string =>
    `tile App = text("${name}")\n${APP.replace("app A", `app ${name}`)}`;

  it.each<[string, Record<string, string>, string]>([
    ["the file with the app of the program", FILES, "app.kumiki"],
    [
      "one beside programs of their own, when it has no app",
      { "a.kumiki": whole("A"), "b.kumiki": whole("B"), "c.kumiki": "slot n : Int = 0\n" },
      "c.kumiki",
    ],
    [
      "a directory of its files that is named as a program",
      { "app.kumiki": APP, "tiles.kumiki/app.kumiki": 'tile App = text("")\n' },
      "tiles.kumiki",
    ],
  ])("is refused when it is %s", (_, files, part) => {
    const dir = seedFiles(files);
    expect(() => requireSourceFile(join(dir, part))).toThrowError(
      named(join(dir, part), dir).trim(),
    );
  });

  it.each<[string, Record<string, string>, string]>([
    ["lies beside another program", { "a.kumiki": whole("A"), "b.kumiki": whole("B") }, "a.kumiki"],
    [
      "lies beside another program, and its app does not parse",
      { "a.kumiki": whole("A").replace("caps ", "caps caps "), "b.kumiki": whole("B") },
      "a.kumiki",
    ],
    [
      "is a program directory beside another program",
      { "a.kumiki/app.kumiki": whole("A"), "b.kumiki": whole("B") },
      "a.kumiki",
    ],
  ])("is a program of its own when it has an app and %s", (_, files, own) => {
    const path = join(seedFiles(files), own);
    expect(requireSourceFile(path)).toBe(path);
    lockDef(path, "agent-1", "tile.*");
    expect(() => removeDef(path, "tile.App", false)).toThrowError("is locked by agent-1");
  });
});

describe("the only file of a program directory", () => {
  const only = { "main.kumiki": `slot n : Int = 0\ntile App = text(n.show)\n${APP}` };

  it("is read as the program it is", () => {
    const file = join(seedFiles(only), "main.kumiki");
    expect(requireSourceFile(file)).toBe(file);
  });

  it("is changed by the name of the directory, whose locks and log hold", () => {
    const dir = seedFiles(only);
    const file = join(dir, "main.kumiki");
    lockDef(dir, "agent-1", "slot.*");
    for (const change of [
      () => replaceDef(file, "slot.n", "Int = 5", { author: "agent-2" }),
      () => lockDef(file, "agent-2", "slot.*"),
    ]) {
      expect(change).toThrowError(`is one file of the program "${dir}"`);
    }
    expect(readFiles(dir)).toEqual(only);
  });
});

describe("patch revert in a program in several files", () => {
  /** `slot.n`, `tile.App`, `reducer.go` and the app removed, each from its file. */
  const cascaded = (files: Record<string, string> = {}) => {
    const dir = program(files);
    const before = readFiles(dir);
    const { opId } = removeDef(dir, "slot.n", true);
    return { dir, before, opId };
  };

  it("puts every definition a cascade took back where it stood in its file", () => {
    const { dir, before, opId } = cascaded();
    expect(listDefs(load(dir)).map((d) => d.name)).toEqual(["step", "Go"]);
    patchRevert(dir, opId);
    expect(readFiles(dir)).toEqual(before);
    const [, restore] = readOpLog(dir);
    expect(restore).toMatchObject({
      name: "n",
      file: "count/slots.kumiki",
      with: [
        { file: "app.kumiki" },
        { file: "count/tiles.kumiki" },
        { file: "count/tiles.kumiki" },
      ],
    });
  });

  it("puts each of several definitions one remove named back in its file", () => {
    const dir = program();
    const { opId } = removeDefs(dir, ["reducer.go", "slot.step"], false);
    expect(listDefs(load(dir)).map((d) => d.name)).toEqual(["A", "n", "Go", "App"]);
    patchRevert(dir, opId);
    expect(readFiles(dir)).toEqual(FILES);
  });

  it("undoes an op from before a remove that is undone, in the definition's file", () => {
    const dir = program();
    const { opId: replaced } = replaceDef(dir, "slot.n", "Int = 5");
    patchRevert(dir, removeDef(dir, "slot.n", true).opId);
    patchRevert(dir, replaced);
    expect(readFiles(dir)).toEqual(FILES);
  });

  it("creates a file that is gone again", () => {
    const { dir, before, opId } = cascaded();
    rmSync(join(dir, "app.kumiki"));
    patchRevert(dir, opId);
    expect(readFiles(dir)).toEqual(before);
  });

  it("follows the definitions beside it to a file renamed since", () => {
    const { dir, before, opId } = cascaded();
    renameSync(join(dir, "count/tiles.kumiki"), join(dir, "view.kumiki"));
    patchRevert(dir, opId);
    const { "count/tiles.kumiki": tiles, ...others } = before;
    expect(readFiles(dir)).toEqual({ ...others, "view.kumiki": tiles });
  });

  it.each([
    "../out.kumiki",
    "count/out.txt",
  ])("is refused when the log has %s for a file that is gone", (file) => {
    const { dir, opId } = cascaded();
    const log = `${dir}.kumiki-ops.jsonl`;
    writeFileSync(log, read(log).replaceAll('"app.kumiki"', JSON.stringify(file)));
    rmSync(join(dir, "app.kumiki"));
    expect(refusal(dir, () => patchRevert(dir, opId))).toContain(
      `"${file}" is no file of the program`,
    );
  });

  describe("of a program that was one file when the op was logged", () => {
    const split = (removed: string): { dir: string; opId: string } => {
      const dir = seed(`slot n : Int = 0\nslot m : Int = 0\nslot k : Int = 0\n`);
      const { opId } = removeDef(dir, removed, false);
      rmSync(dir);
      mkdirSync(dir);
      writeFileSync(join(dir, "a.kumiki"), "slot k : Int = 0\n");
      writeFileSync(join(dir, "b.kumiki"), "slot n : Int = 0\n");
      return { dir, opId };
    };

    it("goes to the file of the definition it followed", () => {
      const { dir, opId } = split("slot.m");
      patchRevert(dir, opId);
      expect(readFiles(dir)["b.kumiki"]).toBe("slot n : Int = 0\nslot m : Int = 0\n");
    });

    it("is refused when nothing says which file it is", () => {
      const { dir, opId } = split("slot.n");
      writeFileSync(join(dir, "b.kumiki"), "slot m : Int = 0\n");
      expect(refusal(dir, () => patchRevert(dir, opId))).toBe(
        "patch revert: the log does not say which file slot.n goes back to; nothing was written",
      );
    });
  });
});

describe("patch apply to a program in several files", () => {
  const bundle = (...ops: object[]): string =>
    seed(ops.map((op) => `${JSON.stringify(op)}\n`).join(""), "ops.jsonl");
  const max = { op: "add", layer: "slot", name: "max", body: "Int = 9" };

  it("writes each added definition to the file its op names", () => {
    const dir = program();
    const file = "max.kumiki";
    const ops = bundle({ ...max, file }, { op: "remove", layer: "slot", name: "max" });
    patchApplyFile(dir, ops);
    expect(readFiles(dir)).toEqual({ ...FILES, [file]: "" });
  });

  it("puts the program back when one of the ops is refused, files it added included", () => {
    const dir = program();
    const ops = bundle({ ...max, file: "max.kumiki" }, { ...max, name: "min" });
    expect(refusal(dir, () => patchApplyFile(dir, ops))).toContain("name the `file`");
  });

  it("puts back the bytes of a file that an earlier op was written to", () => {
    const dir = program();
    const file = join(dir, "count/slots.kumiki");
    // An `é` in Latin-1 is no UTF-8, so text decoded and written again holds other bytes.
    writeFileSync(file, Buffer.from(`# caf\xe9\n${FILES["count/slots.kumiki"]}`, "latin1"));
    const before = readFileSync(file);
    const ops = bundle({ ...max, file: "count/slots.kumiki" }, { ...max, name: "min" });
    expect(refusal(dir, () => patchApplyFile(dir, ops))).toContain("name the `file`");
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  it("takes the log of a program in several files to one in one", () => {
    const dir = program();
    addDef(dir, "slot", "max", "Int = 9", { file: "max.kumiki" });
    const one = seed("slot a : Int = 0\n");
    patchApplyFile(one, `${dir}.kumiki-ops.jsonl`);
    expect(viewDef(load(one), "slot.max")).toBe("slot max : Int = 9");
    expect(readOpLog(one)[0]).not.toHaveProperty("file");
  });

  it("refuses an op whose `file` is no path", () => {
    const dir = program();
    const rejected = (op: object): string => refusal(dir, () => patchApplyFile(dir, bundle(op)));
    expect(rejected({ ...max, file: 1 })).toContain("`file` must be a string");
    expect(rejected({ ...max, op: "replace", file: "a.kumiki" })).toContain(
      "`file` is only valid on `add`",
    );
  });
});

describe("fix in a program in several files", () => {
  it("repairs a name in the file it is misspelled in", () => {
    const dir = program({
      "count/tiles.kumiki": FILES["count/tiles.kumiki"].replace("n + step", "n + stepp"),
    });
    expect(applyFixPlan(dir, undefined)).toMatchObject({ applied: 1, remaining: [] });
    expect(readFiles(dir)).toEqual(FILES);
  });

  it("adds a capability another file needs in the file the app is in", () => {
    const say = 'reducer say on=ui.click(Go) do= emit toast({kind: "info", text: "Saved"})\n';
    const dir = program({ "count/say.kumiki": say });
    expect(changedBy(dir, () => applyFixPlan(dir, undefined))).toEqual({
      "app.kumiki": APP.replace("[]", "[notification.show]"),
    });
  });

  it("repairs what a test of another file finds wrong", async () => {
    const title = (text: string) => ({ "title.kumiki": `tile Title = heading("${text}")\n` });
    const tests = {
      "tests.kumiki": `test titled =
    tile-test Title
        given  = {slots: {}}
        expect = heading("Hello")
`,
    };
    const dir = program({ ...title("Helo"), ...tests });
    expect(await runFixFromTest(dir, "titled", true)).toMatchObject({ status: "applied" });
    expect(readFiles(dir)).toEqual({ ...FILES, ...title("Hello"), ...tests });
  });
});

describe("test --watch of a program in several files", () => {
  it("runs again once a file is added to a directory in it", spawns(2), async () => {
    const goes = (name: string): string =>
      `test ${name} =\n    reducer-test go\n        given  = {slots: {n: 1, step: 2}, event: {type: ui.click, target: Go}}\n        expect = {slots: {n: 3}}\n`;
    const dir = program({ "count/tests.kumiki": goes("first") });
    const cli = spawnCli(["test", dir, "--watch"]);
    try {
      await waitFor(cli, () => cli.stdout.includes("watching for changes"), "the first run");
      writeFileSync(join(dir, "count/more.kumiki"), goes("second"));
      await waitFor(cli, () => cli.stdout.includes("2/2 passed"), "the run with the new file");
    } finally {
      await cli.stop();
    }
  });
});
