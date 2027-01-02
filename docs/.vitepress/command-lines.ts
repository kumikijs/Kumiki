import type { DeclaredVerb } from "@kumikijs/cli";
import type { MarkdownRenderer } from "vitepress";
import { inlineLines } from "./inline-lines";
import type { Token } from "./spec-index";

/** What the CLI declares: its verbs, and the options `kumiki` takes on its own. */
export type DeclaredCli = { options: string[]; verbs: DeclaredVerb[] };

/** The words of one command of a script, and the line it starts on, counted from the first. */
type Command = { words: string[]; line: number };

const SHELL = new Set(["bash", "sh", "shell", "console", "zsh"]);

/** What a command can stand behind on its line: a prompt, a keyword, what runs a package's bin. */
const BEFORE_A_COMMAND = new Set(
  "$ ! { if elif then else while until do time npx pnpm npm yarn bunx exec dlx -s -y --yes".split(
    " ",
  ),
);

/** One thing a shell reads: the first of these that a place in a script starts with. */
const LEXEME = new RegExp(
  [
    "'(?<single>[^']*)'",
    String.raw`"(?<double>(?:\\.|[^"\\])*)"`,
    // `<file>`, which stands for a word.
    String.raw`<[^<>\s][^<>\n]*>`,
    String.raw`(?<comment>(?<=^|\s)#[^\n]*)`,
    String.raw`(?<redirect>\d*(?:>>?&?|<(?!\()))`,
    String.raw`(?<separator>[\n;|&()]|<(?=\())`,
    String.raw`(?<blank>\\\n|[^\S\n]+)`,
    ".",
  ].join("|"),
  "gs",
);

/**
 * The commands of `script`, split where a shell splits them. A `<placeholder>` is a word here, not
 * a redirection; a redirection and its target are left out.
 */
function commandsIn(script: string): Command[] {
  const commands: Command[] = [];
  let line = 0;
  let command: Command | undefined;
  let word: string | undefined;
  let redirected = false;
  const endWord = () => {
    if (word === undefined) return;
    if (!redirected) {
      command ??= { words: [], line };
      command.words.push(word);
    }
    redirected = false;
    word = undefined;
  };
  const endCommand = () => {
    endWord();
    redirected = false;
    if (command !== undefined) commands.push(command);
    command = undefined;
  };
  for (const { 0: all, groups = {} } of script.matchAll(LEXEME)) {
    const { single, double, comment, redirect, separator, blank } = groups;
    if (separator !== undefined) endCommand();
    else if (blank !== undefined || comment !== undefined) endWord();
    else if (redirect !== undefined) {
      endWord();
      redirected = true;
    } else word = (word ?? "") + (single ?? double ?? all);
    line += all.split("\n").length - 1;
  }
  endCommand();
  return commands;
}

/** The words after `kumiki` when that is what a command runs. */
function kumikiArgs({ words }: Command): string[] | undefined {
  const at = words.findIndex((word) => !BEFORE_A_COMMAND.has(word) && !/^\w+=/.test(word));
  return words[at] === "kumiki" ? words.slice(at + 1) : undefined;
}

/** What a program is written as: a name that ends as one does, a placeholder or a variable. */
const PROGRAM = /\.kumiki\/?$|^[<$]/;

const HELP = ["-h, --help"];

/** Which of `declared` options `word` is, as its flags with the value it takes. */
const optionNamed = (declared: readonly string[], word: string): string | undefined =>
  [...declared, ...HELP].find((flags) =>
    flags.split(/, /).some((flag) => flag.split(" ")[0] === word.split("=")[0]),
  );

/**
 * What the CLI would refuse of `kumiki <args>`, or undefined. With `mentions`, a verb without an
 * argument is one the prose names, not one it runs.
 */
function commandProblem(args: string[], cli: DeclaredCli, mentions: boolean): string | undefined {
  const [first, second] = args;
  if (first === undefined) return undefined;
  if (first.startsWith("-")) {
    return optionNamed(cli.options, first) ? undefined : `kumiki takes no option ${first}`;
  }
  const verb =
    cli.verbs.find(({ name }) => name === `${first} ${second}`) ??
    cli.verbs.find(({ name }) => name === first);
  if (verb === undefined) {
    if (!/^[a-z]/i.test(first)) return undefined;
    const holds = cli.verbs.some(({ name }) => name.startsWith(`${first} `));
    if (holds && second === undefined) return undefined;
    return holds ? `${first} has no ${second}` : `the CLI has no verb ${first}`;
  }
  let given = 0;
  let program: string | undefined;
  const rest = args.slice(verb.name.split(" ").length);
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] ?? "";
    if (!/^--?[a-z]/i.test(word)) {
      if (given === 0 && verb.args[0] === "<file>") program = word;
      given++;
      continue;
    }
    const option = optionNamed(verb.options, word);
    if (option === undefined) return `${verb.name} takes no option ${word}`;
    if (HELP.includes(option)) return undefined;
    if (option.includes("...>"))
      while (rest[i + 1] !== undefined && !rest[i + 1]?.startsWith("-")) i++;
    else if (option.includes("<") && !word.includes("=")) i++;
  }
  if (mentions && given === 0) return undefined;
  const needed = verb.args.filter((arg) => arg.startsWith("<")).length;
  const most = verb.args.some((arg) => arg.includes("..."))
    ? Number.POSITIVE_INFINITY
    : verb.args.length;
  if (given >= needed && given <= most && (program === undefined || PROGRAM.test(program))) {
    return undefined;
  }
  return `${verb.name} takes ${verb.args.join(" ") || "no argument"}`;
}

/**
 * Each command line of the pages, in a shell block or a code span, that the CLI would refuse as it
 * is written: a verb or an option it does not have, an argument missing or too many. `read`
 * answers a page's source by its path under the site.
 */
export function commandLineProblems(
  md: MarkdownRenderer,
  pages: readonly string[],
  read: (page: string) => string,
  cli: DeclaredCli,
): string[] {
  return pages.flatMap((page) => {
    const env = {};
    const problemsOf = (script: string, from: number, mentions: boolean): string[] =>
      commandsIn(script).flatMap((command) => {
        const args = kumikiArgs(command);
        const problem = args && commandProblem(args, cli, mentions);
        return problem === undefined
          ? []
          : [`${page}:${from + command.line + 1}: kumiki ${args?.join(" ")}: ${problem}`];
      });
    // A table cell's inline run has no line of its own; it is on the line of its row.
    let line = 0;
    return md.parse(read(page), env).flatMap((token: Token) => {
      line = token.map?.[0] ?? line;
      if (token.type === "fence") {
        return SHELL.has(token.info.trim().split(/[\s{:]/)[0] ?? "")
          ? problemsOf(token.content, line + 1, false)
          : [];
      }
      if (token.type !== "inline") return [];
      const lineOf = inlineLines(md, token, env);
      return (token.children ?? []).flatMap((child) =>
        child.type === "code_inline" && child.content.includes("kumiki")
          ? problemsOf(child.content, line + lineOf(child), true)
          : [],
      );
    });
  });
}
