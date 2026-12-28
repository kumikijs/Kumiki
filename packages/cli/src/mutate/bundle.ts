import { readFileSync } from "node:fs";
import { load, requireSourceFile, type Store } from "../store.ts";
import { messageOf } from "../text.ts";
import { withWriteLock } from "../write-lock.ts";
import {
  type Change,
  type Committed,
  capabilitiesFor,
  type Draft,
  parsed,
  programChange,
  strayChange,
  touched,
  touchedLock,
  validationFailure,
  writeLogged,
} from "./commit.ts";
import type { EditReport } from "./edit-report.ts";
import { UnreadableLockFileError } from "./locks.ts";
import {
  type OpLogOptions,
  type OpRecord,
  opRecord,
  opShapeProblem,
  type RawOp,
} from "./op-log.ts";
import { addIn, editIn, removeIn, removeSetIn, renameIn, replaceIn } from "./verbs.ts";
import {
  compareErrors,
  errorsOf,
  followed,
  followedName,
  type PlacedError,
  type Renamed,
} from "./write-errors.ts";

/** What a bundle did: each op as its verb reports it, and the errors that were there before. */
export type BundleReport = {
  edits: readonly EditReport[];
  remaining: readonly PlacedError[];
};

/** Applies the ops of a file that holds one on each line, as an op log does. */
export function patchApplyFile(
  path: string,
  opsFile: string,
  options: OpLogOptions = {},
): BundleReport {
  requireSourceFile(path);
  const lines = readFileSync(opsFile, "utf8").split(/\r?\n/);
  const ops = lines.flatMap((line, i): unknown[] => {
    if (!line.trim()) return [];
    try {
      return [JSON.parse(line)];
    } catch (e) {
      throw rejected(`line ${i + 1} of ${opsFile} is not valid JSON (${messageOf(e)})`);
    }
  });
  return patchApply(path, ops, options);
}

const rejected = (why: string): Error => new Error(`patch apply rejected: ${why}`);

/**
 * Applies `ops` as one write: each sees the program as the ones before it leave it, and what they
 * leave together is validated once, against the program before the first.
 */
export function patchApply(
  path: string,
  ops: readonly unknown[],
  options: OpLogOptions = {},
): BundleReport {
  requireSourceFile(path);
  return withWriteLock(path, () => {
    const bundle = new Bundle(path);
    const edits = ops.map((op, i) => bundle.apply(op, i));
    return { edits, remaining: bundle.write(options) };
  });
}

/** One op of a bundle, and the program as it leaves it. */
type Step = { label: string; record: OpRecord; after: Store; renamed: Renamed | undefined };

class Bundle {
  private readonly path: string;
  private readonly before: Store;
  private readonly steps: Step[] = [];

  constructor(path: string) {
    this.path = path;
    try {
      this.before = load(path);
    } catch (e) {
      throw rejected(messageOf(e));
    }
  }

  apply(op: unknown, index: number): EditReport {
    const named = nameOf(op);
    const label = `op ${index + 1}${named === undefined ? "" : ` (${named})`}`;
    try {
      const problem = opProblem(op);
      if (problem !== undefined) throw new Error(problem);
      return applyOne(this.draft(label), op as RawOp);
    } catch (e) {
      // The bundle's own trouble, not that op's.
      if (e instanceof UnreadableLockFileError) throw rejected(messageOf(e));
      throw new Error(`patch apply rejected: ${label}: ${messageOf(e)}`, { cause: e });
    }
  }

  /** The program so far, for one op: what the text holds is checked here, its types at the end. */
  private draft(label: string): Draft {
    const step = (record: OpRecord, after: Store, renamed?: Renamed): Committed => {
      this.steps.push({ label, record, after, renamed });
      return { opId: record.id, remaining: [] };
    };
    return {
      path: this.path,
      load: () => this.now,
      commit: (next: string, { verb, op, only, renamed }: Change) => {
        const refused = (why: string): Error => new Error(`${verb} rejected: ${why}`);
        const after = parsed(next, refused);
        const why = strayChange(this.now, after, only) ?? touchedLock(this.path, this.now, after);
        if (why !== undefined) throw refused(why);
        return step(opRecord(op(after), after), after, renamed);
      },
      log: (op) => step(opRecord(op, this.now), this.now),
    };
  }

  private get now(): Store {
    return this.steps.at(-1)?.after ?? this.before;
  }

  /** Validates what the ops made, writes it, and logs them. The errors it leaves are returned. */
  write(options: OpLogOptions): PlacedError[] {
    const { before, now, steps } = this;
    if (steps.length === 0) return [];
    const capabilities = capabilitiesFor(this.path, rejected);
    const renames = this.renamesAfter(-1);
    const { captured, added, remaining } = programChange(before, now, capabilities, renames);
    if (captured !== undefined) throw rejected(captured);
    if (added.length > 0) {
      const had = errorsOf(before, capabilities);
      // The new errors of the program as each op left it, spelled as the last op leaves them.
      const addedBy = steps.map(
        ({ after }, i) =>
          compareErrors(
            had.map((e) => followed(e, renames)),
            errorsOf(after, capabilities).map((e) => followed(e, this.renamesAfter(i))),
            [],
          ).added,
      );
      const blamed = added.map((e) => ({ ...e, ops: this.opsAtFault(e, addedBy) }));
      throw rejected(validationFailure(blamed, remaining));
    }
    const records = steps.map((s) => s.record);
    writeLogged(this.path, before.source, now.source, records, "patch apply", options);
    return remaining;
  }

  /** The op since which the error is there, and the last one that wrote the definition it is in. */
  private opsAtFault(error: PlacedError, addedBy: readonly PlacedError[][]): string[] {
    const there = addedBy.map((list) => compareErrors(list, [error], []).remaining.length > 0);
    const since = there.lastIndexOf(false) + 1;
    const wrote = this.steps.map(({ after }, i) => {
      const was = this.steps[i - 1]?.after ?? this.before;
      const renames = this.renamesAfter(i);
      return touched(was, after).some((q) => followedName(q, renames) === error.definition);
    });
    return [...new Set([since, wrote.lastIndexOf(true)])]
      .sort((a, b) => a - b)
      .flatMap((i) => this.steps[i]?.label ?? []);
  }

  private renamesAfter(index: number): Renamed[] {
    return this.steps.slice(index + 1).flatMap(({ renamed }) => renamed ?? []);
  }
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
      const { layer, name, body = "", file } = op;
      const main = { layer, name, body, ...(file === undefined ? {} : { file }) };
      return addIn(draft, [main, ...(op.with ?? [])]);
    }
    case "replace":
      return replaceIn(draft, qname, op.body ?? "");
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
