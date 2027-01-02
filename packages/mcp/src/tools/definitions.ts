import {
  addDef,
  CASCADE_HELP,
  definitionsWithDeps,
  describeBundle,
  describeEdit,
  describeFault,
  describeRevert,
  describeSkipped,
  editDef,
  findEntry,
  findReferences,
  formatDiagnostic,
  LAYERS,
  labelOf,
  linesInFile,
  listDefs,
  load,
  lockDef,
  MAY_REFER,
  mentionsOf,
  type OpLogEntry,
  type OpLogOptions,
  opLogPath,
  patchApply,
  patchRevertAll,
  removeDefs,
  renameDef,
  replaceDef,
  requireSourceFile,
  type SkippedOpLogLine,
  unlockDef,
  viewDef,
  viewedErrors,
  viewHistory,
} from "@kumikijs/cli";
import { z } from "zod";
import { absPath, byAuthor, editAuthor, programPath } from "../input.ts";
import { ANSWER_LIMIT, errText, fitting, json, rowsAnswer, text, withinLimit } from "../wire.ts";
import type { RegisterTool } from "./registrar.ts";

/** What a place in a program opens with: its file, when the program has several. */
const inFile = (file: string | undefined): string => (file === undefined ? "" : `${file} `);

const fromRow = z
  .number()
  .int()
  .positive()
  .optional()
  .describe("The number of the first one to list, counted from 1");

/** The most names an answer gives of the definitions that it leaves out. */
const NAMES = 30;

function namesOf(qnames: readonly string[]): string {
  const more = qnames.length - NAMES;
  return `${qnames.slice(0, NAMES).join(", ")}${more > 0 ? `, and ${more} more that these lead to` : ""}`;
}

function notFound(name: string): Error {
  return new Error(`Definition "${name}" not found`);
}

const SKIPPED_LINE_NOTE =
  ' When the op log\'s last line is torn and skipped, a second text item follows the answer, or the error: `warnings:` followed by a JSON list, `[{"kind": "malformed-jsonl", "message"}]`, whose message names the log and the line.';

/** What `describe` says, without the errors an answer has no room for. */
const bounded =
  <T>(describe: (value: T) => string) =>
  (value: T): string =>
    withinLimit(describe(value));

// A client does not read the server's stderr, so a torn op-log line the read skipped follows the
// answer, or the error, as a second item. The first item is the same either way, so a client reading
// the op-id off it reads it whether or not a line was skipped.
function opLogAnswer<T>(
  run: (options: OpLogOptions) => T,
  answer: (value: T) => string | string[],
) {
  const skipped: SkippedOpLogLine[] = [];
  let value: T;
  try {
    value = run({ onSkipped: (line) => skipped.push(line) });
  } catch (e) {
    if (skipped.length === 0) throw e;
    const error = errText(e);
    return { ...error, content: [...error.content, ...skippedItem(skipped)] };
  }
  const result = text(...[answer(value)].flat());
  return { content: [...result.content, ...skippedItem(skipped)] };
}

/** One op of `kumiki_patch_apply`: a line of an op log is one too, so what else it holds passes. */
const bundleOp = z.looseObject({
  op: z.enum(["add", "replace", "edit", "rename", "remove"]),
  layer: z.enum(LAYERS),
  name: z.string().describe("The definition's bare name, without its layer"),
  body: z.string().optional().describe("For add and replace, as `kumiki_add` takes it"),
  patch: z.unknown().optional().describe("For edit, as `kumiki_edit` takes it"),
  newName: z.string().optional().describe("For rename"),
  cascade: z.boolean().optional().describe("For remove, as `kumiki_remove` takes it"),
  file: z.string().optional().describe("For add, as `kumiki_add` takes it"),
});

/** The edits as JSON, without the oldest ones where they are too long for one answer. */
function latestEdits(log: readonly OpLogEntry[], path: string): string[] {
  const count = fitting([...log].reverse().map((op) => json([op])));
  const left = log.length - count;
  const shown = json(log.slice(left));
  if (left === 0) return [shown];
  return [
    shown,
    `left out: the ${left} oldest of ${log.length} edits. ${opLogPath(path)} has them.`,
  ];
}

/** Labelled as `withWarnings` labels a compile's warnings, for a client that joins the items. */
function skippedItem(skipped: readonly SkippedOpLogLine[]) {
  if (skipped.length === 0) return [];
  const warnings = skipped.map((line) => ({
    kind: "malformed-jsonl",
    message: describeSkipped(line),
  }));
  return text(`warnings:\n${json(warnings)}`).content;
}

export function registerDefinitionTools(tool: RegisterTool): void {
  tool(
    "kumiki_list",
    {
      title: "List definitions",
      access: "reads",
      description:
        "List the definitions in a program, optionally filtered by layer, each with its lines, and its file when the program has several. One that does not parse is listed with its syntax error, and with `?` for a layer or a name it does not say. A second text item says how many a long list leaves out, and the `from` that goes on with them.",
      inputSchema: {
        path: programPath,
        layer: z.enum(LAYERS).optional(),
        from: fromRow,
      },
    },
    async ({ path, layer, from }) => {
      const entries = listDefs(load(requireSourceFile(path)), layer).map((e) => {
        const { file, startLine, endLine } = linesInFile(e);
        const fault = e.error === undefined ? "" : `  ${describeFault(e.error)}`;
        return `${labelOf(e)}  (${inFile(file)}lines ${startLine}-${endLine})${fault}`;
      });
      if (entries.length === 0) return text("(no definitions)");
      return rowsAnswer(entries, {
        from,
        noun: "definitions",
        ...(layer === undefined ? { orElse: "for one layer" } : {}),
      });
    },
  );

  tool(
    "kumiki_view",
    {
      title: "View a definition",
      access: "reads",
      description:
        "Show the source of one definition (`<layer>.<name>`), optionally with its dependencies, which come before it. When what is shown does not parse, a second text item holds each syntax error. When the dependencies are too long for one answer, the last item names those that are left out, the ones furthest from the definition.",
      inputSchema: {
        path: programPath,
        name: z.string().describe("Qualified name, e.g. tile.App or reducer.addTodo"),
        withDeps: z.boolean().optional(),
      },
    },
    async ({ path, name, withDeps }) => {
      const store = load(requireSourceFile(path));
      const definition = viewDef(store, name);
      if (definition === null) throw notFound(name);
      const errors = viewedErrors(store, name, withDeps ?? false).map(formatDiagnostic);
      const problems = errors.length === 0 ? [] : [errors.join("\n")];
      if (!withDeps) return text(definition, ...problems);
      const all = definitionsWithDeps(store, name);
      const nearest = [...all].sort((a, b) => a.distance - b.distance);
      const count = fitting(
        nearest.map((d) => d.text),
        { gap: 2, room: ANSWER_LIMIT - problems.join("").length },
      );
      const shown = new Set(nearest.slice(0, count));
      const left = nearest.slice(count).map((d) => d.qname);
      return text(
        all
          .filter((d) => shown.has(d))
          .map((d) => d.text)
          .join("\n\n"),
        ...problems,
        ...(left.length === 0
          ? []
          : [
              `left out: ${left.length} of ${all.length} definitions. View them by name: ${namesOf(left)}.`,
            ]),
      );
    },
  );

  tool(
    "kumiki_refs",
    {
      title: "Find references",
      access: "reads",
      description: `Find all sites that reference a definition. A definition that does not parse is listed when one of its words is the name, as \`${MAY_REFER}\`. A second text item says how many a long list leaves out, and the \`from\` that goes on with them.`,
      inputSchema: { path: programPath, name: z.string(), from: fromRow },
    },
    async ({ path, name, from }) => {
      const store = load(requireSourceFile(path));
      if (findEntry(store, name) === undefined) throw notFound(name);
      const refs = findReferences(store, name).map(
        (r) => `${r.qname} @ ${inFile(r.file)}line ${r.line}`,
      );
      const mentions = mentionsOf(store, name).map(
        (m) => `${m.label} @ ${inFile(m.file)}line ${m.line}  ${MAY_REFER}`,
      );
      const rows = [...refs, ...mentions];
      if (rows.length === 0) return text("(no references)");
      return rowsAnswer(rows, { from, noun: "references" });
    },
  );

  tool(
    "kumiki_add",
    {
      title: "Add a definition",
      access: "adds",
      description: `Append a new definition to a program. Where there is no file at \`path\`, in a directory that exists, it begins a new program there, and the answer says so. Returns the new op-id.${SKIPPED_LINE_NOTE}`,
      inputSchema: {
        path: programPath,
        layer: z.enum(LAYERS),
        name: z.string(),
        file: z
          .string()
          .optional()
          .describe(
            "For a program in several files only, which needs it: the file the definition goes to, as a path from the program's directory. One the program does not have yet is created, and so is the directory of a new program.",
          ),
        body: z
          .string()
          .describe(
            "What follows `<layer> <name>`, a tile's clauses or a type's parameters first: `in=Text = heading($1)`, `(T) = {v: T}`. Or the whole definition, as `kumiki_view` shows one",
          ),
        author: editAuthor,
      },
    },
    async ({ path, layer, name, file, body, author }) =>
      opLogAnswer(
        (options) =>
          addDef(absPath(path), layer, name, body, {
            ...options,
            ...byAuthor({ author }),
            ...(file === undefined ? {} : { file }),
          }),
        bounded(describeEdit),
      ),
  );

  tool(
    "kumiki_replace",
    {
      title: "Replace a definition",
      access: "changes",
      description:
        "Write an existing definition anew, also one that does not parse. The body is as `kumiki_add` takes it. One that does not start with a tile's clauses or a type's parameters keeps the ones the definition has; one that starts with `=` drops them, and a whole definition has the ones it states. A comment the text starts or ends in takes the place of the one there. Returns the new op-id, and a `dropped` line for each clause or parameter the definition no longer has." +
        SKIPPED_LINE_NOTE,
      inputSchema: { path: programPath, name: z.string(), body: z.string(), author: editAuthor },
    },
    async ({ path, name, body, author }) =>
      opLogAnswer(
        (options) => replaceDef(absPath(path), name, body, { ...options, ...byAuthor({ author }) }),
        bounded(describeEdit),
      ),
  );

  tool(
    "kumiki_remove",
    {
      title: "Remove definitions",
      access: "changes",
      description:
        `Remove a definition, or several as one op. Set cascade=true to ${CASCADE_HELP}. ` +
        "Without it, a reference from a definition that is not named is refused; " +
        "the named ones may reference each other. " +
        "Returns the new op-id on a `removed <name>, …` line, followed by one `cascaded <name>` " +
        "line for each further definition the cascade took." +
        SKIPPED_LINE_NOTE,
      inputSchema: {
        path: programPath,
        name: z
          .union([z.string(), z.array(z.string()).nonempty()])
          .describe("A qualified name, or a list of them to remove together"),
        cascade: z.boolean().optional(),
        author: editAuthor,
      },
    },
    async ({ path, name, cascade, author }) =>
      opLogAnswer(
        (options) =>
          removeDefs(absPath(path), [name].flat(), cascade ?? false, {
            ...options,
            ...byAuthor({ author }),
          }),
        bounded(describeEdit),
      ),
  );

  tool(
    "kumiki_rename",
    {
      title: "Rename a definition",
      access: "changes",
      description: `Rename a definition and update all references. Returns the new op-id.${SKIPPED_LINE_NOTE}`,
      inputSchema: { path: programPath, name: z.string(), newName: z.string(), author: editAuthor },
    },
    async ({ path, name, newName, author }) =>
      opLogAnswer(
        (options) =>
          renameDef(absPath(path), name, newName, { ...options, ...byAuthor({ author }) }),
        bounded(describeEdit),
      ),
  );

  tool(
    "kumiki_edit",
    {
      title: "Edit part of a definition",
      access: "changes",
      description:
        "Apply a partial patch to a definition body (e.g. inside a reducer's do=). Patch shape: {find,replace} for a single textual swap, or {body:<line>: \"replace 'a' -> 'b'\"} for per-line edits. Returns the new op-id." +
        SKIPPED_LINE_NOTE,
      inputSchema: {
        path: programPath,
        name: z.string().describe("Qualified name, e.g. reducer.addTodo"),
        patch: z
          .union([
            z.object({ find: z.string(), replace: z.string() }),
            z.record(z.string(), z.string()),
          ])
          .describe("Patch object (see description)"),
        author: editAuthor,
      },
    },
    async ({ path, name, patch, author }) =>
      opLogAnswer(
        (options) => editDef(absPath(path), name, patch, { ...options, ...byAuthor({ author }) }),
        bounded(describeEdit),
      ),
  );

  tool(
    "kumiki_patch_apply",
    {
      title: "Apply several edits as one",
      access: "changes",
      description:
        "Apply several edits in order as one write, for a change no single edit can make because the definitions it touches have to agree: a slot's type and the reducer that writes it. What they leave together is validated once, after the last; when that fails nothing is written, and each error names the ops at fault. Where there is no file at `path`, a first op that is an `add` begins a new program there. Returns `applied <n> ops: <op-id>, …`." +
        SKIPPED_LINE_NOTE,
      inputSchema: { path: programPath, ops: z.array(bundleOp).nonempty(), author: editAuthor },
    },
    async ({ path, ops, author }) =>
      opLogAnswer(
        (options) => patchApply(absPath(path), ops, { ...options, ...byAuthor({ author }) }),
        bounded(describeBundle),
      ),
  );

  tool(
    "kumiki_revert",
    {
      title: "Undo an edit",
      access: "changes",
      description:
        "Undo one edit, or several as one write, by the ids that the editing tools return and `kumiki_history` lists. Every definition goes back to its text before the edit, wherever it stands by now. That undoes each later edit of the definition too, whose text stays in the log. Refused, with nothing written, when the definition is gone or the program would have new errors. Returns the id of the edit that undoes it, which can be undone too." +
        SKIPPED_LINE_NOTE,
      inputSchema: {
        path: programPath,
        opId: z
          .union([z.string(), z.array(z.string()).nonempty()])
          .describe("The id of the edit, such as op_01J…, or a list of ids in any order"),
        author: editAuthor,
      },
    },
    async ({ path, opId, author }) =>
      opLogAnswer(
        (options) =>
          patchRevertAll(absPath(path), [opId].flat(), { ...options, ...byAuthor({ author }) }),
        bounded(describeRevert),
      ),
  );

  tool(
    "kumiki_lock",
    {
      title: "Reserve definitions for an agent",
      access: "adds",
      description:
        "Reserve definitions for one agent: an edit of them is then refused unless its `author` is that agent. Refused when the pattern overlaps one that another agent holds. `kumiki_unlock` releases them.",
      inputSchema: {
        path: programPath,
        agent: z
          .string()
          .min(1)
          .describe("The agent the lock is for, as its edits give it as `author`"),
        pattern: z
          .string()
          .describe(
            "Qualified names, comma-separated, where * stands for any letters: slot.todo*,reducer.add",
          ),
      },
    },
    async ({ path, agent, pattern }) => {
      lockDef(absPath(path), agent, pattern);
      return text(`locked ${pattern} for ${agent}`);
    },
  );

  tool(
    "kumiki_unlock",
    {
      title: "Release an agent's locks",
      access: "changes",
      description:
        "Release every definition of a program that is reserved for an agent. Release your own when your edits are done.",
      inputSchema: {
        path: programPath,
        agent: z.string().min(1).describe("The agent whose locks to release"),
      },
    },
    async ({ path, agent }) => {
      unlockDef(absPath(path), agent);
      return text(`unlocked ${agent}`);
    },
  );

  tool(
    "kumiki_history",
    {
      title: "Show edit history",
      access: "reads",
      description:
        "Return the op-log entries that touched this definition, in chronological order. Each entry has op-id, op kind, ts, author, parent-ops, depends-on, (for add/replace) the body or patch, and (for a revert) the op it undoes as `reverts`." +
        SKIPPED_LINE_NOTE,
      inputSchema: { path: programPath, name: z.string() },
    },
    async ({ path, name }) =>
      opLogAnswer(
        (options) => viewHistory(requireSourceFile(path), name, options),
        (log) =>
          log.length === 0 ? [`(no history for ${name})`] : latestEdits(log, absPath(path)),
      ),
  );
}
