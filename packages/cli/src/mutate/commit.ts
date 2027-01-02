import type { RegisteredCapabilities } from "@kumikijs/compiler";
import { CapabilityManifestError, resolveCapabilityManifest } from "@kumikijs/compiler/node";
import { definitionText, findEntry, labelOf, load, loadSource, type Store } from "../store.ts";
import { messageOf } from "../text.ts";
import { writeProgram } from "../write-program.ts";
import { captureProblem, capturesOf } from "./definition-text.ts";
import { lockViolation } from "./locks.ts";
import {
  appendOps,
  authorOf,
  type LogOptions,
  OpLogChanged,
  type OpLogEntry,
  type OpLogOptions,
  type OpRecord,
  opRecord,
  type RawOp,
  readOpLog,
} from "./op-log.ts";
import {
  type BlamedError,
  compareErrors,
  errorLines,
  type PlacedError,
  programChange,
  type Renamed,
  syntaxErrorsOf,
} from "./write-errors.ts";

/** The one order qualified names are listed in, in reports and in checks. */
export const compareQNames = (a: string, b: string): number => a.localeCompare(b);

/** What a verb is about to write, beside the text. */
export type Change = {
  verb: string;
  /** The op to log, given the program with the text written. */
  op: (written: Store) => RawOp;
  /** The definitions the text may change; without it, the text may change any. */
  only?: readonly string[];
  /** The definition the text is for. */
  of?: string;
  renamed?: Renamed;
};

export type Committed = {
  /** The op's `op-id` in the op log. */
  opId: string;
  /** The errors the program had before the write, and still has. */
  remaining: readonly PlacedError[];
};

/**
 * The program a verb edits: the one on disk, which each op is written to, or the text a bundle has
 * made of it so far.
 */
export type Draft = {
  readonly path: string;
  /** The agent that edits. */
  readonly author: string;
  /** Whether each op has to leave a program that can be written; a bundle asks that of its last. */
  readonly settlesEach: boolean;
  load(): Store;
  /** The ops that led to the program, the latest last. */
  past(): readonly OpLogEntry[];
  commit(next: string, change: Change): Committed;
  /** Log an op that changes no text. */
  log(op: RawOp): Committed;
};

/** The program at `path` itself: a commit validates, writes and logs. The write lock is the caller's. */
export function onDisk(path: string, options: LogOptions): Draft {
  const { reverts } = options;
  const author = authorOf(options.author);
  return {
    path,
    author,
    settlesEach: true,
    load: () => load(path),
    // The commit tells of a line that is skipped.
    past: () => readOpLog(path),
    commit(next, { verb, op, only, of, renamed }) {
      const rejected = (why: string): Error => new Error(`${verb} rejected: ${why}`);
      const capabilities = capabilitiesFor(path, rejected);
      const before = load(path);
      const after = loadSource(next);
      const unparsed = syntaxProblem(before, after, renamed);
      if (unparsed !== undefined) throw rejected(unparsed);
      // Reported first: a definition the write changed by mistake is why the checker may now object.
      const strays = strayChange(before, after, only);
      if (strays !== undefined) throw rejected(strays);
      const renames = renamed === undefined ? [] : [renamed];
      const { added, remaining, ended } = programChange(before, after, capabilities, renames);
      const mended = new Set(ended.map((e) => e.definition));
      const captured = capturesOf(before, after).find((c) => !mended.has(c.definition));
      if (captured !== undefined) throw rejected(captureProblem(captured));
      const missing = missingFrom(after, of);
      if (missing !== undefined) throw rejected(missing);
      if (added.length > 0) throw rejected(validationFailure(added, remaining));
      const locked = touchedLock(path, before, after, author);
      if (locked !== undefined) throw rejected(locked);
      const record = opRecord(op(after), after, { author, reverts });
      writeLogged(path, before.source, next, [record], verb, options);
      return { opId: record.id, remaining };
    },
    log(op) {
      const capabilities = capabilitiesFor(path, (why) => new Error(`${op.op} rejected: ${why}`));
      const store = load(path);
      const { remaining } = programChange(store, store, capabilities, []);
      const record = opRecord(op, store, { author, reverts });
      appendOps(path, [record], options);
      return { opId: record.id, remaining };
    },
  };
}

export function capabilitiesFor(
  path: string,
  rejected: (why: string) => Error,
): RegisteredCapabilities {
  try {
    return resolveCapabilityManifest(path);
  } catch (e) {
    if (!(e instanceof CapabilityManifestError)) throw e;
    throw rejected(`capability manifest error: ${e.message}`);
  }
}

/** Why a write that takes `before` to `after` is refused for what it leaves that does not parse. */
export function syntaxProblem(
  before: Store,
  after: Store,
  renamed: Renamed | undefined,
): string | undefined {
  const renames = renamed === undefined ? [] : [renamed];
  const { added } = compareErrors(syntaxErrorsOf(before), syntaxErrorsOf(after), renames);
  return added.length === 0 ? undefined : validationFailure(added, []);
}

/** Why a text meant to change no definition but `only` changes others: one swallowed the other. */
export function strayChange(
  before: Store,
  after: Store,
  only: readonly string[] | undefined,
): string | undefined {
  if (only === undefined) return undefined;
  const others = definitionChanges(before, after).changed.filter((q) => !only.includes(q));
  return others.length > 0
    ? `writing ${only.join(", ")} would change ${others.join(", ")} too`
    : undefined;
}

/** Why a text for `of` is refused that does not define it, so that the op log would name no one. */
export function missingFrom(after: Store, of: string | undefined): string | undefined {
  return of === undefined || findEntry(after, of) !== undefined
    ? undefined
    : `the text does not define ${of}; to give it another name, use rename`;
}

const ofErrors = (n: number): string => `${n} error${n === 1 ? "" : "s"}`;

/** Every error a refused write would add, then the ones it would only leave. */
export function validationFailure(
  added: readonly BlamedError[],
  remaining: readonly PlacedError[],
): string {
  return [
    `Validation failed: it would add ${ofErrors(added.length)}; nothing was written (each at its place in the text it would have written)`,
    ...errorLines("new", added),
    ...errorLines("already there", remaining),
  ].join("\n");
}

// Every edit of a source asks this under the write lock, just before it writes — the mutators as
// they commit, `fix` in `writeFix` — so a definition is held to its lock whichever way the edit
// reached it. A write that puts the file back as it was before a failed op asks nothing.
export function touchedLockViolation(
  path: string,
  before: string,
  after: string,
  author: string,
): string | undefined {
  return touchedLock(path, loadSource(before), loadSource(after), author);
}

export function touchedLock(
  path: string,
  before: Store,
  after: Store,
  author: string,
): string | undefined {
  return lockViolation(path, touched(before, after), author);
}

/** The definitions going from `before` to `after` changes, removes or adds, in one order. */
export function touched(before: Store, after: Store): string[] {
  const { changed, added } = definitionChanges(before, after);
  return [...changed, ...added].sort(compareQNames);
}

/** The definitions of `before` that `after` holds otherwise or not at all, and those it adds. */
function definitionChanges(before: Store, after: Store): { changed: string[]; added: string[] } {
  const a = definitionTexts(before);
  const b = definitionTexts(after);
  return {
    changed: [...a].filter(([q, text]) => b.get(q) !== text).map(([q]) => q),
    added: [...b.keys()].filter((q) => !a.has(q)),
  };
}

function definitionTexts(store: Store): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of store.entries) {
    const q = labelOf(e);
    const text = definitionText(store, e);
    // A name defined twice keeps both texts, so touching either one shows.
    const prior = out.get(q);
    out.set(q, prior === undefined ? text : `${prior}\n\0\n${text}`);
  }
  return out;
}

/** Writes `next` over `before`, then logs `ops`; a failed log restores the file. */
export function writeLogged(
  path: string,
  before: string,
  next: string,
  ops: readonly OpRecord[],
  verb: string,
  options: OpLogOptions,
): void {
  writeProgram(path, before, next);
  const what = ops.length === 1 ? "the op" : "the ops";
  try {
    appendOps(path, ops, options);
  } catch (e) {
    const mayHoldOp = e instanceof OpLogChanged && e.mayHoldOp;
    try {
      writeProgram(path, next, before);
    } catch (r) {
      throw new Error(
        `${verb} failed: ${what} could not be logged (${messageOf(e)}), and restoring ${path} failed too (${messageOf(r)}); ${mayHoldOp ? "the file holds this op's edit" : "the file holds an edit the op log does not"}`,
        { cause: e },
      );
    }
    if (e instanceof OpLogChanged) {
      throw new Error(
        `${verb} ${mayHoldOp ? "failed" : "rejected"}: ${what} could not be logged (${e.message}); the file was restored`,
        { cause: e },
      );
    }
    throw new Error(
      `${verb} rejected: ${what} could not be logged (${messageOf(e)}); the file was restored and nothing was written`,
      { cause: e },
    );
  }
}
