import * as fs from "node:fs";
import { directDeps, type Store } from "../store.ts";
import { messageOf } from "../text.ts";
import { computeHash } from "./hash.ts";

const ULID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function encodeTime(ms: number): string {
  let s = "";
  let n = ms;
  for (let i = 0; i < 10; i++) {
    s = ULID_ALPHABET[n % 32] + s;
    n = Math.floor(n / 32);
  }
  return s;
}

export function newId(prefix: string): string {
  const ts = encodeTime(Date.now());
  let rand = "";
  for (let i = 0; i < 16; i++) rand += ULID_ALPHABET[Math.floor(Math.random() * 32)];
  return `${prefix}_${ts}${rand}`;
}

export type OpLogEntry = {
  op: string;
  layer: string;
  name: string;
  body?: string;
  newName?: string;
  cascade?: boolean;
  /** Every definition a cascade deleted, the requested one first. */
  removed?: string[];
  bodies?: RemovedDef[];
  with?: DefSpec[];
  /** The file an `add` wrote the definition to, when the program has several. */
  file?: string;
  text?: string;
  breaks?: [before: number, after: number];
  created?: true;
  prev?: string;
  patch?: unknown;
  author: string;
  ts: number;
  "op-id": string;
  "parent-ops": string[];
  "depends-on": string[];
  /** The op this one undoes, on what `patch revert` logs. */
  reverts?: string;
};

export type RawOp = {
  op: string;
  layer: string;
  name: string;
  body?: string;
  newName?: string;
  cascade?: boolean;
  removed?: string[];
  bodies?: RemovedDef[];
  with?: DefSpec[];
  file?: string;
  /** The definition as the op wrote it, where that is not its body put after its name. */
  text?: string;
  /** As a {@link DefSpec}'s. */
  breaks?: [before: number, after: number];
  created?: true;
  prev?: string;
  patch?: unknown;
};

/**
 * One definition as an `add` writes it: its layer, its name and its body, and the file it goes to
 * when the program has several, as a path from the program's directory.
 */
export type DefSpec = {
  layer: string;
  name: string;
  body: string;
  file?: string;
  /** The definition as it was written, where that is not its body put after its name. */
  text?: string;
  /** How many line breaks an `add` wrote before the definition's text, and after it. */
  breaks?: [before: number, after: number];
  /** `true` when the program had no such `file`, so its revert leaves none. */
  created?: true;
};

/**
 * The definition on the same line as one a `remove` deleted, before it or after it, and the space
 * between the two. A `comment` between them, as another language has one, stays in the file, and the
 * space is the one on the side of the deleted definition.
 */
export type Beside = { side: "before" | "after"; space: string; comment?: string };

/** One definition as a `remove` deleted it; one logged before `text` existed has only its body. */
export type RemovedDef = DefSpec & {
  /**
   * What the remove cut: the lines it stood on, comments included, or its text from its first
   * token to its last when another definition still shared one of them.
   */
  text?: string;
  /** The definition it followed in its file; none for the first one. */
  after?: string;
  /**
   * How many lines lay between the end of `after`, or the file's start, and its first line; 0 also
   * when it started on the line `after` ended on.
   */
  gap?: number;
  /**
   * `true` when its last line ended the file, with no line break after it, even when another
   * definition followed it on that line.
   */
  last?: boolean;
  /** Where its text goes back on a line that holds another definition. */
  beside?: Beside;
};

export function opLogPath(path: string): string {
  return `${path}.kumiki-ops.jsonl`;
}

/** Who makes an edit: `author`, or else the environment's, as a shell sets it for its agent. */
export function authorOf(author?: string): string {
  return author || process.env.KUMIKI_AUTHOR || "agent:local";
}

/** A torn last line of the op log that a read skipped: the log, and the line's number from 1. */
export type SkippedOpLogLine = { log: string; line: number };

/**
 * `onSkipped` is handed the torn last line a read skipped, once per call and before the call
 * returns or throws, so the caller hears of it even when the verb then fails. The library prints
 * nothing of it.
 */
export type OpLogOptions = { onSkipped?: (skipped: SkippedOpLogLine) => void };

/** `author` is the agent that makes the edit, which the log records and a lock is held against. */
export type WriteOptions = OpLogOptions & { author?: string };

/** How a verb logs its op: as `patch revert` calls it, with the op it undoes. */
export type LogOptions = WriteOptions & Pick<OpLogEntry, "reverts">;

export function describeSkipped(skipped: SkippedOpLogLine): string {
  return `${skipped.log}:${skipped.line}: skipped the last line, which is not valid JSON and has no newline after it; the next op logged replaces it`;
}

/** The op log's complete entries; a torn last line it skips goes to `options.onSkipped`. */
export function readOpLog(path: string, options: OpLogOptions = {}): OpLogEntry[] {
  return reported(readOpLogFile(path), options).entries;
}

/** The log as a write reads it: with no log there is no line to skip. */
type OpLogFile =
  | { entries: OpLogEntry[]; skipped: null; end: null }
  | {
      entries: OpLogEntry[];
      /** The torn last line, which follows the complete lines. */
      skipped: SkippedOpLogLine | null;
      end: OpLogEnd;
    };

/** Where the op log's complete lines end. */
type OpLogEnd = {
  /** Their length in bytes. */
  size: number;
  /** The last of them has no newline after it. */
  unterminated: boolean;
};

function reported(log: OpLogFile, options: OpLogOptions): OpLogFile {
  if (log.skipped !== null) options.onSkipped?.(log.skipped);
  return log;
}

function readOpLogFile(path: string): OpLogFile {
  const p = opLogPath(path);
  // Sizes are counted in the bytes, not the decoded text: a byte that is not
  // valid UTF-8 decodes to U+FFFD, which takes three.
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(p);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      return { entries: [], skipped: null, end: null };
    }
    throw new Error(`${p}: cannot be read (${messageOf(e)})`, { cause: e });
  }
  const lines = bytes.toString("utf8").split(/\r?\n/);
  const entries: OpLogEntry[] = [];
  let skipped: SkippedOpLogLine | null = null;
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch (e) {
      if (i === lines.length - 1) {
        skipped = { log: p, line: i + 1 };
        continue;
      }
      throw new Error(`${p}:${i + 1}: not valid JSON (${messageOf(e)})`);
    }
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new Error(`${p}:${i + 1}: not an op object`);
    }
    const op = entry as OpLogEntry;
    const problem = opShapeProblem(op) ?? revertsProblem(op);
    if (problem !== undefined) throw new Error(`${p}:${i + 1}: ${problem}`);
    entries.push(op);
  }
  const size = skipped !== null ? bytes.lastIndexOf("\n") + 1 : bytes.length;
  return {
    entries,
    skipped,
    end: { size, unterminated: size > 0 && bytes[size - 1] !== 0x0a },
  };
}

export function opShapeProblem(op: RawOp): string | undefined {
  const own = `${op.layer}.${op.name}`;
  if (op.file !== undefined) {
    if (op.op !== "add") return "`file` is only valid on `add`";
    const file: unknown = op.file;
    if (typeof file !== "string") return "`file` must be a string";
  }
  if (op.text !== undefined) {
    if (!["add", "replace", "edit"].includes(op.op)) {
      return "`text` is only valid on `add`, `replace` and `edit`";
    }
    const text: unknown = op.text;
    if (typeof text !== "string") return "`text` must be a string";
  }
  if (op.breaks !== undefined || op.created !== undefined) {
    if (op.op !== "add") return "`breaks` and `created` are only valid on `add`";
    const problem = placeProblem(op);
    if (problem !== undefined) return problem;
  }
  if (op.with !== undefined) {
    if (op.op !== "add") return "`with` is only valid on `add`";
    const problem = defSpecsProblem(op.with, "with");
    if (problem !== undefined) return problem;
  }
  if (op.bodies !== undefined) {
    if (op.op !== "remove") return "`bodies` is only valid on `remove`";
    const problem = defSpecsProblem(op.bodies, "bodies") ?? removedTextsProblem(op.bodies);
    if (problem !== undefined) return problem;
    const [first] = op.bodies;
    if (first === undefined || `${first.layer}.${first.name}` !== own) {
      return `\`bodies\` must start with the op's own definition ${own}`;
    }
  }
  if (op.prev !== undefined) {
    if (op.op !== "replace" && op.op !== "edit")
      return "`prev` is only valid on `replace` and `edit`";
    const prev: unknown = op.prev;
    if (typeof prev !== "string") return "`prev` must be a string";
  }
  if (op.removed !== undefined) {
    if (op.op !== "remove") return "`removed` is only valid on `remove`";
    const removed: unknown = op.removed;
    if (!Array.isArray(removed) || !removed.every((q) => typeof q === "string")) {
      return "`removed` must be an array of qualified names";
    }
    if (removed[0] !== own) return `\`removed\` must start with the op's own definition ${own}`;
  }
  return undefined;
}

// Not a problem of a patch file's op, which is logged under an id of its own: `patch apply` reads
// no `reverts`, whose id is one of the log the file was taken from.
function revertsProblem(op: OpLogEntry): string | undefined {
  const reverts: unknown = op.reverts;
  if (reverts === undefined || typeof reverts === "string") return undefined;
  return "`reverts` must be an op id";
}

function defSpecsProblem(value: unknown, field: string): string | undefined {
  if (!Array.isArray(value)) return `\`${field}\` must be an array`;
  for (const [i, d] of value.entries()) {
    if (typeof d !== "object" || d === null) return `\`${field}\`[${i}] must be an object`;
    for (const key of ["layer", "name", "body"] as const) {
      if (typeof (d as Record<string, unknown>)[key] !== "string") {
        return `\`${field}\`[${i}].${key} must be a string`;
      }
    }
    const { file } = d as { file?: unknown };
    if (file !== undefined && typeof file !== "string") {
      return `\`${field}\`[${i}].file must be a string`;
    }
    const { text } = d as { text?: unknown };
    if (text !== undefined && typeof text !== "string") {
      return `\`${field}\`[${i}].text must be a string`;
    }
    const problem = placeProblem(d as Record<string, unknown>);
    if (problem !== undefined) return `\`${field}\`[${i}]: ${problem}`;
  }
  return undefined;
}

const isCount = (n: unknown): boolean => typeof n === "number" && Number.isInteger(n) && n >= 0;

function placeProblem({
  breaks,
  created,
}: {
  breaks?: unknown;
  created?: unknown;
}): string | undefined {
  if (
    breaks !== undefined &&
    !(Array.isArray(breaks) && breaks.length === 2 && breaks.every(isCount))
  ) {
    return "`breaks` must be two whole numbers, 0 or more";
  }
  return created === undefined || created === true ? undefined : "`created` must be true";
}

function isBeside(value: unknown): value is Beside {
  if (typeof value !== "object" || value === null) return false;
  const { side, space, comment }: Record<string, unknown> = { ...value };
  if (comment !== undefined && typeof comment !== "string") return false;
  return (side === "before" || side === "after") && typeof space === "string" && !space.trim();
}

function removedTextsProblem(bodies: readonly RemovedDef[]): string | undefined {
  for (const [i, d] of bodies.entries()) {
    const { text, after, gap, last, beside }: Record<string, unknown> = d;
    if ([text, after, gap, last, beside].every((v) => v === undefined)) continue;
    const at = `\`bodies\`[${i}]`;
    if (after !== undefined && typeof after !== "string") return `${at}.after must be a string`;
    if (text === undefined) return `${at}.text must be a string`;
    if (!isCount(gap)) {
      return `${at}.gap must be a whole number, 0 or more`;
    }
    if (last !== undefined && typeof last !== "boolean") return `${at}.last must be a boolean`;
    if (beside !== undefined && !isBeside(beside)) {
      return `${at}.beside must be {"side": "before" or "after", "space": white space}`;
    }
  }
  return undefined;
}

function computeDependsOn(store: Store, layer: string, name: string, body: string): string[] {
  try {
    const qname = `${layer}.${name}`;
    const deps = store.byQName.has(qname)
      ? directDeps(store, qname)
      : depsFromBody(store, body, name);
    const memo = new Map<string, string>();
    return deps
      .map((q) => {
        const entry = store.byQName.get(q);
        if (!entry) return null;
        return `${entry.layer}:${entry.name}@h:${computeHash(store, q, memo)}`;
      })
      .filter((s): s is string => s !== null)
      .sort();
  } catch {
    return [];
  }
}

function depsFromBody(store: Store, body: string, selfName: string): string[] {
  const refs = new Set<string>();
  for (const m of body.matchAll(/[a-zA-Z_][a-zA-Z0-9_-]*/g)) {
    const tok = m[0];
    if (!tok || tok === selfName) continue;
    for (const other of store.defs) {
      if (other.name === tok) refs.add(`${other.layer}.${other.name}`);
    }
  }
  return [...refs].sort();
}

/** An op with what the log says of it that does not depend on the log. */
export type OpRecord = {
  id: string;
  ts: number;
  author: string;
  op: RawOp;
  dependsOn: string[];
  /** The op this one undoes, when it is what `patch revert` logs. */
  reverts?: string;
};

/** `op` as one made now, on the program that holds what it wrote. */
export function opRecord(
  op: RawOp,
  written: Store,
  { author, reverts }: { author: string; reverts?: string | undefined },
): OpRecord {
  return {
    id: newId("op"),
    ts: Date.now(),
    author,
    op,
    dependsOn: op.body === undefined ? [] : computeDependsOn(written, op.layer, op.name, op.body),
    ...(reverts === undefined ? {} : { reverts }),
  };
}

/** Appends `records` to the op log at once, each the parent of the next. */
export function appendOps(path: string, records: readonly OpRecord[], options: OpLogOptions): void {
  const log = reported(readOpLogFile(path), options);
  if (records.length === 0) return;
  const lines = entriesOf(records, log.entries.at(-1)).map((entry) => JSON.stringify(entry));
  appendLines(opLogPath(path), lines, log);
}

/** `records` as the log holds them after `last`, its last op so far. */
export function entriesOf(
  records: readonly OpRecord[],
  last: OpLogEntry | undefined,
): OpLogEntry[] {
  return records.map((record, i) => entryOf(record, records[i - 1]?.id ?? last?.["op-id"]));
}

function entryOf(
  { id, ts, author, op, dependsOn, reverts }: OpRecord,
  parent: string | undefined,
): OpLogEntry {
  return {
    op: op.op,
    layer: op.layer,
    name: op.name,
    ...(op.body !== undefined ? { body: op.body } : {}),
    ...(op.newName !== undefined ? { newName: op.newName } : {}),
    ...(op.cascade !== undefined ? { cascade: op.cascade } : {}),
    ...(op.removed !== undefined ? { removed: op.removed } : {}),
    ...(op.bodies !== undefined ? { bodies: op.bodies } : {}),
    ...(op.with !== undefined ? { with: op.with } : {}),
    ...(op.file !== undefined ? { file: op.file } : {}),
    ...(op.text !== undefined ? { text: op.text } : {}),
    ...(op.breaks !== undefined ? { breaks: op.breaks } : {}),
    ...(op.created !== undefined ? { created: op.created } : {}),
    ...(op.prev !== undefined ? { prev: op.prev } : {}),
    ...(op.patch !== undefined ? { patch: op.patch } : {}),
    author,
    ts,
    "op-id": id,
    "parent-ops": parent ? [parent] : [],
    "depends-on": dependsOn,
    ...(reverts !== undefined ? { reverts } : {}),
  };
}

/** A failed append that left the op log other than it was. */
export class OpLogChanged extends Error {
  /** Cutting the log back failed too, so its last line may hold part of the op. */
  readonly mayHoldOp: boolean;

  constructor(message: string, mayHoldOp: boolean, options: ErrorOptions) {
    super(message, options);
    this.mayHoldOp = mayHoldOp;
  }
}

/** Appends after the log's complete lines, so a new one never runs on from a torn or unterminated one. */
function appendLines(file: string, lines: readonly string[], log: OpLogFile): void {
  const { end } = log;
  if (log.skipped !== null) fs.truncateSync(file, log.end.size);
  try {
    fs.appendFileSync(file, `${end?.unterminated ? "\n" : ""}${lines.join("\n")}\n`);
  } catch (e) {
    try {
      if (end === null) fs.rmSync(file, { force: true });
      else fs.truncateSync(file, end.size);
    } catch (r) {
      const cut =
        end === null ? `removing ${file}` : `cutting ${file} back to its complete entries`;
      throw new OpLogChanged(
        `${messageOf(e)}; ${cut} failed too (${messageOf(r)}), so its last line may hold part of this op`,
        true,
        { cause: e },
      );
    }
    if (log.skipped !== null) {
      throw new OpLogChanged(
        `${messageOf(e)}; ${file} holds its complete entries, and its skipped last line was cut off`,
        false,
        { cause: e },
      );
    }
    throw e;
  }
}
