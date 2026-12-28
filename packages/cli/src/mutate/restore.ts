import { rewriteFile, splitFiles } from "@kumikijs/compiler";
import { readProgram } from "@kumikijs/compiler/node";
import { homeFile, joinLines, loadSource, type Store, spliceLines } from "../store.ts";
import { withWriteLock } from "../write-lock.ts";
import { programFile } from "../write-program.ts";
import { onDisk } from "./commit.ts";
import { appended, bodyOf, withText } from "./definition-text.ts";
import { enforceLock } from "./locks.ts";
import type { DefSpec, LogOptions } from "./op-log.ts";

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
};

/**
 * Writes `text` in place of `qname`'s definition, and logs it as a `replace`. When the file still
 * holds `wrote` from the definition's first token, up to a line break or the end of the file, it
 * takes all of that, also the comments and blank lines past the definition's last token.
 */
export function replaceText(
  path: string,
  qname: string,
  text: string,
  wrote: string | undefined,
  options: LogOptions,
): string {
  enforceLock(path, qname);
  return withWriteLock(path, () => {
    enforceLock(path, qname);
    const draft = onDisk(path, options);
    const store = draft.load();
    const entry = store.byQName.get(qname);
    if (!entry) throw new Error(`Definition "${qname}" not found`);
    const { start, end } = entry.range;
    const held = wrote === undefined ? undefined : joinLines(homeFile(store, entry).text, [wrote]);
    const stop = start + (held?.length ?? 0);
    const to =
      held !== undefined && store.source.startsWith(held, start) && endsLine(store.source, stop)
        ? Math.max(end, stop)
        : end;
    const prev = store.source.slice(start, to).split(/\r?\n/).join("\n");
    const next = withText(store, { ...entry, range: { ...entry.range, end: to } }, text);
    const { opId } = draft.commit(next, {
      verb: "replace",
      op: (written) => {
        const now = written.byQName.get(qname);
        if (now === undefined) {
          throw new Error(`replace rejected: the text written back does not define ${qname}`);
        }
        const body = bodyOf(written, now, "replace");
        return { op: "replace", layer: entry.layer, name: entry.name, body, prev };
      },
      only: qname,
    });
    return opId;
  });
}

/** Whether `at` is where a line of `source` ends: at a line break, or at the end of the file. */
function endsLine(source: string, at: number): boolean {
  return at === source.length || source.startsWith("\n", at) || source.startsWith("\r\n", at);
}

/** Writes each definition back where it stood, and logs one `add` of the first `with` the rest. */
export function restoreDefs(
  path: string,
  defs: readonly [RestoredDef, ...RestoredDef[]],
  options: LogOptions,
): string {
  const [main, ...rest] = defs;
  const qname = `${main.layer}.${main.name}`;
  enforceLock(path, qname);
  return withWriteLock(path, () => {
    enforceLock(path, qname);
    const files = new Map<RestoredDef, string | undefined>();
    let next = readProgram(path);
    for (const d of placeOrder(defs)) {
      const file = fileFor(next, d);
      files.set(d, file);
      next = rewriteFile(next, file, (text) => placeText(text, d));
    }
    const spec = (d: RestoredDef): DefSpec => {
      const { layer, name, body } = d;
      const file = files.get(d);
      return { layer, name, body, ...(file === undefined ? {} : { file }) };
    };
    const { opId } = onDisk(path, options).commit(next, {
      verb: "add",
      op: () => ({
        op: "add",
        ...spec(main),
        ...(rest.length > 0 ? { with: rest.map(spec) } : {}),
      }),
    });
    return opId;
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
  const { byQName } = loadSource(source);
  for (const { after } of d.places) {
    const followed = after === undefined ? undefined : byQName.get(after);
    if (followed !== undefined) return followed.def.pos.file?.path;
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

function placeText(source: string, d: RestoredDef): string {
  const store = loadSource(source);
  for (const place of d.places) {
    const line = lineFor(store, place);
    if (line !== undefined) return writeAt(source, store, line, d);
  }
  return appended(source, d.text);
}

/** `d`'s text written to start on `line`, with blank lines before it where the file is shorter. */
function writeAt(source: string, store: Store, line: number, d: RestoredDef): string {
  const count = store.lines.length;
  const atEnd = line > count || (line === count && store.lines[count - 1] === "");
  // A byte order mark opens the file, so a text put back on its first line goes after it.
  if (!atEnd && line === 1 && source.startsWith("﻿") && !d.text.startsWith("﻿")) {
    return `﻿${spliceLines(source.slice(1), 1, 0, d.text.split("\n"))}`;
  }
  if (!atEnd) return spliceLines(source, line, line - 1, d.text.split("\n"));
  return source + joinLines(source, [`${"\n".repeat(line - count)}${d.text}${d.last ? "" : "\n"}`]);
}

/**
 * The line the text starts on; `undefined` when `after` is gone. When fewer lines than `gap` now
 * lie before the next definition, it goes right above that one and the comment lines over it.
 */
function lineFor(store: Store, place: Place): number | undefined {
  const end = place.after === undefined ? 0 : store.byQName.get(place.after)?.range.endLine;
  if (end === undefined) return undefined;
  const line = end + place.gap + 1;
  const next = store.defs.find((e) => e.range.startLine > end)?.range.startLine;
  if (next === undefined || line <= next) return line;
  let above = next;
  while (above - 1 > end && store.lines[above - 2]?.trim().startsWith("#") === true) above--;
  return above;
}
