import { describe, expect, it } from "vitest";
import { CASCADE_HELP } from "../src/mutate.ts";
import { runCli, SPAWN } from "./helpers/cli.ts";

const VERBS = ["list", "view", "refs", "remove", "rename", "lock", "unlock", "patch"];

describe("verb registration", () => {
  it.each(VERBS)("%s answers --help with its own usage", SPAWN, (verb) => {
    const { out, code } = runCli([verb, "--help"]);
    expect(code).toBe(0);
    expect(out).toContain(`kumiki ${verb}`);
  });

  it.each(VERBS)("%s exits 2 with its usage when required arguments are missing", SPAWN, (verb) => {
    const { out, code } = runCli([verb]);
    expect(code).toBe(2);
    expect(out).toContain(`kumiki ${verb}`);
  });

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
  "help",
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
    expect(listedVerbs(out)).toEqual(EVERY_VERB);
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
