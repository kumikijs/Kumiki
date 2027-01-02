import { rewriteFile, splitFiles } from "@kumikijs/compiler";
import { findEntry, joinLines, loadSource, type Store, spliceLines } from "../store.ts";
import { programFile } from "../write-program.ts";
import type { Committed, Draft } from "./commit.ts";
import { appended } from "./definition-text.ts";
import { enforceLock } from "./locks.ts";
import type { Beside, DefSpec } from "./op-log.ts";
import { overwriteIn } from "./overwrite.ts";
import { assemble, standing } from "./written-text.ts";

/**
 * Where a definition's text goes back: `gap` lines after the end of the definition `after` names,
 * or after the start of its file without one.
 */
export type Place = { after?: string; gap: number };

/** A definition a `remove` deleted, to write back as the text it recorded. */
export type RestoredDef = DefSpec & {
  text: string;
  /** Whether it ended its file, with no line break after it. */
  last: boolean;
  /** Where it goes: at the first of these with no `after` or one in its file, or else at the end. */
  places: readonly Place[];
  /** The definition it goes back next to, when that is at the first of `places` still. */
  beside?: Beside;
};

/**
 * Writes `text` in place of `qname`'s definition, and logs it as a `replace`. When the file still
 * holds `wrote`, what the op that is undone put there, it takes all of that, also the comments and
 * the empty lines around the definition.
 */
export function replaceTextIn(
  draft: Draft,
  qname: string,
  text: string,
  wrote: string | undefined,
): Committed {
  enforceLock(draft.path, qname, draft.author);
  const store = draft.load();
  const entry = findEntry(store, qname);
  if (!entry) throw new Error(`Definition "${qname}" not found`);
  const span = wrote === undefined ? undefined : standing(store, entry, wrote);
  return overwriteIn(draft, entry, text, { op: "replace" }, span);
}

/** Writes each definition back where it stood, and logs one `add` of the first `with` the rest. */
export function restoreIn(draft: Draft, defs: readonly [RestoredDef, ...RestoredDef[]]): Committed {
  const [main, ...rest] = defs;
  const qname = `${main.layer}.${main.name}`;
  enforceLock(draft.path, qname, draft.author);
  const specs = new Map<RestoredDef, DefSpec>();
  let next = draft.load().source;
  for (const d of placeOrder(defs)) {
    const { layer, name, body, text } = d;
    const file = fileFor(next, d);
    const isNew = file !== undefined && !splitFiles(next)?.some((f) => f.path === file);
    next = rewriteFile(next, file, (held) => {
      const placed = placeText(held, d);
      specs.set(d, {
        layer,
        name,
        body,
        ...(file === undefined ? {} : { file }),
        ...(assemble(layer, name, body) === text ? {} : { text }),
        ...(placed.breaks === undefined ? {} : { breaks: placed.breaks }),
        ...(isNew ? { created: true } : {}),
      });
      return placed.text;
    });
  }
  const spec = (d: RestoredDef): DefSpec => specs.get(d)!;
  return draft.commit(next, {
    verb: "add",
    only: defs.map((d) => `${d.layer}.${d.name}`),
    op: () => ({
      op: "add",
      ...spec(main),
      ...(rest.length > 0 ? { with: rest.map(spec) } : {}),
    }),
  });
}

/**
 * The file `d` goes back to: the one it was in, or without that one, as when it was renamed or the
 * program was one file then, the one the definition it followed is in now.
 */
function fileFor(source: string, d: RestoredDef): string | undefined {
  const files = splitFiles(source);
  if (files === undefined) return undefined;
  if (files.some((f) => f.path === d.file)) return d.file;
  const store = loadSource(source);
  for (const { after } of d.places) {
    const followed = after === undefined ? undefined : findEntry(store, after);
    if (followed !== undefined) return followed.pos.file?.path;
  }
  if (d.file !== undefined) return programFile(d.file);
  throw new Error(
    `patch revert: the log does not say which file ${d.layer}.${d.name} goes back to; nothing was written`,
  );
}

/** Each definition after the one it followed, when that is one of them too. */
function placeOrder(defs: readonly RestoredDef[]): RestoredDef[] {
  const pending = [...defs];
  const out: RestoredDef[] = [];
  while (pending.length > 0) {
    const ready = pending.findIndex(
      (d) => !pending.some((o) => d.places[0]?.after === `${o.layer}.${o.name}`),
    );
    out.push(...pending.splice(Math.max(ready, 0), 1));
  }
  return out;
}

/** Without `breaks`, the text is on a line that held another definition. */
type Placed = { text: string; breaks?: [before: number, after: number] };

/** `source`, a file's, with the text of `d` where it goes back, and the line breaks put around it. */
function placeText(source: string, d: RestoredDef): Placed {
  const store = loadSource(source);
  const shared = placeBeside(source, store, d);
  if (shared !== undefined) return shared;
  for (const place of d.places) {
    const line = lineFor(store, place);
    if (line !== undefined) return writeAt(source, store, line, d);
  }
  const { text, breaks } = appended(source, [d.text]);
  return { text, breaks: breaks[0]! };
}

/** `source` with the text of `d` on the line it shared with another definition, if that is there. */
function placeBeside(source: string, store: Store, d: RestoredDef): Placed | undefined {
  const [place] = d.places;
  if (d.beside === undefined || place === undefined) return undefined;
  const { side, space, comment = "" } = d.beside;
  const spliced = (at: number, text: string): Placed => ({
    text: source.slice(0, at) + joinLines(source, [text]) + source.slice(at),
  });
  if (side === "before") {
    const prior = place.after === undefined ? undefined : findEntry(store, place.after);
    if (prior === undefined) return undefined;
    const { end } = prior.range;
    const isThere = source.startsWith(comment, end);
    return spliced(isThere ? end + comment.length : end, `${space}${d.text}`);
  }
  const line = lineFor(store, place);
  const next = store.entries.find((e) => e.range.startLine === line);
  if (next === undefined) return undefined;
  const { start } = next.range;
  const isThere = source.endsWith(comment, start);
  return spliced(isThere ? start - comment.length : start, `${d.text}${space}`);
}

/** `d`'s text written to start on `line`, with blank lines before it where the file is shorter. */
function writeAt(source: string, store: Store, line: number, d: RestoredDef): Placed {
  const count = store.lines.length;
  const atEnd = line > count || (line === count && store.lines[count - 1] === "");
  // A byte order mark opens the file, so a text put back on its first line goes after it.
  if (!atEnd && line === 1 && source.startsWith("﻿") && !d.text.startsWith("﻿")) {
    return {
      text: `﻿${spliceLines(source.slice(1), 1, 0, d.text.split("\n"))}`,
      breaks: [0, 1],
    };
  }
  if (!atEnd) {
    return { text: spliceLines(source, line, line - 1, d.text.split("\n")), breaks: [0, 1] };
  }
  const breaks: [number, number] = [line - count, d.last ? 0 : 1];
  const [before, after] = breaks.map((n) => "\n".repeat(n));
  return { text: source + joinLines(source, [`${before}${d.text}${after}`]), breaks };
}

/**
 * The line the text starts on; `undefined` when `after` is gone. When fewer lines than `gap` now
 * lie before the next definition, it goes right above that one and the comment lines over it.
 */
function lineFor(store: Store, place: Place): number | undefined {
  const end = place.after === undefined ? 0 : findEntry(store, place.after)?.range.endLine;
  if (end === undefined) return undefined;
  const line = end + place.gap + 1;
  const next = store.entries.find((e) => e.range.startLine > end)?.range.startLine;
  if (next === undefined || line <= next) return line;
  let above = next;
  while (above - 1 > end && store.lines[above - 2]?.trim().startsWith("#") === true) above--;
  return above;
}
