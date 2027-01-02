// What an edit session's commands printed and how they changed the source, read from their text.

/** A line as the file it was printed from has it, without what grep, `cat -n` or sed put before. */
const unnumbered = (line) =>
  line.replace(/^(?:[\w./@-]+[:-])?\d+[:-]/, "").replace(/^\s*\d+\t/, "");

/** Short enough to stand in any text, so it says nothing of where it came from. */
const MIN_TELLING_CHARS = 12;

/**
 * `output` split by where its lines come from: `docs`, `program`, or neither, which is what the
 * tools themselves said. A line that tells nothing goes with the one before it.
 */
export function byOrigin(output, docs, program) {
  const parts = { docs: "", program: "", tools: "" };
  let origin = "tools";
  for (const line of output.split("\n")) {
    const text = unnumbered(line).trim();
    if (text.length >= MIN_TELLING_CHARS) {
      origin = program.includes(text) ? "program" : docs.includes(text) ? "docs" : "tools";
    }
    parts[origin] += `${line}\n`;
  }
  return parts;
}

const SOURCE = String.raw`(?:/work/)?(?:app\.kumiki|src/[\w./-]+(?<!\.test)\.(?:tsx?|css))\b`;
const WHOLE_FILE = new RegExp(String.raw`>\s*${SOURCE}[^\n]*<<|<<[^\n>]*>\s*${SOURCE}`);
const CLI_EDIT = /(?<![.\w])kumiki["',\s]+(?:patch|replace|add|remove|rename|edit)\b/;

/**
 * Whether a command edits the program through the CLI's own verbs, and whether it prints a source
 * file whole. Any other edit is a script's or a patch's, in too many shapes to tell from a test's.
 */
export const editsOf = (command) => ({
  cli: CLI_EDIT.test(command),
  whole: WHOLE_FILE.test(command),
});

/**
 * How a session ended, with what is recorded of each request it was `asked`, `{ name, criteria }`.
 * One stopped at the reply limit counts, and misses every criterion of the requests it did not
 * reach. One that broke off on the way, for a lost connection say, tells nothing of the agent.
 */
export function endOf(requests, asked) {
  const stopped = requests.at(-1)?.stopped === true;
  const rest = asked.slice(requests.length);
  if (requests.some((r) => r.total === undefined) || (rest.length > 0 && !stopped)) {
    return { end: "broke off", requests };
  }
  const missed = rest.map(({ name, criteria }) => ({
    ...emptyRequest(name),
    passed: 0,
    total: criteria.length,
    failed: criteria,
  }));
  return { end: stopped ? "stopped" : "done", requests: [...requests, ...missed] };
}

/** What is recorded of a request before its first reply. */
export const emptyRequest = (name) => ({
  name,
  usage: { input: 0, write: 0, cached: 0, output: 0 },
  usd: 0,
  replies: 0,
  printed: { docs: 0, program: 0, tools: 0 },
  reading: { docs: 0, program: 0, tools: 0 },
  edits: { cli: 0, whole: 0 },
});
