import { describe, expect, it } from "vitest";
import { commandLineProblems, type DeclaredCli } from "./command-lines";
import { renderer, site } from "./test-helpers";

const cli: DeclaredCli = {
  options: ["-V, --version"],
  verbs: [
    { name: "check", args: ["<file>"], options: ["--json", "--refs"] },
    {
      name: "add",
      args: ["<file>", "<layer>", "<name>", "[body...]"],
      options: ["--body-file <path>"],
    },
    { name: "list", args: ["<file>", "[layer]"], options: [] },
    { name: "patch apply", args: ["<file>", "<ops-file>"], options: [] },
    { name: "skills list", args: [], options: [] },
    { name: "skills get", args: ["<name>"], options: [] },
    { name: "spec", args: ["[doc]"], options: ["--outline", "--search <words...>"] },
  ],
};

const md = renderer();

const problemsOf = (source: string): string[] =>
  commandLineProblems(md(), ["spec/ai-edit.md"], site({ "spec/ai-edit.md": source }), cli);

const block = (script: string, lang = "bash") => `# Commands\n\n\`\`\`${lang}\n${script}\n\`\`\`\n`;

describe("a command line in a shell block", () => {
  it.each([
    "kumiki check app.kumiki --json",
    "npx kumiki check app.kumiki   # every error, not `kumiki verify`",
    "pnpm -s kumiki list app.kumiki slot | head",
    "kumiki add app.kumiki slot n 'Int = 0 # was | 1'",
    "kumiki add <file> <layer> <name> --body-file <path>",
    "printf '%s' \"$body\" | kumiki add app.kumiki fn f --body-file -",
    "kumiki add app.kumiki tile App \\\n  'column()'",
    "until errors=$(kumiki check app.kumiki --json 2>/dev/null); do\n  sleep 1\ndone",
    "if kumiki check app.kumiki >log.txt 2>&1 && ! grep -q kumiki log.txt; then echo ok; fi",
    "KUMIKI_AUTHOR=agent:1 kumiki patch apply app.kumiki ops.jsonl",
    "kumiki skills\nkumiki skills get author\nkumiki --version\nkumiki check --help\nkumiki",
    "npm install -g kumiki verify",
    "kumiki spec --search form input validation --outline\nkumiki spec language --outline",
  ])("%j is one the CLI takes", (script) => {
    expect(problemsOf(block(script))).toEqual([]);
  });

  it.each([
    ["kumiki sync", "kumiki sync: the CLI has no verb sync"],
    ["kumiki patch undo app.kumiki", "kumiki patch undo app.kumiki: patch has no undo"],
    ["kumiki check", "kumiki check: check takes <file>"],
    [
      "kumiki spec --search form --outline language types",
      "kumiki spec --search form --outline language types: spec takes [doc]",
    ],
    ["kumiki add slot.n", "kumiki add slot.n: add takes <file> <layer> <name> [body...]"],
    [
      "kumiki add slot n 'Int = 0'",
      "kumiki add slot n Int = 0: add takes <file> <layer> <name> [body...]",
    ],
    ["kumiki list a.kumiki slot n", "kumiki list a.kumiki slot n: list takes <file> [layer]"],
    [
      "kumiki check app.kumiki --a11y",
      "kumiki check app.kumiki --a11y: check takes no option --a11y",
    ],
    ["kumiki --verbose", "kumiki --verbose: kumiki takes no option --verbose"],
    ["kumiki skills get", "kumiki skills get: skills get takes <name>"],
    ["kumiki check a.kumiki && kumiki check", "kumiki check: check takes <file>"],
    ["x=$(kumiki check --json)", "kumiki check --json: check takes <file>"],
  ])("%j is refused", (script, problem) => {
    expect(problemsOf(block(script))).toEqual([`spec/ai-edit.md:4: ${problem}`]);
  });

  it("is named by the line it starts on", () => {
    const script = "kumiki check a.kumiki # fine\n\nkumiki check a.kumiki \\\n  --all\nkumiki sync";
    expect(problemsOf(block(script))).toEqual([
      "spec/ai-edit.md:6: kumiki check a.kumiki --all: check takes no option --all",
      "spec/ai-edit.md:8: kumiki sync: the CLI has no verb sync",
    ]);
  });

  it("is not looked for in a block of another language", () => {
    expect(problemsOf(block("kumiki sync", "text"))).toEqual([]);
  });
});

describe("a command line in a code span", () => {
  it("may name a verb alone, and runs as written once it has an argument", () => {
    const source =
      "Run `kumiki check`, or\n`kumiki check --json`; `kumiki add slot.n` and\n`kumiki fix` fail.\n";
    expect(problemsOf(source)).toEqual([
      "spec/ai-edit.md:2: kumiki add slot.n: add takes <file> <layer> <name> [body...]",
      "spec/ai-edit.md:3: kumiki fix: the CLI has no verb fix",
    ]);
  });

  it("is not what a comparison with a field of that name is", () => {
    expect(problemsOf("If `kumiki !== 1`, boot cold.\n")).toEqual([]);
  });

  it("is on the line of its row in a table", () => {
    expect(problemsOf("| a |\n|---|\n| b |\n| `kumiki sync` |\n")).toEqual([
      "spec/ai-edit.md:4: kumiki sync: the CLI has no verb sync",
    ]);
  });
});
