import {
  check,
  type KumikiError,
  placeOf,
  type RegisteredCapabilities,
  severityOf,
} from "@kumikijs/compiler";
import { diagnosticKey } from "../diagnostic.ts";
import { type DefEntry, definitionAt, type Store } from "../store.ts";

/** An error of the program, and the definition it is in. */
export type PlacedError = { error: KumikiError; definition: string | undefined };

/** A definition's name, and the one a write gives it. */
export type Renamed = { layer: string; from: string; to: string };

const qnameOf = ({ layer, name }: DefEntry): string => `${layer}.${name}`;

/**
 * The errors of a program that need not be whole: one is built a definition at a time, so it has no
 * `app` until that lands. What the checker says only once another error is repaired is among them.
 */
export function errorsOf(store: Store, capabilities: RegisteredCapabilities): PlacedError[] {
  return check(store.program, { requireApp: false, capabilities, followOns: true })
    .filter((d) => severityOf(d) === "error")
    .map((error) => {
      const entry = definitionAt(store, error.pos);
      return { error, definition: entry === undefined ? undefined : qnameOf(entry) };
    });
}

/**
 * Which errors of `after` a write added to the ones of `before`, and which it left. An error is the
 * same one where its code, its message and its definition are, the renames of the write followed.
 */
export function compareErrors(
  before: readonly PlacedError[],
  after: readonly PlacedError[],
  renamed: readonly Renamed[],
): { added: PlacedError[]; remaining: PlacedError[] } {
  const unmatched = before.map((e) => new Set([keyOf(e), keyOf(followed(e, renamed))]));
  const added: PlacedError[] = [];
  const remaining: PlacedError[] = [];
  for (const e of after) {
    const key = keyOf(e);
    const i = unmatched.findIndex((keys) => keys.has(key));
    if (i !== -1) unmatched.splice(i, 1);
    (i === -1 ? added : remaining).push(e);
  }
  const saidAlready = new Set(after.map((e) => e.error.code));
  const isNews = ({ error: { followsFrom } }: PlacedError): boolean =>
    followsFrom === undefined || !saidAlready.has(followsFrom);
  return { added: added.filter(isNews), remaining: remaining.filter(isNews) };
}

const keyOf = ({ error, definition }: PlacedError): string =>
  `${definition ?? ""}\n${diagnosticKey(error)}`;

/** The name `qname` has once `renamed` are done. */
export const followedName = (qname: string, renamed: readonly Renamed[]): string =>
  renamed.reduce((q, r) => (q === `${r.layer}.${r.from}` ? `${r.layer}.${r.to}` : q), qname);

/** `placed` as the program says it once `renamed` are done: its definition and its message respelled. */
export function followed(
  { error, definition }: PlacedError,
  renamed: readonly Renamed[],
): PlacedError {
  const message = renamed.reduce(
    (said, { from, to }) => said.replace(IDENTIFIER, (word) => (word === from ? to : word)),
    error.message,
  );
  return {
    error: { ...error, message },
    definition: definition === undefined ? undefined : followedName(definition, renamed),
  };
}

const IDENTIFIER = /[A-Za-z_][A-Za-z0-9_-]*/g;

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
