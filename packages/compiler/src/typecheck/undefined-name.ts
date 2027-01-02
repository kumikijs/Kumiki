import type { Pos } from "../ast.ts";
import { BUILTIN_TILES } from "../builtins.ts";
import { didYouMean, meantBy } from "../other-names.ts";
import { STDLIB_TYPES, typeCandidates } from "../stdlib-types.ts";
import type { KumikiError, SymbolTable } from "./context.ts";

/** E0117 for `name`, written where `params` are type parameters. */
export function undefinedType(
  name: string,
  pos: Pos,
  sym: SymbolTable,
  params: ReadonlySet<string> = new Set(),
): KumikiError {
  const own = [...sym.types].filter(([, def]) => !STDLIB_TYPES.includes(def)).map(([n]) => n);
  const declared = [...params, ...own];
  const meant = meantBy(name, "type", typeCandidates(declared), declared);
  return {
    code: "E0117",
    kind: "undef-type",
    message: `Reference to undefined type "${name}"${didYouMean(meant)}`,
    pos,
    ...(meant.names.length > 0 ? { didYouMean: meant.names } : {}),
  };
}

/** Which tiles a name stands for: any, one written by its call alone, or one the program defines. */
type TileNames = "any" | "builtin-called" | "defined";

/** E0105 for `name`, of which `message` says what it is no tile for. */
export function undefinedTile(
  name: string,
  pos: Pos,
  sym: SymbolTable,
  of: TileNames = "defined",
  message = `Reference to undefined tile "${name}"`,
): KumikiError {
  const defined = [...sym.tiles.keys()];
  const builtins = of === "defined" ? [] : BUILTIN_TILES;
  // A tag is a name the program has, so a tile of a close name is something else.
  const candidates = sym.constructorTags.has(name) ? [] : [...defined, ...builtins];
  const meant = meantBy(name, "tile", candidates, defined);
  const names = meant.names.map((n) =>
    of === "builtin-called" && !sym.tiles.has(n) ? `${n}()` : n,
  );
  return {
    code: "E0105",
    kind: "undef-tile",
    message: message + didYouMean({ ...meant, names }),
    pos,
    ...(names.length > 0 ? { didYouMean: names } : {}),
  };
}
