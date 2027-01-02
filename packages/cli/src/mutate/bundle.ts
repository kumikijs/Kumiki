import { readFileSync } from "node:fs";
import {
  definitionText,
  load,
  loadSource,
  requireSourceFile,
  requireSourceFileOrNew,
  type Store,
} from "../store.ts";
import { messageOf, namesIn } from "../text.ts";
import { withWriteLock } from "../write-lock.ts";
import { beginning } from "../write-program.ts";
import {
  type Change,
  type Committed,
  capabilitiesFor,
  type Draft,
  missingFrom,
  strayChange,
  syntaxProblem,
  touched,
  touchedLock,
  validationFailure,
  writeLogged,
} from "./commit.ts";
import { captureProblem, capturesOf } from "./definition-text.ts";
import type { EditReport } from "./edit-report.ts";
import { UnreadableLockFileError } from "./locks.ts";
import {
  authorOf,
  entriesOf,
  type OpLogOptions,
  type OpRecord,
  opRecord,
  opShapeProblem,
  type RawOp,
  readOpLog,
  type WriteOptions,
} from "./op-log.ts";
import { addIn, editIn, removeIn, removeSetIn, renameIn, replaceIn } from "./verbs.ts";
import {
  compareErrors,
  errorsOf,
  followedName,
  nameBefore,
  type PlacedError,
  programChange,
  type Renamed,
  respelling,
} from "./write-errors.ts";

/** What a bundle did: each op as its verb reports it, and the errors that were there before. */
export type BundleReport = {
  /** The path of the program, when the bundle is what began it. */
  began?: string;
  edits: readonly EditReport[];
  remaining: readonly PlacedError[];
};

/** Applies the ops of a file that holds one on each line, as an op log does. */
export function patchApplyFile(
  path: string,
  opsFile: string,
  options: WriteOptions = {},
): BundleReport {
  requireSourceFileOrNew(path);
  const lines = readFileSync(opsFile, "utf8").split(/\r?\n/);
  const ops = lines.flatMap((line, i): unknown[] => {
    if (!line.trim()) return [];
    try {
      // `trim` takes a byte order mark off too, which `JSON.parse` refuses.
      return [JSON.parse(line.trim())];
    } catch (e) {
      throw rejected(`line ${i + 1} of ${opsFile} is not valid JSON (${messageOf(e)})`);
    }
  });
  return patchApply(path, ops, options);
}

const PATCH_APPLY = "patch apply";

const rejected = (why: string): Error => new Error(`${PATCH_APPLY} rejected: ${why}`);

/**
 * Applies `ops` as one write: each sees the program as the ones before it leave it, and what they
 * leave together is validated once, against the program before the first.
 */
export function patchApply(
  path: string,
  ops: readonly unknown[],
  options: WriteOptions = {},
): BundleReport {
  const first = (ops[0] ?? {}) as Partial<RawOp>;
  if (first.op === "add") requireSourceFileOrNew(path);
  else requireSourceFile(path);
  const begun = { inDirectory: first.file !== undefined };
  return withWriteLock(path, () =>
    beginning(path, begun, (began) => {
      const bundle = new Bundle(path, PATCH_APPLY, options.author);
      const edits = ops.map((op, i) => {
        const named = nameOf(op);
        return bundle.run(`op ${i + 1}${named === undefined ? "" : ` (${named})`}`, (draft) => {
          const problem = opProblem(op);
          if (problem !== undefined) throw new Error(problem);
          return applyOne(draft, op as RawOp);
        });
      });
      return { ...began, edits, remaining: bundle.write(options) };
    }),
  );
}

/** One op of a bundle, and the program as it leaves it. */
type Step = { label: string; record: OpRecord; after: Store; renamed: Renamed | undefined };

/** Several ops written as one: `run` makes each, and `write` validates what they leave together. */
export class Bundle {
  private readonly path: string;
  private readonly verb: string;
  private readonly author: string;
  private readonly before: Store;
  private readonly steps: Step[] = [];

  constructor(path: string, verb: string, author: string | undefined) {
    this.path = path;
    this.verb = verb;
    this.author = authorOf(author);
    try {
      this.before = load(path);
    } catch (e) {
      throw this.rejected(messageOf(e));
    }
  }

  /** The ops made so far, as they will be logged. */
  get records(): OpRecord[] {
    return this.steps.map(({ record }) => record);
  }

  /** Makes one op, which a report calls `label`; `reverts` is the one it undoes. */
  run<T>(label: string, act: (draft: Draft) => T, reverts?: string): T {
    try {
      return act(this.draft(label, reverts));
    } catch (e) {
      const why = `${this.verb} rejected: ${messageOf(e)}`;
      // The bundle's own trouble, not that op's.
      if (e instanceof UnreadableLockFileError) {
        throw new UnreadableLockFileError(why, { cause: e });
      }
      throw new Error(`${this.verb} rejected: ${label}: ${messageOf(e)}`, { cause: e });
    }
  }

  private rejected(why: string): Error {
    return new Error(`${this.verb} rejected: ${why}`);
  }

  /** The program so far, for one op: what the text holds is checked here, its types at the end. */
  private draft(label: string, reverts: string | undefined): Draft {
    const step = (record: OpRecord, after: Store, renamed?: Renamed): Committed => {
      this.steps.push({ label, record, after, renamed });
      return { opId: record.id, remaining: [] };
    };
    return {
      path: this.path,
      author: this.author,
      settlesEach: false,
      load: () => this.now,
      past: () => {
        const log = readOpLog(this.path);
        return [...log, ...entriesOf(this.records, log.at(-1))];
      },
      commit: (next: string, { verb, op, only, of, renamed }: Change) => {
        const refused = (why: string): Error => new Error(`${verb} rejected: ${why}`);
        const after = loadSource(next);
        const why =
          syntaxProblem(this.now, after, renamed) ??
          strayChange(this.now, after, only) ??
          missingFrom(after, of) ??
          touchedLock(this.path, this.now, after, this.author);
        if (why !== undefined) throw refused(why);
        return step(opRecord(op(after), after, { author: this.author, reverts }), after, renamed);
      },
      log: (op) => step(opRecord(op, this.now, { author: this.author, reverts }), this.now),
    };
  }

  private get now(): Store {
    return this.steps.at(-1)?.after ?? this.before;
  }

  /** Validates what the ops made, writes it, and logs them. The errors it leaves are returned. */
  write(options: OpLogOptions): PlacedError[] {
    const { before, now, steps } = this;
    if (steps.length === 0) return [];
    const capabilities = capabilitiesFor(this.path, (why) => this.rejected(why));
    const renames = this.renamesIn(0);
    const { added, remaining, ended } = programChange(before, now, capabilities, renames);
    const captured = this.captured(new Set(ended.map((e) => e.definition)));
    if (captured !== undefined) throw this.rejected(captured);
    if (added.length > 0) {
      const had = errorsOf(before, capabilities);
      // The new errors of the program as each op left it.
      const addedBy = steps.map(
        ({ after }, i) =>
          compareErrors(had, errorsOf(after, capabilities), this.renamesIn(0, i + 1)).added,
      );
      const blamed = added.map((e) => ({ ...e, ops: this.opsAtFault(e, addedBy) }));
      throw this.rejected(validationFailure(blamed, remaining));
    }
    writeLogged(this.path, before.source, now.source, this.records, this.verb, options);
    return remaining;
  }

  /**
   * Why an op would make a name the program already held read something else. One in a definition
   * the bundle repairs is its to change, and so is one in a definition a later op writes.
   */
  private captured(mended: ReadonlySet<string | undefined>): string | undefined {
    for (const [i, { label, after }] of this.steps.entries()) {
      for (const capture of capturesOf(this.steps[i - 1]?.after ?? this.before, after)) {
        const earlier = this.renamesIn(0, i);
        const own = nameBefore(capture.definition, earlier);
        const written = this.steps.some(
          ({ record }, j) =>
            j > i && writes(record, followedName(capture.definition, this.renamesIn(i + 1, j))),
        );
        if (mended.has(own) || written || !holds(this.before, own, capture.name, earlier)) continue;
        return `${label}: ${captureProblem(capture)}`;
      }
    }
    return undefined;
  }

  /** The op since which the error is there, and the last one that wrote the definition it is in. */
  private opsAtFault(error: PlacedError, addedBy: readonly PlacedError[][]): string[] {
    const there = addedBy.map(
      (list, i) => compareErrors(list, [error], this.renamesIn(i + 1)).remaining.length > 0,
    );
    const since = there.lastIndexOf(false) + 1;
    const wrote = this.steps.map(({ after }, i) => {
      const was = this.steps[i - 1]?.after ?? this.before;
      const renames = this.renamesIn(i + 1);
      return touched(was, after).some((q) => followedName(q, renames) === error.definition);
    });
    return [...new Set([since, wrote.lastIndexOf(true)])]
      .sort((a, b) => a - b)
      .flatMap((i) => this.steps[i]?.label ?? []);
  }

  /** What the ops from the one at `from` up to the one at `to` renamed, or up to the last. */
  private renamesIn(from: number, to?: number): Renamed[] {
    return this.steps.slice(from, to).flatMap(({ renamed }) => renamed ?? []);
  }
}

/** Whether the op says what the definition `qname` is, or takes it out. */
function writes({ op }: OpRecord, qname: string): boolean {
  if (op.op === "rename") return false;
  const others = (op.with ?? []).map((d) => `${d.layer}.${d.name}`);
  return [`${op.layer}.${op.name}`, ...(op.removed ?? []), ...others].includes(qname);
}

/** Whether `qname` holds the word that is `name` once `renamed` are done. */
function holds(store: Store, qname: string, name: string, renamed: readonly Renamed[]): boolean {
  const entry = store.byQName.get(qname);
  if (entry === undefined) return false;
  const respelled = respelling(renamed);
  return namesIn(respelled(definitionText(store, entry))).includes(respelled(name));
}

/** `<op> <layer>.<name>`, as far as `op` says them. */
function nameOf(op: unknown): string | undefined {
  const { op: kind, layer, name } = (op ?? {}) as Partial<Record<keyof RawOp, unknown>>;
  const told = [kind, layer, name].every((part) => typeof part === "string");
  return told ? `${kind} ${layer}.${name}` : undefined;
}

const NEEDS = {
  add: "body",
  replace: "body",
  edit: "patch",
  rename: "newName",
  remove: undefined,
} as const satisfies Record<string, keyof RawOp | undefined>;

function opProblem(op: unknown): string | undefined {
  if (typeof op !== "object" || op === null || Array.isArray(op)) return "it is not an op object";
  const raw = op as RawOp;
  for (const key of ["op", "layer", "name"] as const) {
    if (typeof raw[key] !== "string") return `\`${key}\` must be a string`;
  }
  if (!Object.hasOwn(NEEDS, raw.op)) {
    return `unknown op kind "${raw.op}" (${Object.keys(NEEDS).join(", ")})`;
  }
  const needs = NEEDS[raw.op as keyof typeof NEEDS];
  if (needs !== undefined && !raw[needs]) return `${raw.op} op missing ${needs}`;
  for (const key of ["body", "newName"] as const) {
    if (raw[key] !== undefined && typeof raw[key] !== "string")
      return `\`${key}\` must be a string`;
  }
  return opShapeProblem(raw);
}

function applyOne(draft: Draft, op: RawOp): EditReport {
  const qname = `${op.layer}.${op.name}`;
  switch (op.op as keyof typeof NEEDS) {
    case "add": {
      const { layer, name, body = "", file, text } = op;
      const main = {
        layer,
        name,
        body: text ?? body,
        ...(file === undefined ? {} : { file }),
      };
      const others = (op.with ?? []).map((d) => ({ ...d, body: d.text ?? d.body }));
      return addIn(draft, [main, ...others]);
    }
    case "replace":
      return replaceIn(draft, qname, op.text ?? op.body ?? "");
    case "edit":
      return editIn(draft, qname, op.patch);
    case "rename":
      return renameIn(draft, qname, op.newName ?? "");
    case "remove": {
      if (op.removed === undefined) return removeIn(draft, [qname], op.cascade ?? false);
      // `opShapeProblem` checked that the recorded set starts with the op's own definition.
      return removeSetIn(draft, [qname, ...op.removed.slice(1)], op.cascade ?? false);
    }
  }
}
