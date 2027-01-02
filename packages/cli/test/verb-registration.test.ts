import { describe, expect, it } from "vitest";
import { CASCADE_HELP } from "../src/mutate.ts";
import { declaredCli } from "../src/program.ts";
import { runCli, SPAWN } from "./helpers/cli.ts";

const VERBS = ["list", "view", "refs", "remove", "rename", "lock", "unlock", "patch"];
const { options, verbs } = await declaredCli();
const TAKING_A_PROGRAM = verbs.filter(({ args }) => args[0] === "<file>");

describe("verb registration", () => {
  it.each(VERBS)("%s answers --help with its own usage", SPAWN, (verb) => {
    const { out, code } = runCli([verb, "--help"]);
    expect(code).toBe(0);
    expect(out).toContain(`kumiki ${verb}`);
  });

  it.each(TAKING_A_PROGRAM)(
    "$name exits 2 without a program, and its usage names each option",
    SPAWN,
    ({ name, options }) => {
      const { stdout, stderr, code } = runCli(name.split(" "));
      expect(code).toBe(2);
      expect(stdout).toBe("");
      expect(stderr).toContain(`kumiki ${name} <file>`);
      for (const flag of options) expect(stderr).toContain(flag.split(" ")[0]);
    },
  );

  // `skills author` forgets `get`, so `author` reaches the default `list` as an extra argument.
  it.each([
    [["explain"], "kumiki explain"],
    [["skills", "get"], "kumiki skills"],
    [["skills", "author"], "kumiki skills"],
    [["spec", "language", "stdlib"], "kumiki spec"],
  ])("%j exits 2 with its usage when an argument is missing or extra", SPAWN, (args, usage) => {
    const { out, code } = runCli(args);
    expect(code).toBe(2);
    expect(out).toContain(usage);
  });
});

const EVERY_VERB = [
  "build",
  "list",
  "view",
  "refs",
  "check",
  "smoke",
  "dev",
  "test",
  "run",
  "replay",
  "add",
  "replace",
  "remove",
  "rename",
  "edit",
  "patch",
  "lock",
  "unlock",
  "fix",
  "skills",
  "explain",
  "spec",
];

const listedVerbs = (help: string): string[] =>
  [...help.matchAll(/^ {2}([a-z]+)\b/gm)].map((m) => m[1] as string);

describe.each([
  ["no verb", []],
  ["--help", ["--help"]],
  ["help", ["help"]],
])("kumiki with %s", (_, args) => {
  it("lists every verb, in the order the program registers them", SPAWN, () => {
    const { out } = runCli(args);
    expect(listedVerbs(out)).toEqual([...EVERY_VERB, "help"]);
  });
});

describe("declaredCli", () => {
  it("has every verb, a verb of several by each of them, and the CLI's own options", () => {
    const named = [...new Set(verbs.map(({ name }) => name.split(" ")[0]))];
    expect(named).toEqual(EVERY_VERB);
    expect(verbs.map(({ name }) => name).filter((name) => name.includes(" "))).toEqual([
      "patch apply",
      "patch revert",
      "skills list",
      "skills get",
    ]);
    expect(options).toEqual(["-V, --version"]);
  });

  it("gives what a verb needs, what it can do without, and the value an option takes", () => {
    const declared = Object.fromEntries(verbs.map(({ name, ...rest }) => [name, rest]));
    expect(declared.add).toEqual({
      args: ["<file>", "<layer>", "<name>", "[body...]"],
      options: ["--body-file <path>", "--file <path>", "--author <agent-id>"],
    });
    expect(declared.remove).toEqual({
      args: ["<file>", "<qname...>"],
      options: ["--cascade", "--author <agent-id>"],
    });
    expect(declared["skills list"]).toEqual({ args: [], options: [] });
  });
});

it("an unknown verb exits 2 and names it", SPAWN, () => {
  const { stderr, code } = runCli(["chekc", "app.kumiki"]);
  expect(code).toBe(2);
  expect(stderr).toContain("unknown command 'chekc'");
});

describe("remove --help", () => {
  it("describes --cascade as taking the target's dependents", SPAWN, () => {
    const { out, code } = runCli(["remove", "--help"]);
    expect(code).toBe(0);
    const help = out.replace(/\s+/g, " ");
    expect(help).toContain(`--cascade ${CASCADE_HELP}`);
    expect(help).toContain("every definition that references it");
  });
});
