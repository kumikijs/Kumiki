import type { Program, UnreadDef } from "../ast.ts";
import { isBuiltinCallee } from "../builtin-calls.ts";
import { BUILTIN_TILES } from "../builtins.ts";
import type { SourceError } from "../source-error.ts";
import { STDLIB_TYPES } from "../stdlib-types.ts";
import { constructorTags } from "../symbols.ts";
import type { KumikiError } from "./context.ts";

/** E0000: the source could not be read at a place. */
export function syntaxError({ reason, pos }: Pick<SourceError, "reason" | "pos">): KumikiError {
  return { code: "E0000", kind: "parse-error", message: reason, pos };
}

/**
 * The layers each diagnostic reads all of, so that one definition there left unread may be what it
 * misses: a reducer that takes the answer, or the `app` that lists the capability.
 */
const READS_ALL_OF: ReadonlyMap<string, readonly string[]> = new Map([
  ["E0001", ["app", "tile"]],
  ["E0003", ["app"]],
  ["E0106", ["reducer"]],
  ["E0111", ["app", "tile"]],
  ["E0113", ["tile"]],
  ["E0114", ["app", "tile"]],
  ["E0119", ["app", "tile"]],
  ["E0128", ["tile"]],
  ["E0212", ["tile"]],
  ["E0217", ["type", "slot", "fn", "effect"]],
  ["E0228", ["app", "tile"]],
  ["E0246", ["type", "slot", "fn", "effect"]],
  ["E0301", ["app"]],
  ["E0704", ["theme"]],
  ["E0716", ["reducer"]],
  ["W0212", ["tile"]],
  ["W0218", ["app", "tile", "reducer"]],
  ["W0222", ["reducer", "fn"]],
  ["W0223", ["app", "tile"]],
  ["W0224", ["theme"]],
  ["W0229", ["reducer"]],
  ["W0230", ["app"]],
  ["W0233", ["app", "tile"]],
  ["W0235", ["theme"]],
  ["W0238", ["tile", "fn"]],
  ["W0243", ["app", "theme"]],
]);

/**
 * `found` in the definitions of `program` that parse, without what may only be there because others
 * do not: a name one of those declares, and what reads all of a layer one of those is of.
 */
export function withoutUnread(
  found: readonly KumikiError[],
  program: Program,
): readonly KumikiError[] {
  const { unread } = program;
  if (unread === undefined || unread.defs.length === 0) return found;
  const read = new Set(program.defs.flatMap((d) => ("name" in d ? [d.name] : [])));
  const own = unread.defs.flatMap((d) => d.name ?? []);
  // Such a name is read as the other thing it names, which may then be wrong in any way.
  if (own.some((name) => read.has(name) || meansAnother(name, program))) return [];
  const types = new Set(program.defs.flatMap((d) => (d.kind === "TypeDef" ? [d.name] : [])));
  const declared = new Set(unread.defs.flatMap((d) => d.declares).filter((n) => !types.has(n)));
  return found.filter((d) => !names(d, declared) && !unread.defs.some((u) => misses(d, u)));
}

function misses({ code, message }: KumikiError, { layer }: UnreadDef): boolean {
  const layers = message.startsWith('"$el"') ? ["tile"] : READS_ALL_OF.get(code);
  return layers !== undefined && (layer === undefined || layers.includes(layer));
}

/** Whether `message` is about one of `declared`, which it quotes unless it is a type. */
function names({ message }: KumikiError, declared: ReadonlySet<string>): boolean {
  const quoted = message.match(/"[^"]*"|`[^`]*`|\b[A-Z][\w-]*/g) ?? [];
  return quoted.some((part) => part.match(/[A-Za-z_](?:[\w-]*\w)?/g)?.some((w) => declared.has(w)));
}

/** Whether `name` names a built-in, or a tag of a type in `program`. */
function meansAnother(name: string, program: Program): boolean {
  return (
    isBuiltinCallee(name) ||
    BUILTIN_TILES.has(name) ||
    STDLIB_TYPES.some((t) => t.name === name) ||
    constructorTags(program).includes(name)
  );
}
