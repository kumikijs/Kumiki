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
