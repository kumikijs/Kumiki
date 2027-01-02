import {
  check,
  type KumikiError,
  parseFailure,
  placeOf,
  type RegisteredCapabilities,
  severityOf,
} from "@kumikijs/compiler";
import { diagnosticKey } from "../diagnostic.ts";
import {
  definitionOf,
  definitionText,
  type Entry,
  findEntry,
  lineSpan,
  loadSource,
  qnameOf,
  type Store,
} from "../store.ts";
import { IDENTIFIER } from "../text.ts";

/** An error of the program, and the definition it is in. */
export type PlacedError = {
  error: KumikiError;
  definition: string | undefined;
  /** Where in its definition it is; none for an error in no definition. */
  within?: Within;
};

type Within = {
  /** The definition's lines. */
  lines: readonly string[];
  /**
   * Which of them the error is on, from 0, and what the definition holds there before it. Absent for
   * what the definition lacks at its end, which is reported where the next one starts.
   */
  at?: { line: number; lead: string };
};

/** A definition's name, and the one a write gives it. */
export type Renamed = { layer: string; from: string; to: string };

/**
 * The errors of a program that need not be whole: one is built a definition at a time, so it has no
 * `app` until that lands. What the checker says only once another error is repaired is among them.
 */
export function errorsOf(store: Store, capabilities: RegisteredCapabilities): PlacedError[] {
  return check(store.program, { requireApp: false, capabilities, followOns: true })
    .filter((d) => severityOf(d) === "error")
    .map((error) => placed(store, error));
}

/** What of the program does not parse. */
export const syntaxErrorsOf = (store: Store): PlacedError[] =>
  (store.program.unread?.errors ?? []).map((e) => placed(store, parseFailure(e)));

const isSyntaxError = ({ error }: PlacedError): boolean => error.code === "E0000";

function placed(store: Store, error: KumikiError): PlacedError {
  const entry = definitionOf(store, error);
  if (entry === undefined) return { error, definition: undefined };
  return { error, definition: qnameOf(entry), within: withinOf(store, entry, error) };
}

function withinOf(store: Store, entry: Entry, { pos }: KumikiError): Within {
  const lines = definitionText(store, entry).split("\n");
  const start = lineSpan(store.source, pos.line)?.start;
  if (start === undefined || start + pos.col - 1 >= entry.range.end) return { lines };
  const line = pos.line - entry.range.startLine;
  const from = line === 0 ? entry.pos.col - 1 : 0;
  return { lines, at: { line, lead: store.lines[pos.line - 1]!.slice(from, pos.col - 1) } };
}

/** What a write did to the errors of a program. */
export type ErrorChange = {
  added: PlacedError[];
  /** The ones it left, as the program with the write says them. */
  remaining: PlacedError[];
  /** The ones it ended, as the program before it said them. */
  ended: PlacedError[];
};

/**
 * Which errors of `after` a write added to the ones of `before`, and which it left. One is the same
 * where its code and its definition are, the renames of the write followed, and it is at the same
 * place of a line the write kept or says the same. The place comes first: another definition can
 * change what a message quotes of it, and an error like it can be added above. What a definition
 * lacks at its end is the same only while its text is, and the message quotes what follows it.
 */
export function compareErrors(
  before: readonly PlacedError[],
  after: readonly PlacedError[],
  renamed: readonly Renamed[],
): ErrorChange {
  const respelled = respelling(renamed);
  const kept = new Map<string, Map<number, number>>();
  for (const { definition, within } of before) {
    const now = definition === undefined ? undefined : followedName(definition, renamed);
    const text = after.find((e) => e.within !== undefined && e.definition === now)?.within?.lines;
    if (now === undefined || within === undefined || text === undefined || kept.has(now)) continue;
    kept.set(now, keptLines(within.lines.map(respelled), text.map(respelled)));
  }
  const identity = (
    { error, within }: PlacedError,
    definition: string | undefined,
    line: number | undefined,
    isTextKept: boolean,
  ): Identity => {
    const what = [definition ?? "", error.code, error.kind].join("\n");
    if (within !== undefined && within.at === undefined)
      return isTextKept ? { what, place: "end" } : { what };
    const words = respelled(diagnosticKey(error));
    if (within?.at === undefined || line === undefined) return { what, words };
    const { lead } = within.at;
    return { what, words, place: `${line}:${respelled(lead)}`, opening: line === 0 && lead === "" };
  };
  const had = before.map((e): [PlacedError, Identity] => {
    const now = e.definition === undefined ? undefined : followedName(e.definition, renamed);
    const lines = kept.get(now ?? "");
    const line = e.within?.at && lines?.get(e.within.at.line);
    return [e, identity(e, now, line, lines?.size === e.within?.lines.length)];
  });
  const has = after.map((e): [PlacedError, Identity] => [
    e,
    identity(e, e.definition, e.within?.at?.line, true),
  ]);
  const { left, right } = paired(had, has);
  const saidAlready = new Set(after.map((e) => e.error.code));
  const isNews = ({ error: { followsFrom } }: PlacedError): boolean =>
    followsFrom === undefined || !saidAlready.has(followsFrom);
  return {
    added: after.filter((e) => right.has(e) && isNews(e)),
    remaining: after.filter((e) => !right.has(e) && isNews(e)),
    ended: before.filter((e) => left.has(e)),
  };
}

/**
 * `before` where a write does nothing but repair: each definition that does not parse there is as
 * `after` has it, in the names it had. None where the write repairs none.
 */
function repairedAlone(
  before: Store,
  after: Store,
  renamed: readonly Renamed[],
): Store | undefined {
  const unrenamed = (text: string): string =>
    text.replace(IDENTIFIER, (word) =>
      renamed.reduceRight((name, r) => (name === r.to ? r.from : name), word),
    );
  let { source } = before;
  for (const entry of [...before.entries].reverse()) {
    const qname = qnameOf(entry);
    if (entry.def !== undefined || qname === undefined || before.byQName.has(qname)) continue;
    const now = after.byQName.get(followedName(qname, renamed));
    if (now === undefined) continue;
    const { start, end } = entry.range;
    source = source.slice(0, start) + unrenamed(definitionText(after, now)) + source.slice(end);
  }
  return source === before.source ? undefined : loadSource(source);
}

/** What going from `before` to `after` does to the errors of the program. */
export function programChange(
  before: Store,
  after: Store,
  capabilities: RegisteredCapabilities,
  renamed: readonly Renamed[],
): ErrorChange {
  const had = errorsOf(before, capabilities);
  const has = after === before ? had : errorsOf(after, capabilities);
  const change = compareErrors(had, has, renamed);
  const repaired = change.added.length > 0 && repairedAlone(before, after, renamed);
  if (!repaired) return change;
  const { added } = compareErrors(errorsOf(repaired, capabilities), has, renamed);
  return withoutRevealed(change, has, added, before, after, renamed);
}

/**
 * `change`, whose errors after the write are `has`, without the ones that a repaired definition
 * reveals: the checker holds back what one that does not parse may be the cause of. So an error in a
 * definition the write left as it was had been there, unless it is one of `caused`, which the repair
 * alone does not show.
 */
function withoutRevealed(
  change: ErrorChange,
  has: readonly PlacedError[],
  caused: readonly PlacedError[],
  before: Store,
  after: Store,
  renamed: readonly Renamed[],
): ErrorChange {
  const respelled = respelling(renamed);
  const textIn = (store: Store, qname: string): string | undefined => {
    const entry = findEntry(store, qname);
    return entry && respelled(definitionText(store, entry));
  };
  const isWritten = ({ definition }: PlacedError): boolean =>
    definition !== undefined &&
    textIn(before, nameBefore(definition, renamed)) !== textIn(after, definition);
  const added = new Set(
    change.added.filter((e) => isSyntaxError(e) || isWritten(e) || caused.includes(e)),
  );
  const revealed = change.added.filter((e) => !added.has(e));
  const remaining = new Set([...change.remaining, ...revealed]);
  return { ...change, added: [...added], remaining: has.filter((e) => remaining.has(e)) };
}

/** What makes an error the same one before and after a write. */
type Identity = {
  /** Its definition, its code and its kind. */
  what: string;
  words?: string;
  /** Its line in the text after the write, and what stands before it there. */
  place?: string;
  /** Whether it is at its definition's first word, where an error of the whole of it is reported. */
  opening?: boolean;
};

// The surest first: each takes the errors the ones before it left.
const SAMENESS: readonly ((id: Identity) => string | undefined)[] = [
  ({ what, place, words }) => place && words && [what, place, words].join("\n"),
  ({ what, place, opening }) => (opening ? undefined : place && [what, place].join("\n")),
  ({ what, words }) => words && [what, words].join("\n"),
];

/** The errors on either side that have none like them on the other. */
function paired(
  had: readonly [PlacedError, Identity][],
  has: readonly [PlacedError, Identity][],
): { left: Set<PlacedError>; right: Set<PlacedError> } {
  const left = new Map(had);
  const right = new Map(has);
  for (const keyOf of SAMENESS) {
    const waiting = new Map<string, PlacedError[]>();
    for (const [e, id] of left) {
      const key = keyOf(id);
      if (key !== undefined) waiting.set(key, [...(waiting.get(key) ?? []), e]);
    }
    for (const [e, id] of right) {
      const key = keyOf(id);
      const partner = key === undefined ? undefined : waiting.get(key)?.shift();
      if (partner === undefined) continue;
      left.delete(partner);
      right.delete(e);
    }
  }
  return { left: new Set(left.keys()), right: new Set(right.keys()) };
}

/** Each line of `before` that is a line of `after` too, in one order, by its index in both. */
function keptLines(before: readonly string[], after: readonly string[]): Map<number, number> {
  const rest = Array.from({ length: before.length + 1 }, () => new Uint32Array(after.length + 1));
  const keptFrom = (i: number, j: number): number => rest[i]?.[j] ?? 0;
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      rest[i]![j] =
        before[i] === after[j]
          ? keptFrom(i + 1, j + 1) + 1
          : Math.max(keptFrom(i + 1, j), keptFrom(i, j + 1));
    }
  }
  const kept = new Map<number, number>();
  for (let i = 0, j = 0; i < before.length && j < after.length; ) {
    if (before[i] === after[j]) kept.set(i++, j++);
    else if (keptFrom(i + 1, j) >= keptFrom(i, j + 1)) i++;
    else j++;
  }
  return kept;
}

/** The name `qname` has once `renamed` are done. */
export const followedName = (qname: string, renamed: readonly Renamed[]): string =>
  renamed.reduce((q, r) => (q === `${r.layer}.${r.from}` ? `${r.layer}.${r.to}` : q), qname);

/** The name what is `qname` after `renamed` had before them. */
export const nameBefore = (qname: string, renamed: readonly Renamed[]): string =>
  renamed.reduceRight((q, r) => (q === `${r.layer}.${r.to}` ? `${r.layer}.${r.from}` : q), qname);

/**
 * Spells the names `renamed` link as one, so that a text says the same before and after them. A word
 * may be the old name and something else, such as a field, so neither spelling is told from the other.
 */
export function respelling(renamed: readonly Renamed[]): (text: string) => string {
  const spelled = new Map<string, string>();
  const oneOf = (name: string): string => {
    const next = spelled.get(name);
    return next === undefined ? name : oneOf(next);
  };
  for (const { from, to } of renamed) {
    const [a, b] = [oneOf(from), oneOf(to)];
    if (a !== b) spelled.set(a, b);
  }
  return (text) => (spelled.size === 0 ? text : text.replace(IDENTIFIER, oneOf));
}

/** An error with the ops of a bundle that are at fault, as a report names them. */
export type BlamedError = PlacedError & { ops?: readonly string[] };

/** One line for each of `errors`, after what `label` says of them. */
export function errorLines(label: string, errors: readonly BlamedError[]): string[] {
  return errors.map(({ error, definition, ops = [] }) => {
    const at = error.pos.line === 0 ? "" : ` at ${placeOf(error.pos)}`;
    const within = definition === undefined ? "" : ` in ${definition}`;
    const by = ops.length === 0 ? "" : ` [${ops.join(", ")}]`;
    return `  ${label}: ${error.code}${at}${within}: ${error.message}${by}`;
  });
}
