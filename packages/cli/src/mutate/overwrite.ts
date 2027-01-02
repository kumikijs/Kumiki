import {
  type DefEntry,
  type Entry,
  homeFile,
  labelOf,
  type NamedUnread,
  type Store,
} from "../store.ts";
import type { Committed, Draft } from "./commit.ts";
import { writeOver } from "./definition-text.ts";
import { tailLeft } from "./log-names.ts";
import { logged, replacedBy, type Span } from "./written-text.ts";

/** The definitions that stand in `span` of the file of `entry`, which an earlier op's text held. */
function definitionsIn(store: Store, entry: Entry, span: Span): string[] {
  const { charsBefore } = homeFile(store, entry);
  const start = charsBefore + span.start;
  const end = charsBefore + span.end;
  const isIn = ({ range }: Entry): boolean => range.start >= start && range.end <= end;
  return store.entries.filter(isIn).map(labelOf);
}

/**
 * Writes `text` for the definition in place of `span`, or of what it takes the place of, and logs
 * `op` with the text and with what was there.
 */
export function overwriteIn(
  draft: Draft,
  entry: DefEntry | NamedUnread,
  text: string,
  op: { op: "replace" } | { op: "edit"; patch: unknown },
  span?: Span,
): Committed {
  const { layer, name } = entry;
  const qname = `${layer}.${name}`;
  const store = draft.load();
  const left = (): string | undefined => tailLeft(draft.past(), qname);
  const place = span ?? replacedBy(store, entry, text, left);
  const { next, prev } = writeOver(store, entry, place, text);
  return draft.commit(next, {
    verb: op.op,
    // The patch of an `edit` is of the text before it, so the one it made is logged beside it.
    op: () => ({
      ...op,
      ...logged(layer, name, text),
      ...(op.op === "edit" ? { text } : {}),
      prev,
    }),
    only: definitionsIn(store, entry, place),
    of: qname,
  });
}
