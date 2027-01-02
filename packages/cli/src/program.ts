import { Command, CommanderError } from "commander";
import { cliVersion } from "./version.ts";

type Register = (program: Command) => string;

/**
 * Each verb with the module that registers it, in the order help lists them. A run loads only the
 * module of the verb it names, which from source spares stripping the types of every other verb's
 * modules. Built, the verbs share one chunk, so a run loads them all.
 */
const REGISTRARS: ReadonlyArray<readonly [verb: string, load: () => Promise<Register>]> = [
  ["build", async () => (await import("./commands/build.ts")).registerBuild],
  ["list", async () => (await import("./commands/list.ts")).registerList],
  ["view", async () => (await import("./commands/view.ts")).registerView],
  ["refs", async () => (await import("./commands/refs.ts")).registerRefs],
  ["check", async () => (await import("./commands/check.ts")).registerCheck],
  ["smoke", async () => (await import("./commands/smoke.ts")).registerSmoke],
  ["dev", async () => (await import("./commands/dev.ts")).registerDev],
  ["test", async () => (await import("./commands/test.ts")).registerTest],
  ["run", async () => (await import("./commands/run.ts")).registerRun],
  ["replay", async () => (await import("./commands/replay.ts")).registerReplay],
  ["add", async () => (await import("./commands/add.ts")).registerAdd],
  ["replace", async () => (await import("./commands/replace.ts")).registerReplace],
  ["remove", async () => (await import("./commands/remove.ts")).registerRemove],
  ["rename", async () => (await import("./commands/rename.ts")).registerRename],
  ["edit", async () => (await import("./commands/edit.ts")).registerEdit],
  ["patch", async () => (await import("./commands/patch.ts")).registerPatch],
  ["lock", async () => (await import("./commands/lock.ts")).registerLock],
  ["unlock", async () => (await import("./commands/unlock.ts")).registerUnlock],
  ["fix", async () => (await import("./commands/fix.ts")).registerFix],
  ["skills", async () => (await import("./commands/skills.ts")).registerSkills],
  ["explain", async () => (await import("./commands/explain.ts")).registerExplain],
  ["spec", async () => (await import("./commands/spec.ts")).registerSpec],
];

const VERSION_FLAGS = "-V, --version";

/**
 * The verb `argv` names, or every verb when it names none: help has to list them all. A run that
 * asks for the version alone answers before any verb, so it loads none.
 */
function registrarsFor(argv: readonly string[]): typeof REGISTRARS {
  if (argv.length === 3 && VERSION_FLAGS.split(", ").includes(argv[2] ?? "")) return [];
  const named = REGISTRARS.filter(([verb]) => verb === argv[2]);
  return named.length > 0 ? named : REGISTRARS;
}

/** A verb as the program declares it, such as `patch apply` with `["<file>", "<ops-file>"]`. */
export type DeclaredVerb = {
  name: string;
  /** Each as help shows it: `<file>`, `[layer]` where it may be left out, `<qname...>` for several. */
  args: string[];
  /** Each option's flags, with the value it takes: `--json`, `--file <path>`. */
  options: string[];
};

/** Every verb of the CLI, and the options `kumiki` takes on its own. */
export async function declaredCli(): Promise<{ options: string[]; verbs: DeclaredVerb[] }> {
  const { program } = await buildProgram([]);
  return { options: optionsOf(program), verbs: verbsUnder(program, "") };
}

const optionsOf = (command: Command): string[] => command.options.map(({ flags }) => flags);

/** A command that only holds others, as `patch` does, is named by them. */
function verbsUnder(parent: Command, prefix: string): DeclaredVerb[] {
  return parent.commands.flatMap((command) => {
    const name = `${prefix}${command.name()}`;
    if (command.commands.length > 0) return verbsUnder(command, `${name} `);
    const args = command.registeredArguments.map((arg) => {
      const shown = arg.variadic ? `${arg.name()}...` : arg.name();
      return arg.required ? `<${shown}>` : `[${shown}]`;
    });
    return [{ name, args, options: optionsOf(command) }];
  });
}

async function buildProgram(
  argv: readonly string[],
): Promise<{ program: Command; usages: ReadonlyMap<string, string> }> {
  const program = new Command("kumiki")
    .description("The Kumiki CLI — compiler, runtime driver, and AI-edit toolkit")
    .version(cliVersion(), VERSION_FLAGS, "print the version of this CLI")
    .allowExcessArguments(false)
    .showHelpAfterError(false)
    .showSuggestionAfterError(false)
    .exitOverride();
  // Loaded together, registered in order: help lists the verbs as REGISTRARS does.
  const loaded = await Promise.all(
    registrarsFor(argv).map(async ([verb, load]) => [verb, await loadVerb(verb, load)] as const),
  );
  const usages = new Map(loaded.map(([verb, register]) => [verb, register(program)]));
  return { program, usages };
}

/**
 * A verb's module that fails to load is a broken install, not a mistake in the run, so the error
 * carries the stack: for a syntax Node cannot strip, the stack is all that names the file.
 */
async function loadVerb(verb: string, load: () => Promise<Register>): Promise<Register> {
  try {
    return await load();
  } catch (e) {
    const why = e instanceof Error ? (e.stack ?? e.message) : String(e);
    throw new Error(`could not load the '${verb}' command\n${why}`, { cause: e });
  }
}

/** Runs `kumiki` with `argv`. Importing this module runs nothing; the `kumiki` bin calls this. */
export async function main(argv: string[]): Promise<void> {
  for (const stream of [process.stdout, process.stderr]) stream.on("error", onWriteError);
  const { program, usages } = await buildProgram(argv);
  try {
    await program.parseAsync(argv);
  } catch (e) {
    if (e instanceof CommanderError) {
      // help / version: commander already printed. Exit with its chosen code.
      if (
        e.code === "commander.help" ||
        e.code === "commander.helpDisplayed" ||
        e.code === "commander.version"
      ) {
        process.exit(e.exitCode ?? 0);
      }
      if (e.code === "commander.excessArguments" && argv[2] === "replay") {
        console.error("kumiki replay: unexpected positional arguments after <episode-id>");
      } else {
        const usage = argv[2] === undefined ? undefined : usages.get(argv[2]);
        if (usage) console.error(usage);
      }
      process.exit(2);
    }
    console.error(String(e));
    // Not left to the event loop, which a server or a watcher the verb started would keep alive;
    // but not before the output is written either, or a slow reader loses what it has not read.
    await written(process.stdout, process.stderr);
    process.exit(1);
  }
}

/**
 * A reader that has what it wants, as `head` has after a line, closes the pipe. The run goes on to
 * its own end, since a verb may still have work to do and its exit code is the answer to that.
 */
function onWriteError(error: NodeJS.ErrnoException): void {
  if (error.code === "EPIPE") return;
  console.error(`could not write the output: ${error.message}`);
  process.exit(1);
}

/** Settles once everything written to `streams` so far has been handed to the system. */
async function written(...streams: NodeJS.WriteStream[]): Promise<void> {
  await Promise.all(
    streams.map((stream) => new Promise<void>((done) => stream.write("", () => done()))),
  );
}
